'use strict';
if ('serviceWorker' in navigator && window.isSecureContext) {
 navigator.serviceWorker.register('./sw.js').catch(e => console.warn('Offline non disponibile',e));
}
