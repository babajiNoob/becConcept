// Offline support: pre-cache the whole book, serve cache-first, refresh in the background.
const CACHE = 'becbook-mxxov1zt';
const FILES = [
 "./",
 "assets/app.css?v=mxxov1zt",
 "assets/app.js?v=mxxov1zt",
 "assets/calc-ui.js?v=mxxov1zt",
 "assets/calc.js?v=mxxov1zt",
 "assets/fonts/source-serif-4-greek-wght-italic.woff2",
 "assets/fonts/source-serif-4-greek-wght-normal.woff2",
 "assets/fonts/source-serif-4-latin-ext-wght-italic.woff2",
 "assets/fonts/source-serif-4-latin-ext-wght-normal.woff2",
 "assets/fonts/source-serif-4-latin-wght-italic.woff2",
 "assets/fonts/source-serif-4-latin-wght-normal.woff2",
 "assets/icons/icon-180.png",
 "assets/icons/icon-192.png",
 "assets/icons/icon-512.png",
 "assets/icons/icon.svg",
 "assets/img/image1.png",
 "assets/img/image2.png",
 "assets/katex/fonts/KaTeX_AMS-Regular.woff2",
 "assets/katex/fonts/KaTeX_Caligraphic-Bold.woff2",
 "assets/katex/fonts/KaTeX_Caligraphic-Regular.woff2",
 "assets/katex/fonts/KaTeX_Fraktur-Bold.woff2",
 "assets/katex/fonts/KaTeX_Fraktur-Regular.woff2",
 "assets/katex/fonts/KaTeX_Main-Bold.woff2",
 "assets/katex/fonts/KaTeX_Main-BoldItalic.woff2",
 "assets/katex/fonts/KaTeX_Main-Italic.woff2",
 "assets/katex/fonts/KaTeX_Main-Regular.woff2",
 "assets/katex/fonts/KaTeX_Math-BoldItalic.woff2",
 "assets/katex/fonts/KaTeX_Math-Italic.woff2",
 "assets/katex/fonts/KaTeX_SansSerif-Bold.woff2",
 "assets/katex/fonts/KaTeX_SansSerif-Italic.woff2",
 "assets/katex/fonts/KaTeX_SansSerif-Regular.woff2",
 "assets/katex/fonts/KaTeX_Script-Regular.woff2",
 "assets/katex/fonts/KaTeX_Size1-Regular.woff2",
 "assets/katex/fonts/KaTeX_Size2-Regular.woff2",
 "assets/katex/fonts/KaTeX_Size3-Regular.woff2",
 "assets/katex/fonts/KaTeX_Size4-Regular.woff2",
 "assets/katex/fonts/KaTeX_Typewriter-Regular.woff2",
 "assets/katex/katex.min.css",
 "index.html",
 "manifest.webmanifest"
];
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  if (req.mode === 'navigate') {
    // network first for the page so updates arrive; fall back to the cached copy offline
    e.respondWith(fetch(req).then(r => { const cp = r.clone(); caches.open(CACHE).then(c => c.put('./', cp)); return r; }).catch(() => caches.match('./')));
    return;
  }
  e.respondWith(caches.match(req).then(hit => hit || fetch(req).then(r => { if (r.ok) { const cp = r.clone(); caches.open(CACHE).then(c => c.put(req, cp)); } return r; })));
});
