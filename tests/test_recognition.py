"""Synthetic captures; no uploaded logs, private IDs or subscriber credentials."""
import pathlib
import tempfile
import unittest
import zipfile

from dmranalyzer.analyzer import analyze, AnalysisError
from dmranalyzer.mototrbo import crc8_remainder
from dmranalyzer.profiles import make_profiles
from dmranalyzer.recognition import FileEvidence
from test_mototrbo import csbk, row


def slc(site, role='CONTROL', net=9):
    code = (1 << 12) | (net << 5) | site
    value = ((2 if role == 'CONTROL' else 3) << 32) | (code << 18) | (1 << 17)
    value |= crc8_remainder(value)
    return row(f'SLC TIER III {role} CHANNEL SMALL NET:{net} SITE:{site}', f'{value:09X}')


def ras_aloha(site, net=9):
    code = (1 << 14) | (net << 7) | (site << 2) | 1
    word = csbk(25,16,[(40,16,code)])
    word = word[:-4] + f'{int(word[-4:],16)^0x1234:04X}'
    return row('CC:0 RAS:2 CSBK CAPACITY-MAX ALOHA',word)


def traffic(site, channel):
    grant = csbk(49,0,[(16,12,channel),(32,24,88),(56,24,1234)])
    grant = grant[:-4] + f'{int(grant[-4:],16)^0x1234:04X}'
    return [slc(site,'TRAFFIC')]*4 + [item for _ in range(4) for item in (
        row(f'CC:0 RAS:2 TALKGROUP VOICE CHANNEL GRANT FM:1234 TO:88 LCN:{channel} CHANID:{2*channel+1}',grant),
        '20260101 120000,PASSED,CC:0 FLC MOTOROLA CAP+ ENCRYPTED VOICE CHANNEL USER FM:1234 TO:88 SERVICE OPTIONS [ENCRYPTED]')]


def ras_capture(root):
    files = {}
    for site,hz in ((2,420025000),(3,420287500),(11,420300000)):
        lines = [slc(site)]*4 + [ras_aloha(site)]*4
        for target,lcn in ({2:[(1,14),(11,25)],3:[(1,14)],11:[(1,14),(2,3)]}[site]):
            lines += [f'20260101 120000,PASSED,CC:0 RAS:2 SMALL NEIGHBOR NETWORK:9 SITE:{target} LCN:{lcn} CHANID:{2*lcn+1} THIS NETWORK:9 SITE:{site}']*4
        files[hz] = lines
    for site,lcn,hz in ((1,16,420187500),(1,18,420212500),(2,5,420050000),(2,7,420075000),(2,9,420100000),(5,2,420012500),(11,29,420350000)):
        files[hz] = traffic(site,lcn)
    path = root/'synthetic.zip'
    with zipfile.ZipFile(path,'w') as archive:
        for hz,lines in files.items():archive.writestr(f'capture_{hz}_Hz_decoded.log','\n'.join(lines))
    return path


class RecognitionTests(unittest.TestCase):
    def setUp(self):
        self.temp=tempfile.TemporaryDirectory();self.root=pathlib.Path(self.temp.name)
    def tearDown(self):self.temp.cleanup()

    def test_ras_identity_traffic_correlation_and_interpolation(self):
        d=analyze(ras_capture(self.root));n=next(n for n in d['networks'] if n['key']=='SMALL:9')
        self.assertEqual(n['protocol'],'CAPACITY_MAX');self.assertEqual({s['site'] for s in n['nodes']},{1,2,3,5,11})
        index={s['site']:s for s in n['nodes']}
        self.assertEqual((index[1]['channel'],index[1]['freq_hz'],index[1]['tag']),(14,420162500,'P'))
        self.assertEqual((index[3]['channel'],index[3]['channel_origin']),(24,'inverse_linear_plan'))
        self.assertIsNone(index[5]['channel']);self.assertFalse(index[5]['control_received'])
        self.assertEqual(n['plan']['step_hz'],12500)
        carriers={(r['site'],r['channel']):r for r in n['channels']}
        self.assertEqual(carriers[1,16]['tag'],'R');self.assertEqual(carriers[11,29]['freq_mhz'],'420.35000')
        self.assertEqual(d['summary']['neighbor_crc_valid'],0)
        self.assertTrue(all(e['integrity']=='logger_repeated' for e in n['edges']))
        self.assertTrue(all(s['aloha_crc_valid']==0 for s in n['nodes']))
        self.assertIn(88,[r['id'] for r in n['census']['all'] if r['kind']=='talkgroup'])
        self.assertTrue(make_profiles(d)['networks'][0]['verified_topology'])
        from dmranalyzer.reports import exports, render_report
        out=exports(d)
        self.assertIn('logger_repeated', out['Neighbor.csv'])
        self.assertIn('SMALL:9', render_report(d))

    def test_ras_only_without_valid_slc_does_not_invent_network(self):
        p=self.root/'capture_420025000_Hz.log';p.write_text('\n'.join([ras_aloha(2)]*10))
        with self.assertRaises(AnalysisError):analyze(p)

    def test_few_or_corrupt_slcs_do_not_create_trunk_network(self):
        p=self.root/'capture_420025000_Hz.log'
        for text in (slc(2),slc(2).replace('PASSED','FAILED'),slc(2)[:-1]+'1'):
            p.write_text('\n'.join([text]*2+[ras_aloha(2)]*4))
            with self.assertRaises(AnalysisError):analyze(p)

    def test_conflicting_verified_aloha_and_slc_are_not_assigned(self):
        from dmranalyzer.demo import aloha
        p=self.root/'conflict_420025000_Hz.log'
        p.write_text('\n'.join([slc(2)]*4+[row('CC:0 ALOHA',aloha(1).hex().upper())]*4))
        with self.assertRaises(AnalysisError):analyze(p)

    def test_tier2_is_local_per_frequency_and_color_code(self):
        p=self.root/'conventional.zip'
        with zipfile.ZipFile(p,'w') as a:
            for hz,cc in ((446006250,1),(446018750,7)):
                a.writestr(f'capture_{hz}_Hz.log','\n'.join([f'20260101 120000,PASSED,CC:{cc} VOICE HEADER FLC GROUP VOICE CHANNEL USER FM:1234 TO:88']*4))
        d=analyze(p);self.assertEqual(len(d['networks']),2)
        for n in d['networks']:
            self.assertEqual(n['protocol'],'TIER_II');self.assertIsNone(n['network']);self.assertIsNone(n['plan'])
            self.assertEqual(n['nodes'][0]['site'],0);self.assertTrue(n['nodes'][0]['local_site'])
            self.assertEqual(n['census']['summary']['talkgroups'],1)

    def test_same_frequency_different_cc_keeps_file_scopes_for_equal_and_unequal_captures(self):
        for count in (4,40):
            with self.subTest(count=count):
                p=self.root/'two_cc.zip'
                with zipfile.ZipFile(p,'w') as archive:
                    for cc,n in ((1,count),(7,4)):
                        archive.writestr(f'capture{cc}_446006250_Hz.log','\n'.join([f'20260101 120000,PASSED,CC:{cc} VOICE HEADER FLC GROUP VOICE CHANNEL USER FM:{1000+cc} TO:{80+cc}']*n))
                d=analyze(p);self.assertEqual(len(d['networks']),2)
                for net in d['networks']:
                    cc=net['nodes'][0]['cc']
                    self.assertEqual({r['id'] for r in net['census']['all'] if r['kind']=='talkgroup'},{80+cc})
                    self.assertEqual({r['id'] for r in net['census']['all'] if r['kind']=='radio'},{1000+cc})

    def test_manual_control_frequency_survives_without_interpolation_anchors(self):
        p=self.root/'capture_420025000_Hz.log'
        p.write_text('\n'.join([slc(2)]*4+[ras_aloha(2)]*4+[
            '20260101 120000,PASSED,CC:0 RAS:2 SMALL NEIGHBOR NETWORK:9 SITE:1 LCN:14 CHANID:29 THIS NETWORK:9 SITE:2']*4))
        d=analyze(p,{'channel_map':[{'network':'SMALL:9','site':1,'channel':14,'frequency_mhz':'420.1625'}]})
        n=d['networks'][0];self.assertIsNone(n['plan'])
        control=next(s for s in n['nodes'] if s['site']==1)
        self.assertEqual((control['channel'],control['freq_hz'],control['channel_origin'],control['tag']),(14,420162500,'manual_map','P'))
        profile=make_profiles(d)['networks'][0]
        self.assertEqual(next(s for s in profile['sites'] if s['site']==1)['freq_hz'],420162500)

    def test_manual_tier3_map_conflict_is_reported_without_moving_received_carrier(self):
        d=analyze(ras_capture(self.root),{'channel_map':[{'network':'SMALL:9','site':1,'channel':16,'frequency_mhz':'430.1'}]})
        n=d['networks'][0];r=next(r for r in n['channels'] if r['site']==1 and r['channel']==16)
        self.assertEqual(r['freq_mhz'],'420.18750');self.assertTrue(any('conflitto' in w for w in n['warnings']))

    def test_data_payload_can_correlate_a_traffic_channel_without_voice(self):
        from dmranalyzer.analyzer import crc_valid
        f=FileEvidence('x',420050000)
        lines=[slc(2,'TRAFFIC')]*4
        lines+=['20260101 120000,PASSED,CC:0 RAS:2 PRIVATE DATA CHANNEL GRANT FM:1234 TO:16776416 LCN:5 CHANID:11',
                '20260101 120001,PASSED,CC:0 DATA HEADER UNCONFIRMED DATA FM:1234 TO:16776416']*4
        for line in lines:f.feed(line,1,'PASSED',crc_valid)
        result=f.finish();self.assertEqual(result['correlated_channel'],5)
        self.assertEqual(result['correlation_evidence']['payload']['kind'],'data')

    def test_single_logger_channel_stays_diagnostic_and_is_not_interpolated(self):
        path=ras_capture(self.root)
        with zipfile.ZipFile(path,'a') as z:
            name='extra_420025000_Hz.log'
            z.writestr(name,'\n'.join([slc(2)]*4+[ras_aloha(2)]*4+[
                '20260101 120000,PASSED,CC:0 RAS:2 PRIVATE DATA CHANNEL GRANT FM:1234 TO:16776416 LCN:301 CHANID:603']))
        n=analyze(path)['networks'][0]
        self.assertNotIn(301,[r['channel'] for r in n['channels']])
        self.assertIn(301,[r['channel'] for r in n['unconfirmed_channels']])

    def test_unrelated_grant_and_voice_never_become_frequency_anchor(self):
        from dmranalyzer.analyzer import crc_valid
        f=FileEvidence('x',420050000)
        for line in traffic(2,5):f.feed(line.replace('USER FM:1234 TO:88','USER FM:9999 TO:77'),1,'PASSED',crc_valid)
        self.assertIsNone(f.finish()['correlated_channel'])
