// Keeps every file on the phone. Change VERSION whenever a file changes.
const VERSION='mistura-72a02f9b',FILES=["./", "dsp.js", "font-licences.txt", "games.js", "geologica.woff2", "icon-180.png", "icon-192.png", "icon-512.png", "index.html", "manifest.webmanifest", "marker.woff2", "worker.js"];
self.addEventListener('install',e=>e.waitUntil(caches.open(VERSION).then(c=>c.addAll(FILES.map(f=>new Request(f,{cache:'reload'})))).then(()=>self.skipWaiting())));
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(x=>x.startsWith('mistura-')&&x!=VERSION).map(x=>caches.delete(x)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',e=>{const u=new URL(e.request.url);if(e.request.method!='GET'||u.origin!=location.origin)return;
 e.respondWith(caches.open(VERSION).then(c=>c.match(e.request,{ignoreSearch:true}).then(r=>r||(e.request.mode=='navigate'?c.match('./'):null))).then(r=>r||fetch(e.request)))});
