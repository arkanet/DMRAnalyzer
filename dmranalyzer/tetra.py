"""TETRA V+D topology from rendered SDRTrunk broadcast logs.

ETSI EN 300 392-2 18.5.3/18.5.17; TS 100 392-15 section 4.
No protected payload or authentication data is decoded. PASSED is a logger
assertion: without the original TETRA blocks this module cannot recompute CRC.
"""
from __future__ import annotations

import collections
from decimal import Decimal, InvalidOperation
import re
from .errors import AnalysisError
from . import census

INTEGRITY = 'logger_passed_crc_not_recomputed'
SYNC = re.compile(r'\bSYNC\s+CC:(\d+).*?\bMCC:(\d+)\s+MNC:(\d+)', re.I)
SYS = re.compile(r'\bSYSINFO\s+MAIN CARRIER:(\d+)\s+FREQUENCY:([\d.]+)\s*MHz\s+LA:(\d+)', re.I)
MARKER = re.compile(r'\bTS[1-4]\s+FN\d+\s+(?:SYNC\b|SYSINFO\b|ACCESS-ASSIGN\b|MAC-|D-|U-)', re.I)
FIELD = re.compile(r'\b(MCC|MNC|LA|CARRIER|CELL|CC):([0-9]+)\b')
OFFSETS = (0, 6250, -6250, 12500)
MAX_RECORDS = 100_000


def frequency(value):
    try:
        n = Decimal(str(value)) * 1_000_000
        return int(n) if n.is_finite() and n == n.to_integral_value() and 1_000_000 <= n <= 2_000_000_000 else None
    except (InvalidOperation, ValueError, OverflowError):
        return None


def mhz(hz):
    return f'{hz/1_000_000:.5f}' if hz is not None else 'non determinata'


def parameters(carrier, hz):
    if hz is None:
        return None
    candidates = [(band, offset) for band in range(16) for offset in OFFSETS
                  if band * 100_000_000 + carrier * 25000 + offset == hz]
    return {'band': candidates[0][0], 'base_hz': candidates[0][0]*100_000_000,
            'offset_hz': candidates[0][1], 'step_hz': 25000,
            'origin': 'derived_from_logged_sysinfo_frequency'} if len(candidates) == 1 else None


def evidence(name, line, text, kind):
    return {'file': name, 'line': line, 'timestamp': text[:15], 'decoder_status': 'PASSED',
            'integrity': INTEGRITY, 'type': kind, 'text': text[:2048]}


def clock(stamp):
    return int(stamp[:8])*86400 + int(stamp[9:11])*3600 + int(stamp[11:13])*60 + int(stamp[13:15])


def cell_key(mcc, mnc, cc, la, carrier, hz):
    return (mcc, mnc, la, carrier, hz, cc)


class FileCollector:
    def __init__(self, name, hz):
        self.name, self.hz = name, hz
        self.has_tetra = False
        self.sync = collections.Counter()
        self.sync_evidence = {}
        self.systems, self.neighbors, self.identifiers = {}, {}, {}
        self.types, self.ignored, self.events = collections.Counter(), collections.Counter(), collections.Counter()
        self.event_ids = set()
        self.event_samples = []
        self.current_sync = self.current_system = None
        self.last_sync = self.last_system = None
        self.last_sync_line = self.last_system_line = 0
        self.event_rows = self.encrypted_events = 0

    def _fresh(self, now, line):
        return (self.current_sync is not None and self.current_system is not None
                and 0 <= now-self.last_sync <= 30 and 0 <= now-self.last_system <= 30
                and line-self.last_sync_line <= 4096 and line-self.last_system_line <= 4096)

    def feed(self, text, line, status):
        if 'SYNC LOSS' in text:
            self.current_sync = self.current_system = None
            return self.has_tetra
        if not MARKER.search(text):
            return False
        self.has_tetra = True
        if len(self.systems)+len(self.neighbors)+len(self.identifiers) > MAX_RECORDS:
            raise AnalysisError('Troppi record TETRA distinti: suddividi la cattura.')
        if status != 'PASSED' or re.search(r'CRC[- ]ERROR|CRC[- ]FAIL', text, re.I):
            self.ignored['failed_decoder_messages'] += 1
            return True
        body = re.split(r'\bTS[1-4]\s+FN\d+\s+', text, maxsplit=1)[-1]
        kind = body.split(' ', 1)[0]
        self.types[kind] += 1
        now = clock(text[:15])
        match = SYNC.search(text)
        if match:
            cc, mcc, mnc = map(int, match.groups())
            if not (0 <= cc <= 63 and 0 <= mcc <= 1023 and 0 <= mnc <= 16383):
                self.ignored['invalid_sync'] += 1
                return True
            ident = (mcc, mnc, cc)
            if ident != self.current_sync:
                self.current_system = None
            self.current_sync, self.last_sync, self.last_sync_line = ident, now, line
            self.sync[ident] += 1
            self.sync_evidence.setdefault(ident, evidence(self.name, line, text, 'SYNC'))
            return True
        match = SYS.search(text)
        if match:
            carrier, raw_hz, la = match.groups()
            carrier, la, hz = int(carrier), int(la), frequency(raw_hz)
            if carrier > 4095 or la > 16383 or hz is None:
                self.ignored['invalid_sysinfo'] += 1
                return True
            if self.current_sync is None or not 0 <= now-self.last_sync <= 30 or line-self.last_sync_line > 4096:
                self.ignored['sysinfo_without_recent_sync'] += 1
                return True
            mcc, mnc, cc = self.current_sync
            key = cell_key(mcc, mnc, cc, la, carrier, hz)
            services = re.search(r'SERVICES:\[([^]]*)\]', text)
            entry = self.systems.setdefault(key, {'key': key, 'count': 0, 'services': collections.Counter(),
                      'parameters': parameters(carrier, hz), 'evidence': evidence(self.name, line, text, 'SYSINFO')})
            entry['count'] += 1
            for service in services[1].split(',') if services else []:
                entry['services'][service.strip()] += 1
            self.current_system, self.last_system, self.last_system_line = key, now, line
            return True
        if 'D-NWRK-BROADCAST' in text:
            if 'ENCRYPTED' in text:
                self.ignored['encrypted_broadcast'] += 1
                return True
            if not self._fresh(now, line):
                self.ignored['neighbor_without_recent_source'] += 1
                return True
            source = self.current_system
            blocks = re.findall(r'\[CELL:[^]]*\]', text)
            for block in blocks:
                fields = {k:int(v) for k,v in FIELD.findall(block)}
                if not 1 <= fields.get('CELL', 0) <= 31 or not 0 <= fields.get('CARRIER', -1) <= 4095:
                    self.ignored['invalid_neighbor'] += 1
                    continue
                mcc, mnc, la, _, _, _ = source
                mcc, mnc, la = fields.get('MCC', mcc), fields.get('MNC', mnc), fields.get('LA', la)
                if not (0 <= mcc <= 1023 and 0 <= mnc <= 16383 and 0 <= la <= 16383):
                    self.ignored['invalid_neighbor'] += 1
                    continue
                carrier = fields['CARRIER']
                explicit = re.search(r'\bFREQUENCY:([\d.]+)\s*MHz', block)
                params = self.systems[source]['parameters']
                hz = frequency(explicit[1]) if explicit else (params['base_hz']+carrier*25000+params['offset_hz'] if params else None)
                origin = 'logged_neighbor_frequency' if explicit else 'source_band_offset_assumed_from_rendered_log' if params else 'unknown_parameters'
                key = source, mcc, mnc, la, carrier, hz, fields['CELL']
                item = self.neighbors.setdefault(key, {'source': source, 'mcc': mcc, 'mnc': mnc, 'la': la,
                    'carrier': carrier, 'frequency_hz': hz, 'local_cell_id': fields['CELL'], 'count': 0,
                    'frequency_origin': origin, 'la_origin': 'announced' if 'LA' in fields else 'assumed_source',
                    'load': (re.search(r'\bLOAD:([A-Z_]+)', block) or ['', 'UNKNOWN'])[1],
                    'evidence': evidence(self.name, line, text, 'D-NWRK-BROADCAST')})
                item['count'] += 1
            return True
        # An encrypted MAC address may itself be cipher text. Never census it as
        # a subscriber or convert an all-ones broadcast address to a DMR All Call.
        if 'MAC-RESOURCE' in text:
            if 'ENCRYPTED' in text:
                self.ignored['encrypted_mac_addresses_not_censused'] += 1
            elif self._fresh(now, line):
                for label, raw in re.findall(r'\b(ISSI|GSSI|SSI):(\d+)\b', text):
                    self.add_identifier(self.current_system, 'radio' if label == 'ISSI' else 'talkgroup' if label == 'GSSI' else 'destination',
                                        int(raw), evidence(self.name, line, text.split(' CONTENT:')[0], 'MAC-RESOURCE'), 'decoded_metadata')
        if len(self.systems)+len(self.neighbors)+len(self.identifiers) > MAX_RECORDS:
            raise AnalysisError('Troppi record TETRA distinti: suddividi la cattura.')
        return True

    def add_identifier(self, source, kind, ident, ev, origin, event_id=None):
        if not 0 < ident < 0xFFFFFF:
            return
        key = source, kind, ident
        item = self.identifiers.setdefault(key, {'source':source,'kind':kind,'id':ident,'count':0,'events':set(),
                    'first':ev['timestamp'],'last':ev['timestamp'],'evidence':ev,'origin':origin})
        item['count'] += 1
        item['first'], item['last'] = min(item['first'],ev['timestamp']), max(item['last'],ev['timestamp'])
        if event_id:
            item['events'].add(event_id)
        if len(self.identifiers) > MAX_RECORDS:
            raise AnalysisError('Troppi identificativi TETRA: suddividi la cattura.')

    def event(self, row, line):
        if str(row.get('PROTOCOL', '')).upper() != 'TETRA':
            return False
        self.has_tetra = True
        self.event_rows += 1
        label = row.get('EVENT', '')
        self.events[label] += 1
        if row.get('EVENT_ID'):
            self.event_ids.add(row['EVENT_ID'])
        ev = {'file':self.name,'line':line,'timestamp':row.get('TIMESTAMP',''),'integrity':'logger_event_unverified','type':label}
        if 'ENCRYPTED' in label.upper() or 'ENCRYPTED ADDRESS' in row.get('DETAILS','').upper():
            self.encrypted_events += 1
            return True
        addresses=set()
        for token, raw in re.findall(r'\b(ISSI|GSSI|SSI):(\d+)\b', row.get('DETAILS','')):
            addresses.add(('radio' if token=='ISSI' else 'talkgroup' if token=='GSSI' else 'destination',int(raw)))
        for field, kind in [('FROM','radio'),('TO',census.destination_kind(label.replace('Unit To Unit', 'UNIT-TO-UNIT')))]:
            ident = census.number(row.get(field))
            if ident:addresses.add((kind,ident))
        for kind,ident in addresses:
            self.add_identifier(None,kind,ident,ev,'event',row.get('EVENT_ID'))
        return True


def build_networks(files):
    accepted, observed, source_lookup = {}, {}, {}
    diagnostics = []
    for file in files:
        valid_sync = {key for key, n in file.sync.items() if n >= 3}
        for key, item in file.systems.items():
            sync_key = key[0], key[1], key[5]
            if item['count'] < 3 or sync_key not in valid_sync:
                file.ignored['insufficient_cell_repetition'] += item['count']
                continue
            source_lookup[file.name, key] = key
            entry = observed.setdefault(key, {'key':key,'count':0,'services':collections.Counter(),'parameters':item['parameters'],
                     'frequencies':set(),'files':set(),'evidence':[],'sync_count':0})
            entry['count'] += item['count'];entry['services'].update(item['services'])
            if file.hz:entry['frequencies'].add(file.hz)
            entry['files'].add(file.name);entry['sync_count'] += file.sync[sync_key]
            if len(entry['evidence']) < 4:entry['evidence'].append(item['evidence'])
        for ident in valid_sync:
            if any(k[:2]==ident[:2] and k[5]==ident[2] for k in file.systems if (file.name,k) in source_lookup):
                continue
            if file.hz is None:continue
            # A received SYNC identifies the network/CC but not a Location Area.
            key=cell_key(ident[0],ident[1],ident[2],None,None,file.hz)
            source_lookup[file.name, None] = key
            entry=observed.setdefault(key,{'key':key,'count':0,'services':collections.Counter(),'parameters':None,'frequencies':set(),
                 'files':set(),'evidence':[],'sync_count':0})
            entry['frequencies'].add(file.hz);entry['files'].add(file.name);entry['sync_count']+=file.sync[ident]
            entry['evidence'].append(file.sync_evidence[ident])
        file.ignored['unconfirmed_sync'] += sum(n for k,n in file.sync.items() if k not in valid_sync)
    cells = dict(observed)
    edge_items = []
    for file in files:
        for entry in file.neighbors.values():
            source=source_lookup.get((file.name,entry['source']))
            if source is None:
                file.ignored['unconfirmed_neighbor_source']+=entry['count'];continue
            logical=(entry['mcc'],entry['mnc'],entry['la'],entry['carrier'],entry['frequency_hz'])
            matches=[k for k in observed if k[:5]==logical]
            target=matches[0] if len(matches)==1 else (*logical,None)
            cells.setdefault(target,{'key':target,'count':0,'services':collections.Counter(),'parameters':None,'frequencies':set(),'files':set(),'evidence':[],'sync_count':0})
            edge_items.append({**entry,'source_key':source,'target_key':target})
    keys=sorted({k[:2] for k in observed})
    networks=[]
    for mcc,mnc in keys:
        relevant=[e for e in edge_items if e['source_key'][:2]==(mcc,mnc)]
        node_keys={k for k in observed if k[:2]==(mcc,mnc)}|{e['target_key'] for e in relevant}
        sorted_keys=sorted(node_keys,key=lambda k:tuple(-1 if v is None else v for v in k))
        indices={key:i+1 for i,key in enumerate(sorted_keys)}
        nodes=[]
        for key in sorted_keys:
            item=cells[key];a,b,la,carrier,hz,cc=key
            received=hz in item['frequencies']
            node={'site':indices[key],'site_key':f'TETRA:{a}-{b}/LA{la}/C{carrier}/F{hz}/CC{cc}',
                  'site_label':f'{a}-{b} · LA {la} · C {carrier}' if la is not None else f'LA ? · SYNC CC {cc} · {mhz(hz)} MHz',
                  'mcc':a,'mnc':b,'la':la,'carrier':carrier,'channel':carrier,'cc':cc,
                  'freq_hz':hz,'freq_mhz':mhz(hz),'tag':'R' if received else 'P' if hz else 'U',
                  'received':received,'identity_observed':key in observed,'received_frequencies':sorted(item['frequencies']),
                  'channel_status':'announced' if carrier is not None else 'unknown','brand':'TETRA V+D',
                  'channel_type':'Main carrier / MCCH' if carrier is not None else 'SYNC ricevuta; LA non acquisita',
                  'aloha_crc_valid':0,'announced_by':[],'outgoing':[], 'services':sorted(item['services']),
                  'parameters':item['parameters'],'sysinfo_count':item['count'],'sync_count':item['sync_count'],
                  'integrity':INTEGRITY,'evidence':item['evidence'], 'source_files':sorted(item['files'])}
            nodes.append(node)
        edges={}
        for entry in relevant:
            source,target=indices[entry['source_key']],indices[entry['target_key']]
            edge=edges.setdefault((source,target),{'source':source,'destination':target,'channel':entry['carrier'],
                'carrier':entry['carrier'],'la':entry['la'],'mcc':entry['mcc'],'mnc':entry['mnc'],
                'freq_mhz':mhz(entry['frequency_hz']),'frequency_hz':entry['frequency_hz'],'tag':nodes[target-1]['tag'],
                'count':0,'crc16_count':0,'integrity':INTEGRITY,'native_channels':[entry['carrier']], 'p2':[],
                'local_cell_ids':[],'frequency_origin':entry['frequency_origin'],'evidence':[]})
            edge['count']+=entry['count'];edge['local_cell_ids']=sorted(set(edge['local_cell_ids'])|{entry['local_cell_id']})
            if len(edge['evidence'])<4:edge['evidence'].append(entry['evidence'])
        for edge in edges.values():
            nodes[edge['source']-1]['outgoing'].append(edge['destination'])
            nodes[edge['destination']-1]['announced_by'].append(edge['source'])
        warnings=['TETRA: MCC/MNC identificano la rete; LA è un’area, non un identificatore globale della stazione. Le celle sono distinte per rete, LA, portante/frequenza e CC quando acquisito.',
                  'CELL negli annunci Neighbor è un indice locale alla sorgente. Gli indici interni della tabella non sono Site ID trasmessi.',
                  'PASSED proviene dal logger: i log testuali non contengono i blocchi TETRA necessari a ricalcolare il CRC. La ripetizione corrobora il contesto, non sostituisce una verifica CRC.',
                  'Frequenze Neighbor [P]: calcolate a 25 kHz con banda/offset della sorgente quando le estensioni non sono riportate nel testo. [R] richiede la ricezione della cella con identità compatibile. Le frequenze TX restano non determinate senza duplex annunciato.']
        if any(n['la'] is None for n in nodes):warnings.append('Una o più catture hanno SYNC ripetute ma nessuna LA acquisita: nessuna associazione a un Neighbor viene inventata dal solo CC o dalla frequenza.')
        net={'key':f'TETRA:{mcc}-{mnc}','model':'TETRA','network':f'{mcc}-{mnc}','mcc':mcc,'mnc':mnc,
             'brand':'TETRA V+D','protocol':'TETRA','profile':'sdrtrunk-rendered-tetra','nodes':nodes,'edges':list(edges.values()),
             'traffic':[],'channels':[],'plan':None,'warnings':warnings,'tetra':{'message_types':{},'event_types':{},'event_rows':0,'unique_events_per_file':0,'encrypted_event_rows':0}}
        # Distinct cells may reuse a frequency. Correlate event files only when a
        # frequency identifies exactly one received cell across the whole input.
        received_by_hz=collections.defaultdict(set)
        for k,it in observed.items():
            for h in it['frequencies']:received_by_hz[h].add(k)
        entries={};per_site=collections.defaultdict(dict);types=collections.Counter();events=collections.Counter()
        for file in files:
            owners={k for k in observed if k[:2]==(mcc,mnc) and file.name in cells[k]['files']}
            if owners:
                types.update(file.types)
            event_owners=received_by_hz.get(file.hz,set())
            owner=next(iter(event_owners)) if len(event_owners)==1 else None
            if owner and owner[:2]==(mcc,mnc):
                events.update(file.events);net['tetra']['event_rows']+=file.event_rows
                net['tetra']['unique_events_per_file']+=len(file.event_ids);net['tetra']['encrypted_event_rows']+=file.encrypted_events
            for item in file.identifiers.values():
                source=source_lookup.get((file.name,item['source'])) if item['source'] is not None else owner
                if source not in indices or source[:2]!=(mcc,mnc):continue
                site=indices[source];kind,ident=item['kind'],item['id'];key=kind,ident
                for bucket in (entries,per_site[site]):
                    r=bucket.setdefault(key,census.empty_entry(kind,ident));r['observations']+=item['count'];r['event_records']+=len(item['events'])
                    r['sites'].add(site);r['sources'][item['origin']]+=item['count'];r['roles'].add('observed_address');r['attribution'].add('tetra_source_context')
                    if file.hz:r['frequencies_hz'].add(file.hz)
                    if source[3] is not None:r['lcns'].add(source[3])
                    first,last=census.timestamp(item['first']),census.timestamp(item['last'])
                    if first:r['first_seen']=min(r['first_seen'] or first,first)
                    if last:r['last_seen']=max(r['last_seen'] or last,last)
                    if len(r['evidence'])<4:r['evidence'].append({**item['evidence'],'site':site})
        def records_for(bucket):
            records=[]
            for item in bucket.values():
                r=census.serial(item);r.update(classification={'radio':'tetra_issi','talkgroup':'tetra_gssi','destination':'tetra_ssi_untyped'}[r['kind']],
                    label='',classification_source='logger_address_label',evidence_level='logger_metadata_not_crc_verified',export_default=False)
                records.append(r)
            return sorted(records,key=lambda r:(r['id'],r['kind']))
        records=records_for(entries)
        net['census']={'all':records,'by_site':{str(n['site']):records_for(per_site[n['site']]) for n in nodes},
            'warnings':['SSI senza tipo resta destinazione incerta; GSSI/ISSI sono classificati solo se esplicitamente stampati. Indirizzi MAC cifrati esclusi. 0xFFFFFF broadcast non è convertito in All Call DMR.'],
            'summary':{'radio_ids':sum(r['kind']=='radio' for r in records),'talkgroups':sum(r['kind']=='talkgroup' for r in records),'unknown_destinations':sum(r['kind']=='destination' for r in records),'all_calls':0}}
        net['tetra']['message_types']=dict(types);net['tetra']['event_types']=dict(events)
        networks.append(net)
    for file in files:
        if file.has_tetra:diagnostics.append({'file':file.name,'type_counts':dict(file.types),'ignored':dict(file.ignored),
              'sync_count':sum(file.sync.values()),'sysinfo_contexts':len(file.systems),'neighbor_messages':file.types['D-NWRK-BROADCAST'],
              'event_rows':file.event_rows,'encrypted_event_rows':file.encrypted_events,
              'event_attribution':'unique_received_cell_at_capture_frequency' if len([k for k,it in observed.items() if file.hz in it['frequencies']])==1 else 'unassigned_or_ambiguous'})
    return networks,diagnostics
