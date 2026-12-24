// 离线缓存。改了网页文件或模型后 VERSION 要变，手机才会更新。
// 公开网站由 tools/deploy_pages.py 自动填；只在本地用时手动加一。
const VERSION = '9be57ca00da5';
// 同一个 github.io 域名下的网站共用缓存空间，所以带前缀，只清理自己的
const PREFIX = 'rebar-counter-';
const CACHE = PREFIX + VERSION;
// 安装时一次存齐，之后随时可以断网
const FILES = ['./', 'style.css', 'manifest.webmanifest', 'icons/icon-192.png', 'icons/icon-512.png',
  'js/app.js', 'js/config.js', 'js/detector.js', 'js/gesture.js', 'js/label.js', 'js/postprocess.js', 'js/region.js', 'js/session.js',
  'js/trim.js', 'js/viewport.js', 'js/worker.js',
  'vendor/ort.wasm.min.mjs', 'vendor/ort-wasm-simd-threaded.mjs', 'vendor/ort-wasm-simd-threaded.wasm',
  'model/rebar-int8.onnx'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE)
    .then((c) => c.addAll(FILES.map((u) => new Request(u, { cache: 'reload' }))))
    .then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((ks) => Promise.all(ks.filter((k) => k.startsWith(PREFIX) && k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

// GitHub Pages 不能设置响应头，在这里补上，第二次打开起就能用多线程
function isolate(res) {
  const headers = new Headers(res.headers);
  headers.set('Cross-Origin-Opener-Policy', 'same-origin');
  headers.set('Cross-Origin-Embedder-Policy', 'require-corp');
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
}

self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || !e.request.url.startsWith(self.registration.scope)) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const hit = await cache.match(e.request, { ignoreSearch: true });
    if (hit) return isolate(hit);
    const res = await fetch(e.request);
    if (res.status !== 200) return res;
    await cache.put(e.request, res.clone());
    return isolate(res);
  })());
});
