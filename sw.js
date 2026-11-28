// FernHeart Assets service worker：網路優先，離線時退回快取（含最近一次的 data/stocks.js）
// 全部使用相對路徑，因此部署在子路徑（如 GitHub Pages 的 /專案名/）也能運作
const CACHE = 'fernheart-v4';
const SHELL = ['./', './index.html', './style.css', './app.js', './manifest.json', './icon-192.png', './icon-512.png', './data/stocks.js'];
self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => Promise.all(SHELL.map(u => c.add(u).catch(() => {})))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const r = e.request, u = new URL(r.url);
  if (r.method !== 'GET' || u.origin !== location.origin) return;
  const key = u.origin + u.pathname;   // 忽略 ?t= 參數，避免快取越積越多
  e.respondWith(
    fetch(r).then(res => {
      if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(key, copy)); }
      return res;
    }).catch(() => caches.match(key).then(m => m || (r.mode === 'navigate' ? caches.match(new URL('./index.html', self.registration.scope).href) : Response.error())))
  );
});
