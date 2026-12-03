"""Tiny artificial coordinates. No user data or external download is needed."""
import csv
import gzip
import json
import struct
import tempfile
import threading
import time
import unittest
from pathlib import Path
from urllib.error import HTTPError
from urllib.request import Request, urlopen
from zipfile import ZipFile, ZIP_DEFLATED

from local_data import Contacts, Skeletons, COORDS, parse_swc, suffix_parser
from run import make_server

A, B = '720575940000000007', '720575940999999999'
SKELETON = b'# test\n35 3 1 2 3 .05 15\n15 1 6 6 6 .12 -1\n20 2 1 2 3 .1 15\n'
TABLE = 'fafb_v783_princeton_synapse_table.csv.gz'
ZIP = 'sk_lod1_783_healed.zip'
XYZ = [1000, 2000, 3000, 1050, 2005, 3021, 1100, 2010, 3050]


def write_example(folder, a=A, b=B):
    with ZipFile(folder / ZIP, 'w', ZIP_DEFLATED, allowZip64=True) as z:
        with z.open('healed/' + a + '.swc','w',force_zip64=True) as f:
            f.write(SKELETON)
        z.writestr('healed/' + b + '.swc.gz',gzip.compress(SKELETON))
        z.writestr('metadata.txt',b'Synthetic')
    with gzip.open(folder / TABLE,'wt',newline='') as f:
        writer=csv.writer(f)
        writer.writerow(COORDS+['size','pre_root_id_720575940','post_root_id_720575940','neuropil'])
        for pre,post,size in [(a,b,65),(a,b,77),(b,a,87),(a,a,50)]:
            writer.writerow(XYZ+[size,int(pre[9:]),int(post[9:]),'AL_L'])


class LocalTests(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.folder=Path(self.tmp.name)
        self.cache=self.folder/'cache'
        write_example(self.folder)

    def test_branch_ids_and_errors(self):
        rows=parse_swc(SKELETON.decode().splitlines())
        self.assertEqual(rows[0],[1.,2.,3.,.05,1])
        self.assertEqual(rows[1][4],-1)
        with self.assertRaises(ValueError):
            parse_swc(['1 2 3 4 nan 6 -1'])
        with self.assertRaises(ValueError):
            parse_swc(['1 1 0 0 0 1 123'])
        self.assertEqual(parse_swc(['0 0 0 0 0 1 -1','3 3 1 1 1 1 0'])[1][4],0)

    def test_archived_or_extracted(self):
        sk=Skeletons(self.folder)
        sk.load()
        self.assertEqual(len(sk.members),2)
        self.assertEqual(sk.read(A),sk.read(B))
        sk.archive.close()
        (self.folder/ZIP).unlink()
        (self.folder/(A+'.swc')).write_bytes(SKELETON)
        sk=Skeletons(self.folder)
        sk.load()
        self.assertEqual(sk.read(A)[2][4],1)
        with self.assertRaises(KeyError):
            sk.read(B)

    def test_directed_pairs_cache_and_units(self):
        t=Contacts(self.folder,self.cache)
        t.build()
        self.assertEqual(t.info['state'],'ready',t.info)
        self.assertEqual(t.info['rows'],4)
        self.assertEqual(t.pair(A,B)[0],[1.,2.,3.,1.05,2.005,3.021,1.1,2.01,3.05,65,'AL_L'])
        self.assertEqual([s[9] for s in t.pair(A,B)],[65,77])
        self.assertEqual(t.pair(B,A)[0][9],87)
        self.assertEqual(t.pair(A,A)[0][9],50)
        self.assertFalse(t.pair(B,B))
        cached=Contacts(self.folder,self.cache)
        self.assertEqual(cached.info,t.info)
        cells=list(struct.iter_unpack('<Ifff',(t.destination/'centres.bin').read_bytes()))
        self.assertEqual({c[0] for c in cells},{7,999999999})
        self.assertAlmostEqual(cells[0][1],1.04,5)
        self.assertEqual(suffix_parser('pre_root_id')(B),999999999)
        with self.assertRaises(ValueError):
            suffix_parser('pre_root_id')('7')

    def test_bad_header_never_published(self):
        with gzip.open(self.folder/TABLE,'wt') as f:
            f.write('pre_root_id,wrong_header\n1,2\n')
        t=Contacts(self.folder,self.cache);t.build()
        self.assertEqual(t.info['state'],'error')
        self.assertFalse(t.destination.exists())

    def test_http(self):
        with make_server(self.folder,self.cache) as server:
            worker=threading.Thread(target=server.serve_forever,daemon=True);worker.start()
            origin='http://127.0.0.1:'+str(server.server_port)
            def fetch(path,post=False):
                req=Request(origin+path,method='POST' if post else 'GET',
                            headers={'X-Fly-Lab':'index'} if post else {})
                with urlopen(req,timeout=10) as response:
                    return response.read()
            try:
                self.assertIn(b'Brain explorer',fetch('/'))
                self.assertIn(b'FlyAnatomy',fetch('/assets/app.js'))
                self.assertIn(b'chartRow',fetch('/assets/style.css'))
                fetch('/api/build',True)
                for _ in range(125):
                    status=json.loads(fetch('/api/status'))
                    if not status['loading'] and status['contacts']['state']=='ready':
                        break
                    time.sleep(.02)
                self.assertEqual(status['skeletons'],2)
                self.assertEqual(len(fetch('/api/centres')),32)
                self.assertEqual(json.loads(fetch('/api/cell/'+A))['nodes'][0][4],1)
                self.assertEqual(len(json.loads(fetch('/api/contacts/'+A+'/'+B))['sites']),2)
                with self.assertRaises(HTTPError):
                    fetch('/api/cell/720575940000000008')
            finally:
                server.shutdown();worker.join()
                if server.skeletons.archive:
                    server.skeletons.archive.close()


if __name__=='__main__':
    unittest.main()
