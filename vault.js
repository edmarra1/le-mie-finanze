'use strict';
const Vault=(()=>{
 const enc=new TextEncoder(),dec=new TextDecoder('utf-8',{fatal:true});
 const b64=a=>{let s='';for(let i=0;i<a.length;i+=8192)s+=String.fromCharCode(...a.subarray(i,i+8192));return btoa(s)};
 const bytes=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
 const salt=o=>{if(o.format!=='graphite-vault'||o.version!==1||o.iterations!==600000||typeof o.salt!=='string'||o.salt.length!==24)throw Error('Formato cifrato non valido');const s=bytes(o.salt);if(s.length!==16)throw Error('Salt non valido');return s};
 async function derive(password,s){const material=await crypto.subtle.importKey('raw',enc.encode(password),'PBKDF2',false,['deriveKey']);return crypto.subtle.deriveKey({name:'PBKDF2',hash:'SHA-256',salt:s,iterations:600000},material,{name:'AES-GCM',length:256},false,['encrypt','decrypt'])}
 async function seal(data,key,s){const iv=crypto.getRandomValues(new Uint8Array(12));const ciphertext=await crypto.subtle.encrypt({name:'AES-GCM',iv},key,enc.encode(JSON.stringify(data)));return {format:'graphite-vault',version:1,iterations:600000,salt:b64(s),iv:b64(iv),ciphertext:b64(new Uint8Array(ciphertext))}}
 async function open(o,key){salt(o);if(typeof o.iv!=='string'||o.iv.length!==16||typeof o.ciphertext!=='string'||o.ciphertext.length>10000000)throw Error('Archivio cifrato non valido');try{return JSON.parse(dec.decode(await crypto.subtle.decrypt({name:'AES-GCM',iv:bytes(o.iv)},key,bytes(o.ciphertext))))}catch(e){throw Error('Password errata o archivio alterato')}}
 // Chiave non esportabile, persistita nel database locale del browser.
 async function localKey(create){
   const db=await new Promise((resolve,reject)=>{const r=indexedDB.open('graphite-local-keys',1);r.onupgradeneeded=()=>r.result.createObjectStore('keys');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);r.onblocked=()=>reject(Error('Database chiavi bloccato'));});
   try{
     const existing=await new Promise((resolve,reject)=>{const r=db.transaction('keys').objectStore('keys').get('archive-v1');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});
     if(existing)return existing;
     if(!create)throw Error('Chiave locale mancante: ripristina un backup su un profilo separato.');
     const key=await crypto.subtle.generateKey({name:'AES-GCM',length:256},false,['encrypt','decrypt']);
     await new Promise((resolve,reject)=>{const t=db.transaction('keys','readwrite');t.oncomplete=resolve;t.onabort=()=>reject(t.error);t.onerror=()=>reject(t.error);t.objectStore('keys').add(key,'archive-v1');});
     return key;
   }finally{db.close();}
 }
 async function sealLocal(data,key){const iv=crypto.getRandomValues(new Uint8Array(12));const ciphertext=await crypto.subtle.encrypt({name:'AES-GCM',iv},key,enc.encode(JSON.stringify(data)));return {format:'graphite-local',version:1,iv:b64(iv),ciphertext:b64(new Uint8Array(ciphertext))};}
 async function openLocal(o,key){if(o.format!=='graphite-local'||o.version!==1||typeof o.iv!=='string'||o.iv.length!==16||typeof o.ciphertext!=='string'||o.ciphertext.length>10000000)throw Error('Archivio locale non valido');return JSON.parse(dec.decode(await crypto.subtle.decrypt({name:'AES-GCM',iv:bytes(o.iv)},key,bytes(o.ciphertext))));}
 async function archive(write){
   const db=await new Promise((resolve,reject)=>{const r=indexedDB.open('graphite-archive',1);r.onupgradeneeded=()=>r.result.createObjectStore('records');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);r.onblocked=()=>reject(Error('Archivio bloccato'));});
   try{return await new Promise((resolve,reject)=>{
     let t;
     if(write===undefined)t=db.transaction('records','readonly');
     else {try{t=db.transaction('records','readwrite',{durability:'strict'})}catch(e){if(!(e instanceof TypeError))throw e;t=db.transaction('records','readwrite')}}
     const s=t.objectStore('records');
     let result;const q=write===undefined?s.get('current'):s.put(write,'current');
     q.onsuccess=()=>{result=q.result};t.oncomplete=()=>resolve(result);t.onabort=()=>reject(t.error);t.onerror=()=>reject(t.error);
   });}finally{db.close();}
 }
 return {derive,seal,open,salt,localKey,sealLocal,openLocal,archive};
})();
