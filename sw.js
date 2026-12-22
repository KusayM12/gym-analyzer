const CACHE = 'aicoach-v2';
const APP = ['./', 'index.html', 'analysis.js?v=2.3', 'manifest.json', 'icon-192.png', 'icon-512.png'];
self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(APP)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', e => {
  const req = e.request;
  if(req.method !== 'GET') return;
  const url = new URL(req.url);
  const library = url.hostname === 'cdn.jsdelivr.net' || url.hostname === 'storage.googleapis.com';
  const own = url.origin === location.origin;
  if(!library && !own) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const hit = await cache.match(req);
    if(library && hit) return hit;           // المكتبة والنموذج: من الذاكرة أولاً
    try{
      const res = await fetch(req, own ? {cache:'no-cache'} : undefined);          // ملفات التطبيق: الأحدث أولاً
      if(res.ok || res.type === 'opaque') cache.put(req, res.clone()).catch(() => {});
      return res;
    }catch(err){
      if(hit) return hit;
      throw err;
    }
  })());
});
