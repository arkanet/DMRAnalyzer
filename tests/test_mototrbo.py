"""Synthetic signalling fixtures. No captured calls or personal radio IDs."""

import pathlib
import tempfile
import unittest
import zipfile

from dmranalyzer.analyzer import AnalysisError, analyze
from dmranalyzer.demo import _finish
from dmranalyzer.mototrbo import crc8_remainder
from dmranalyzer.reports import exports, render_report


def word(width, fields):
    value = 0
    for start, length, data in fields:
        value |= data << (width - start - length)
    return value


def csbk(opcode, fid, fields=(), protected=False):
    value = word(80, [(0, 8, 0x80 | (0x40 if protected else 0) | opcode), (8, 8, fid), *fields])
    return _finish(value.to_bytes(10, 'big')).hex().upper()


def slc(family, site, network=12, rest=4):
    if family == 'CONNECT_PLUS':
        fields = [(0, 4, 10), (4, 12, network), (16, 8, site)]
    else:
        fields = [(0, 4, 15), (4, 8, 16), (15, 5, rest), (20, 5, site)]
    value = word(28, fields) << 8
    return f'{value | crc8_remainder(value):09X}'


def row(text, raw=None):
    return '20260101 120000,PASSED,' + text + (' MSG:' + raw if raw else '')


def con_capture(site=2, network=12):
    return [row(f'SLC MOTOROLA CON+ CONTROL CHANNEL NETWORK:{network} SITE:{site}', slc('CONNECT_PLUS', site, network))] * 4


def cap_capture(site=1):
    return [row(f'SLC MOTOROLA CAP+ SITE:{site} REST LSN:4 LCN:2', slc('CAPACITY_PLUS', site))] * 4


def cap_neighbor(site=1, destination=2, rest=4, neighbor_rest=8, segment=0):
    return csbk(59, 16, [(16,2,segment),(19,5,rest),(25,4,site),(29,3,1),(32,4,destination),(36,4,neighbor_rest)])


class MotorolaTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.root = pathlib.Path(self.temp.name)

    def tearDown(self):
        self.temp.cleanup()

    def capture(self, lines, hz=460500000):
        path=self.root / f'capture_{hz}_Hz_test.log'
        path.write_text('\n'.join(lines)+'\n')
        return path

    def test_slc_crc_known_vector_and_single_bit_error(self):
        self.assertEqual(crc8_remainder(int.from_bytes(b'123456789','big')<<8), 0xF4)
        raw=slc('CONNECT_PLUS',2)
        self.assertEqual(raw, 'A00C02091')
        self.assertEqual(crc8_remainder(int(raw,16)),0)
        bad=f'{int(raw,16)^1:09X}'
        with self.assertRaisesRegex(AnalysisError,'Nessun controllo'):
            analyze(self.capture([row('SLC MOTOROLA CON+ CONTROL CHANNEL',bad)]*4))

    def test_capacity_max_open_advantage_and_native_neighbor_fit(self):
        path=self.root/'capmax.zip'
        with zipfile.ZipFile(path,'w') as archive:
            for site, channel, hz, dest, dest_channel in ((1,412,420481250,2,406),(2,406,420406250,1,412)):
                code=(3<<14)|(1<<12)|(site<<2)|3
                aloha=csbk(25,16,[(40,16,code)])
                lines=[row('CC:1 CSBK CAPACITY-MAX ALOHA',aloha)]*4
                dst=(3<<12)|(1<<10)|dest
                nb=csbk(40,0,[(16,5,6),(21,14,dst),(40,16,code),(68,12,dest_channel)])
                lines += [row('CC:1 CSBK NEIGHBOR',nb)]*4
                lines.append(row('CC:1 CSBK CAP-MAX MODE:OPEN-SYSTEM CHANNEL UPDATE', csbk(33,16,[(16,12,426),(32,24,1)])))
                lines.append(row('CC:1 CSBK CAP-MAX MODE:ADVANTAGE CHANNEL UPDATE', csbk(34,16,[(16,12,427),(28,10,1),(48,12,428),(70,10,2)])))
                archive.writestr(f'capture_{hz}_Hz_test.log','\n'.join(lines))
        net=analyze(path)['networks'][0]
        self.assertEqual(net['key'],'HUGE:1')
        self.assertEqual(net['protocol'],'CAPACITY_MAX')
        self.assertEqual(net['modes'],['Advantage','Open System'])
        self.assertEqual(net['plan']['step_hz'],12500)
        traffic=[t for t in net['traffic'] if t['site']==1]
        self.assertEqual([(t['channel'],t['freq_mhz'],t['tag'],t['timeslots']) for t in traffic],
                         [(426,'420.65625','P',[1]),(427,'420.66875','P',[1]),(428,'420.68125','P',[2])])

    def test_capacity_max_invalid_protected_and_idle_updates_excluded(self):
        aloha=csbk(25,16,[(40,16,(3<<14)|(1<<12)|(6<<2)|3)])
        lines=[row('CC:1 CSBK CAPACITY-MAX ALOHA',aloha)]*4
        lines.append(row('CSBK CAP-MAX CHANNEL UPDATE',csbk(33,16,[(16,12,428),(32,24,1)],protected=True)))
        bad=csbk(34,16,[(16,12,428),(28,10,1)])
        lines.append(row('CSBK CAP-MAX CHANNEL UPDATE',bad[:-1]+('0' if bad[-1]!='0' else '1')))
        lines.append(row('CSBK CAP-MAX CHANNEL UPDATE',csbk(33,16,[(16,12,428)])))
        data=analyze(self.capture(lines))
        self.assertEqual(data['networks'][0]['traffic'],[])
        self.assertEqual(data['excluded']['capacity_max_update_crc_or_protection'],2)

    def test_capacity_plus_neighbor_and_rest_are_site_local(self):
        lines=cap_capture()+[row('CC:1 CSBK CAP+ SITE:1 NEIGHBORS',cap_neighbor())]*3
        lines.append(row('CC:1 CSBK CAP+ SITE STATUS',csbk(62,16,[(16,2,3),(19,5,5),(24,8,0x82)])))
        net=analyze(self.capture(lines),{'capacity_plus_group':'DEMO'})['networks'][0]
        self.assertEqual(net['key'],'CAPACITY_PLUS:DEMO')
        self.assertIsNone(net['plan'])
        self.assertEqual(net['nodes'][0]['tag'],'R')
        self.assertIsNone(net['nodes'][0]['channel'])
        edge=net['edges'][0]
        self.assertEqual((edge['channel'],edge['lsns'],edge['tag'],edge['freq_mhz']),(4,[8],'U','non determinata'))
        self.assertEqual([(t['lsn'],t['channel'],t['timeslot']) for t in net['traffic']],[(1,1,1),(7,4,1)])
        self.assertIn((5,3),[(r['lsn'],r['channel']) for r in net['channels']])
        self.assertTrue(all(c['tag']=='U' for c in net['channels']))

    def test_site_status_fragment_encoding_differs_from_neighbor_lcss(self):
        for segment in range(4):
            with self.subTest(segment=segment):
                # Identical payload bytes: only the initial/single segment may
                # declare activity. A last fragment must not invent LSN 5–8.
                frame=csbk(62,16,[(16,2,segment),(19,5,3),(24,8,0x0F)])
                data=analyze(self.capture(cap_capture()+[row('CC:1 CSBK CAP+ SITE STATUS',frame)]))
                net=data['networks'][0]
                self.assertEqual([r['lsn'] for r in net['traffic']], [5,6,7,8] if segment in (2,3) else [])
                self.assertIn(3,[r['lsn'] for r in net['channels'] if r['role']=='rest'])

    def test_capacity_plus_csbk_only_identification(self):
        net=analyze(self.capture([row('CC:3 CSBK CAP+ NEIGHBORS',cap_neighbor())]*3))['networks'][0]
        self.assertEqual(net['protocol'],'CAPACITY_PLUS')
        self.assertEqual(net['nodes'][0]['cc'],3)
        self.assertEqual(len(net['edges']),1)

    def test_capacity_plus_not_merged_across_files_without_opt_in(self):
        path=self.root/'capplus.zip'
        with zipfile.ZipFile(path,'w') as archive:
            for site,hz in ((1,460500000),(2,461000000)):
                archive.writestr(f'capture_{hz}_Hz_test.log','\n'.join(cap_capture(site)+[row('CSBK CAP+ NEIGHBORS',cap_neighbor(site,3-site))]))
        self.assertEqual(len(analyze(path)['networks']),2)
        data=analyze(path,{'capacity_plus_group':'DEMO'})
        self.assertEqual(len(data['networks']),1)
        self.assertEqual(len(data['networks'][0]['nodes']),2)

    def test_capacity_plus_continuation_does_not_invent_neighbors(self):
        net=analyze(self.capture(cap_capture()+[row('CSBK CAP+ NEIGHBORS',cap_neighbor(destination=9,segment=3))]))['networks'][0]
        self.assertEqual(net['edges'],[])
        self.assertEqual([n['site'] for n in net['nodes']],[1])

    def test_connect_plus_identity_neighbors_and_voice_lsn(self):
        lines=con_capture()
        lines.append(row('CC:2 CSBK CON+ NEIGHBORS',csbk(1,6,[(16,8,3),(24,8,13)])))
        lines.append(row('CC:2 CSBK CON+ VOICE CHANNEL USER',csbk(3,6,[(64,5,7)])))
        net=analyze(self.capture(lines))['networks'][0]
        self.assertEqual(net['key'],'CONNECT_PLUS:12')
        self.assertEqual([e['destination'] for e in net['edges']],[3,13])
        self.assertTrue(all(e['channel'] is None for e in net['edges']))
        t=net['traffic'][0]
        self.assertEqual((t['channel'],t['lsn'],t['timeslot'],t['tag']),(3,6,2,'U'))

    def test_connect_plus_rawless_reports_are_not_crc_evidence(self):
        data=analyze(self.capture(con_capture()+[row('CC:2 CSBK CON+ NEIGHBORS:3,13 UNK:000000')]*3))
        self.assertEqual(data['networks'][0]['edges'],[])
        self.assertEqual(data['motorola_unverified'][0]['count'],3)
        self.assertEqual(data['motorola_unverified'][0]['kind'],'neighbor_without_raw')

    def test_connect_plus_fifteenth_repeater_is_not_limited_to_capacity_plus(self):
        lines=con_capture()+[row('CC:2 CSBK CON+ VOICE CHANNEL USER',csbk(3,6,[(64,5,31)]))]
        data=analyze(self.capture(lines),{'channel_map':[{'network':'CONNECT_PLUS:12','site':2,'channel':15,'frequency_mhz':'461.5'}]})
        t=data['networks'][0]['traffic'][0]
        self.assertEqual((t['lsn'],t['channel'],t['timeslot'],t['freq_mhz']),(30,15,2,'461.50000'))

    def test_bad_motorola_csbk_does_not_add_neighbors(self):
        bad=cap_neighbor(destination=9)
        bad=bad[:-1]+('0' if bad[-1]!='0' else '1')
        data=analyze(self.capture(cap_capture()+[row('CSBK CAP+ NEIGHBORS',bad)]))
        self.assertEqual(data['networks'][0]['edges'],[])
        self.assertEqual(data['excluded']['motorola_csbk_crc_or_protection'],1)

    def test_connect_plus_mixed_source_is_not_silently_attributed(self):
        with self.assertRaisesRegex(AnalysisError,'Nessun controllo'):
            analyze(self.capture(con_capture(2)+con_capture(3)))

    def test_capacity_plus_map_is_site_scoped_and_linear_plan_ignored(self):
        lines=cap_capture()+[row('CSBK CAP+ NEIGHBORS',cap_neighbor())]
        options={'capacity_plus_group':'DEMO',
                 'plan':{'first_lcn':1,'base_mhz':'450','step_khz':'12.5'},
                 'channel_map':[{'network':'CAPACITY_PLUS:DEMO','site':2,'channel':4,'frequency_mhz':'461.25'},
                                {'network':'CAPACITY_PLUS:DEMO','site':1,'channel':2,'frequency_mhz':'460.5'}]}
        net=analyze(self.capture(lines),options)['networks'][0]
        self.assertEqual(net['edges'][0]['freq_mhz'],'461.25000')
        self.assertEqual(net['edges'][0]['tag'],'P')
        self.assertEqual(net['channels'][0]['freq_mhz'],'460.50000')
        self.assertEqual(net['channels'][0]['tag'],'P')
        self.assertIsNone(net['plan'])
        self.assertTrue(any('ignorato' in w for w in net['warnings']))

    def test_conflicting_manual_mapping_is_rejected(self):
        rows=[{'network':'CONNECT_PLUS:12','site':2,'channel':3,'frequency_mhz':f} for f in ('460.5','461')]
        with self.assertRaisesRegex(AnalysisError,'conflitto'):
            analyze(self.capture(con_capture()),{'channel_map':rows})

    def test_motorola_exports_include_lsn_and_no_fake_tier_iii_net(self):
        lines=cap_capture()+[row('CSBK CAP+ NEIGHBORS',cap_neighbor())]
        data=analyze(self.capture(lines),{'capacity_plus_group':'DEMO'})
        files=exports(data)
        self.assertIn('Gruppo utente/cattura DEMO',files['Rete.txt'])
        self.assertIn('NET radio: non determinato',files['Rete.txt'])
        self.assertIn('LSN:4 TS:2',files['Rete.txt'])
        self.assertIn('LSN;TS;Ruolo',files['Canali.csv'])
        self.assertIn('CAPACITY_PLUS:DEMO',render_report(data))

    def test_multi_family_demo_keeps_identities_separate(self):
        from dmranalyzer.demo import make_motorola_demo
        path=self.root/'motorola.zip'
        path.write_bytes(make_motorola_demo())
        data=analyze(path)
        self.assertEqual(len(data['networks']),3)
        self.assertEqual({n['protocol'] for n in data['networks']},{'CAPACITY_MAX','CAPACITY_PLUS','CONNECT_PLUS'})


if __name__ == '__main__':
    unittest.main()
