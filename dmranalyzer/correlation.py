"""Network-scoped channel/frequency correlations and an explicitly provisional plan."""
import collections
from .errors import AnalysisError
from .recognition import color_code


def enrich(networks, evidence, options, fit_plan, frequency, mhz):
    for net in networks:
        if net['model'] not in ('TINY', 'SMALL', 'LARGE', 'HUGE'):
            continue
        key = net['key']
        sources = [e for e in evidence if e['identity'][:2] == (net['model'], net['network'])]
        mapping = collections.defaultdict(set)
        details = {}
        for e in sources:
            channel, hz = e['correlated_channel'], e['frequency_hz']
            if channel is not None and hz:
                token = e['identity'][2], channel
                mapping[token].add(hz)
                details[token] = {'source': 'traffic_grant_payload_correlation', 'count': e['correlation_count'],
                                  'evidence': e['correlation_evidence'], 'cc': e['cc']}
        manual = {(site, channel): hz for (network, site, channel), hz in options['channel_frequencies'].items() if network == key}
        manual_controls = {}
        for token, hz in manual.items():
            if token[0] not in {n['site'] for n in net['nodes']}:
                raise AnalysisError(f'Mappa {key}: Site {token[0]} non osservato o annunciato nella rete.')
            control = next((n for n in net['nodes'] if (n['site'], n['channel']) == token), None)
            if control and control.get('control_received') and control['freq_hz'] != hz:
                net['warnings'].append(f'Mappa manuale LCN {token[1]} Site {token[0]} in conflitto con il controllo ricevuto: non applicata.')
                continue
            if mapping[token] and mapping[token] != {hz}:
                net['warnings'].append(f'Mappa manuale LCN {token[1]} Site {token[0]} in conflitto con una correlazione ricevuta: non applicata.')
                continue
            if control:
                manual_controls[token] = hz
                if not control.get('control_received'):
                    control.update(freq_hz=hz, freq_mhz=mhz(hz), tag='P', channel_status='candidate', channel_origin='manual_map')
            mapping[token].add(hz)
            details[token] = {'source': 'manual_map', 'count': 0, 'cc': None}
        anchors, anchor_evidence = [], []
        for node in net['nodes']:
            if node['channel'] is not None and node.get('control_received', node['received']) and node['freq_hz']:
                anchors.append((node['channel'], node['freq_hz']))
                anchor_evidence.append({'site': node['site'], 'channel': node['channel'], 'rx_hz': node['freq_hz'], 'source': 'received_control_neighbor'})
            incoming = [e for e in net['edges'] if e['destination'] == node['site']]
            if incoming and all(e.get('integrity') == 'logger_repeated' for e in incoming) and node.get('channel_origin') != 'manual_map':
                node['channel_status'] = 'candidate'
                node['channel_origin'] = 'repeated_neighbor_logger'
            node['channel_type'] = 'Control' if node.get('control_received', node['received']) else 'Controllo previsto / traffico ricevuto'
        for token, hzset in mapping.items():
            if len(hzset) != 1:
                net['warnings'].append(f'LCN {token[1]} Site {token[0]} correlato a frequenze diverse: nessuna scelta automatica.')
                continue
            hz = next(iter(hzset))
            anchors.append((token[1], hz))
            anchor_evidence.append({'site': token[0], 'channel': token[1], 'rx_hz': hz, **details[token]})
        inferred = fit_plan(anchors)
        supplied = options.get('plan') if options.get('plan_network', key) == key else None
        if supplied and all(frequency(supplied, ch) == hz for ch,hz in anchors):
            plan = dict(supplied)
        elif supplied and anchors:
            net['warnings'].append('Piano manuale in conflitto con le ancore ricevute/correlate: non applicato.')
            plan = inferred or net['plan']
        else:
            plan = inferred or net['plan']
        if anchors and inferred is None and len(set(anchors)) >= 2:
            net['warnings'].append('Le ancore non ammettono un unico piano lineare esatto: le correlazioni restano esplicite; nessun fit approssimato.')
            # Never keep an old plan which contradicts a newly correlated anchor.
            if plan and any(frequency(plan, ch) != hz for ch,hz in anchors):
                plan = None
        net['plan'] = plan
        if plan:
            net['warnings'] = [w for w in net['warnings'] if not w.startswith(('Piano di frequenza non determinato:', 'Piano inferito da '))]
            net['warnings'].append(f"Piano lineare esatto da {len(set(anchors))} ancore: LCN ricavati per inversione e frequenze non ricevute restano candidati da verificare.")
        if plan:
            plan['anchors'] = anchor_evidence
        for node in net['nodes']:
            if node['channel'] is None and node.get('control_received') and plan:
                delta = node['freq_hz']-plan['base_hz']
                if delta % plan['step_hz'] == 0:
                    channel = plan['first_lcn'] + delta//plan['step_hz']
                    if 0 < channel < 4095:
                        node.update(channel=channel, channel_status='candidate', channel_origin='inverse_linear_plan')
            if not node.get('control_received', node['received']) and node['channel'] is not None:
                node['freq_hz'] = manual_controls.get((node['site'], node['channel']), frequency(plan, node['channel']))
                node['freq_mhz'] = mhz(node['freq_hz'])
                node['tag'] = 'P' if node['freq_hz'] else 'U'
        for node in net['nodes']:
            received_sources = [e for e in sources if e['identity'][2] == node['site']
                                and (not node.get('control_received') or e['role'] == 'control' and e['frequency_hz'] == node['freq_hz'])]
            if received_sources:
                node.update(color_code(received_sources, node['channel']))
        rows = {}
        for row in net['channels']:
            token = row['site'], row['channel']
            if token not in rows:
                rows[token] = {**row, 'timeslots': list(row.get('timeslots', []))}
            else:
                rows[token]['count'] += row['count']
                rows[token]['timeslots'] = sorted(set(rows[token]['timeslots']) | set(row.get('timeslots', [])))
        for token, hzset in mapping.items():
            if len(hzset) != 1:
                continue
            hz = next(iter(hzset))
            det = details[token]
            received = any(e['identity'][2] == token[0] and e['frequency_hz'] == hz for e in sources)
            rows[token] = {**rows.get(token, {}), 'site': token[0], 'channel': token[1], 'freq_mhz': mhz(hz),
                           'tag': 'R' if received else 'P', 'count': rows.get(token, {}).get('count', det['count']),
                           'role': 'traffic', 'channel_status': 'candidate', 'status': det['source'],
                           'cc': det['cc'], 'evidence': det.get('evidence'), 'timeslots': rows.get(token, {}).get('timeslots', [])}
        for token, row in rows.items():
            if token in mapping and len(mapping[token]) == 1:
                continue
            hz = frequency(plan, row['channel'])
            row.update(freq_mhz=mhz(hz), tag='P' if hz else 'U', channel_status='candidate')
            matching = next((e for e in sources if e['identity'][2] == token[0] and e['role'] == 'traffic' and e['frequency_hz'] == hz), None)
            if matching and row.get('count', 0) >= 3:
                row.update(tag='R', status='received_frequency_plan_lcn', cc=matching['cc'],
                           evidence={'grant': row.get('evidence') or {}, 'identity': matching['identity_evidence'],
                                     'integrity': 'received_frequency_candidate_plan_lcn'})
        for token, row in rows.items():
            received_sources = [e for e in sources if e['identity'][2] == token[0] and e['role'] == 'traffic'
                                and e['frequency_hz'] is not None and mhz(e['frequency_hz']) == row['freq_mhz']]
            if received_sources:
                row.update(color_code(received_sources, row['channel']))
                if row['cc_status'] == 'conflict':
                    net['warnings'].append(f'Color Code discordanti sulla portante Site {token[0]} LCN {token[1]}: nessuna scelta automatica.')
        weak = [r for r in rows.values() if r.get('count', 0) < 3 and r.get('status', '').startswith(('logger_grant', 'ras_correlated'))]
        net['unconfirmed_channels'] = [{**r, 'freq_mhz': 'non determinata', 'tag': 'U'} for r in weak]
        if weak:
            net['warnings'].append(f'{len(weak)} LCN da singoli annunci logger conservati solo in diagnostica; non interpolati nei canali esposti.')
        rows = {k:r for k,r in rows.items() if r not in weak}
        # A grant can use the control carrier's other slot. Do not duplicate it as
        # a separate traffic row when its LCN is already the site's control.
        controls = {(n['site'], n['channel']) for n in net['nodes'] if n['channel'] is not None}
        net['channels'] = net['traffic'] = [r for token,r in sorted(rows.items()) if token not in controls]
        for edge in net['edges']:
            node = next(n for n in net['nodes'] if n['site'] == edge['destination'])
            edge.update(channel=node['channel'], freq_mhz=node['freq_mhz'], tag=node['tag'])
        net['interpolation'] = {'anchors': anchor_evidence, 'method': 'exact_linear_only', 'requires_review': True}
        if any(s.get('ras_evidence') for s in sources):
            net['warnings'].append('RAS: identità da SLC CRC8; annunci e indirizzi RAS correlati restano distinti dal CRC16 standard. Frequenze e LCN candidati richiedono revisione.')
