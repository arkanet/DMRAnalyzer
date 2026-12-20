"""Synthetic regressions for independent capture review; no personal captures."""
import collections
import pathlib
import tempfile
import unittest
import zipfile

from dmranalyzer.analyzer import analyze, crc_valid, network_counts
from dmranalyzer.recognition import FileEvidence, color_code
from test_recognition import slc, ras_aloha
from test_mototrbo import csbk, row


def grant(src=1234, dst=77, channel=7, cc=0, rendered=None):
    word=csbk(49,0,[(16,12,channel),(32,24,dst),(56,24,src)])
    word=word[:-4]+f'{int(word[-4:],16)^0x1234:04X}'
    return row(f'CC:{cc} RAS:2 TALKGROUP VOICE CHANNEL GRANT FM:{src} TO:{dst if rendered is None else rendered} LCN:{channel} CHANID:{2*channel+1}',word)


def payload(src=1234, dst=77):
    return row(f'CC:0 FLC MOTOROLA CAP+ ENCRYPTED VOICE CHANNEL USER FM:{src} TO:{dst} SERVICE OPTIONS [ENCRYPTED]')


def identifier_capture(path, *, support=True, net=9, match=True, repeats=4, noise=False):
    control=[slc(2)]*4+([ras_aloha(2)]*4 if support else [])
    traffic=[slc(2,'TRAFFIC',net)]*4+[grant()]*repeats+[payload(dst=77 if match else 78)]*(4 if noise else 1)
    if noise:
        control += [row(f'CC:{cc} IDLE') for cc in range(1,16) for _ in range(10)]
        traffic += [row('CC:8 IDLE')]*100
    with zipfile.ZipFile(path,'w') as archive:
        archive.writestr('control_420025000_Hz.log','\n'.join(control))
        archive.writestr('traffic_420075000_Hz.log','\n'.join(traffic))
    return path


class EvidenceConsistencyTests(unittest.TestCase):
    def setUp(self):
        self.temp=tempfile.TemporaryDirectory();self.root=pathlib.Path(self.temp.name)
    def tearDown(self):self.temp.cleanup()

    def test_ras_group_uses_matching_payload_and_attributed_support_from_another_file(self):
        d=analyze(identifier_capture(self.root/'correlated.zip'))
        n=next(n for n in d['networks'] if n['key']=='SMALL:9')
        tg=next(r for r in n['census']['all'] if r['kind']=='talkgroup' and r['id']==77)
        self.assertTrue(tg['export_default'])
        self.assertEqual(tg['evidence_level'],'ras_payload_correlated')
        self.assertEqual(tg['sources'],{'decoded_passed':1,'ras_payload_correlated':4})
        ev=next(e for e in tg['evidence'] if e.get('correlation'))
        self.assertEqual(ev['correlation']['payload']['file'],'traffic_420075000_Hz.log')
        self.assertEqual(ev['network_support']['file'],'control_420025000_Hz.log')
        self.assertEqual(d['summary']['neighbor_crc_valid'],0)

    def test_unmatched_wrong_network_no_support_and_single_grant_stay_weak(self):
        for options in ({'match':False},{'net':10},{'support':False},{'repeats':1}):
            with self.subTest(options=options):
                d=analyze(identifier_capture(self.root/'weak.zip',**options))
                groups=[r for n in d['networks'] for r in n['census']['all'] if r['kind']=='talkgroup']
                self.assertFalse(any(r['sources'].get('ras_payload_correlated') for r in groups))
                self.assertFalse(any(r['export_default'] for r in groups))

    def test_raw_and_rendered_grant_disagreement_cannot_correlate(self):
        f=FileEvidence('x',420075000)
        for l in [slc(2,'TRAFFIC')]*4+[grant(rendered=99)]*4+[payload()]:f.feed(l,1,'PASSED',crc_valid)
        self.assertFalse(f.grants);self.assertFalse(f.correlations)

    def test_competing_channel_grants_cannot_create_an_arbitrary_anchor(self):
        f=FileEvidence('x',420075000)
        for l in [slc(2,'TRAFFIC')]*4+[grant(channel=7),grant(channel=9)]*4+[payload()]*4:
            f.feed(l,1,'PASSED',crc_valid)
        self.assertIsNone(f.finish()['correlated_channel'])
        self.assertFalse(f.matched_grants)

    def test_identity_and_channel_scoped_cc_ignore_unrelated_idle_codes(self):
        d=analyze(identifier_capture(self.root/'noisy.zip',noise=True));n=d['networks'][0]
        self.assertEqual(n['nodes'][0]['cc'],0)
        row=next(r for r in n['channels'] if r['channel']==7)
        self.assertEqual(row['cc'],0)
        self.assertIn('received_grant_channel',row['cc_evidence']['origin'])
        self.assertEqual(row['cc_status'],'candidate')

    def test_conflicting_strong_codes_never_get_outvoted_by_larger_file(self):
        def source(name,cc,count):return {'file':name,'cc_counts':{cc:count}}
        result=color_code([source('large',1,40),source('small',7,4)])
        self.assertIsNone(result['cc']);self.assertEqual(result['cc_status'],'conflict')
        self.assertEqual(result['cc_evidence']['conflicting_received_codes'],[1,7])

    def test_counts_separate_topology_carriers_and_inventory(self):
        nets=[{'model':'SMALL','nodes':[{},{}]}, {'model':'CAPACITY_PLUS','nodes':[{}]},
              {'model':'TIER_II','protocol':'TIER_II','nodes':[{}]},
              {'model':'UNASSIGNED','inventory_only':True,'nodes':[]}]
        self.assertEqual(network_counts(nets),{'tetra_networks':0,'tetra_cells':0,'tetra_neighbor_observations':0,'tier3_networks':1,'tier3_sites':2,'motorola_groups':1,
          'motorola_sites':1,'conventional_carriers':1,'inventory_groups':1})
