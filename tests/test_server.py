import http.client
import json
import tempfile
import threading
import unittest

from dmranalyzer.demo import make_demo
from dmranalyzer.server import AnalyzerServer


class ServerTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.temp=tempfile.TemporaryDirectory()
        cls.server=AnalyzerServer(('127.0.0.1',0),cls.temp.name)
        cls.thread=threading.Thread(target=cls.server.serve_forever,daemon=True)
        cls.thread.start()

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown();cls.server.server_close();cls.thread.join();cls.temp.cleanup()

    def request(self,method,path,body=None,headers=None):
        conn=http.client.HTTPConnection('127.0.0.1',self.server.server_port,timeout=10)
        conn.request(method,path,body,headers or {})
        response=conn.getresponse();data=response.read();status=response.status;conn.close()
        return status,data

    def test_upload_to_downloadable_report(self):
        status,body=self.request('POST','/api/analyze',make_demo(),{'X-Upload-Name':'demo.zip','X-Analysis-Options':'{"profile":"auto"}'})
        self.assertEqual(status,200,body)
        result=json.loads(body)
        self.assertEqual(result['summary']['sites'],4)
        status,report=self.request('GET',result['report_url'])
        self.assertEqual(status,200)
        self.assertIn(b'Pacchetto completo ZIP',report)

    def test_cross_origin_upload_is_refused(self):
        status,_=self.request('POST','/api/analyze',b'x',{'Origin':'https://example.invalid'})
        self.assertEqual(status,403)

    def test_error_is_readable_without_internal_trace(self):
        status,body=self.request('POST','/api/analyze',b'not a log',{'X-Upload-Name':'empty.log'})
        self.assertEqual(status,400)
        self.assertIn('Nessun controllo',json.loads(body)['error'])
        self.assertNotIn(b'Traceback',body)

    def test_unknown_report_and_static_routes(self):
        self.assertEqual(self.request('GET','/reports/../../README.md')[0],404)
        for path in ('/','/style.css','/app.js','/demo.zip','/health'):
            self.assertEqual(self.request('GET',path)[0],200,path)
