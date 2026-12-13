import { createHash } from 'node:crypto'
import { readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'

import { offlineFiles } from './assets.mjs'

export async function writeOfflineWorker(preview = false, options = {}) {
  const {scope = '/triumph/daytona-675r/2014/', out='out', assets=offlineFiles, cachePrefix='pitguide-daytona675r-2014-'} = options
  const files = ['./', ...assets.map(file => './' + file)]

  const media = await readFile(path.join(out,'media/chapters.json'),'utf8').catch(e=>{
    if(e.code!=='ENOENT')throw e
    return 'null'
  })
  const collection=options.collection?'window.pitCollection='+JSON.stringify(options.collection)+';\n':''
  const movies = JSON.parse(media)
  if (options.previews) movies.previews = options.previews
  await writeFile(path.join(out,'media.js'),'window.pitMovies='+JSON.stringify(movies)+';\n'+collection)
  if (preview) files.push('./media/preview.webp')
  const hash = createHash('sha256')
  for (const url of files) {
    if (url === './') continue
    const source = path.join(out, url.slice(2))
    const bytes = await readFile(source)
    hash.update(url)
    hash.update('\0')
    hash.update(bytes)
    hash.update('\0')
  }
  const cacheName = `${cachePrefix}${hash.digest('hex').slice(0, 20)}`

  const source = `// Generated at build time from the contents of the allowlisted files.
const CACHE = ${JSON.stringify(cacheName)};
const CACHE_PREFIX = ${JSON.stringify(cachePrefix)};
const SCOPE = ${JSON.stringify(scope)};
const FILES = ${JSON.stringify(files)};
const CACHE_URLS = FILES.map(file => new URL(file, self.registration.scope).href);

self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(CACHE_URLS)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    // Switch open tabs before retiring the cache their old worker still uses.
    await self.clients.claim();
    const keys = await caches.keys();
    await Promise.all(keys.filter(key => key.startsWith(CACHE_PREFIX) && key !== CACHE)
      .map(key => caches.delete(key)));
  })());
});

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET' || request.headers.has('Range')) return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || !url.pathname.startsWith(SCOPE)) return;
  const relative = url.pathname.slice(SCOPE.length);
  const file = relative ? './' + relative : './';
  if (!FILES.includes(file)) return;
  const key = new URL(file, self.registration.scope).href;
  // An in-flight read from a retired worker must never re-create its cache.
  event.respondWith(caches.match(key, {cacheName: CACHE}).then(cached => cached || fetch(request)));
});
`

  await writeFile(path.join(out, 'sw.js'), source)
  process.stdout.write(`Generated ${out}/sw.js (${cacheName}; ${files.length} URLs; scope ${scope})\n`)
}
