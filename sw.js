'use strict';
const PREFIX='graphite-pwa:'+self.registration.scope+':';
const VERSION='1.2.0';
const CACHE=PREFIX+VERSION;
const FILES=['./','./index.html','./manifest.webmanifest','./pwa.js','./vault.js',
 './budget.js?v='+VERSION,'./app.js?v='+VERSION,'./icon-180.png','./icon-192.png','./icon-512.png'];
const urls=FILES.map(f=>new URL(f,self.registration.scope).href);
async function install(){
 // Pubblica la nuova cache solo dopo aver verificato l'intera versione.
 const files=await Promise.all(urls.map(async url=>{
   const request=new Request(url,{cache:'reload',redirect:'error',credentials:'omit'});
   const response=await fetch(request);
   if(!response.ok||response.status!==200||response.url!==url||response.type!=='basic')
     throw Error('Risorsa offline non valida');
   const type=response.headers.get('Content-Type')||'';
   const path=new URL(url).pathname;
   if(path.endsWith('.js')&&!type.includes('javascript')||path.endsWith('.png')&&!type.includes('image/png'))
     throw Error('Tipo di file non valido');
   if(path.endsWith('/')||path.endsWith('/index.html')||url.includes('?v=')){
     const text=await response.clone().text();
     const marker=path.endsWith('.js')?'Graphite '+VERSION:'Graphite · PWA '+VERSION;
     if(!text.includes(marker))throw Error('Versioni diverse. Aggiornamento rinviato.');
   }
   return [request,response];
 }));
 const cache=await caches.open(CACHE);
 await Promise.all(files.map(([request,response])=>cache.put(request,response)));
}
self.addEventListener('install',e=>e.waitUntil(install()));
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(keys=>Promise.all(
 keys.filter(k=>k.startsWith(PREFIX)&&k!==CACHE).map(k=>caches.delete(k))))));
self.addEventListener('fetch',e=>{
 if(e.request.method!=='GET'||!e.request.url.startsWith(self.registration.scope))return;
 const url=e.request.mode==='navigate'?urls[1]:e.request.url;
 if(!urls.includes(url))return;
 e.respondWith(caches.open(CACHE).then(c=>c.match(url)).then(r=>r||fetch(e.request)));
});
