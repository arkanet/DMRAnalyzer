"""Additional evidence: standard Tier III SLC, RAS assertions and local DMR carriers.

RAS assertions never pass as standard CRC16. Correlations use a received traffic
identity and matching source/destination in a grant and a nearby voice FLC.
"""
import collections
import datetime
import re

from .mototrbo import crc8_remainder
from .errors import AnalysisError

MODELS = ('TINY', 'SMALL', 'LARGE', 'HUGE')
BITS = (3, 5, 8, 10)
RAW = re.compile(r'(?:MSG:| )([0-9A-F]{24})$')
IDENT = re.compile(r'SLC TIER III (CONTROL|TRAFFIC) CHANNEL.*?MSG:([0-9A-F]{9})$')
NEIGHBOR = re.compile(r'(TINY|SMALL|LARGE|HUGE) NEIGHBOR NETWORK:(\d+) SITE:(\d+)\s+LCN:(\d+) CHANID:(\d+).*?THIS NETWORK:(\d+) SITE:(\d+)')
GROUP_FLC = ('GROUP VOICE CHANNEL USER', 'CAP+ ENCRYPTED VOICE CHANNEL USER')


def identity(code):
    model = (code >> 12) & 3
    return MODELS[model], (code & 4095) >> BITS[model], code & ((1 << BITS[model]) - 1)


def dominant(counter, minimum=3):
    if not counter:
        return None
    value, count = counter.most_common(1)[0]
    return value if count >= minimum and count / sum(counter.values()) >= .9 else None


def seconds(line):
    try:
        return datetime.datetime(int(line[:4]), int(line[4:6]), int(line[6:8]),
                                 int(line[9:11]), int(line[11:13]), int(line[13:15])).timestamp()
    except (ValueError, OverflowError):
        return None


class FileEvidence:
    def __init__(self, name, hz):
        self.name, self.hz = name, hz
        self.slc = collections.Counter()
        self.roles = collections.defaultdict(collections.Counter)
        self.slc_examples = {}
        self.cc = collections.Counter()
        self.aloha = collections.Counter()
        self.aloha_examples = {}
        self.neighbors = {}
        self.grants = {}
        self.pending = collections.defaultdict(collections.deque)
        self.correlations = collections.Counter()
        self.correlation_examples = {}
        self.dmr = 0
        self.trunk_markers = 0

    def feed(self, line, no, status, crc_valid):
        if status != 'PASSED' or re.search(r'CRC[- ]ERROR', line, re.I):
            return
        evidence = {'file': self.name, 'line': no, 'timestamp': line[:15], 'decoder_status': status}
        slc = IDENT.search(line)
        if slc:
            raw = int(slc[2], 16)
            if raw >> 32 == (2 if slc[1] == 'CONTROL' else 3) and not crc8_remainder(raw):
                ident = identity((raw >> 18) & 0x3FFF)
                self.slc[ident] += 1
                self.roles[ident][slc[1].lower()] += 1
                self.slc_examples.setdefault(ident, {**evidence, 'raw': slc[2], 'integrity': 'CRC8'})
        is_flc = 'FLC ' in line and (any(t in line for t in GROUP_FLC) or 'UNIT-TO-UNIT VOICE CHANNEL USER' in line)
        cc = re.search(r'\bCC:(\d+)\b', line)
        if cc and int(cc[1]) <= 15:
            self.cc[int(cc[1])] += 1
            self.dmr += 1
        if 'TIER III' in line or 'CAP-MAX' in line or 'CAPACITY-MAX' in line or 'CAP+ REST' in line or 'SLC CAP+' in line or 'SLC CON+' in line:
            self.trunk_markers += 1
        raw = RAW.search(line)
        frame = bytes.fromhex(raw[1]) if raw else None
        single = not any(t in line for t in ('FLC ', 'HEADER', 'MULTI-BLOCK'))
        if frame and single and not frame[0] & 64 and frame[0] & 63 == 25 and frame[1] in (0, 8, 16, 104) and 'ALOHA' in line and 'RAS:' in line:
            code = int.from_bytes(frame[5:7], 'big')
            token = identity(code >> 2), frame[1], code & 3, (frame[4] >> 4) & 1
            self.aloha[token] += 1
            self.aloha_examples.setdefault(token, {**evidence, 'raw': raw[1], 'integrity': 'ras_logger_not_standard_crc'})
        nb = NEIGHBOR.search(line)
        if nb:
            src = nb[1], int(nb[6]), int(nb[7])
            dst = nb[1], int(nb[2]), int(nb[3])
            channel, chanid = int(nb[4]), int(nb[5])
            if 0 < channel < 4095 and chanid - 2*channel in (1, 2):
                key = src, dst, channel
                if len(self.neighbors) >= 10000 and key not in self.neighbors:
                    raise AnalysisError('Troppi annunci di sito: suddividi la cattura.')
                row = self.neighbors.setdefault(key, {'src': src, 'dst': dst, 'native': channel,
                    'hytera_index': channel, 'p2': '', 'fid': None, 'count': 0,
                    'integrity': 'logger_repeated', 'example': {**evidence, 'integrity': 'logger_repeated'}})
                row['count'] += 1
        grant = re.search(r'\b(TALKGROUP|PRIVATE) (VOICE|DATA) CHANNEL GRANT FM:(\d+) TO:(\d+)(?!\d|\(c\))\s+LCN:(\d+) CHANID:(\d+)', line)
        if grant and not ('PROTECTED' in line or frame and frame[0] & 64):
            source, target, channel, chanid = map(int, (grant[3], grant[4], grant[5], grant[6]))
            if not (0 < channel < 4095 and chanid - channel*2 in (1, 2) and 0 < source <= 0xFFFFFF and 0 < target <= 0xFFFFFF):
                return
            kind = 'talkgroup' if grant[1] == 'TALKGROUP' else 'radio'
            if frame and not crc_valid(frame) and 'RAS:' in line and single and frame[1] == 0 and 48 <= frame[0] & 63 <= 56:
                # Numeric fields come from the complete word, not a rendered alias.
                value = int.from_bytes(frame, 'big')
                source, target = (value >> 16) & 0xFFFFFF, (value >> 40) & 0xFFFFFF
                channel, slot = (value >> 68) & 0xFFF, ((value >> 67) & 1) + 1
                kind = 'talkgroup' if frame[0] & 63 in (49, 50, 52, 56) else 'radio'
                key = source, target, kind, channel, slot
                if len(self.grants) >= 100000 and key not in self.grants:
                    raise AnalysisError('Troppi grant RAS: suddividi la cattura.')
                row = self.grants.setdefault(key, {'count': 0, 'evidence': {**evidence, 'raw': raw[1], 'integrity': 'ras_correlated_not_standard_crc'}})
                row['count'] += 1
            if grant[2] in ('VOICE', 'DATA'):
                token = source, target, kind, grant[2]
                if len(self.pending) > 10000:
                    self.pending.clear()
                queue = self.pending[token]
                queue.append((seconds(line), channel, evidence))
                while len(queue) > 16:
                    queue.popleft()
        is_data = 'DATA HEADER' in line or 'CSBK PREAMBLE' in line
        if is_flc or is_data:
            src, dst = re.search(r'\bFM:(\d+)\b', line), re.search(r'\bTO:(\d+)(?!\d|\(c\))\b', line)
            if src and dst:
                kind = 'talkgroup' if any(t in line for t in GROUP_FLC) or is_data and 'GROUP' in line else 'radio'
                now = seconds(line)
                for when, channel, grant_ev in self.pending.get((int(src[1]), int(dst[1]), kind, 'DATA' if is_data else 'VOICE'), ()):
                    if when is not None and now is not None and 0 <= now-when <= 10:
                        self.correlations[channel] += 1
                        self.correlation_examples.setdefault(channel, {'grant': grant_ev, 'payload': {**evidence, 'integrity': 'decoder_passed', 'kind': 'data' if is_data else 'voice'},
                            'integrity': 'traffic_grant_payload_correlation'})
                        break

    def finish(self):
        ident = dominant(self.slc)
        if ident is None:
            return None
        role = dominant(self.roles[ident])
        # Mixed control/traffic capture remains ambiguous, never a new control anchor.
        role = role or 'mixed'
        fid_counts = collections.Counter()
        access = collections.Counter()
        accepted = []
        for token, count in self.aloha.items():
            if token[0] == ident and count >= 3 and count/sum(c for t,c in self.aloha.items() if t[0] == ident and t[1] == token[1]) >= .9:
                fid_counts[token[1]] += count
                access[token[2], token[3]] += count
                accepted.append(self.aloha_examples[token])
        cc = dominant(self.cc)
        channel = dominant(self.correlations) if role == 'traffic' else None
        return {'identity': ident, 'role': role, 'cc': cc, 'frequency_hz': self.hz,
                'slc_crc_valid': self.slc[ident], 'identity_evidence': self.slc_examples[ident],
                'ras_evidence': accepted, 'ras_fids': fid_counts,
                'ras_access': [{'par': p, 'registration_required': bool(r), 'count': c, 'integrity': 'ras_correlated_not_standard_crc'} for (p,r),c in access.items()],
                'correlated_channel': channel, 'correlation_count': self.correlations.get(channel, 0),
                'correlation_evidence': self.correlation_examples.get(channel)}


def tier2_network(hz, cc, count):
    key = f'TIER_II:FREQ-{hz}-CC-{cc}'
    node = {'site': 0, 'local_site': True, 'channel': None, 'channel_status': 'not_applicable',
            'freq_hz': hz, 'freq_mhz': f'{hz/1e6:.5f}', 'tag': 'R', 'received_frequencies': [hz],
            'cc': cc, 'aloha_crc_valid': 0, 'brand': 'DMR convenzionale / Tier II candidato',
            'received': True, 'announced_by': [], 'outgoing': [], 'channel_type': 'Portante locale; nessun NET trasmesso',
            'evidence_count': count}
    return {'key': key, 'model': 'TIER_II', 'network': None, 'name': f'DMR {hz/1e6:.5f} CC{cc}',
            'brand': node['brand'], 'protocol': 'TIER_II', 'profile': 'local-carrier',
            'classification_confidence': 'conventional_candidate_no_trunk_identity',
            'nodes': [node], 'edges': [], 'channels': [], 'traffic': [], 'plan': None,
            'warnings': ['Portante DMR locale: nessuna identità trunk verificata nella cattura. L’assenza di annunci non prova il modo convenzionale.',
                         'Frequenza e Color Code delimitano questo gruppo; lo stesso TG su altre portanti non prova una rete comune.']}
