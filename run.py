"""Run ConnectoLab on this computer using Python 3.10+ and the standard library."""
import argparse
import gzip
import json
import mimetypes
import re
import threading
import webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit

from local_data import Contacts, Skeletons

ROOT = Path(__file__).resolve().parent
WEB = ROOT / 'docs'
ID = r'(720575940[0-9]{9})'


class Handler(BaseHTTPRequestHandler):
    def log_message(self, fmt, *args):
        if args and str(args[0]).startswith('GET /api/status'):
            return
        super().log_message(fmt, *args)

    def reply(self, data, mime='application/json', code=200):
        if not isinstance(data, bytes):
            data = json.dumps(data, separators=(',', ':'), allow_nan=False).encode()
        self.send_response(code)
        self.send_header('Content-Type',mime)
        self.send_header('Cache-Control','no-store' if self.path.startswith('/api/') else 'no-cache')
        self.send_header('X-Content-Type-Options','nosniff')
        self.send_header('Cross-Origin-Resource-Policy','same-origin')
        if mime=='application/json' and len(data)>4096 and 'gzip' in self.headers.get('Accept-Encoding',''):
            data = gzip.compress(data, compresslevel=2)
            self.send_header('Content-Encoding','gzip')
        self.send_header('Content-Length',str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def allowed(self):
        host = f'127.0.0.1:{self.server.server_port}'
        return self.headers.get('Host') == host and self.headers.get('Origin','http://'+host) == 'http://'+host

    def do_POST(self):
        if not self.allowed() or self.path != '/api/build' or self.headers.get('X-Fly-Lab') != 'index':
            return self.reply({'error':'Invalid local index request'},code=403)
        self.server.contacts.start()
        self.reply(self.server.contacts.info)

    def do_GET(self):
        if not self.allowed():
            return self.reply({'error':'Open the local address from the launcher.'},code=403)
        path = urlsplit(self.path).path
        swc, table = self.server.skeletons, self.server.contacts
        try:
            if path == '/api/status':
                return self.reply(dict(skeletons=len(swc.members), loading=swc.loading, issue=swc.error, contacts=table.info))
            if path == '/api/centres' and table.manifest:
                return self.reply((table.destination/'centres.bin').read_bytes(), 'application/octet-stream')
            cell = re.fullmatch('/api/cell/'+ID, path)
            if cell:
                return self.reply(dict(root=cell[1], nodes=swc.read(cell[1])))
            pair = re.fullmatch('/api/contacts/'+ID+'/'+ID, path)
            if pair:
                return self.reply(dict(pre=pair[1],post=pair[2],sites=table.pair(pair[1],pair[2])))
            if path == '/':
                path = '/index.html'
            if re.fullmatch(r'/(?:index\.html|guide\.html|assets/[a-zA-Z0-9_-]+\.(?:js|css|png|webp)|README\.md|GITHUB-PAGES\.md)',path):
                file = WEB / path[1:]
                if file.is_file():
                    mime = {'.js':'text/javascript','.css':'text/css','.md':'text/plain; charset=utf-8'}.get(file.suffix)
                    return self.reply(file.read_bytes(), mime or mimetypes.guess_type(path)[0] or 'application/octet-stream')
            self.reply({'error':'File unavailable'},code=404)
        except (BrokenPipeError, ConnectionResetError):
            pass
        except Exception as exc:
            self.reply({'error':str(exc)}, code=404 if isinstance(exc,KeyError) else 422)


def make_server(folder, cache, port=0):
    server = ThreadingHTTPServer(('127.0.0.1',port), Handler)
    server.contacts = Contacts(folder, cache)
    server.skeletons = Skeletons(folder)
    threading.Thread(target=server.skeletons.load, daemon=True).start()
    return server


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--data',type=Path,default=ROOT/'flywire')
    parser.add_argument('--cache',type=Path,default=ROOT/'.fly-lab-cache')
    parser.add_argument('--choose',action='store_true',help='Choose your local FlyWire folder in a dialog')
    parser.add_argument('--port',type=int,default=0)
    parser.add_argument('--no-browser',action='store_true')
    args = parser.parse_args()
    if args.choose:
        try:
            from tkinter import Tk, filedialog
            picker=Tk()
            picker.withdraw()
            chosen=filedialog.askdirectory(title='Select the folder with the skeleton ZIP and Princeton table')
            picker.destroy()
        except Exception as exc:
            print(f'Folder picker unavailable ({exc}).')
            chosen=input('Paste the path to your FlyWire folder, then press Enter: ').strip().strip('"')
        if chosen:
            args.data=Path(chosen)
    print('Reading local files in',args.data.resolve())
    with make_server(args.data.resolve(),args.cache.resolve(),args.port) as server:
        url=f'http://127.0.0.1:{server.server_port}/'
        print(f'Open {url}\nKeep this window open. Press Ctrl+C to stop.',flush=True)
        if not args.no_browser:
            webbrowser.open(url)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__=='__main__':
    main()
