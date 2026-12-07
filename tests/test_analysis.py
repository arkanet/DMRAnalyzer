import binascii
import io
import json
import pathlib
import tempfile
import unittest
import zipfile

from dmranalyzer.analyzer import AnalysisError, MAX_LINE, analyze, crc_valid, fit_plan
from dmranalyzer.demo import _finish, aloha, make_demo, neighbor
from dmranalyzer.reports import exports, render_report, write_bundle


class AnalysisTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.root = pathlib.Path(self.temp.name)

    def tearDown(self):
        self.temp.cleanup()

    def capture(self, extra="", name="20260101_120000_420100000_Hz_test.log", hytera=True):
        lines = ["DECODED Message Logger", ""]
        for i in range(4):
            lines.append(f"20260101 1200{i:02d},PASSED,CC:1 HYTERA ALOHA " + aloha(1).hex().upper())
        for site, channel in ((2,111),(3,131),(4,141)):
            lines.append("20260101 120010,PASSED,CC:1 HYTERA NEIGHBOR MSG:" + neighbor(1,site,channel,hytera=hytera).hex().upper())
        lines.append(extra)
        path = self.root / name
        path.write_text("\n".join(lines) + "\n")
        return path

    def demo(self):
        path = self.root / "demo.zip"
        path.write_bytes(make_demo())
        return path

    def test_crc_known_check_value_and_corruption(self):
        self.assertEqual(binascii.crc_hqx(b"123456789",0),0x31C3)
        frame = aloha(1)
        self.assertTrue(crc_valid(frame))
        damaged = bytearray(frame); damaged[4] ^= 1
        self.assertFalse(crc_valid(damaged))

    def test_rendered_data_grant_without_msg_is_candidate_not_crc_verified_topology(self):
        line='20260101 120020,PASSED,CC:1 PRIVATE DATA CHANNEL GRANT FM:1234 TO:16776416 LCN:24 CHANID:49'
        net=analyze(self.capture('\n'.join([line]*3)))['networks'][0]
        candidate=next(r for r in net['traffic'] if r['channel']==24)
        self.assertIn(candidate['tag'],('P','U'))
        self.assertEqual(candidate['status'],'logger_grant_frequency_not_received')
        self.assertEqual(candidate['timeslots'],[1])
        self.assertEqual(candidate['evidence']['integrity'],'logger_no_raw_crc_not_checked')
        self.assertNotIn(16776416,[r['id'] for r in net['census']['all'] if r['kind']=='talkgroup'])
        for bad in (line.replace('PASSED','FAILED'),line+' CRC-ERROR',line.replace('CHANID:49','CHANID:100')):
            n=analyze(self.capture(bad))['networks'][0]
            self.assertNotIn(24,[r['channel'] for r in n['traffic']])

    def test_demo_recovers_other_network_without_hardcoded_plan(self):
        data = analyze(self.demo())
        self.assertEqual({k:data["summary"][k] for k in ("networks","messages","sites","edges","neighbor_crc_valid")}, {"networks":1,"messages":72,"sites":4,"edges":9,"neighbor_crc_valid":54})
        net=data["networks"][0]
        self.assertEqual(net["key"],"LARGE:9")
        self.assertEqual(net["profile"],"hytera-experimental")
        self.assertEqual(net["plan"]["step_hz"],12500)
        self.assertEqual([(n["site"],n["channel"],n["tag"]) for n in net["nodes"]],[(1,101,"R"),(2,111,"R"),(3,131,"R"),(4,141,"P")])
        self.assertEqual(net["nodes"][-1]["freq_mhz"],"420.60000")
        self.assertEqual(net["nodes"][-1]["outgoing"],[])

    def test_passed_corrupt_neighbor_is_not_a_site(self):
        bad=bytearray(neighbor(1,99,150));bad[-1]^=1
        line="20260101 120020,PASSED,CC:1 HYTERA NEIGHBOR MSG:"+bad.hex().upper()
        data=analyze(self.capture(line),{"profile":"hytera"})
        self.assertNotIn(99,[n["site"] for n in data["networks"][0]["nodes"]])
        self.assertEqual(data["excluded"]["neighbor_crc_or_protection"],1)

    def test_filename_lcn_does_not_confirm_a_channel(self):
        data=analyze(self.capture(name="20260101_120000_420100000_Hz_LCN-999.log"),{"profile":"hytera"})
        self.assertIsNone(data["networks"][0]["nodes"][0]["channel"])

    def test_protected_vendor_word_is_evidence_not_traffic(self):
        body=bytearray.fromhex("F1083E10000093000195")
        frame=_finish(body)
        data=analyze(self.capture("20260101 120030,PASSED,CC:1 CSBK *UNKNOWN* HYTERA MSG:"+frame.hex().upper()),{"profile":"hytera"})
        self.assertEqual(data["networks"][0]["traffic"],[])
        word=data["protected_or_vendor_grants"][0]
        self.assertEqual((word["pf"],word["field12_not_a_verified_lcn"]),(1,993))

    def test_standard_grant_is_announced_not_received_traffic(self):
        body=bytearray.fromhex("B1000690000001000002")
        data=analyze(self.capture("20260101 120030,PASSED,CC:1 TALKGROUP VOICE CHANNEL GRANT MSG:"+_finish(body).hex().upper(),hytera=False),
                     {"profile":"standard","plan":{"first_lcn":101,"base_mhz":"420.1","step_khz":"12.5"}})
        t=data["networks"][0]["traffic"][0]
        self.assertEqual((t["channel"],t["tag"],t["freq_mhz"]),(105,"P","420.15000"))

    def test_mbc_not_validated_with_single_block_mask(self):
        line="20260101 120020,PASSED,CC:1 MULTI-BLOCK CSBK HEADER HYTERA MSG:"+neighbor(1,99,150).hex().upper()
        data=analyze(self.capture(line),{"profile":"hytera"})
        self.assertNotIn(99,[n["site"] for n in data["networks"][0]["nodes"]])
        self.assertEqual(data["excluded"]["mbc_not_assembled"],1)

    def test_inconsistent_manual_plan_does_not_override_observation(self):
        data=analyze(self.demo(),{"plan":{"first_lcn":101,"base_mhz":"430.1","step_khz":"12.5"}})
        net=data["networks"][0]
        self.assertEqual(net["plan"]["origin"],"inferred")
        self.assertTrue(any("contraddice" in w for w in net["warnings"]))

    def test_non_linear_or_negative_fit_is_rejected(self):
        self.assertIsNone(fit_plan([(1,420000000),(2,419987500)]))
        self.assertIsNone(fit_plan([(1,420000000),(2,420012500),(3,420040000)]))
        self.assertIsNone(fit_plan([(1,420000000),(1,421000000)]))

    def test_without_anchors_predicted_frequency_stays_unknown(self):
        data=analyze(self.capture(),{"profile":"hytera"})
        self.assertIsNone(data["networks"][0]["plan"])
        self.assertTrue(all(n["tag"]=="U" for n in data["networks"][0]["nodes"] if not n["received"]))

    def test_empty_or_events_only_is_not_a_network(self):
        path=self.root/"events.log"
        path.write_text('TIMESTAMP,EVENT,EVENT_ID\n2026,Group Call,1\n')
        with self.assertRaisesRegex(AnalysisError,"Nessun controllo"):
            analyze(path)

    def test_zip_is_not_extracted_and_report_escapes_payloads(self):
        buf=io.BytesIO()
        with zipfile.ZipFile(buf,"w") as z:
            z.writestr('../../escape_420100000_Hz_</script><img src=x>.log',self.capture().read_text())
        path=self.root/"untrusted.zip";path.write_bytes(buf.getvalue())
        data=analyze(path,{"profile":"hytera"})
        report=render_report(data)
        self.assertNotIn('</script><img src=x>',report)
        self.assertIn('\\u003c/script>',report)
        self.assertFalse((self.root.parent/'escape_420100000_Hz_').exists())

    def test_limits_and_options_errors(self):
        path=self.root/'large_line.log';path.write_text('x'*(MAX_LINE+1))
        with self.assertRaisesRegex(AnalysisError,"riga"):
            analyze(path)
        with self.assertRaisesRegex(AnalysisError,"Profilo"):
            analyze(self.demo(),{"profile":"other"})
        with self.assertRaisesRegex(AnalysisError,"manuale"):
            analyze(self.demo(),{"plan":{"first_lcn":1,"base_mhz":"bad","step_khz":12.5}})

    def test_bundle_contains_same_data_and_offline_report(self):
        data=analyze(self.demo());out=self.root/'result';write_bundle(data,out)
        with zipfile.ZipFile(out/'DMRAnalyzer_Rapporto.zip') as archive:
            self.assertIsNone(archive.testzip())
            self.assertEqual(json.loads(archive.read('Evidenze.json'))['summary']['edges'],9)
            html=archive.read('DMRAnalyzer_Report.html').decode()
            self.assertNotIn('src="http',html)
            self.assertNotIn('/*REPORT_',html)
            self.assertIn('LCN*',archive.read('Rete.txt').decode())
            self.assertIn('[P]',archive.read('Rete.txt').decode())

    def test_system_identity_keeps_model_in_key(self):
        self.assertEqual(fit_plan([(101,420100000),(111,420225000)])['step_hz'],12500)
        from dmranalyzer.analyzer import identity
        self.assertEqual(identity((2<<14)|(9<<10)|(7<<2)|3),('LARGE',9,7))
        self.assertEqual(identity((3<<14)|(1<<12)|(7<<2)|3),('HUGE',1,7))

    def test_multiple_networks_are_kept_separate(self):
        path=self.root/'networks.zip'
        with zipfile.ZipFile(path,'w') as archive:
            for network in (9,10):
                for site,k in ((1,101),(2,111),(3,131)):
                    hz=420100000+(k-101)*12500+(network-9)*10000000
                    lines=[]
                    for _ in range(4):
                        lines.append('20260101 120000,PASSED,CC:1 HYTERA ALOHA '+aloha(site,network).hex().upper())
                        for dst,idx in ((1,101),(2,111),(3,131),(4,141)):
                            if dst!=site:lines.append('20260101 120000,PASSED,CC:1 HYTERA NEIGHBOR MSG:'+neighbor(site,dst,idx,network).hex().upper())
                    archive.writestr(f'net{network}_capture_{hz}_Hz_test.log','\n'.join(lines))
        data=analyze(path)
        self.assertEqual([n['key'] for n in data['networks']],['LARGE:9','LARGE:10'])
        self.assertEqual([n['nodes'][-1]['freq_mhz'] for n in data['networks']],['420.60000','430.60000'])
        with self.assertRaisesRegex(AnalysisError,'più reti'):
            analyze(path,{'plan':{'first_lcn':101,'base_mhz':'420.1','step_khz':'12.5'}})


if __name__ == '__main__':
    unittest.main()
