import csv
import io
import pathlib
import tempfile
import unittest
import zipfile

from dmranalyzer.analyzer import AnalysisError, analyze
from dmranalyzer.census import FileCensus
from dmranalyzer.demo import make_demo, aloha
from dmranalyzer.reports import exports, render_report
from test_mototrbo import csbk, row

FIELDS=('TIMESTAMP','EVENT','PROTOCOL','FROM','TO','CHANNEL_NUMBER','FREQUENCY','TIMESLOT','DETAILS','EVENT_ID')


def events(rows):
    out=io.StringIO(newline='');w=csv.DictWriter(out,FIELDS);w.writeheader()
    for r in rows:
        w.writerow({'TIMESTAMP':'2026:01:01:12:00:00','EVENT':'Group Call','PROTOCOL':'DMR',
                    'FROM':'1001','TO':'40','EVENT_ID':'call1',**r})
    return out.getvalue()


class CensusTests(unittest.TestCase):
    def setUp(self):
        self.temp=tempfile.TemporaryDirectory();self.root=pathlib.Path(self.temp.name)

    def tearDown(self):
        self.temp.cleanup()

    def capture(self, text, name='events.log'):
        p=self.root/name;p.write_text(text);return p

    def test_events_only_is_inventory_not_topology(self):
        d=analyze(self.capture(events([{}, {'TIMESTAMP':'2026:01:01:12:00:01'}, {'EVENT_ID':'call2'}])))
        n=d['networks'][0]
        self.assertEqual(n['key'],'UNASSIGNED');self.assertTrue(n['inventory_only'])
        self.assertEqual((n['nodes'],n['edges'],n['plan']),([],[],None))
        radio=next(r for r in n['census']['all'] if r['kind']=='radio')
        tg=next(r for r in n['census']['all'] if r['kind']=='talkgroup')
        self.assertEqual((radio['id'],radio['observations'],radio['event_records']),(1001,3,2))
        self.assertEqual((tg['id'],tg['sites']),(40,[None]))
        self.assertEqual(radio['first_seen'],'2026-01-01 12:00:00')
        self.assertEqual(radio['last_seen'],'2026-01-01 12:00:01')

    def test_id_and_tg_namespaces_and_unknown_destinations(self):
        d=analyze(self.capture(events([{}, {'EVENT':'Private Call'}, {'EVENT':'Data Call','TO':'99'},
                                            {'EVENT':'Data Packet','TO':'','DETAILS':'TO:88 UNKNOWN PACKET GROUP'}])))
        rows=d['networks'][0]['census']['all']
        self.assertIn(('radio',40),[(r['kind'],r['id']) for r in rows])
        self.assertIn(('talkgroup',40),[(r['kind'],r['id']) for r in rows])
        self.assertEqual({r['id'] for r in rows if r['kind']=='destination'},{88,99})

    def test_all_view_deduplicates_between_sites_and_keeps_networks_separate(self):
        p=self.root/'sites.zip'
        with zipfile.ZipFile(p,'w') as z:
            for name in ('site1.log','site2.log','other.log'):z.writestr(name,events([{}]))
        options={'source_bindings':[{'pattern':'site1.log','network':'HUGE:1','site':1},
                                    {'pattern':'site2.log','network':'HUGE:1','site':2},
                                    {'pattern':'other.log','network':'HUGE:2','site':1}]}
        d=analyze(p,options)
        n=next(n for n in d['networks'] if n['key']=='HUGE:1')
        self.assertEqual(n['census']['summary']['radio_ids'],1)
        r=next(r for r in n['census']['all'] if r['kind']=='radio')
        self.assertEqual((r['sites'],r['event_records']),( [1,2],2))
        self.assertEqual(len(n['census']['by_site']['1']),2)
        self.assertEqual(len(d['networks']),2)

    def test_standard_and_custom_all_call_are_network_scoped_and_observed_only(self):
        p=self.root/'calls.zip'
        with zipfile.ZipFile(p,'w') as z:
            for name in ('one.log','two.log'):
                z.writestr(name,events([{'TO':str(n),'EVENT_ID':str(n)} for n in (16777213,16777214,16777215,9999)]
                                      +[{'EVENT':'Private Call','TO':'9999','EVENT_ID':'private'}]))
        options={'source_bindings':[{'pattern':'one.log','network':'HUGE:1','site':1}, {'pattern':'two.log','network':'HUGE:2','site':1}],
                 'all_calls':[{'network':'HUGE:1','id':9999,'label':'Generale personalizzata'},
                              {'network':'HUGE:1','id':12345,'label':'Mai osservata'}]}
        d=analyze(p,options)
        one=next(n for n in d['networks'] if n['key']=='HUGE:1')['census']
        two=next(n for n in d['networks'] if n['key']=='HUGE:2')['census']
        self.assertEqual(one['summary']['all_calls'],4);self.assertEqual(two['summary']['all_calls'],3)
        self.assertEqual([r['id'] for r in one['all'] if r['classification']=='all_call_custom'],[9999])
        self.assertEqual(next(r for r in one['all'] if r['id']==9999 and r['kind']=='radio')['classification'],'radio')
        self.assertNotIn(12345,[r['id'] for r in one['all']])

    def test_demo_attributes_events_to_verified_sites(self):
        p=self.root/'demo.zip';p.write_bytes(make_demo());d=analyze(p)
        self.assertEqual(len(d['networks']),1)
        c=d['networks'][0]['census']
        r=next(r for r in c['all'] if r['kind']=='radio' and r['id']==1001)
        self.assertEqual(r['sites'],[1,2]);self.assertEqual(r['event_records'],3)
        self.assertEqual(c['summary']['all_calls'],1)
        self.assertEqual(r['attribution'],['received_frequency'])

    def test_same_frequency_on_two_networks_keeps_events_unassigned(self):
        p=self.root/'ambiguous.zip'
        with zipfile.ZipFile(p,'w') as z:
            for net in (9,10):
                text='\n'.join(row('HYTERA ALOHA',aloha(1,net).hex().upper()) for _ in range(4))
                z.writestr(f'net{net}_420100000_Hz_decoded.log',text)
            z.writestr('capture_420100000_Hz_call_events.log',events([{}]))
        d=analyze(p)
        u=next(n for n in d['networks'] if n['key']=='UNASSIGNED')
        self.assertEqual(u['census']['summary']['radio_ids'],1)
        self.assertTrue(all(not n['census']['all'] for n in d['networks'] if n['key']!='UNASSIGNED'))

    def test_manual_binding_cannot_override_verified_source(self):
        text='\n'.join(row('HYTERA ALOHA',aloha(1).hex().upper()) for _ in range(4))
        p=self.capture(text,'capture_420100000_Hz_decoded.log')
        with self.assertRaisesRegex(AnalysisError,'conflitto'):
            analyze(p,{'source_bindings':[{'pattern':'*','network':'HUGE:1','site':6}]})

    def test_typed_csbk_addresses_use_crc_and_do_not_parse_protected_noise(self):
        aloha=csbk(25,16,[(40,16,(3<<14)|(1<<12)|(6<<2)|3)])
        group=csbk(49,0,[(16,12,428),(32,24,164),(56,24,1234)])
        private=csbk(48,0,[(16,12,428),(32,24,164),(56,24,1234)])
        protected=csbk(49,0,[(32,24,9999),(56,24,4321)],protected=True)
        bad=group[:-1]+('0' if group[-1]!='0' else '1')
        lines=[row('CSBK CAPACITY-MAX ALOHA',aloha)]*4+[row('TALKGROUP VOICE CHANNEL GRANT',group),row('PRIVATE VOICE CHANNEL GRANT',private),row('CSBK CHANNEL GRANT',protected),row('CSBK CHANNEL GRANT',bad)]
        d=analyze(self.capture('\n'.join(lines),'capture_420506250_Hz_decoded.log'))
        rows=d['networks'][0]['census']['all']
        self.assertEqual({(r['kind'],r['id']) for r in rows},{('radio',1234),('radio',164),('talkgroup',164)})
        self.assertTrue(all('decoded_crc16' in r['sources'] for r in rows))
        self.assertTrue(all(r['sites']==[6] for r in rows))

    def test_flc_decoder_passed_is_explicitly_not_rechecked(self):
        text='20260101 120000,PASSED,FLC GROUP VOICE CHANNEL USER FM:1001 TO:40'
        d=analyze(self.capture(text))
        rows=d['networks'][0]['census']['all']
        self.assertEqual(rows[0]['evidence'][0]['integrity'],'decoder_passed_not_rechecked')
        self.assertTrue(all(not r['export_default'] for r in rows))
        self.assertTrue(all(r['evidence_level']=='unconfirmed_decoder' for r in rows))
        repeated=analyze(self.capture('\n'.join([text]*3)))['networks'][0]['census']['all']
        self.assertTrue(all(r['export_default'] and r['evidence_level']=='repeated_decoder' for r in repeated))
        with self.assertRaises(AnalysisError):analyze(self.capture(text.replace('PASSED','FAILED')))

    def test_compressed_advantage_fields_are_not_full_tg_ids(self):
        f=FileCensus('x',None)
        from dmranalyzer.analyzer import crc_valid
        f.decoded(row('CSBK CAP-MAX UPDATE',csbk(34,16,[(16,12,428),(28,10,555)])),1,'PASSED',crc_valid)
        self.assertEqual(f.entries,{})

    def test_compressed_event_and_flc_destinations_do_not_become_duplicate_raw_tgs(self):
        from dmranalyzer.analyzer import crc_valid
        f=FileCensus('synthetic',None)
        for target in ('', '6823744(c)', '6823744'):
            f.event({'EVENT':'Group Call','PROTOCOL':'DMR','FROM':'1234','TO':target,
                     'DETAILS':'TO:6823744(c) CHANNEL GRANT'},1)
        f.decoded('20260101 120000,PASSED,FLC GROUP VOICE CHANNEL USER FM:1234 TO:6823744(c)',2,'PASSED',crc_valid)
        raw=csbk(49,0,[(16,12,24),(32,24,9990050),(56,24,1234)])
        f.decoded(row('TALKGROUP VOICE CHANNEL GRANT',raw),3,'PASSED',crc_valid)
        self.assertEqual({(k[0],k[1]) for k in f.entries},{('radio',1234),('talkgroup',9990050)})
        self.assertEqual(f.ignored['compressed_destination'],4)

    def test_grant_opcodes_preserve_voice_data_and_individual_group_namespaces(self):
        from dmranalyzer.analyzer import crc_valid
        for op in range(48,57):
            with self.subTest(op=op):
                f=FileCensus('synthetic',None)
                raw=csbk(op,0,[(16,12,14),(32,24,123),(56,24,456)])
                f.decoded(row('CSBK CHANNEL GRANT',raw),1,'PASSED',crc_valid)
                expected='talkgroup' if op in (49,50,52,56) else 'radio'
                self.assertEqual({(k[0],k[1]) for k in f.entries},{('radio',456),(expected,123)})

    def test_flc_explicit_crc_error_never_becomes_contact_evidence(self):
        from dmranalyzer.analyzer import crc_valid
        f=FileCensus('synthetic',None)
        f.decoded('20260101 120000,PASSED,FLC GROUP VOICE CHANNEL USER FM:123 TO:456 [CRC-ERROR]',1,'PASSED',crc_valid)
        self.assertEqual(f.entries,{})

    def test_non_dmr_and_zero_addresses_are_not_censused(self):
        with self.assertRaises(AnalysisError):analyze(self.capture(events([{'PROTOCOL':'P25'},{'FROM':'0','TO':'0'}])))

    def test_conflicting_bindings_and_invalid_options_are_errors(self):
        p=self.capture(events([{}]))
        for options in ({'source_bindings':[{'pattern':'*','network':'HUGE:1','site':1},{'pattern':'*','network':'HUGE:2','site':2}]},
                        {'all_calls':[{'network':'HUGE:1','id':0}]}, {'event_network':'anything'},
                        {'source_bindings':[{'pattern':'*','network':'HUGE:1','site':-1}]}):
            with self.assertRaises(AnalysisError):analyze(p,options)

    def test_export_has_all_and_site_views_and_escapes_labels(self):
        d=analyze(self.capture(events([{}])),{'source_bindings':[{'pattern':'*','network':'HUGE:1','site':1}],
                         'all_calls':[{'network':'HUGE:1','id':40,'label':'=CMD();</script><img src=x>'}]})
        files=exports(d)
        self.assertIn('Radio_ID.csv',files);self.assertIn('Talkgroup.csv',files);self.assertIn('Destinazioni.csv',files)
        self.assertIn('HUGE:1;ALL;',files['Talkgroup.csv']);self.assertIn('HUGE:1;Site 1;',files['Talkgroup.csv'])
        self.assertIn("'=CMD()",files['Talkgroup.csv'])
        self.assertNotIn('</script><img src=x>',render_report(d))


if __name__=='__main__':unittest.main()
