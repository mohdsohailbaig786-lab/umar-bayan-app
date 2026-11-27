const VERSION = 'umar-bayan-v1';
const SHELL_CACHE = VERSION;
const AUDIO_CACHE = 'umar-bayan-audio';
const AUDIO_PATH = 'audio/umar-bayan.mp3';
const SHELL = [
  './',
  'index.html',
  'css/style.css',
  'js/app.js',
  'data/chapters.json',
  'data/lines.json',
  'manifest.json',
  'icon.svg',
  'fonts/NotoNastaliqUrdu.woff2'
];

const SCOPE = self.registration.scope;
const AUDIO_URL = new URL(AUDIO_PATH, SCOPE).href;
const AUDIO_PATHNAME = new URL(AUDIO_PATH, SCOPE).pathname;

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(SHELL_CACHE)
      .then((c) => c.addAll(SHELL.map((p) => new URL(p, SCOPE).href)))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(
      keys.filter((k) => k.startsWith('umar-bayan-v') && k !== SHELL_CACHE).map((k) => caches.delete(k))
    );
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname === AUDIO_PATHNAME) {
    event.respondWith(audioResponse(req));
    return;
  }
  event.respondWith(networkFirst(req));
});

async function networkFirst(req) {
  const cache = await caches.open(SHELL_CACHE);
  try {
    const res = await fetch(req);
    if (res && res.ok) {
      cache.put(req, res.clone()).catch(() => {});
    }
    return res;
  } catch (err) {
    const hit = await cache.match(req);
    if (hit) return hit;
    if (req.mode === 'navigate') {
      const home = await cache.match(new URL('index.html', SCOPE).href);
      if (home) return home;
    }
    throw err;
  }
}

function rangeError(size) {
  return new Response(null, {
    status: 416,
    headers: { 'Content-Range': 'bytes */' + size, 'Accept-Ranges': 'bytes' }
  });
}

async function audioResponse(req) {
  const cache = await caches.open(AUDIO_CACHE);
  const hit = await cache.match(AUDIO_URL);
  if (!hit) return fetch(req);

  const blob = await hit.blob();
  const size = blob.size;
  const range = req.headers.get('range');

  if (!range) {
    return new Response(blob, {
      status: 200,
      headers: {
        'Content-Type': 'audio/mpeg',
        'Content-Length': String(size),
        'Accept-Ranges': 'bytes'
      }
    });
  }

  const m = /^bytes=(\d*)-(\d*)$/.exec(range.trim());
  if (!m || (m[1] === '' && m[2] === '')) return rangeError(size);

  let start;
  let end;
  if (m[1] === '') {
    const n = parseInt(m[2], 10);
    if (!n) return rangeError(size);
    start = Math.max(0, size - n);
    end = size - 1;
  } else {
    start = parseInt(m[1], 10);
    end = m[2] === '' ? size - 1 : Math.min(parseInt(m[2], 10), size - 1);
  }
  if (!(start >= 0) || start >= size || end < start) return rangeError(size);

  const part = blob.slice(start, end + 1, 'audio/mpeg');
  return new Response(part, {
    status: 206,
    headers: {
      'Content-Type': 'audio/mpeg',
      'Content-Length': String(end - start + 1),
      'Content-Range': 'bytes ' + start + '-' + end + '/' + size,
      'Accept-Ranges': 'bytes'
    }
  });
}
