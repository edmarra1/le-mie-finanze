'use strict';
if ('serviceWorker' in navigator && window.isSecureContext) {
 navigator.serviceWorker.register('./sw.js').catch(e => console.warn('Offline non disponibile',e));
}

(() => {
 const status = document.getElementById('persistenceStatus');
 const button = document.getElementById('requestPersistence');
 if (!status || !button) return;
 const storage = navigator.storage;
 if (!storage || typeof storage.persisted !== 'function' || typeof storage.persist !== 'function') {
  status.textContent = 'Archiviazione persistente non supportata da questo browser. Conserva backup regolari.';
  return;
 }
 let busy = false;
 async function check(request = false) {
  if (busy) return;
  busy = true;
  button.disabled = true;
  try {
   let granted = await storage.persisted();
   if (!granted && request) {
    await storage.persist();
    granted = await storage.persisted();
   }
   status.textContent = granted
    ? 'Archiviazione persistente: attiva.'
    : 'Archiviazione persistente: non attiva. Il browser potrebbe rimuovere i dati per liberare spazio.';
   button.disabled = granted;
  } catch {
   status.textContent = 'Impossibile verificare o richiedere la persistenza. Conserva backup regolari.';
   button.disabled = false;
  } finally { busy = false; }
 }
 button.addEventListener('click', () => { void check(true); });
 window.addEventListener('pageshow', () => { void check(); });
 document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') void check();
 });
 void check(true);
})();

(() => {
 const dark=matchMedia('(prefers-color-scheme: dark)');
 const sync=()=>{document.documentElement.style.colorScheme=dark.matches?'dark':'light';};
 sync();dark.addEventListener('change',sync);
})();
