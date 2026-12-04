const V='nf-v2',CORE=['famille.html','index.html','manifest-famille.webmanifest','manifest-fin.webmanifest','icon-famille-192.png','icon-fin-192.png'];
self.addEventListener('install',e=>{e.waitUntil(caches.open(V).then(c=>Promise.all(CORE.map(u=>c.add(u).catch(()=>0)))).then(()=>self.skipWaiting()))});
self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(x=>x!==V).map(x=>caches.delete(x)))).then(()=>self.clients.claim()))});
self.addEventListener('fetch',e=>{const r=e.request;if(r.method!=='GET')return;const u=new URL(r.url);
if(u.origin===location.origin){// pages : réseau d'abord (mises à jour immédiates), cache si hors connexion
e.respondWith(fetch(r).then(x=>{if(x.ok){const c=x.clone();caches.open(V).then(h=>h.put(r,c))}return x}).catch(()=>caches.match(r).then(m=>m||caches.match(u.pathname.endsWith('/')?'famille.html':'index.html'))));return}
if(u.hostname==='www.gstatic.com'){// bibliothèques Firebase : cache d'abord
e.respondWith(caches.match(r).then(m=>m||fetch(r).then(x=>{if(x.ok){const c=x.clone();caches.open(V).then(h=>h.put(r,c))}return x})))}});
self.addEventListener('push',e=>{let j={};try{j=e.data?e.data.json():{}}catch(x){}const n=Object.assign({},j.data||{},j.notification||{});e.waitUntil(self.registration.showNotification(n.title||'Notre famille',{body:n.body||'',icon:'icon-famille-192.png',badge:'icon-famille-192.png',tag:n.tag||undefined,data:{url:n.url||'famille.html'}}))});
self.addEventListener('notificationclick',e=>{e.notification.close();const u=(e.notification.data&&e.notification.data.url)||'famille.html';e.waitUntil(clients.matchAll({type:'window',includeUncontrolled:true}).then(l=>{for(const c of l){if(c.url.includes('famille.html')&&'focus' in c)return c.focus()}return clients.openWindow(u)}))});
