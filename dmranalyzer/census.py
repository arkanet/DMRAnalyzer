"""Radio/talkgroup inventory. Event assertions never become CRC-verified topology."""

import collections
from decimal import Decimal, InvalidOperation
import fnmatch
import pathlib
import re

from .errors import AnalysisError

MAX_IDENTIFIERS = 100_000
NETWORK = re.compile(r'(?:TINY|SMALL|LARGE|HUGE|CONNECT_PLUS|CAPACITY_PLUS|TIER_II):[A-Z0-9_-]{1,32}$')
RAW = re.compile(r'(?:MSG:| )([0-9A-F]{24})$')
STANDARD_ALL = {0xFFFFFF: ('all_call_system', 'All Call sistema'),
                0xFFFFFE: ('all_call_zone', 'All Call zona / sottoinsieme'),
                0xFFFFFD: ('all_call_site', 'All Call locale / sito')}


def number(value):
    value = str(value or '').strip()
    if not re.fullmatch(r'(?:[0-9]{1,8}|0[xX][0-9a-fA-F]{1,6})', value):
        return None
    n = int(value, 16 if value.lower().startswith('0x') else 10)
    return n if 0 < n <= 0xFFFFFF else None


def network_key(value):
    return isinstance(value, str) and (value == 'UNASSIGNED' or NETWORK.fullmatch(value))


def validate(options):
    default = options.get('event_network', '')
    if default and not network_key(default):
        raise AnalysisError('Rete eventi non valida: usa una chiave come HUGE:1 o LARGE:12.')
    bindings, all_calls = options.get('source_bindings', []), options.get('all_calls', [])
    if not isinstance(bindings, list) or not isinstance(all_calls, list) or len(bindings) > 1000 or len(all_calls) > 1000:
        raise AnalysisError('Massimo 1000 associazioni di sorgente e 1000 All Call personalizzate.')
    normalized = []
    for b in bindings:
        if not isinstance(b, dict) or not network_key(b.get('network')) or not isinstance(b.get('pattern'), str) or not 1 <= len(b['pattern']) <= 256:
            raise AnalysisError('Associazione sorgente non valida: pattern file; rete; sito facoltativo.')
        site = str(b.get('site', '') if b.get('site') is not None else '').strip()
        if site and (not site.isdecimal() or not 0 <= int(site) <= 1023):
            raise AnalysisError('Sito non valido nelle associazioni di sorgente.')
        normalized.append({**b, 'site': int(site) if site else None})
    custom = {}
    for a in all_calls:
        if (not isinstance(a, dict) or not (a.get('network') == '*' or network_key(a.get('network')))
                or number(a.get('id')) is None or not isinstance(a.get('label', ''), str) or len(a.get('label', '')) > 120):
            raise AnalysisError('All Call non valida: rete; ID decimale o 0xHEX; etichetta facoltativa.')
        key = a['network'], number(a['id'])
        label = a.get('label', '').strip() or 'All Call personalizzata'
        if key in custom and custom[key] != label:
            raise AnalysisError('Etichette All Call in conflitto per lo stesso ID/rete.')
        custom[key] = label
    return {**options, 'source_bindings': normalized, 'custom_all_calls': custom}


def timestamp(text):
    # Logger wall time, deliberately no timezone conversion.
    if re.fullmatch(r'\d{4}:\d{2}:\d{2}:\d{2}:\d{2}:\d{2}', text or ''):
        return text[:4]+'-'+text[5:7]+'-'+text[8:10]+' '+text[11:]
    if re.fullmatch(r'\d{8} \d{6}', text or ''):
        return f'{text[:4]}-{text[4:6]}-{text[6:8]} {text[9:11]}:{text[11:13]}:{text[13:15]}'
    return None


def frequency(value):
    try:
        hz = Decimal(str(value)) * 1_000_000
        return int(hz) if hz.is_finite() and hz == hz.to_integral_value() and 1_000_000 <= hz <= 2_000_000_000 else None
    except (ValueError, InvalidOperation, OverflowError):
        return None


def destination_kind(text):
    text = text.upper()
    if any(w in text for w in ('GROUP', 'TALKGROUP', 'ALL CALL', 'ALL-CALL')):
        return 'talkgroup'
    if any(w in text for w in ('PRIVATE', 'UNIT-TO-UNIT', 'INDIVIDUAL')):
        return 'radio'
    return 'destination'


def empty_entry(kind, ident):
    return {'kind': kind, 'id': ident, 'observations': 0, 'event_records': 0,
            'first_seen': None, 'last_seen': None, 'sources': collections.Counter(), 'roles': set(),
            'sites': set(), 'frequencies_hz': set(), 'lcns': set(), 'timeslots': set(), 'peers': set(),
            'attribution': set(), 'evidence': [], 'signalled_all_call': False}


class FileCensus:
    def __init__(self, name, frequency_hz):
        self.name, self.frequency_hz = name, frequency_hz
        self.entries = {}
        self.bad_messages = 0
        self.ignored = collections.Counter()
        self.voice_keys = {}

    def ingest(self, source, destination, kind, evidence, origin, event_id=None, hz=None, lcn=None, timeslot=None, all_call=False, weight=1):
        source, destination = number(source), number(destination)
        addresses = {}
        if source and source < 0xFFFFFD:
            addresses[('radio', source)] = {'source'}
        if destination:
            addresses.setdefault((kind, destination), set()).add('destination')
        for (k, ident), roles in addresses.items():
            # Keep rows on different frequencies separable when the filename has
            # none. A filename frequency identifies the receiver, not the grant.
            receiver = self.frequency_hz or hz
            key = k, ident, receiver
            if key not in self.entries:
                if len(self.entries) >= MAX_IDENTIFIERS:
                    raise AnalysisError('Troppi identificativi nel log: suddividi la cattura.')
                self.entries[key] = {**empty_entry(k, ident), 'receiver_hz': receiver, '_events': set()}
            e = self.entries[key]
            e['roles'].update(roles)
            e['observations'] += weight
            e['sources'][origin] += weight
            if event_id is not None:
                e['_events'].add(event_id)
                if len(e['_events']) > 500_000:
                    raise AnalysisError('Troppi eventi per identificativo: suddividi la cattura.')
            seen = timestamp(evidence.get('timestamp'))
            if seen:
                e['first_seen'] = min(e['first_seen'] or seen, seen)
                e['last_seen'] = max(e['last_seen'] or seen, seen)
            if hz:
                e['frequencies_hz'].add(hz)
            if self.frequency_hz:
                e['frequencies_hz'].add(self.frequency_hz)
            if lcn is not None and 0 < lcn < 4095:
                e['lcns'].add(lcn)
            if timeslot in (1, 2):
                e['timeslots'].add(timeslot)
            if (k, ident) == (kind, destination):
                e['signalled_all_call'] |= all_call
            if source and destination and source != destination:
                if k == 'radio' and ident == source:
                    e['peers'].add((kind, destination))
                else:
                    e['peers'].add(('radio', source))
            if len(e['evidence']) < 3:
                e['evidence'].append(evidence)

    def event(self, row, line):
        if row.get('PROTOCOL', 'DMR').upper() not in ('DMR', ''):
            return
        detail, event = row.get('DETAILS', ''), row.get('EVENT', '')
        key = re.search(r'ENCRYPTION ALGORITHM:([A-Z0-9 _-]{1,80}?)\s+KEY:(\d{1,8})\b', detail)
        if key:
            token = key[1].strip(), int(key[2])
            item = self.voice_keys.setdefault(token, {'algorithm':token[0], 'key_id':token[1], 'observations':0,
                        'purpose':'voice_encryption_identifier_not_registration_key',
                        'evidence':{'file':self.name,'line':line,'integrity':'event_logger'}})
            item['observations'] += 1
        target = row.get('TO', '')
        if not target:
            found = re.search(r'\bTO:(\d+(?:\(c\))?)', detail, re.I)
            target = found[1] if found else ''
        compressed = re.search(r'\bTO:(\d+)\(c\)', detail, re.I)
        if re.search(r'\(c\)', str(target), re.I) or (compressed and number(target) == number(compressed[1])):
            self.ignored['compressed_destination'] += 1
            target = None
        # The structured event type is authoritative. A Data Packet payload or
        # free text containing GROUP must not change its address namespace.
        kind = destination_kind(event)
        lcn = re.search(r'\bLCN:(\d+)\b', row.get('CHANNEL_NUMBER', ''))
        ts = re.search(r'(?:TS:)?([12])$', row.get('TIMESLOT', ''))
        self.ingest(row.get('FROM'), target, kind,
                    {'file': self.name, 'line': line, 'timestamp': row.get('TIMESTAMP'), 'event': event,
                     'event_id': row.get('EVENT_ID') or None, 'integrity': 'event_logger'},
                    'call_events', event_id=row.get('EVENT_ID') or f'row:{line}',
                    hz=frequency(row.get('FREQUENCY')), lcn=int(lcn[1]) if lcn else None,
                    timeslot=int(ts[1]) if ts else None, all_call='ALL CALL' in event.upper())

    def decoded(self, line, line_no, status, crc_valid):
        if status != 'PASSED' or 'MULTI-BLOCK' in line or re.search(r'CRC[- ]ERROR', line, re.I):
            return
        ev = {'file': self.name, 'line': line_no, 'timestamp': line[:15], 'decoder_status': status}
        raw = RAW.search(line)
        if raw and ('CSBK' in line or 'CHANNEL GRANT' in line) and not any(t in line for t in ('FLC ', 'DATA HEADER', 'UDT HEADER', 'ENCRYPTION HEADER')):
            frame = bytes.fromhex(raw[1])
            op, fid = frame[0] & 63, frame[1]
            if not crc_valid(frame) or frame[0] & 64:
                self.bad_messages += 1
                return
            v = int.from_bytes(frame, 'big')
            def b(start, length):
                return (v >> (96 - start - length)) & ((1 << length) - 1)
            ev.update(raw=raw[1], integrity='CRC16')
            if fid == 0 and 48 <= op <= 56:
                self.ingest(b(56,24), b(32,24), 'talkgroup' if op in (49,50,52,56) else 'radio', ev,
                            'decoded_crc16', lcn=b(16,12), timeslot=b(28,1)+1)
            elif fid == 6 and op == 3:
                lsn = b(64,5)-1
                self.ingest(b(16,24), b(40,24), 'talkgroup', ev, 'decoded_crc16',
                            lcn=(lsn+1)//2 if 1 <= lsn <= 30 else None,
                            timeslot=(lsn-1)%2+1 if 1 <= lsn <= 30 else None)
            elif fid == 16 and op == 33:
                for ts, start in ((1,32),(2,56)):
                    self.ingest(None, b(start,24), 'talkgroup', ev, 'decoded_crc16', lcn=b(16,12), timeslot=ts)
            # Advantage TG fields are compressed 10-bit values: never treat them
            # as complete 24-bit TG IDs without a verified expansion rule.
            return
        flc = 'FLC ' in line and any(t in line for t in ('GROUP VOICE CHANNEL USER', 'UNIT-TO-UNIT VOICE CHANNEL USER', 'CAP+ ENCRYPTED VOICE CHANNEL USER'))
        rendered_grant = not raw and bool(re.search(r'\b(?:TALKGROUP|PRIVATE|BROADCAST TALKGROUP|DUPLEX PRIVATE) (?:VOICE|DATA) CHANNEL GRANT\b', line)) and 'PROTECTED' not in line
        if not (flc or rendered_grant):
            return
        src, dst = re.search(r'\bFM:(\d+(?:\(c\))?)', line, re.I), re.search(r'\bTO:(\d+(?:\(c\))?)', line, re.I)
        if dst and '(c)' in dst[1].lower():
            self.ignored['compressed_destination'] += 1
        if src or dst:
            ev['integrity'] = 'decoder_passed_not_rechecked'
            lcn = re.search(r'\bLCN:(\d+)\b', line) if rendered_grant else None
            self.ingest(src[1] if src else None, dst[1] if dst else None, ('talkgroup' if 'CAP+ ENCRYPTED VOICE CHANNEL USER' in line else destination_kind(line)), ev, 'decoded_passed',
                        lcn=int(lcn[1]) if lcn else None)


def inventory_network(key):
    model, _, net = key.partition(':')
    return {'key': key, 'model': model, 'network': int(net) if net.isdecimal() else net,
            'brand': 'Identificativi non attribuiti' if key == 'UNASSIGNED' else 'Rete dichiarata dall’utente',
            'protocol': 'INVENTORY', 'inventory_only': True, 'profile': 'inventory', 'nodes': [], 'edges': [],
            'traffic': [], 'channels': [], 'plan': None,
            'warnings': ['Censimento di identificativi: nessuna topologia o identità di controllo è stata verificata per questo gruppo.']}


def classify(entry, net, custom):
    e = dict(entry)
    ident = e['id']
    tier3 = net['model'] in ('TINY','SMALL','LARGE','HUGE')
    standard = STANDARD_ALL.get(ident) if ident == 0xFFFFFF or tier3 else None
    label = custom.get((net['key'], ident), custom.get(('*', ident)))
    # ID and TG are different namespaces, even when their numeric values match.
    if e['kind'] != 'radio' and (standard or label or e['signalled_all_call']):
        e['kind'] = 'talkgroup'
        e['classification'], e['label'] = standard or ('all_call_custom' if label else 'all_call_signalled', label or 'All Call indicata dal logger')
        e['classification_source'] = 'standard' if standard else 'user' if label else 'logger'
        if label:
            e['label'] = label
    else:
        e.update(classification=e['kind'], label='', classification_source='address_type')
    return e


def merge(target, source):
    target['observations'] += source['observations']
    target['event_records'] += len(source['_events']) if '_events' in source else source['event_records']
    target['sources'].update(source['sources'])
    for k in ('roles','sites','frequencies_hz','lcns','timeslots','peers','attribution'):
        target[k].update(source[k])
    for k, op in (('first_seen', min), ('last_seen', max)):
        if source[k]:
            target[k] = op(target[k] or source[k], source[k])
    examples = target['evidence'] + source['evidence']
    distinct = {}
    for example in examples:
        distinct.setdefault((example['file'], example.get('site'), example.get('integrity')), example)
    target['evidence'] = list(distinct.values())[:3]
    target['signalled_all_call'] |= source['signalled_all_call']
    # Preserve the strongest classification when one stream omits call type.
    if source.get('classification', '').startswith('all_call') or not target.get('classification'):
        for k in ('classification', 'label', 'classification_source'):
            target[k] = source.get(k, '')


def serial(entry):
    result = dict(entry)
    for k in ('roles','sites','frequencies_hz','lcns','timeslots','attribution'):
        result[k] = sorted(result[k], key=lambda v: (-1 if v is None else v) if k == 'sites' else v)
    result['peers'] = [{'kind': k, 'id': n} for k,n in sorted(entry['peers'])]
    result['sources'] = dict(result['sources'])
    result['hex'] = f'0x{result["id"]:06X}'
    # A single decoder-only FLC can contain an unverified bit error. Preserve it
    # in the inventory, but do not silently create a new destination in a radio.
    src = result['sources']
    level = ('crc16_raw' if src.get('decoded_crc16') else 'ras_payload_correlated' if src.get('ras_payload_correlated', 0) >= 3 else 'ras_correlated' if src.get('ras_correlated', 0) >= 3 else 'event_logger' if src.get('call_events')
             else 'repeated_decoder' if src.get('decoded_passed', 0) >= 3 else 'unconfirmed_decoder')
    result['evidence_level'] = level
    result['export_default'] = result['kind'] in ('talkgroup', 'radio') and level != 'unconfirmed_decoder'
    return result


def attach(networks, files, contexts, options, carrier_contexts=None):
    """Resolve file attribution first, then aggregate per site and once per network."""
    carrier_contexts = carrier_contexts or {}
    lookup = {n['key']: n for n in networks}
    received, mapped = collections.defaultdict(set), collections.defaultdict(set)
    for net in networks:
        for n in net['nodes']:
            for hz in n['received_frequencies']:
                received[hz].add((net['key'], n['site']))
        for t in net['channels']:
            hz = frequency(t['freq_mhz'])
            if hz:
                mapped[hz].add((net['key'], t['site']))
    grouped = collections.defaultdict(dict)
    security = collections.defaultdict(list)
    for f in files:
        explicit = {(b['network'], b['site']) for b in options['source_bindings']
                    if fnmatch.fnmatchcase(f.name, b['pattern']) or fnmatch.fnmatchcase(pathlib.PurePosixPath(f.name).name, b['pattern'])}
        if len(explicit) > 1:
            raise AnalysisError('Associazioni sorgente in conflitto per un file: restringi i pattern.')
        verified = contexts.get(f.name)
        if verified and explicit and next(iter(explicit)) != verified:
            raise AnalysisError('Associazione sorgente in conflitto con l’identità ricevuta nel log.')
        if f.voice_keys:
            context = verified or (next(iter(explicit)) if explicit else carrier_contexts.get(f.name))
            if context is None and len(received[f.frequency_hz]) == 1:
                context = next(iter(received[f.frequency_hz]))
            if context is None and not received[f.frequency_hz] and len(mapped[f.frequency_hz]) == 1:
                context = next(iter(mapped[f.frequency_hz]))
            context = context or (options.get('event_network') or 'UNASSIGNED', None)
            for item in f.voice_keys.values():
                security[context[0]].append({**item,'site':context[1]})
        for entry in f.entries.values():
            attributed = 'unassigned'
            if verified:
                key, site = verified
                attributed = 'decoded_identity'
            elif explicit:
                key, site = next(iter(explicit))
                attributed = 'user'
            elif f.name in carrier_contexts:
                key, site = carrier_contexts[f.name]
                attributed = 'carrier_file'
            elif len(received[entry['receiver_hz']]) == 1:
                key, site = next(iter(received[entry['receiver_hz']]))
                attributed = 'received_frequency'
            elif not received[entry['receiver_hz']] and len(mapped[entry['receiver_hz']]) == 1:
                key, site = next(iter(mapped[entry['receiver_hz']]))
                attributed = 'channel_frequency_correlation'
            elif options.get('event_network'):
                key, site = options['event_network'], None
                attributed = 'user_network_only'
            else:
                key, site = 'UNASSIGNED', None
            if key not in lookup:
                net = inventory_network(key)
                lookup[key] = net
                networks.append(net)
            e = classify(entry, lookup[key], options['custom_all_calls'])
            peers = set()
            for kind, ident in e['peers']:
                peer = classify({'kind':kind, 'id':ident, 'signalled_all_call':False}, lookup[key], options['custom_all_calls'])
                peers.add((peer['kind'], ident))
            e['peers'] = peers
            e['sites'] = {site}
            e['attribution'] = {attributed}
            e['evidence'] = [{**ev, 'network': key, 'site': site, 'attribution': attributed} for ev in e['evidence']]
            group = grouped[(key, site)]
            token = e['kind'], e['id']
            if token not in group:
                if sum(len(g) for g in grouped.values()) >= MAX_IDENTIFIERS:
                    raise AnalysisError('Troppi identificativi complessivi: suddividi la cattura.')
                group[token] = empty_entry(*token)
            merge(group[token], e)
    for net in networks:
        all_entries, by_site = {}, {}
        for (key, site), rows in grouped.items():
            if key != net['key']:
                continue
            by_site[str(site) if site is not None else 'unknown'] = [serial(rows[k]) for k in sorted(rows)]
            for token, entry in rows.items():
                if token not in all_entries:
                    all_entries[token] = empty_entry(*token)
                merge(all_entries[token], entry)
        rows = [serial(all_entries[k]) for k in sorted(all_entries)]
        net['census'] = {'all': rows, 'by_site': by_site,
                         'summary': {'radio_ids': sum(e['kind']=='radio' for e in rows),
                                     'talkgroups': sum(e['kind']=='talkgroup' for e in rows),
                                     'all_calls': sum(e['classification'].startswith('all_call') for e in rows),
                                     'unknown_destinations': sum(e['kind']=='destination' for e in rows)},
                         'warnings': ['Osservazioni = righe/messaggi, non chiamate. Eventi distinti = EVENT_ID deduplicati per file e identificativo; non sommare fra ID/TG.',
                                      'Il censimento di radio ID non è un elenco di terminali verificati; le destinazioni non classificate non sono TG.',
                                      'ALL deduplica gli identificativi fra siti della stessa rete. Gli ID uguali in reti diverse restano separati.',
                                      'I TO marcati (c) sono compressi: non esportati come ID grezzi. I TG recuperati dai campi a 24 bit con CRC valido restano nel censimento.',
                                      'call_events e FLC PASSED sono dati del logger, non verifiche indipendenti del CRC. Le attribuzioni manuali e per correlazione restano esplicite.']}
        net['observed_voice_keys'] = security[net['key']]
    return networks
