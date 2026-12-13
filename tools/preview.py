"""Preview only on the local loopback interface. Use the Worker for production."""
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit
import json
import mimetypes
import os
import re
import sys

prefix = '/triumph/daytona-675r/2014/'
OUT = Path('out').resolve()
FILM_REVIEW = Path('.local/film-review').resolve()


class Handler(SimpleHTTPRequestHandler):
    review_keys = frozenset()

    def resolve_allowlisted_file(self, url):
        """Resolve a URL only when its exact relative key is in files.json."""
        path = urlsplit(url).path
        if path in ('/', '/index.html'):
            key = 'garage.html'
        elif path.startswith(prefix):
            key = path[len(prefix):] or 'index.html'
        else:
            return None

        if self.review_keys:
            if key in ('media.js', 'bench.js'):
                return FILM_REVIEW / key
            if key == 'bench.css':
                return Path('public/bench.css').resolve()
            clip = re.fullmatch(r'media/guides/([a-z][a-z0-9-]*)/(off|on)\.mp4', key)
            if clip and clip[1] in self.review_keys:
                base = Path('render/guides').resolve()
                target = (base / clip[1] / (clip[2]+'.mp4')).resolve()
                if target.is_relative_to(base) and target.is_file():
                    return target
                return None

        try:
            files = json.loads((OUT / 'files.json').read_text(encoding='utf-8'))
        except (OSError, json.JSONDecodeError):
            return None
        if key not in files:
            return None

        target = (OUT / key).resolve()
        try:
            target.relative_to(OUT)
        except ValueError:
            return None
        return target if target.is_file() else None

    def translate_path(self, url):
        # Keep SimpleHTTPRequestHandler's path hooks compatible, while every
        # request is resolved through the same exact files.json allowlist.
        return str(self.resolve_allowlisted_file(url) or (OUT / 'not-found'))

    def send_head(self):
        target = self.resolve_allowlisted_file(self.path)
        if target is None:
            self.send_error(404, 'File is not in the local preview allowlist')
            return None

        size = target.stat().st_size
        range_header = self.headers.get('Range')
        start, end, status = 0, size - 1, 200
        if range_header is not None:
            match = re.fullmatch(r'bytes=(\d*)-(\d*)', range_header.strip())
            if not match or (not match.group(1) and not match.group(2)) or size == 0:
                return self.range_not_satisfiable(size)
            first, last = match.groups()
            if not first:
                suffix = int(last)
                if suffix <= 0:
                    return self.range_not_satisfiable(size)
                start = max(0, size - suffix)
            else:
                start = int(first)
                if start >= size:
                    return self.range_not_satisfiable(size)
                end = min(size - 1, int(last)) if last else size - 1
                if end < start:
                    return self.range_not_satisfiable(size)
            status = 206

        length = max(0, end - start + 1)
        self.send_response(status)
        mime = {'.webp': 'image/webp', '.gz': 'application/octet-stream'}.get(target.suffix)
        self.send_header('Content-Type', mime or mimetypes.guess_type(str(target))[0] or 'application/octet-stream')
        self.send_header('Accept-Ranges', 'bytes')
        self.send_header('Content-Length', str(length))
        if status == 206:
            self.send_header('Content-Range', f'bytes {start}-{end}/{size}')
        self.end_headers()

        if self.command == 'HEAD':
            return None
        stream = target.open('rb')
        stream.seek(start)
        self._range_remaining = length
        return stream

    def range_not_satisfiable(self, size):
        self.send_response(416)
        self.send_header('Content-Range', f'bytes */{size}')
        self.send_header('Content-Length', '0')
        self.end_headers()
        return None

    def do_GET(self):
        stream = self.send_head()
        if stream is None:
            return
        try:
            remaining = self._range_remaining
            while remaining:
                block = stream.read(min(64 * 1024, remaining))
                if not block:
                    break
                self.wfile.write(block)
                remaining -= len(block)
        finally:
            stream.close()

    def do_HEAD(self):
        self.send_head()


if __name__ == '__main__':
    if '--side' in sys.argv:
        OUT = Path('.local/side-release').resolve()
        prefix += 'side/'
    if '--films' in sys.argv:
        Handler.review_keys = frozenset(json.loads((FILM_REVIEW / 'keys.json').read_text(encoding='utf-8')))
    port = int(os.environ.get('PITGUIDE_PORT', '8031' if Handler.review_keys else '8000'))
    print(f'http://127.0.0.1:{port}/')
    ThreadingHTTPServer(('127.0.0.1', port), Handler).serve_forever()
