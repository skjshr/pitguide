"""Preview only on the local loopback interface. Use the Worker for production."""
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit
import json
files = json.loads(Path('files.json').read_text())
prefix = '/triumph/daytona-675r/2014/'
class Handler(SimpleHTTPRequestHandler):
    def translate_path(self, url):
        path = urlsplit(url).path
        key = 'garage.html' if path in ('/', '/index.html') else (path[len(prefix):] or 'index.html') if path.startswith(prefix) else ''
        return str(Path('out') / (key if key in files else 'not-found'))
if __name__ == '__main__':
    print('http://127.0.0.1:8000/')
    ThreadingHTTPServer(('127.0.0.1', 8000), Handler).serve_forever()
