import pathlib
import tempfile
import unittest
from dmranalyzer.analyzer import analyze
from dmranalyzer.demo import make_demo
from dmranalyzer.profiles import make_profiles

class ProfileTests(unittest.TestCase):
    def test_profile_preserves_network_relationships_and_unknown_credentials(self):
        with tempfile.TemporaryDirectory() as root:
            p=pathlib.Path(root)/'demo.zip';p.write_bytes(make_demo())
            d=analyze(p);profile=make_profiles(d);n=profile['networks'][0]
            self.assertEqual(n['key'],'LARGE:9');self.assertTrue(n['verified_topology'])
            self.assertEqual(n['registration']['own_radio_id'],None)
            self.assertIsNone(n['registration']['authentication_key_K']);self.assertIsNone(n['registration']['psn'])
            self.assertEqual(n['roip']['status'],'not_configured')
            site=next(s for s in n['sites'] if s['site']==1)
            self.assertEqual(site['access'][0]['par'],3)
            self.assertTrue(all(e['source']==1 for e in site['neighbors']))
            self.assertIn(40,site['talkgroups']);self.assertNotIn(164,site['talkgroups'])
            self.assertEqual(site['aloha_fids'],{104:6})

    def test_voice_key_id_is_not_used_for_registration(self):
        from test_census import events
        with tempfile.TemporaryDirectory() as root:
            p=pathlib.Path(root)/'events.log';p.write_text(events([{'DETAILS':'CHANNEL GRANT ENCRYPTION ALGORITHM:DMRA AES256 KEY:1'}]))
            d=analyze(p,{'event_network':'HUGE:1'});n=make_profiles(d)['networks'][0]
            self.assertEqual(n['voice_encryption_key_ids'][0]['key_id'],1)
            self.assertEqual(n['voice_encryption_key_ids'][0]['algorithm'],'DMRA AES256')
            self.assertIsNone(n['registration']['authentication_key_K'])
            self.assertFalse(n['verified_topology'])

    def test_motorola_families_are_trunk_networks_with_distinct_target_capabilities(self):
        from dmranalyzer.demo import make_motorola_demo
        with tempfile.TemporaryDirectory() as root:
            p=pathlib.Path(root)/'motorola.zip';p.write_bytes(make_motorola_demo())
            nets={n['protocol']:n for n in make_profiles(analyze(p))['networks']}
            self.assertEqual(len(nets),3)
            self.assertTrue(all(n['network_kind']=='trunk' for n in nets.values()))
            self.assertTrue(nets['CAPACITY_MAX']['native_radiofoundry_trunk'])
            self.assertFalse(nets['CAPACITY_PLUS']['native_radiofoundry_trunk'])
            self.assertFalse(nets['CONNECT_PLUS']['native_radiofoundry_trunk'])
            self.assertEqual(nets['CAPACITY_PLUS']['channel_numbering'],'LCN')
            self.assertEqual(nets['CAPACITY_PLUS']['native_channel_numbering'],'LSN')
            self.assertIsNone(nets['CAPACITY_PLUS']['network_id'])
            self.assertTrue(nets['CAPACITY_PLUS']['capture_group'].startswith('FILE-'))
            self.assertEqual(nets['CONNECT_PLUS']['channel_numbering'],'LCN')
