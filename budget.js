'use strict';
// Graphite 1.2.0 · calcolo locale in centesimi. Nessuna scrittura nell'archivio.
const GraphiteBudget=(()=>{
 const cents=n=>Math.round(n*100);
 const month=t=>t.date.slice(0,7);
 const legacy=t=>t?.type==='income' && t.category==='Rimborsi';
 const kind=t=>legacy(t)?'refund':t.type;
 const share=n=>Math.sign(n)*Math.round(Math.abs(n)/12)||0;
 const index=key=>Number(key.slice(0,4))*12+Number(key.slice(5,7))-1;
 const keyOf=n=>String(Math.floor(n/12)).padStart(4,'0')+'-'+String(n%12+1).padStart(2,'0');
 function post(t,apply){
   const n=cents(t.amount);
   if(t.type==='expense'||t.type==='transfer')apply(t.from,-n);
   if(t.type!=='expense')apply(t.to,n);
 }
 function outside(t,included){
   if(t.type==='expense')return !included.has(t.from);
   if(t.type==='transfer')return !included.has(t.from)&&!included.has(t.to);
   return !included.has(t.to);
 }
 // Valida tutti i riferimenti indipendentemente dall'ordine nel backup.
 function links(transactions){
   const byId=new Map(transactions.map(t=>[t.id,t])),paid=new Map();
   for(const t of transactions){
     if(t.type!=='refund')continue;
     if(!Array.isArray(t.allocations)||!t.allocations.length||t.allocations.length>transactions.length)
       throw Error('Scegli una spesa da rimborsare.');
     let total=0;
     const used=new Set();
     for(const part of t.allocations){
       const expense=byId.get(part?.expenseId);
       if(expense?.type!=='expense')throw Error('Spesa mancante o modificata. Controlla prima i rimborsi collegati.');
       if(t.date<expense.date)throw Error('Il rimborso precede la spesa. Controlla le date.');
       if(used.has(expense.id))throw Error('La stessa spesa è stata selezionata due volte.');
       used.add(expense.id);
       if(typeof part.amount!=='number'||!Number.isFinite(part.amount)||part.amount<=0||part.amount>1e9||
         cents(part.amount)<=0||Math.abs(part.amount*100-cents(part.amount))>=0.0001)
         throw Error('Inserisci una quota positiva con al massimo due decimali.');
       const n=cents(part.amount),sum=(paid.get(expense.id)||0)+cents(part.amount);
       if(sum>cents(expense.amount))throw Error('I rimborsi superano l’importo della spesa.');
       paid.set(expense.id,sum);
       total+=n;
     }
     if(total!==cents(t.amount))throw Error('La somma delle quote deve coincidere con il rimborso.');
   }
   return {byId,paid};
 }
 function totals(row){
   const base=row.opening-row.excluded+row.income+row.transfers+row.closures;
   const amount=share(base);
   const linked=Math.min(row.gross,row.linked);
   const applied=Math.min(row.unlinked,row.gross-linked);
   const spent=row.gross-linked-applied;
   return {...row,base,amount,linked,applied,spent,left:amount-spent};
 }
 function build(data,today){
   const {accounts,transactions}=data;
   const {byId,paid}=links(transactions);
   const receipts=new Map(),later=new Map(),monthly=new Map(),history=new Map();
   const running=new Map(accounts.map(a=>[a.id,cents(a.opening)]));
   const included=new Set(accounts.filter(a=>a.includeInBudget).map(a=>a.id));
   const closed=new Set();
   // Un incasso tardivo rettifica il costo originario. La cassa resta alla data di accredito.
   for(const t of transactions){
     if(t.type!=='refund')continue;
     for(const part of t.allocations){
       const expense=byId.get(part.expenseId);
       if(!receipts.has(expense.id))receipts.set(expense.id,[]);
       receipts.get(expense.id).push({refund:t,amount:part.amount});
       if(t.date>today)continue;
       if(month(t)>month(expense))later.set(expense.id,(later.get(expense.id)||0)+cents(part.amount));
     }
   }
   const events=transactions.map(t=>({date:t.date,at:t.created||0,t}));
   for(const a of accounts)if(a.closedOn)events.push({date:a.closedOn,at:a.closedAt,a});
   events.sort((a,b)=>a.date.localeCompare(b.date)||a.at-b.at||Number(!!a.a)-Number(!!b.a));
   function newRow(key,values,ids,closedIds){
     let opening=0,excluded=0;
     for(const [id,n] of values){
       if(closedIds.has(id))continue;
       opening+=n;
       if(!ids.has(id))excluded+=n;
     }
     return {key,opening,excluded,included:new Set(ids),income:0,transfers:0,closures:0,
       gross:0,linked:0,later:0,unlinked:0,received:0,ordinary:0,outflow:0,unassignedCount:0};
   }
   const latest=[];
   let first=null;
   const accountsById=new Map(accounts.map(a=>[a.id,a]));
   function covers(t){
     const a=accountsById.get(t.from);
     return a.includeInBudget&&(!a.closedOn||t.date<a.closedOn||t.date===a.closedOn&&t.created<=a.closedAt);
   }
   for(const event of events){
     const key=month(event);
     if(!monthly.has(key))monthly.set(key,newRow(key,running,included,closed));
     const row=monthly.get(key);
     if(event.a){
       const id=event.a.id;
       if(included.delete(id))row.closures-=running.get(id);
       row.included.delete(id);
       closed.add(id);
       continue;
     }
     const t=event.t,n=cents(t.amount),into=included.has(t.to),from=included.has(t.from);
     latest.push(t);
     let out=outside(t,included);
     switch(kind(t)){
       case 'income':
         row.ordinary+=n;
         if(into)row.income+=n;
         break;
       case 'expense':
         row.outflow+=n;
         if(from){
           row.gross+=n;
           const adjustment=later.get(t.id)||0;
           row.later+=adjustment;
           row.linked+=adjustment;
         }
         break;
       case 'transfer':
         if(into!==from)row.transfers+=into?n:-n;
         break;
       case 'refund':
         row.received+=n;
         if(legacy(t)){
           row.unassignedCount++;
           if(into&&t.date<=today)row.unlinked+=n;
         }else{
           out=true;
           for(const part of t.allocations){
             const expense=byId.get(part.expenseId);
             if(!covers(expense))continue;
             out=false;
             if(month(expense)===key&&t.date<=today)row.linked+=cents(part.amount);
           }
         }
     }
     if(!out&&first===null)first=key;
     const {amount,left}=totals(row);
     history.set(t.id,{amount,left,outside:out});
     post(t,(id,change)=>running.set(id,running.get(id)+change));
   }
   function budgetFor(key){
     if(monthly.has(key))return totals(monthly.get(key));
     const before=new Set(accounts.filter(a=>a.closedOn&&a.closedOn.slice(0,7)<key).map(a=>a.id));
     const ids=new Set(accounts.filter(a=>a.includeInBudget&&!before.has(a.id)).map(a=>a.id));
     const values=new Map(accounts.map(a=>[a.id,cents(a.opening)]));
     for(const t of transactions)if(month(t)<key)post(t,(id,n)=>values.set(id,values.get(id)+n));
     return totals(newRow(key,values,ids,before));
   }
   function autonomy(key){
     const current=today.slice(0,7);
     if(!first||key<first||key>current)return null;
     const end=index(key)-(key===current?1:0);
     const start=Math.max(end-11,index(first));
     const provisional=end<start;
     let count=0,total=0;
     for(let i=start;i<=Math.max(start,end);i++){
       const row=monthly.get(keyOf(i));
       total+=row?totals(row).spent:0;
       count++;
     }
     const until=key===current?today:key+'-31';
     const active=accounts.filter(a=>a.includeInBudget&&(!a.closedOn||a.closedOn>until));
     if(!active.length)return null;
     const ids=new Set(active.map(a=>a.id));
     let cash=active.reduce((sum,a)=>sum+cents(a.opening),0);
     for(const t of transactions)if(t.date<=until)post(t,(id,n)=>{if(ids.has(id))cash+=n});
     return {cash,count,provisional,average:Math.round(total/count),months:total?Math.max(0,cash)*count/total:null};
   }
   function year(y){
     const rows=Array.from({length:12},(_,i)=>{
       const key=y+'-'+String(i+1).padStart(2,'0'),r=monthly.get(key);
       return {month:key,income:r?.ordinary||0,refund:r?.received||0,expense:r?.outflow||0};
     });
     const sum=k=>rows.reduce((s,r)=>s+r[k],0);
     return {rows,income:sum('income'),refund:sum('refund'),expense:sum('expense')};
   }
   return {byId,paid,receipts,history,budgetFor,year,autonomy,latest:latest.reverse(),balances:Object.fromEntries(running)};
 }
 return {build,kind,legacy,links,outside};
})();
