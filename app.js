'use strict';
(async () => {
 const storageKey='le_mie_finanze_v1';
 // Elimina solo la vecchia preferenza di accesso, senza leggerla né riscrivere l'archivio.
 // Un'eventuale memoria in sola lettura non deve impedire di visualizzare i dati.
 try{localStorage.removeItem('finanze_pin_v2')}catch{}
 const expenseCategories=['Spesa alimentare','Casa','Bollette','Ristoranti','Trasporti','Salute','Shopping','Tempo libero','Abbonamenti','Viaggi','Altro'];
 const incomeCategories=['Stipendio','Lavori extra','Rimborsi','Regali','Interessi','Vendite','Altro'];
 const categoryEmoji={'Spesa alimentare':'🛒','Casa':'🏠','Bollette':'💡','Ristoranti':'🍽️','Trasporti':'🚗','Salute':'💊','Shopping':'🛍️','Tempo libero':'🎮','Abbonamenti':'📱','Viaggi':'✈️','Altro':'🔹','Stipendio':'💼','Lavori extra':'✨','Rimborsi':'↩️','Regali':'🎁','Interessi':'📈','Vendite':'🏷️'};
 const typeNames={bank:'Conto bancario',card:'Carta',cash:'Contanti',savings:'Risparmi',other:'Altro'};
 const typeEmoji={bank:'🏦',card:'💳',cash:'💶',savings:'🐷',other:'📁'};
 const el=id=>document.getElementById(id);
 const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const formatter=new Intl.NumberFormat('it-IT',{style:'currency',currency:'EUR'});
 const money=n=>formatter.format(Number(n)||0);
 const euroCents=cents=>money(cents/100);
 const privacyKey='graphite-hide-balances';
 let hideBalances=false;
 try{hideBalances=localStorage.getItem(privacyKey)==='1'}catch{}
 const shownBalance=n=>hideBalances?'•••••• €':money(n);
 function updatePrivacyIcon(){
   const b=el('privacyToggle');
   b.setAttribute('aria-pressed',String(hideBalances));
   b.setAttribute('aria-label',hideBalances?'Mostra saldi':'Nascondi saldi');
   b.title=hideBalances?'Mostra saldi':'Nascondi saldi';
   b.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/>'+(hideBalances?'<path d="M3 3l18 18"/>':'')+'</svg>';
 }
 function toggleBalances(){
   hideBalances=!hideBalances;
   try{localStorage.setItem(privacyKey,hideBalances?'1':'0')}catch{}
   updatePrivacyIcon();if(state){renderHome();renderAccounts();}
 }
 el('privacyToggle').addEventListener('click',toggleBalances);
 document.addEventListener('click',e=>{if(e.target.closest('[data-toggle-balances]'))toggleBalances()});
 window.addEventListener('storage',e=>{if(e.key===privacyKey){hideBalances=e.newValue==='1';updatePrivacyIcon();if(state){renderHome();renderAccounts()}}});

 const localDate=()=>{const d=new Date();return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-')};
 const thisMonth=()=>localDate().slice(0,7);
 const uid=()=>Date.now().toString(36)+Math.random().toString(36).slice(2,9);
 const toCents=n=>Math.round(Number(n)*100);
 // La configurazione iniziale non scrive nulla nella memoria del telefono.
 // Il primo conto nasce soltanto al salvataggio o al ripristino esplicito.
 const emptyData=()=>({version:1,accounts:[],transactions:[],budgets:{},lastAccount:null});
 let state;let currentPage='home';let chosenType='expense';let editingTxn=null;let editingAccount=null;let toastTimer;let readError=false;
 const validDate=s=>typeof s==='string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && Number.isFinite(Date.parse(s)) && new Date(s).toISOString().slice(0,10)===s && s.slice(0,4)!=='0000';
 const validMoney=n=>typeof n==='number' && Number.isFinite(n) && Math.abs(n)<=1e9 && Math.abs(n*100-Math.round(n*100))<0.0001;
 let snapshot, key, primary, mirror, fresh=false, mirrorOK=false, committing=false;
 let archiveOrigin='non rilevato';
 let checkingArchive=false;
 function storageStatus(){
   const e=el('archiveStatus');if(!e)return;
   e.textContent='Origine apertura: '+archiveOrigin+' · '+(primary?'Ultimo salvataggio: '+new Date(primary.savedAt).toLocaleString('it-IT')+' · IndexedDB attivo · '+(mirrorOK?'copia secondaria verificata':'copia secondaria non disponibile')+' · Revisioni precedenti: '+primary.history.length:'Nessun archivio trovato. Se avevi dati, importa un backup prima di creare conti.');
 }
 function readMirror(){try{return localStorage.getItem(storageKey)}catch{return undefined}}
 function writeMirror(encoded){try{localStorage.setItem(storageKey,encoded);return localStorage.getItem(storageKey)===encoded}catch{return false}}
 async function persistArchive(encoded,previous){
   const record={encoded,savedAt:Date.now(),history:previous?[{encoded:previous.encoded,savedAt:previous.savedAt},...previous.history].slice(0,5):[]};
   await Vault.archive(record);
   const check=await Vault.archive();
   if(JSON.stringify(check)!==JSON.stringify(record))throw Error('Verifica IndexedDB fallita');
   await Vault.openLocal(JSON.parse(check.encoded),key);
   return record;
 }
 try {
   if(!window.isSecureContext || !navigator.locks || !crypto.subtle || !window.indexedDB) throw Error('Browser non compatibile: HTTPS, IndexedDB e Web Locks richiesti.');
   await navigator.locks.request(storageKey,async()=>{
     primary=await Vault.archive();mirror=readMirror();
     if(primary!==undefined){
       archiveOrigin=mirror==null?'IndexedDB (secondaria assente)':'IndexedDB';
       if(!primary||typeof primary.encoded!=='string'||!Array.isArray(primary.history)||!Number.isFinite(primary.savedAt))throw Error('Archivio principale non valido');
       key=await Vault.localKey(false);
       state=validateState(await Vault.openLocal(JSON.parse(primary.encoded),key));
       if(mirror!=null&&mirror!==primary.encoded&&!primary.history.some(h=>h.encoded===mirror))throw Error('Copie divergenti: conservate senza sovrascrittura.');
       snapshot=primary.encoded;
       mirrorOK=mirror===snapshot||writeMirror(snapshot);mirror=readMirror();
     }else if(mirror!=null){
       archiveOrigin='localStorage (migrazione o recupero)';
       const old=JSON.parse(mirror),encrypted=old?.format==='graphite-local';
       if(old?.format==='graphite-vault')throw Error('Importa un backup della versione precedente.');
       key=await Vault.localKey(!encrypted);
       state=validateState(encrypted?await Vault.openLocal(old,key):old);
       snapshot=encrypted?mirror:JSON.stringify(await Vault.sealLocal(state,key));
       primary=await persistArchive(snapshot,null);
       mirrorOK=writeMirror(snapshot);mirror=readMirror();
     }else{
       if(mirror===undefined)throw Error('Copia secondaria non leggibile');
       key=await Vault.localKey(false).catch(e=>{if(e.message.startsWith('Chiave locale mancante:'))return null;throw e});
       archiveOrigin=key?'chiave presente, archivi assenti':'nessuna chiave e nessun archivio';
       state=emptyData();snapshot=null;fresh=true;
     }
   });
 } catch(e){document.body.replaceChildren(Object.assign(document.createElement('p'),{textContent:'Archivio non aperto. Nessun ripristino automatico rischioso. '+e.message+' Ricarica per riprovare.'}));return;}
 function validateState(v){
  if(!v||typeof v!=='object'||(v.version!==undefined&&v.version!==1)||!Array.isArray(v.accounts)||!Array.isArray(v.transactions)||v.accounts.length>200||v.transactions.length>100000)throw Error('Formato del backup non valido');
  let ids=new Set();
  const accounts=v.accounts.map(a=>{
    if(!a||typeof a.id!=='string'||!a.id||a.id.length>100||ids.has(a.id)||typeof a.name!=='string'||!validMoney(a.opening)||!a.name.trim()||a.name.length>45)throw Error('Conto non valido');
    if(a.includeInBudget!==undefined && typeof a.includeInBudget!=='boolean')throw Error('Scelta del budget non valida');
    if(a.closedOn!=null&&(!validDate(a.closedOn)||!Number.isSafeInteger(a.closedAt)||a.closedAt<0))throw Error('Chiusura conto non valida');
    if(a.closedOn==null&&a.closedAt!=null)throw Error('Chiusura conto non valida');
    ids.add(a.id);
    return {id:a.id,name:a.name.slice(0,45),type:Object.prototype.hasOwnProperty.call(typeEmoji,a.type)?a.type:'other',
      opening:toCents(a.opening)/100,includeInBudget:a.includeInBudget,closedOn:a.closedOn??null,closedAt:a.closedAt??null};
  });
  // Compatibilità con gli archivi precedenti alla 2.2.4. Da qui in poi
  // il calcolo usa soltanto il valore esplicito, anche se il conto cambia nome.
  if(accounts.some(a=>a.includeInBudget===undefined)){
    const legacy=accounts.find(a=>a.id==='trade') ||
      accounts.find(a=>a.name.trim().toLowerCase().replace(/\s+/g,' ')==='trade republic');
    for(const a of accounts)if(a.includeInBudget===undefined)a.includeInBudget=a!==legacy;
  }
  ids=new Set();const transactions=v.transactions.map(t=>{if(!t||typeof t.id!=='string'||!t.id||t.id.length>100||ids.has(t.id)||!['income','expense','transfer'].includes(t.type)||!validDate(t.date)||!validMoney(t.amount)||Number(t.amount)<=0||!Number.isInteger(toCents(t.amount))||toCents(t.amount)<=0||!idsAccountValid(t,accounts))throw Error('Movimento non valido');ids.add(t.id);return {id:t.id.slice(0,100),type:t.type,amount:Math.round(Number(t.amount)*100)/100,date:t.date,from:t.type==='income'?null:t.from,to:t.type==='expense'?null:t.to,category:String(t.category||'Altro').slice(0,60),note:String(t.note||'').slice(0,120),created:Number(t.created)||0}});
  return {version:1,accounts,transactions,budgets:Object.fromEntries(Object.entries(v.budgets||{}).filter(([k,n])=>/^\d{4}-\d{2}$/.test(k)&&Number.isFinite(n)&&n>=0)),lastAccount:accounts.some(a=>a.id===v.lastAccount&&!a.closedOn)?v.lastAccount:null};
 }
 function touchesClosed(t){return state.accounts.some(a=>a.closedOn&&(a.id===t.from||a.id===t.to));}
 function idsAccountValid(t,acs){const exists=id=>acs.some(a=>a.id===id);return t.type==='income'?exists(t.to):t.type==='expense'?exists(t.from):exists(t.from)&&exists(t.to)&&t.from!==t.to}
 // Don't report a successful edit (or overwrite live data) if storage refuses the write.
 async function commit(next, restore=false){
   saveFailure=genericFailure;
   if(readError||committing||checkingArchive){saveFailure=conflictFailure;return false;}
   if(fresh&&!restore&&!confirm('Nessun archivio trovato. Se avevi dati, annulla e importa il backup. Creare un nuovo archivio?'))return false;
   committing=true;
   try {
     return await navigator.locks.request(storageKey,async()=>{
       const current=await Vault.archive(),secondary=readMirror();
       if((current?.encoded??null)!==snapshot||secondary!==mirror){readError=true;saveFailure=conflictFailure;return false;}
       next=validateState(next);
       if(!key)key=await Vault.localKey(true);
       const encoded=JSON.stringify(await Vault.sealLocal(next,key));
       primary=await persistArchive(encoded,current);
       snapshot=encoded;state=next;fresh=false;
       mirrorOK=writeMirror(encoded);mirror=readMirror();
       storageStatus();syncCalendar();render();
       if(!mirrorOK){readError=true;alert('Salvato in IndexedDB, ma copia secondaria non disponibile. Esporta un backup e riapri prima di altri salvataggi.');}
       return true;
     });
   }catch(e){readError=true;saveFailure='Salvataggio non verificato. Ricarica e controlla i dati prima di riprovare.';return false;}finally{committing=false;}
 }
 async function verifyOnResume(){
   if(checkingArchive||committing||readError||fresh)return;
   checkingArchive=true;
   try{await navigator.locks.request(storageKey,async()=>{
     const current=await Vault.archive(),secondary=readMirror();
     if(current?.encoded!==snapshot||secondary!==snapshot){
       readError=true;mirrorOK=false;
       const status=el('archiveStatus');if(status)status.textContent='Archivio cambiato o copia mancante durante la sospensione. Esporta i dati visualizzati e riapri prima di salvare.';
       notify('Archivio da verificare: salvataggi sospesi.');
     }else{mirrorOK=true;storageStatus();}
   });}catch{readError=true;mirrorOK=false;const status=el('archiveStatus');if(status)status.textContent='Verifica archivio non riuscita. Esporta un backup e riapri.';}
   finally{checkingArchive=false;}
 }
 window.addEventListener('pageshow',()=>{void verifyOnResume()});
 document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')void verifyOnResume()});
 window.addEventListener('storage',e=>{if(e.key===storageKey||e.key===null){readError=true;notify('Archivio cambiato in altra scheda. Ricarica prima di continuare.');}});
 const genericFailure='Salvataggio non riuscito. Ricarica e verifica i dati prima di riprovare.';
 const conflictFailure='Archivio modificato in un’altra scheda. Ricarica la pagina prima di salvare nuovamente.';
 let saveFailure=genericFailure;
 function notify(s){const t=el('toast');t.textContent=s;t.classList.add('visible');clearTimeout(toastTimer);toastTimer=setTimeout(()=>t.classList.remove('visible'),3400)}
 function post(t,apply){
   const n=toCents(t.amount);
   if(t.type==='expense' || t.type==='transfer') apply(t.from,-n);
   if(t.type==='income' || t.type==='transfer') apply(t.to,n);
 }
 function balances(data=state){
   const result=Object.create(null);
   for(const a of data.accounts) result[a.id]=toCents(a.opening);
   for(const t of data.transactions) post(t,(id,n)=>{result[id]+=n});
   return result;
 }
 function monthlyShare(base){
   // Integer cents through the whole calculation, rounded only at display precision.
   return Math.sign(base)*Math.round(Math.abs(base)/12) || 0;
 }
 // Il primo del mese precede ogni movimento datato quel giorno.
 // La base viene ricostruita dallo storico senza duplicare i movimenti.
 function openingBudget(key){
   const included=new Set(state.accounts.filter(a=>a.includeInBudget).map(a=>a.id));
   const row={key,included,opening:0,excluded:0,income:0,transfers:0,spent:0};
   for(const a of state.accounts){
     const n=toCents(a.opening);
     row.opening+=n;
     if(!included.has(a.id))row.excluded+=n;
   }
   return row;
 }
 function carryOver(row,t,sign=1){
   post(t,(id,n)=>{
     row.opening+=sign*n;
     if(!row.included.has(id))row.excluded+=sign*n;
   });
 }
 function budgetEntry(row,t,sign=1){
   if(!t)return;
   const month=t.date.slice(0,7);
   if(month<row.key){
     carryOver(row,t,sign);
   }else if(month===row.key){
     const amount=sign*toCents(t.amount);
     const into=row.included.has(t.to),outOf=row.included.has(t.from);
     if(t.type==='income' && into)row.income+=amount;
     if(t.type==='expense' && outOf)row.spent+=amount;
     // Il giroconto sposta la base solo se attraversa il confine fra i due gruppi.
     if(t.type==='transfer' && into!==outOf)row.transfers+=into?amount:-amount;
   }
 }
 function budgetTotals(row){
   const initial=row.opening-row.excluded;
   const share=monthlyShare(initial);
   const base=initial+row.transfers+row.income;
   const amount=monthlyShare(base);
   const incomeChange=amount-monthlyShare(base-row.income);
   return {...row,base,share,amount,incomeChange,left:amount-row.spent};
 }
 // L'ordine contabile è data, ora di registrazione e infine ordine di inserimento.
 // Il filtro visibile non deve modificare il residuo registrato dopo ogni voce.
 let ledgerCache;
 function ledger(){
   if(ledgerCache?.source===state)return ledgerCache;
   const items=[...state.transactions].sort((a,b)=>a.date.localeCompare(b.date)||Number(a.created||0)-Number(b.created||0));
   const events=[...items.map(t=>({date:t.date,at:t.created||0,t})),...state.accounts.filter(a=>a.closedOn).map(a=>({date:a.closedOn,at:a.closedAt,a}))].sort((a,b)=>a.date.localeCompare(b.date)||a.at-b.at||Number(!!a.a)-Number(!!b.a));
   const running=Object.fromEntries(state.accounts.map(a=>[a.id,toCents(a.opening)]));
   const closed=new Set(),monthly=new Map(),history=new Map();
   function rowFor(key){
     const included=new Set(state.accounts.filter(a=>a.includeInBudget&&!closed.has(a.id)).map(a=>a.id));
     const opening=state.accounts.filter(a=>!closed.has(a.id)).reduce((n,a)=>n+running[a.id],0);
     const excluded=state.accounts.filter(a=>!closed.has(a.id)&&!included.has(a.id)).reduce((n,a)=>n+running[a.id],0);
     return {key,included,opening,excluded,income:0,transfers:0,spent:0};
   }
   for(const e of events){
     const key=e.date.slice(0,7);
     if(!monthly.has(key))monthly.set(key,rowFor(key));
     const row=monthly.get(key);
     if(e.a){if(row.included.has(e.a.id))row.transfers-=running[e.a.id];row.included.delete(e.a.id);closed.add(e.a.id);}
     else{budgetEntry(row,e.t);const {amount,left}=budgetTotals(row);history.set(e.t.id,{amount,left,outside:outsideBudget(e.t,row.included)});post(e.t,(id,n)=>{running[id]+=n});}
   }
   ledgerCache={source:state,monthly,history,latest:items.reverse()};
   return ledgerCache;
 }
 function budgetFor(key){
   const row=ledger().monthly.get(key);
   if(row)return budgetTotals(row);
   const acs=state.accounts.filter(a=>!a.closedOn||a.closedOn.slice(0,7)>=key);
   const included=new Set(acs.filter(a=>a.includeInBudget).map(a=>a.id));
   const empty={key,included,opening:acs.reduce((n,a)=>n+toCents(a.opening),0),excluded:acs.filter(a=>!included.has(a.id)).reduce((n,a)=>n+toCents(a.opening),0),income:0,transfers:0,spent:0};
   const ids=new Set(acs.map(a=>a.id));
   for(const t of state.transactions)if(t.date.slice(0,7)<key)post(t,(id,n)=>{if(ids.has(id)){empty.opening+=n;if(!included.has(id))empty.excluded+=n;}});
   return budgetTotals(empty);
 }
 function signedCents(cents){
   return (cents>0?'+':cents<0?'−':'')+euroCents(Math.abs(cents));
 }
 function outsideBudget(t,included){
   if(t.type==='income')return !included.has(t.to);
   if(t.type==='expense')return !included.has(t.from);
   return !included.has(t.from) && !included.has(t.to);
 }
 function budgetMessage(before,after,t=null){
   const delta=after.amount-before.amount;
   const title='Budget di '+monthLabel(after.key)+' · '+euroCents(after.amount);
   const balance=after.left<0?'Oltre il budget di ':'Residuo ';
   const excluded=t && outsideBudget(t,after.included)?' · Movimento escluso dal budget':'';
   return title+(delta?' ('+signedCents(delta)+')':'')+' · '+balance+euroCents(Math.abs(after.left))+excluded;
 }
 function aggregateYear(year){
   const rows=Array.from({length:12},(_,i)=>({
     month:year+'-'+String(i+1).padStart(2,'0'),income:0,expense:0
   }));
   let income=0,expense=0;
   for(const t of state.transactions){
     if(t.date.slice(0,4)!==year || t.type==='transfer') continue;
     const row=rows[Number(t.date.slice(5,7))-1];
     if(!row) continue;
     const amount=toCents(t.amount);
     if(t.type==='income'){ row.income+=amount;income+=amount; }
     if(t.type==='expense'){ row.expense+=amount;expense+=amount; }
   }
   return {rows,income,expense};
 }
 const activeAccounts=()=>state.accounts.filter(a=>!a.closedOn);
 function nameFor(id){return state.accounts.find(a=>a.id===id)?.name||'Conto non trovato'}
 function txSorted(){return ledger().latest}
 function txLabel(t){return t.note|| (t.type==='transfer'?'Giroconto':t.category)}
 function txSub(t){return t.type==='transfer'?`${nameFor(t.from)} → ${nameFor(t.to)}`: t.type==='income'?`${t.category} · ${nameFor(t.to)}`:`${t.category} · ${nameFor(t.from)}`}
 function txAmount(t){return t.type==='transfer'?'⇄ '+money(t.amount):t.type==='income'?'+ '+money(t.amount):'− '+money(t.amount)}
 function txIcon(t){return t.type==='transfer'?'🔄':t.type==='income'?'↗️':categoryEmoji[t.category]||'🧾'}
 function txBudget(t){
   const {amount,left,outside}=ledger().history.get(t.id);
   const prefix=outside?'<span>Fuori budget</span>':
     t.type==='expense'?'':'<span>Budget '+euroCents(amount)+'</span>';
   const text=left<0?'Oltre il budget di ':'Residuo ';
   return '<div class="tx-budget" role="group" aria-label="Situazione mensile dopo il movimento">'+prefix+
      '<span class="'+(left<0?'negative':'')+'">'+text+euroCents(Math.abs(left))+'</span></div>';
 }
 function txHtml(t,editable){return `<article class="transaction"><div class="tx-icon">${txIcon(t)}</div><div class="tx-middle"><div class="tx-title">${esc(txLabel(t))}</div><div class="tx-sub">${esc(txSub(t))}</div></div><div class="tx-right"><div class="tx-amount ${t.type==='income'?'positive':t.type==='expense'?'negative':''}">${txAmount(t)}</div><div class="tx-date">${dateLabel(t.date)}</div>${editable?`<div class="tx-actions"><button class="little" data-edit-tx="${esc(t.id)}" aria-label="Modifica movimento">Modifica</button><button class="little" data-delete-tx="${esc(t.id)}" aria-label="Elimina movimento">Elimina</button></div>`:''}</div>${txBudget(t)}</article>`}
 function dateLabel(iso){const p=iso.split('-');return `${p[2]}/${p[1]}/${p[0]}`}
 function accountHtml(a,b){return `<div class="account"><div class="account-emoji">${typeEmoji[a.type]}</div><div class="account-title">${esc(a.name)}</div><button type="button" class="account-amount balance-toggle" data-toggle-balances aria-label="Mostra o nascondi saldi">${shownBalance(b[a.id]/100)}</button><div class="account-kind">${typeNames[a.type]}</div></div>`}
 const monthNames=['gennaio','febbraio','marzo','aprile','maggio','giugno',
                   'luglio','agosto','settembre','ottobre','novembre','dicembre'];
 function monthLabel(key){return monthNames[Number(key.slice(5,7))-1]+' '+key.slice(0,4)}
 function renderBudget(info){
   const {key,opening,included,excluded,base,share,income,spent,amount,left}=info;
   const monthAccounts=state.accounts.filter(a=>!a.closedOn||a.closedOn.slice(0,7)>=key);
   const omitted=monthAccounts.filter(a=>!a.includeInBudget).map(a=>a.name);
   const count=included.size;
   const summary=omitted.length===0?'Tutti i conti inclusi':
     omitted.length===1?'Senza '+omitted[0]:count+(count===1?' conto su ':' conti su ')+monthAccounts.length;

   el('budgetWhen').textContent=monthLabel(key);
   el('budgetTotal').textContent=euroCents(opening);
   el('budgetExcludedRow').hidden=!omitted.length;
   el('budgetExcludedName').textContent='− '+(omitted.length===1?omitted[0]:'Conti esclusi')+' a inizio mese';
   el('budgetExcluded').textContent=euroCents(excluded);
   el('budgetBase').textContent=euroCents(base);
   el('budgetShare').textContent=euroCents(share);
   el('budgetIncomeTotal').textContent=euroCents(income);
   el('budgetTransfersRow').hidden=info.transfers===0;
   el('budgetTransfers').textContent=signedCents(info.transfers);
   el('budgetIncomeCaption').textContent=info.transfers?'Variazione del mese':'Dalle entrate';
   el('budgetIncome').textContent=euroCents(Math.abs(amount-share));
   el('budgetIncome').className=amount<share?'negative':'positive';
   el('budgetOperator').textContent=amount<share?'−':'+';
   el('budgetValue').textContent=euroCents(amount);
   el('budgetFormula').textContent=count?'1 € ogni 12 € di entrate · '+summary:
     'Nessun conto incluso. Per attivare il budget, scegli un conto in Conti → Modifica.';
   const excludedNames=omitted.length>1?'Conti esclusi dal budget mensile · '+omitted.join(', ')+'. ':'';
   el('budgetNote').textContent=(monthAccounts.some(a=>a.closedOn?.slice(0,7)===key)?'Chiusure conto incluse nella variazione del mese. ':'')+excludedNames+(info.transfers?'Le entrate hanno aggiunto '+euroCents(info.incomeChange)+' al budget. ':'')+
     'La base si divide per 12, arrotondando solo alla fine. Le spese dei conti inclusi riducono il residuo.';
   el('budgetSpentCaption').textContent=omitted.length?'Spese incluse':'Spese del mese';
   el('budgetSpent').textContent=euroCents(spent);
   el('balanceCaption').textContent=left<0?'Oltre il budget':'Residuo';
   el('budgetLeft').textContent=euroCents(Math.abs(left));
   el('budgetLeft').className=left<0?'negative':'';
   const bar=el('budgetBar');
   const used=amount>0?Math.min(100,100*spent/amount):left<0?100:0;
   bar.style.width=used+'%';
   bar.style.background=left<0?'var(--red)':'var(--blue)';
 }
 function renderYear(annual,key){
   const year=key.slice(0,4);
   const now=new Date().getFullYear();
   const years=new Set([year,String(now),String(now-1)]);
   for(const t of state.transactions)years.add(t.date.slice(0,4));
   const select=el('yearSelect');
   select.innerHTML=[...years].sort().reverse().map(y=>'<option value="'+y+'">'+y+'</option>').join('');
   select.value=year;
   el('currentYear').hidden=key===thisMonth();
   el('yearIncome').textContent=euroCents(annual.income);
   el('yearExpense').textContent=euroCents(annual.expense);
   el('yearLabel').textContent='Bilancio '+year+' · '+signedCents(annual.income-annual.expense)+'\nTocca un mese per aprire i movimenti.';
   const max=Math.max(1,...annual.rows.map(r=>Math.max(r.income,r.expense)));
   const pair=(n,color)=>'<span class="pair">'+euroCents(n)+'<span class="yeartrack">'+
     '<i style="width:'+(100*n/max)+'%;background:var(--'+color+')"></i></span></span>';
   el('annualChart').innerHTML=annual.rows.map((r,i)=>{
     const label=monthLabel(r.month)+', entrate '+euroCents(r.income)+', uscite '+euroCents(r.expense)+'. Apri movimenti';
     return '<button class="monthrow'+(r.month===key?' active':'')+'" data-month="'+r.month+'" aria-label="'+esc(label)+'">'+
       '<strong>'+monthNames[i].slice(0,3)+'</strong>'+pair(r.income,'green')+pair(r.expense,'red')+'</button>';
   }).join('');
 }
 function renderHome(){
   const key=el('homeMonth').value||thisMonth();
   const values=balances();
   const total=activeAccounts().reduce((sum,a)=>sum+values[a.id],0);
   el('totalBalance').textContent=shownBalance(total/100);
   el('accountCount').textContent=activeAccounts().length+(activeAccounts().length===1?' conto':' conti');
   el('periodTitle').textContent=monthLabel(key);
   el('goToday').hidden=key===thisMonth();
   const annual=aggregateYear(key.slice(0,4));
   const row=annual.rows[Number(key.slice(5,7))-1];
   const net=row.income-row.expense;
   el('incomeStat').textContent=euroCents(row.income);
   el('expenseStat').textContent=euroCents(row.expense);
   el('netStat').textContent=euroCents(net);
   el('netStat').className='stat-value '+(net>=0?'positive':'negative');
   renderBudget(budgetFor(key));
   renderYear(annual,key);
   el('homeAccounts').innerHTML=activeAccounts().slice(0,6).map(a=>accountHtml(a,values)).join('');
   const monthly=txSorted().filter(t=>t.date.startsWith(key+'-'));
   el('recentTitle').textContent='Movimenti di '+monthLabel(key);
   el('recentTransactions').innerHTML=monthly.length?monthly.slice(0,5).map(t=>txHtml(t,false)).join(''):
     '<div class="empty"><strong>Nessun movimento nel mese</strong><p>Premi ＋ per registrare una spesa o un’entrata.</p></div>';
   const byCategory=Object.create(null);
   for(const t of monthly){
     if(t.type==='expense')byCategory[t.category]=(byCategory[t.category]||0)+toCents(t.amount);
   }
   const categories=Object.entries(byCategory).sort((a,b)=>b[1]-a[1]);
   const scale=categories[0]?.[1]||1;
   el('breakdown').innerHTML=categories.length?categories.slice(0,8).map(([category,n])=>
     '<div class="break-item"><div class="break-label"><span>'+esc(category)+'</span><strong>'+euroCents(n)+
     '</strong></div><div class="track"><div class="bar" style="width:'+(100*n/scale)+'%"></div></div></div>'
   ).join(''):'<p class="empty-small">Non ci sono uscite nel mese selezionato.</p>';
 }
 function accountOptions(val,history=false){return (history?state.accounts:activeAccounts()).map(a=>`<option value="${esc(a.id)}" ${a.id===val?'selected':''}>${esc(a.name)}</option>`).join('')}
 function renderTransactions(){const fMonth=el('filterMonth').value,typ=el('filterType').value,account=el('filterAccount').value,query=el('filterText').value.trim().toLocaleLowerCase('it');
  const data=txSorted().filter(t=>(!fMonth||t.date.startsWith(fMonth))&&(typ==='all'||t.type===typ)&&(account==='all'||t.from===account||t.to===account)&&(!query||[txLabel(t),t.category,nameFor(t.from),nameFor(t.to)].some(x=>x.toLocaleLowerCase('it').includes(query))));
  el('transactionCount').textContent=`${data.length} ${data.length===1?'movimento':'movimenti'}`;
  el('allTransactions').innerHTML=data.length?data.map(t=>txHtml(t,true)).join(''):'<div class="empty"><div class="empty-symbol">🔎</div><strong>Nessun movimento trovato</strong><p>Cambia i filtri oppure aggiungi un movimento.</p></div>';
 }
 function renderAccounts(){
   const b=balances();
   el('allAccounts').innerHTML=activeAccounts().map(a=>`
     <div class="account-full">
       <div class="account-emoji">${typeEmoji[a.type]}</div>
       <div class="account-info">
         <strong>${esc(a.name)}</strong>
         <p>${esc(typeNames[a.type])} · iniziale ${shownBalance(a.opening)}</p>
         <span class="budget-tag ${a.includeInBudget?'':'out'}">${a.includeInBudget?'Nel budget':'Fuori budget'}</span>
       </div>
       <div class="account-side">
         <button type="button" class="value balance-toggle" data-toggle-balances aria-label="Mostra o nascondi saldi">${shownBalance(b[a.id]/100)}</button>
         <button class="little" data-edit-account="${esc(a.id)}" aria-label="Modifica ${esc(a.name)}">Modifica</button>
       </div>
     </div>`).join('');
   el('filterAccount').innerHTML='<option value="all">Tutti i conti</option>'+accountOptions(el('filterAccount').value,true);
 }
 function renderSetup(){
   const empty=state.accounts.length===0;
   const first=empty && !readError;
   el('homeMonth').hidden=empty;
   el('firstUse').hidden=!first;
   el('homeSections').hidden=empty;
   el('heroSummary').textContent=readError?'Archivio non disponibile':empty?'0 movimenti':'Tutti i conti inclusi';
   el('firstTransactionGuide').hidden=!first;
   el('transactionList').hidden=empty;
   el('allAccounts').hidden=activeAccounts().length===0;
   el('accountIntro').hidden=empty;
   el('noAccountsIntro').hidden=!first;
   el('addAccount').hidden=readError;
   el('exportBtn').hidden=empty;
   el('fab').hidden=readError;
   el('fab').setAttribute('aria-label',empty?'Aggiungi il primo conto':'Aggiungi movimento');
   const single=activeAccounts().length<2;
   el('transferTab').hidden=single;
   el('transferTab').disabled=single;
   el('transactionTabs').classList.toggle('single',single);
 }
 function render(){renderSetup();renderHome();renderAccounts();renderTransactions()}
 function nav(which){currentPage=which;for(const p of ['home','transactions','accounts'])el('page-'+p).classList.toggle('is-hidden',p!==which);document.querySelectorAll('[data-nav]').forEach(n=>n.classList.toggle('active',n.dataset.nav===which));window.scrollTo(0,0)}
 function openDialog(id){el(id).showModal()}
 function closeDialog(id){el(id).close()}
 let editingBasis=null;
 function setTxType(typ,opening=false){
   if(typ==='transfer' && activeAccounts().length<2)return;
   const origin=el('transactionFrom'),destination=el('transactionTo');
   // The primary account follows the user's selection across the tabs.
   // Preserve both sides when editing a saved transfer.
   if(!opening && chosenType!==typ){
     if(typ==='income' && chosenType==='expense')destination.value=origin.value;
     if(typ==='expense' && chosenType==='income')origin.value=destination.value;
     if(typ==='transfer' && chosenType==='income' && destination.value===origin.value){
       origin.selectedIndex=(destination.selectedIndex+1)%activeAccounts().length;
     }
   }
   chosenType=typ;
   document.querySelectorAll('[data-type]').forEach(button=>{
     button.classList.toggle('selected',button.dataset.type===typ);
     button.setAttribute('aria-pressed',String(button.dataset.type===typ));
   });
   el('fromField').classList.toggle('is-hidden',typ==='income');
   el('toField').classList.toggle('is-hidden',typ==='expense');
   el('categoryField').classList.toggle('is-hidden',typ==='transfer');
   el('fromLabel').textContent=typ==='transfer'?'Da quale conto?':'Quale conto ha pagato?';
   el('toLabel').textContent=typ==='transfer'?'Verso quale conto?':'Su quale conto?';
   origin.required=typ!=='income';
   destination.required=typ!=='expense';
   if(typ==='transfer' && activeAccounts().length>1 && origin.value===destination.value){
     destination.selectedIndex=(origin.selectedIndex+1)%activeAccounts().length;
   }
   const category=el('transactionCategory');
   const previous=category.value;
   category.required=typ!=='transfer';
   const list=typ==='income'?incomeCategories:expenseCategories;
   category.innerHTML='<option value="">Scegli categoria</option>'+list.map(c=>
     '<option value="'+esc(c)+'">'+esc(c)+'</option>').join('');
   if(!opening && list.includes(previous)) category.value=previous;
   showPreview();
 }
 function openTransaction(id=null){
   if(!activeAccounts().length)return openAccount();
   if(id&&state.transactions.some(t=>t.id===id&&touchesClosed(t)))return notify('Movimento di un conto chiuso: storico conservato.');
   editingTxn=id;
   const t=state.transactions.find(x=>x.id===id);
   editingBasis=null;
   el('transactionModalTitle').textContent=t?'Modifica movimento':'Nuovo movimento';
   el('transactionAmount').value=t?String(t.amount).replace('.',','):'';
   el('transactionDate').value=t?.date||localDate();
   el('transactionNote').value=t?.note||'';
   const account=t?.from||t?.to||state.lastAccount;
   el('transactionFrom').innerHTML=accountOptions(t?.from||account);
   el('transactionTo').innerHTML=accountOptions(t?.to||account);
   setTxType(t?.type||'expense',true);
   if(t && t.type!=='transfer'){
     const category=el('transactionCategory');
     if(![...category.options].some(o=>o.value===t.category)){
       category.innerHTML+='<option value="'+esc(t.category)+'">'+esc(t.category)+'</option>';
     }
     category.value=t.category;
   }
   el('transactionError').hidden=true;
   openDialog('transactionModal');
 }
 function draft(){
   const raw=el('transactionAmount').value.trim().replace(',','.');
   const amount=/^(?:\d+(?:\.\d{0,2})?|\.\d{1,2})$/.test(raw)?Number(raw):0;
   return {
     type:chosenType,amount,date:el('transactionDate').value,
     from:chosenType==='income'?null:el('transactionFrom').value,
     to:chosenType==='expense'?null:el('transactionTo').value
   };
 }
 function showPreview(){
   const box=el('budgetPreview');
   const t=draft();
   el('transactionError').hidden=true;
   box.hidden=true;
   if(!t.amount || t.amount>1000000000 || !idsAccountValid(t,state.accounts))return;
   if(!validDate(t.date))return;
   const key=t.date.slice(0,7);
   // Ricalcola la base solo quando cambiano il mese o l'archivio.
   if(!editingBasis || editingBasis.key!==key || editingBasis.data!==state){
     const before=budgetFor(key);
     const without={...before};
     budgetEntry(without,state.transactions.find(x=>x.id===editingTxn),-1);
     editingBasis={key,data:state,before,without};
   }
   const original=state,cache=ledgerCache;
   let after;
   try{state={...state,transactions:[...state.transactions.filter(x=>x.id!==editingTxn),{...t,id:editingTxn||'preview',created:state.transactions.find(x=>x.id===editingTxn)?.created??Date.now()}]};after=budgetFor(key);}finally{state=original;ledgerCache=cache;}
   box.textContent=budgetMessage(editingBasis.before,after,t);
   box.hidden=false;
 }
 for(const event of ['input','change'])el('transactionForm').addEventListener(event,showPreview);
 function formError(id,message){
   const box=el(id);
   box.textContent=message;
   box.hidden=false;
 }
 el('transactionForm').addEventListener('submit',async e=>{
   e.preventDefault();
   const t=draft();
   const fail=msg=>formError('transactionError',msg);
   if(!Number.isFinite(t.amount)||t.amount<=0||t.amount>1000000000)return fail('Scrivi un importo positivo con al massimo due decimali.');
   if(!validDate(t.date))return fail('Seleziona una data valida.');
   if(t.type==='transfer'&&t.from===t.to)return fail('Seleziona due conti diversi.');
   if(!idsAccountValid(t,activeAccounts()))return fail('Seleziona un conto valido.');
   const category=t.type==='transfer'?'Giroconto':el('transactionCategory').value;
   if(!category)return fail('Scegli una categoria.');
   const previous=state.transactions.find(x=>x.id===editingTxn);
   const item={
     ...t,id:editingTxn||uid(),amount:toCents(t.amount)/100,
     category,note:el('transactionNote').value.trim().slice(0,120),created:previous?.created??Date.now()
   };
   const transactions=editingTxn?state.transactions.map(x=>x.id===editingTxn?item:x):[...state.transactions,item];
   const key=item.date.slice(0,7);
   const before=budgetFor(key);
   if(!await commit({...state,transactions,lastAccount:t.from||t.to}))return fail(saveFailure);
   closeDialog('transactionModal');
   const text=t.type==='income' && before.included.has(t.to)?'Entrata su '+nameFor(t.to):editingTxn?'Movimento aggiornato':'Movimento salvato';
   editingBasis=null;
   notify(text+' · '+budgetMessage(before,budgetFor(key),t));
 });
 let accountSaving=false;
 function accountDraft(){
   return {name:el('accountName').value.trim().slice(0,45),type:el('accountType').value,opening:Number(el('accountOpening').value),includeInBudget:el('accountInBudget').checked};
 }
 function accountChanged(){
   const a=state.accounts.find(x=>x.id===editingAccount),d=accountDraft();
   return !a||d.name!==a.name||d.type!==a.type||d.opening!==a.opening||d.includeInBudget!==a.includeInBudget;
 }
 function updateAccountSave(){
   const d=accountDraft();
   el('deleteAccount').disabled=accountSaving;
   el('saveAccount').disabled=accountSaving||!accountChanged()||!d.name||!el('accountOpening').value.trim()||!validMoney(d.opening);
 }
 for(const event of ['input','change'])el('accountForm').addEventListener(event,updateAccountSave);
 function openAccount(id=null){
   if(readError)return notify('Archivio non disponibile. Controlla il backup in Conti.');
   if(id&&!activeAccounts().some(a=>a.id===id))return;
   editingAccount=id;
   el('deleteAccount').hidden=!id;
   const a=state.accounts.find(x=>x.id===id);
   el('accountModalTitle').textContent=a?'Modifica conto':state.accounts.length?'Aggiungi conto':'Primo conto';
   el('accountName').value=a?.name||'';
   el('accountType').value=a?.type||'bank';
   el('accountOpening').value=a?String(a.opening):'0';
   el('accountInBudget').checked=a?.includeInBudget ?? true;
   el('accountError').hidden=true;
   updateAccountSave();
   openDialog('accountModal');
 }
 el('accountForm').addEventListener('submit',async e=>{
   e.preventDefault();
   if(accountSaving||!accountChanged())return;
   const opening=Number(el('accountOpening').value);
   const name=el('accountName').value.trim();
   if(!name||!validMoney(opening)||!el('accountOpening').value.trim())return formError('accountError','Controlla nome e saldo iniziale.');
   const account={id:editingAccount||uid(),name:name.slice(0,45),type:el('accountType').value,
     opening:toCents(opening)/100,includeInBudget:el('accountInBudget').checked};
   const accounts=editingAccount?state.accounts.map(a=>a.id===editingAccount?account:a):[...state.accounts,account];
   accountSaving=true;updateAccountSave();
   let saved=false;
   try{saved=await commit({...state,accounts})}finally{accountSaving=false;updateAccountSave()}
   if(!saved)return formError('accountError',saveFailure);
   closeDialog('accountModal');
   notify((editingAccount?'Conto aggiornato':'Conto aggiunto')+
     (account.includeInBudget?' · Incluso nel budget':' · Escluso dal budget'));
 });
 el('deleteAccount').addEventListener('click',async()=>{
   const account=activeAccounts().find(a=>a.id===editingAccount);
   if(!account||accountSaving||readError)return;
   if(!confirm('Eliminare '+account.name+' dai conti attivi? Il saldo sarà escluso dal totale e dal budget; i movimenti resteranno nello storico. Le modifiche non salvate saranno scartate.'))return;
   accountSaving=true;updateAccountSave();
   let saved=false;
   try{saved=await commit({...state,accounts:state.accounts.map(a=>a.id===account.id?{...a,closedOn:localDate(),closedAt:Date.now()}:a),lastAccount:state.lastAccount===account.id?null:state.lastAccount});}finally{accountSaving=false;updateAccountSave()}
   if(!saved)return formError('accountError',saveFailure);
   closeDialog('accountModal');notify('Conto eliminato dai conti attivi. Storico conservato.');
 });
 async function exportData(protectedBackup=false){
  if(!state.accounts.length)return;
  if(readError&&!confirm('Esportare la copia attualmente visualizzata? Potrebbe non essere la revisione più recente.'))return;
  let json=JSON.stringify(state);if(protectedBackup){const password=prompt('Password del backup (almeno 12 caratteri, non recuperabile)');if(!password||password.length<12||password!==prompt('Conferma password backup'))return notify('Backup annullato');try{const s=crypto.getRandomValues(new Uint8Array(16));json=JSON.stringify(await Vault.seal(state,await Vault.derive(password,s),s));}catch(e){return notify('Cifratura non riuscita');}}const filename=`finanze-backup-${protectedBackup?'protetto-':''}${localDate()}.json`;if(window.AndroidBackup&&typeof AndroidBackup.exportJson==='function'){AndroidBackup.exportJson(json);return}
  if(typeof File==='function' && navigator.share && navigator.canShare){
    const file=new File([json],filename,{type:'application/json'});
    if(navigator.canShare({files:[file]})){try{await navigator.share({files:[file]});return}catch(e){if(e.name==='AbortError')return}}
  }
  const blob=new Blob([json],{type:'application/json'}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=filename;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),2000);notify('Backup generato')}
 // Il selettore Android può restituire il file prima che la pagina torni
 // visibile. Mostra la conferma di ripristino solo quando l'app è in primo piano.
 let pendingImport=null,paused=false;
 function inForeground(){return !paused && !document.hidden}
 async function importData(json){
   if(!inForeground()){pendingImport=json;return;}
   try{
     if(typeof json!=='string'||json.length>10000000)throw Error('File troppo grande');let raw=JSON.parse(json);if(raw?.format==='graphite-vault'){const password=prompt('Password del backup');if(!password)return;raw=await Vault.open(raw,await Vault.derive(password,Vault.salt(raw)));}const data=validateState(raw);
     if(!data.accounts.length)throw Error('Il backup non contiene conti.');
     const confirmation='Ripristinare '+data.accounts.length+(data.accounts.length===1?' conto':' conti')+' e '+
       data.transactions.length+(data.transactions.length===1?' movimento?':' movimenti?')+
       (state.accounts.length || readError?' I dati attuali verranno sostituiti.':'');
     if(!window.confirm(confirmation))return;
     if(!inForeground()){pendingImport=json;return;}
     if(!await commit(data,true))return notify(saveFailure);
     openCurrentPeriod();
     nav('home');
     notify('Backup ripristinato');
   }catch(e){notify('Importazione non riuscita. '+(e.message||'File non valido'))}
 }
 window.receiveBackupJson=importData;
 function runImport(){if(window.AndroidBackup&&typeof AndroidBackup.importJson==='function'){AndroidBackup.importJson()}else el('fileImport').click()}
 el('fileImport').addEventListener('change',async e=>{const f=e.target.files?.[0];if(!f)return;if(f.size>10000000){notify('File troppo grande');return}try{importData(await f.text())}catch(e){notify('Impossibile leggere il file')}finally{e.target.value=''}});
 function mayCloseAccount(){
   if(accountSaving)return false;
   const d=accountDraft();
   const dirty=editingAccount?accountChanged():!!d.name||d.type!=='bank'||d.opening!==0||!d.includeInBudget;
   return !dirty||confirm('Scartare le modifiche al conto?');
 }
 el('accountModal').addEventListener('cancel',e=>{if(!mayCloseAccount())e.preventDefault()});
 document.querySelectorAll('[data-close]').forEach(b=>b.addEventListener('click',()=>{
   if(b.dataset.close==='accountModal'&&!mayCloseAccount())return;
   closeDialog(b.dataset.close);
 }));
 document.querySelectorAll('[data-nav]').forEach(b=>b.addEventListener('click',()=>nav(b.dataset.nav)));
 document.querySelectorAll('[data-type]').forEach(b=>b.addEventListener('click',()=>setTxType(b.dataset.type)));
 document.addEventListener('click',async e=>{
   const edit=e.target.closest('[data-edit-tx]');
   const del=e.target.closest('[data-delete-tx]');
   const account=e.target.closest('[data-edit-account]');
   const month=e.target.closest('[data-month]');
   if(edit) openTransaction(edit.dataset.editTx);
   if(account) openAccount(account.dataset.editAccount);
   if(month) openMonthHistory(month.dataset.month);
   if(del && window.confirm('Eliminare questo movimento?')){
     if(!inForeground()) return;
     const target=state.transactions.find(t=>t.id===del.dataset.deleteTx);
     if(!target)return;
     if(touchesClosed(target))return notify('Movimento di un conto chiuso: storico conservato.');
     const key=target.date.slice(0,7),before=budgetFor(key);
     const transactions=state.transactions.filter(t=>t.id!==target.id);
     if(!await commit({...state,transactions}))return notify(saveFailure);
     notify('Movimento eliminato · '+budgetMessage(before,budgetFor(key)));
   }
 });
 el('fab').addEventListener('click',()=>openTransaction());
 for(const key of ['addAccount','firstAccount','transactionFirstAccount']){
   el(key).addEventListener('click',()=>openAccount());
 }
 el('backupShortcut').addEventListener('click',()=>nav('accounts'));
 el('exportBtn').addEventListener('click',()=>exportData(false));
 el('exportProtectedBtn').addEventListener('click',()=>exportData(true));
 el('importBtn').addEventListener('click',runImport);
 el('firstImport').addEventListener('click',runImport);
 // Il rientro aggiorna il periodo e completa un eventuale ripristino in attesa.
 function resume(){
   if(!inForeground())return;
   syncCalendar();
   if(pendingImport!==null){
     const json=pendingImport;
     pendingImport=null;
     importData(json);
   }
 }
 function pause(){clearTimeout(dayTimer)}
 window.finanzePause=()=>{paused=true;pause()};
 window.finanzeResume=()=>{paused=false;resume()};
 document.addEventListener('visibilitychange',()=>document.hidden?pause():resume());
 window.addEventListener('pageshow',resume);
 window.addEventListener('focus',resume);
 // Track the local calendar, not UTC. Only views following today advance.
 let visibleMonth=thisMonth(),dayTimer=null;
 function syncCalendar(){
   const key=thisMonth();
   if(key!==visibleMonth){
     for(const id of ['homeMonth','filterMonth']){
       if(el(id).value===visibleMonth) el(id).value=key;
     }
     visibleMonth=key;
     renderHome();
     renderTransactions();
   }
   clearTimeout(dayTimer);
   if(!inForeground())return;
   const now=new Date();
   const midnight=new Date(now.getFullYear(),now.getMonth(),now.getDate()+1);
   dayTimer=setTimeout(syncCalendar,Math.max(1,midnight.getTime()-now.getTime()));
 }
 function selectMonth(key){
   const valid=/^\d{4}-(0[1-9]|1[0-2])$/.test(key);
   el('homeMonth').value=valid?key:thisMonth();
   renderHome();
 }
 function openCurrentPeriod(){
   selectMonth(thisMonth());
   el('filterMonth').value=thisMonth();
   renderTransactions();
   window.scrollTo(0,0);
 }
 function openMonthHistory(key){
   selectMonth(key);
   el('filterMonth').value=key;
   el('filterAccount').value='all';
   el('filterType').value='all';
   el('filterText').value='';
   renderTransactions();
   nav('transactions');
 }
 el('homeMonth').value=visibleMonth;
 el('filterMonth').value=visibleMonth;
 el('homeMonth').addEventListener('change',()=>selectMonth(el('homeMonth').value));
 el('yearSelect').addEventListener('change',()=>{
   const year=el('yearSelect').value;
   // For a past year, open its last month with records, or December if empty.
   const last=txSorted().find(t=>t.date.startsWith(year+'-'));
   const key=year===thisMonth().slice(0,4)?thisMonth():last?.date.slice(0,7)||year+'-12';
   selectMonth(key);
 });
 el('goToday').addEventListener('click',openCurrentPeriod);
 el('currentYear').addEventListener('click',openCurrentPeriod);
 el('monthHistory').addEventListener('click',()=>openMonthHistory(el('homeMonth').value));
 for(const id of ['filterMonth','filterType','filterAccount','filterText']){
   el(id).addEventListener('input',renderTransactions);
   el(id).addEventListener('change',renderTransactions);
 }
 el('storageWarning').hidden=!readError;
 updatePrivacyIcon();
 render();
 storageStatus();
 if(fresh)alert('Nessun archivio trovato. Se avevi dati, importa il backup prima di creare conti.');
 syncCalendar();
})();
