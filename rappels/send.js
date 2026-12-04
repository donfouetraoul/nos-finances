// Envoie les rappels (activités, événements, tâches Focus) par notification.
// Réutilise le code de famille.html pour calculer les occurrences : mêmes règles que dans l'application.
const fs=require('fs'),admin=require('firebase-admin');
const PARENTS=['donfouetplatini@gmail.com','laetitia.lemessom@gmail.com'];
const mn=v=>{const q=String(v||'').split(':');return (+q[0]||0)*60+(+q[1]||0)};
(async()=>{
admin.initializeApp({credential:admin.credential.cert(JSON.parse(process.env.FIREBASE_SA))});
const db=admin.firestore(),snap=await db.collection('famille').get(),docs={},toks=[];
snap.forEach(d=>{if(d.id.startsWith('tok_'))toks.push({id:d.id,...d.data()});else docs[d.id]=d.data()});
if(!toks.length){console.log('Aucun appareil inscrit.');return}
// charge la logique de l'application avec des faux services
const html=fs.readFileSync('famille.html','utf8'),st=html.indexOf('<script type="module">'),src=html.slice(st+22,html.indexOf('</script>',st)).replace(/^import .*$/mg,'');
const fb=`const initializeApp=()=>({});const getAuth=()=>({});class GoogleAuthProvider{};const signInWithPopup=async()=>{};const signInWithRedirect=async()=>{};const onAuthStateChanged=(a,cb)=>{cb(null)};const signOut=()=>{};const getFirestore=()=>({});const doc=()=>({});const serverTimestamp=()=>0;const onSnapshot=()=>{};const setDoc=async()=>{};const deleteDoc=async()=>{};`;
globalThis.__noTimer=true;const el={innerHTML:'',style:{setProperty(){}}};
globalThis.document={getElementById:()=>el,addEventListener(){},createElement:()=>({}),body:{}};globalThis.window=globalThis;
(0,eval)(fb+src);
const T=window.__t,S=T.S,MODS={membres:['people'],agenda:['events','acts','log','zone','hols','holOff'],courses:['items','hist','spend'],repas:['recipes','meals','tpls','stock'],taches:['tasks','tlog','ledger'],focus:['ft','fg','fr','fn','fl','fh'],devoirs:['hw','hs']};
Object.keys(MODS).forEach(m=>{if(docs[m]&&docs[m].json){try{const d=JSON.parse(docs[m].json);MODS[m].forEach(k=>{if(d[k]!==undefined)S[k]=d[k]})}catch(e){}}});
const iso=d=>d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');
const now=new Date(),nowM=now.getHours()*60+now.getMinutes(),days=[iso(now),iso(new Date(now.getTime()+864e5))];
const emailOf=id=>{const p=S.people.find(x=>x.id===id);return p&&p.email?p.email.trim().toLowerCase():''};
const todo=[];
days.forEach((d,k)=>{
 T.itemsOn(d).forEach(x=>{if(x.status||!x.notif)return;const trig=k*1440+mn(x.s)-x.notif;let to=(x.who||[]).map(emailOf).filter(Boolean);if(!to.length)to=PARENTS;
  todo.push({key:x.k+'|'+d+'|'+x.notif,trig,to,title:x.title,body:(x.who||[]).map(id=>{const p=S.people.find(q=>q.id===id);return p?p.prenom:''}).filter(Boolean).join(', ')+' · '+x.title+' à '+x.s+(x.place?' ('+x.place+')':'')})});
 S.people.filter(p=>p.type==='adulte'&&p.email).forEach(p=>{T.ftOn(d,p.id).forEach(t=>{if(!t.time||T.fSt(t,d).done)return;if(t.prio!=='Essentielle'&&T.fEn(d,p.id)===1)return;todo.push({key:'f'+t.id+'|'+d,trig:k*1440+mn(t.time)-30,to:[p.email.trim().toLowerCase()],title:'Focus',body:'🎯 '+t.title+' avant '+t.time})})});
 S.people.filter(p=>p.type==='adulte'&&p.email).forEach(p=>{T.habOn(d,p.id).forEach(h=>h.slots.forEach((tm,i)=>{if(!tm||h.done.includes(i))return;todo.push({key:'h'+h.id+'|'+d+'|'+i,trig:k*1440+mn(tm),to:[p.email.trim().toLowerCase()],title:'Habitude',body:'🌱 '+h.name+' · '+tm})}))});
});
const log=new Set((docs.pushlog&&docs.pushlog.keys)||[]);let sent=0;
for(const r of todo){const diff=r.trig-nowM;if(!(diff<=2&&diff>-12)||log.has(r.key))continue;
 const targets=toks.filter(t=>r.to.includes(String(t.email||'').toLowerCase()));
 for(const t of targets){try{await admin.messaging().send({token:t.token,data:{title:r.title,body:r.body,url:'famille.html',tag:r.key},webpush:{headers:{Urgency:'high',TTL:'3600'}}});sent++}catch(e){console.log('échec',e.code);if(/registration-token-not-registered|invalid-argument|invalid-registration/.test(e.code||''))await db.collection('famille').doc(t.id).delete()}}
 log.add(r.key);console.log('Rappel :',r.body,'→',targets.length,'appareil(s)')}
await db.collection('famille').doc('pushlog').set({keys:[...log].slice(-300)});
console.log('Terminé,',sent,'notification(s) envoyée(s).');
})().catch(e=>{console.error(e);process.exit(1)});
