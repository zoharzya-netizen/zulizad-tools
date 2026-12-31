const CACHE = 'zulizad-inv-v4';
const ASSETS = ['./', './index.html', './styles.css', './app.js', './icon.svg', './icon-192.png', './icon-512.png', './manifest.json'];
const CDN_HOSTS = ['unpkg.com', 'fonts.googleapis.com', 'fonts.gstatic.com'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

function fetchWithTimeout(req, ms) {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('timeout')), ms);
    fetch(req).then((r) => { clearTimeout(t); resolve(r); }, (err) => { clearTimeout(t); reject(err); });
  });
}

self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  const url = new URL(e.request.url);
  const sameOrigin = url.origin === self.location.origin;
  const isCdn = CDN_HOSTS.some((h) => url.hostname === h || url.hostname.endsWith('.' + h));
  if (!sameOrigin && !isCdn) return;

  if (sameOrigin) {
    e.respondWith(
      caches.open(CACHE).then(async (cache) => {
        try {
          const res = await fetchWithTimeout(e.request, 3000);
          if (res && res.ok) cache.put(e.request, res.clone()).catch(() => {});
          return res;
        } catch {
          const cached = await cache.match(e.request);
          return cached || fetch(e.request);
        }
      })
    );
    return;
  }

  // CDN (html5-qrcode & fonts): cache for offline warehouse scanning
  e.respondWith(
    caches.open(CACHE).then(async (cache) => {
      const cached = await cache.match(e.request);
      const net = fetch(e.request).then((res) => {
        if (res && (res.ok || res.type === 'opaque')) {
          return cache.put(e.request, res.clone()).catch(() => {}).then(() => res);
        }
        return res;
      }).catch(() => cached);
      if (cached) {
        e.waitUntil(net);
        return cached;
      }
      return net;
    })
  );
});
