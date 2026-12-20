"""Synthetic rendered broadcasts, never user logs or encrypted payloads."""
import io
import json
from pathlib import Path
import tempfile
import unittest
import zipfile

from dmranalyzer.analyzer import analyze, AnalysisError
from dmranalyzer.demo import make_demo, make_tetra_demo
from dmranalyzer.reports import exports, render_report, write_bundle
from dmranalyzer.tetra import FileCollector, parameters, build_networks


def line(body, second=0, status='PASSED'):
    return f'20260101 1200{second:02d},{status},TS1 FN1 '+body


def source(la=1001, carrier=2436, cc=32, mcc=222, mnc=24, hz=None):
    hz=hz or 400_000_000+carrier*25000
    rows=[]
    for i in range(4):
        rows += [line(f'SYNC CC:{cc} TN:1 FN:1 MN:1 MCC:{mcc} MNC:{mnc}',i),
                 line(f'SYSINFO MAIN CARRIER:{carrier} FREQUENCY:{hz/1e6:.5f} MHz LA:{la} SERVICES:[VOICE, PACKET DATA]',i)]
    return rows


def collect(rows,hz=460900000,name='synthetic.log'):
    f=FileCollector(name,hz)
    for i,text in enumerate(rows,1):f.feed(text,i,'FAILED' if ',FAILED,' in text else 'PASSED')
    return f


class TetraTests(unittest.TestCase):
    def test_offsets_and_ranges(self):
        for offset in (0,6250,-6250,12500):
            p=parameters(2436,460900000+offset)
            self.assertEqual(p['base_hz'],400000000)
            self.assertEqual(p['offset_hz'],offset)
        self.assertIsNone(parameters(2436,460900001))

    def test_demo_topology_and_dedicated_exports(self):
        with tempfile.TemporaryDirectory() as tmp:
            path=Path(tmp)/'demo.zip';path.write_bytes(make_tetra_demo())
            d=analyze(path);n=d['networks'][0]
            self.assertEqual(n['key'],'TETRA:222-24')
            self.assertEqual(d['summary']['tetra_cells'],3)
            self.assertEqual(d['summary']['edges'],4)
            self.assertEqual(d['summary']['neighbor_crc_valid'],0)
            self.assertEqual({x['cc'] for x in n['nodes'] if x['received']},{32,40})
            self.assertEqual({e['local_cell_ids'][0] for e in n['edges']},{1,2})
            self.assertTrue(all(e['integrity']=='logger_passed_crc_not_recomputed' for e in n['edges']))
            e=exports(d)
            self.assertIn('CELL_locale_sorgente',e['TETRA_Neighbor.csv'])
            self.assertIn('LA:102',e['Rete.txt'])
            p=json.loads(e['Network_Profile.json'])['networks'][0]
            self.assertEqual(p['channel_numbering'],'carrier_number')
            self.assertEqual(p['network_kind'],'trunk')
            self.assertFalse(p['native_radiofoundry_trunk'])
            self.assertEqual(p['mcc'],222)
            write_bundle(d,Path(tmp)/'out')
            with zipfile.ZipFile(Path(tmp)/'out/DMRAnalyzer_Rapporto.zip') as z:
                self.assertIsNone(z.testzip())
                self.assertIn('TETRA_Neighbor.csv',z.namelist())
            self.assertIn('tetra-panel',render_report(d))

    def test_equal_frequency_different_la_and_source_local_cell(self):
        a=collect(source()+[line('D-NWRK-BROADCAST NEIGHBOURS:[CELL:1 CARRIER:2448 LA:1002]',4)],name='a')
        b=collect(source(1003,2436,33)+[line('D-NWRK-BROADCAST NEIGHBOURS:[CELL:1 CARRIER:2500 LA:1004]',4)],name='b')
        n=build_networks([a,b])[0][0]
        self.assertEqual(len(n['nodes']),4)
        received=[x for x in n['nodes'] if x['received']]
        self.assertEqual(len(received),2)
        self.assertEqual({x['la'] for x in received},{1001,1003})
        self.assertEqual(len({e['source'] for e in n['edges']}),2)
        self.assertEqual([e['local_cell_ids'] for e in n['edges']],[[1],[1]])

    def test_sync_only_does_not_invent_la_from_cc_or_frequency(self):
        a=collect(source()+[line('D-NWRK-BROADCAST NEIGHBOURS:[CELL:1 CARRIER:2505 LA:1032]',4)])
        b=collect([line('SYNC CC:32 TN:1 MCC:222 MNC:24')]*4,462625000,'sync-only')
        n=build_networks([a,b])[0][0]
        target=next(x for x in n['nodes'] if x['la']==1032)
        unknown=next(x for x in n['nodes'] if x['la'] is None)
        self.assertEqual(target['tag'],'P')
        self.assertEqual(unknown['tag'],'R')
        self.assertIsNone(unknown['carrier'])
        self.assertFalse(unknown['announced_by'])

    def test_failed_stale_loss_and_insufficient_context(self):
        rows=source()+[line('D-NWRK-BROADCAST NEIGHBOURS:[CELL:1 CARRIER:2448 LA:1002]',4,'FAILED'),
            line('D-NWRK-BROADCAST NEIGHBOURS:[CELL:1 CARRIER:2448 LA:1002]',59),
            '20260101 120059,PASSED,<-> SYNC LOSS - BITS PROCESSED [100]',
            line('D-NWRK-BROADCAST NEIGHBOURS:[CELL:1 CARRIER:2448 LA:1002]',59)]
        n=build_networks([collect(rows)])[0][0]
        self.assertEqual(n['edges'],[])
        self.assertEqual(build_networks([collect(source()[:2])])[0],[])
        f=collect(source()+[line('SYNC CC:4 TN:1 MCC:593 MNC:5794',4)])
        ns,diag=build_networks([f]);self.assertEqual(len(ns),1)
        self.assertEqual(diag[0]['ignored']['unconfirmed_sync'],1)

    def test_ciphered_addresses_and_broadcast_are_not_contacts(self):
        f=collect(source()+[line('MAC-RESOURCE SSI:123 ENCRYPTED RANDOM ACCESS ACK SLOT GRANT:0',4),
              line('MAC-RESOURCE SSI:16777215 RANDOM ACCESS ACK',4),
              line('MAC-RESOURCE ISSI:123 GSSI:88 SSI:999 RANDOM ACCESS ACK',4)])
        n=build_networks([f])[0][0];r=n['census']['all']
        self.assertEqual({(x['id'],x['classification']) for x in r},{(123,'tetra_issi'),(88,'tetra_gssi'),(999,'tetra_ssi_untyped')})
        self.assertTrue(all(not x['export_default'] for x in r))
        self.assertEqual(f.ignored['encrypted_mac_addresses_not_censused'],1)

    def test_explicit_neighbor_network_and_invalid_fields(self):
        f=collect(source()+[line('D-NWRK-BROADCAST NEIGHBOURS:[CELL:2 MCC:230 MNC:1 LA:2 CARRIER:2 FREQUENCY:450.05000 MHz][CELL:32 CARRIER:2440][CELL:3 CARRIER:5000]',4)])
        n=build_networks([f])[0][0];e=n['edges'][0]
        self.assertEqual((e['mcc'],e['mnc'],e['la'],e['freq_mhz']),(230,1,2,'450.05000'))
        self.assertEqual(e['frequency_origin'],'logged_neighbor_frequency')
        self.assertEqual(f.ignored['invalid_neighbor'],2)

    def test_mixed_dmr_tetra_never_creates_false_tier2(self):
        out=io.BytesIO()
        with zipfile.ZipFile(out,'w') as dest:
            for raw in (make_demo(),make_tetra_demo()):
                with zipfile.ZipFile(io.BytesIO(raw)) as z:
                    for name in z.namelist():dest.writestr(name,z.read(name))
        with tempfile.TemporaryDirectory() as tmp:
            path=Path(tmp)/'mixed.zip';path.write_bytes(out.getvalue());d=analyze(path)
        self.assertEqual(d['summary']['tetra_networks'],1)
        self.assertEqual(d['summary']['tier3_networks'],1)
        self.assertEqual(d['summary']['conventional_carriers'],0)
        self.assertEqual(len(d['networks']),2)

    def test_event_updates_and_encrypted_events(self):
        f=collect(source());events=FileCollector('events',460900000)
        row={'PROTOCOL':'TETRA','EVENT':'Group Call','FROM':'1234','TO':'88','EVENT_ID':'1','DETAILS':'','TIMESTAMP':'2026:01:01:12:00:02'}
        for i in range(3):events.event(row,i+1)
        events.event({**row,'EVENT':'Encrypted Unit To Unit Call','TO':'999','EVENT_ID':'2'},4)
        n=build_networks([f,events])[0][0]
        self.assertEqual(n['tetra']['unique_events_per_file'],2)
        self.assertEqual(n['tetra']['event_rows'],4)
        self.assertEqual(next(r for r in n['census']['all'] if r['id']==88)['observations'],3)
        site=str(n['nodes'][0]['site'])
        self.assertEqual(next(r for r in n['census']['by_site'][site] if r['id']==88)['observations'],3)
        self.assertNotIn(999,[r['id'] for r in n['census']['all']])

    def test_ambiguous_events_are_not_attributed_by_frequency(self):
        a=collect(source(),name='a')
        b=collect(source(1002,2436,33),name='b')
        events=FileCollector('events',460900000)
        events.event({'PROTOCOL':'TETRA','EVENT':'Group Call','FROM':'1234','TO':'88','EVENT_ID':'1','DETAILS':''},1)
        networks,diag=build_networks([a,b,events])
        self.assertEqual(networks[0]['census']['all'],[])
        self.assertEqual(networks[0]['tetra']['event_rows'],0)
        self.assertEqual(diag[-1]['event_attribution'],'unassigned_or_ambiguous')

    def test_no_exact_frequency_parameters_leaves_neighbor_unknown(self):
        f=collect(source(hz=460901000)+[line('D-NWRK-BROADCAST NEIGHBOURS:[CELL:1 CARRIER:2448 LA:1002]',4)],hz=460901000)
        n=build_networks([f])[0][0]
        self.assertEqual(n['edges'][0]['tag'],'U')
        self.assertIsNone(n['edges'][0]['frequency_hz'])

    def test_html_escapes_untrusted_filename(self):
        with tempfile.TemporaryDirectory() as tmp:
            path=Path(tmp)/'demo.zip';path.write_bytes(make_tetra_demo());d=analyze(path)
        d['input_name']='</script><img src=x onerror=alert(1)>'
        self.assertNotIn(d['input_name'],render_report(d))


if __name__=='__main__':unittest.main()
