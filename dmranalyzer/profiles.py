"""Vendor-neutral network profiles; credentials and own radio ID are never inferred."""

from . import __version__


def make_profiles(data):
    profiles = []
    for net in data['networks']:
        tier3 = net['model'] in ('TINY','SMALL','LARGE','HUGE') and not net.get('inventory_only')
        protocol = net.get('protocol')
        trunk = tier3 or protocol in ('CAPACITY_PLUS', 'CONNECT_PLUS', 'TETRA')
        rows = net.get('census', {}).get('all', [])
        profiles.append({
            'key': net['key'], 'model': net['model'], 'network_id': net['network'] if isinstance(net['network'], int) and protocol != 'CAPACITY_PLUS' else None,
            'capture_group': net['network'] if protocol == 'CAPACITY_PLUS' else None,
            'detected_name': net.get('name') or (f"{net['model']} NET {net['network']}" if tier3 else net['key'].replace(':', ' ')),
            'brand': net['brand'], 'protocol': protocol,
            **({'mcc':net['mcc'], 'mnc':net['mnc'], 'tetra':net['tetra']} if protocol == 'TETRA' else {}),
            'network_kind': 'inventory' if net.get('inventory_only') else 'trunk' if trunk else 'conventional',
            'native_radiofoundry_trunk': tier3,
            'experimental_targets': ([{'id':'dm32-capplus-experimental','protocol':'CAPACITY_PLUS','single_site':True,'carrier_lcn_max':8,'group_id_max':255,'receive_only':True}] if protocol=='CAPACITY_PLUS' else []),
            'native_channel_numbering': 'LSN' if protocol in ('CAPACITY_PLUS','CONNECT_PLUS') else None,
            'channel_numbering': 'carrier_number' if protocol == 'TETRA' else 'LPCN' if tier3 else 'LCN' if trunk else None, 'verified_topology': tier3,
            'sites': [{**n, 'neighbors': [e for e in net['edges'] if e['source']==n['site']],
                       'talkgroups': [r['id'] for r in rows if r['kind']=='talkgroup' and n['site'] in r['sites']],
                       'radio_ids': [r['id'] for r in rows if r['kind']=='radio' and n['site'] in r['sites']]}
                      for n in net['nodes']],
            'traffic_channels': net.get('channels',net['traffic']), 'frequency_plan': net['plan'],
            'interpolation': net.get('interpolation'), 'classification_confidence': net.get('classification_confidence'),
            'talkgroups': [r for r in rows if r['kind']=='talkgroup'],
            'contacts': [r for r in rows if r['kind']=='radio'],
            'unclassified_destinations': [r for r in rows if r['kind']=='destination'],
            'registration': {'required_observations': [{'site':n['site'], 'observations':n.get('access',[])} for n in net['nodes']],
                             'own_radio_id': None, 'authentication_key_K': None, 'psn': None,
                             'credential_status': 'operator_required_not_derivable_from_voice_key_id'},
            'voice_encryption_key_ids': net.get('observed_voice_keys',[]),
            'roip': {'status':'not_configured', 'protocol':None, 'endpoint':None, 'port':None,
                     'note':'Un indirizzo gateway DMR o un datagramma IP non identifica un servizio RoIP configurabile.'},
            'warnings': net['warnings'],
        })
    return {'schema':'dmranalyzer.network-profile.v1', 'producer':__version__, 'input_sha256':data['input_sha256'],
            'identity_scope':'TETRA: MCC + MNC, celle per LA/portante/CC. DMR: MODEL + NET quando acquisiti; Capacity Plus senza NET usa il gruppo di cattura. Il riuso di identita richiede verifica operatore.',
            'identifier_diagnostics': data.get('identifier_diagnostics', []),
            'contact_export_policy': {'talkgroup':'GroupCall; solo 0xFFFFFF come AllCall',
                                      'radio':'PrivateCall opzionale, mai ID proprio o membro TGL',
                                      'destination':'non esportata, tipo non determinato',
                                      'compressed':'non usare la rappresentazione (c) come ID grezzo'},
            'default_mode':'listen_only', 'networks':profiles}
