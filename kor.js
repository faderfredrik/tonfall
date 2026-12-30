/* ========== Kör! Flerspelarläget. Byggs in i src.html av build.py och delar dess variabler. ==========
   Storskärmen (K) äger tid, träffar och poäng. Mobilerna (M) mäter tonhöjd och styrka och skickar siffror, aldrig ljud. */
const KOR={
  MIN:.35,        // lägsta styrka jämfört med kalibreringen för att en röst ska räknas
  MARGIN:1,       // en annan mobil blockerar om den hör tonen mer än så här många gånger starkare
  WIN:150,        // ms bakåt som styrkorna jämförs över
  FRESH:250,      // ms innan ett röstvärde är för gammalt
  LAG:.12,        // s extra ekospärr, för nätets och tv:ns fördröjning
  SEND:40,        // ms mellan röstpaketen
  LOST:3000,      // ms utan paket innan en mobil räknas som borta
  CALMIN:.008,    // lägsta styrka som duger att kalibrera på
  HOLD:.4,        // s som tonen ska hållas
  WAVES:8,        // klanger per runda
  FAST:.55,       // falltid i sista klangen jämfört med första
  SHORTEST:2.4    // s, kortaste falltid
};
const COL=['#ff8f78','#7cc4ff','#ffd84d','#8fe6b0'],INK='#3b0a17',SYMS=['cirkel','triangel','fyrkant','stjärna'];
const ABC='BCDFGHJKLMNPQRSTVWXZ',DEBUG=location.hash==='#debug';
const BASE=location.protocol==='file:'?'https://faderfredrik.github.io/tonfall/':location.origin+location.pathname.replace(/index\.html$/,'');
let K=null,M=null,lock=null;
const now=()=>performance.now();

function symD(i,r){
  if(i===0)return`M${-r},0a${r},${r} 0 1,0 ${2*r},0a${r},${r} 0 1,0 ${-2*r},0Z`;
  const poly=(n,rr)=>'M'+Array.from({length:n},(_,k)=>{const a=-Math.PI/2+k*2*Math.PI/n,q=rr(k);return`${(Math.cos(a)*q).toFixed(2)},${(Math.sin(a)*q).toFixed(2)}`}).join('L')+'Z';
  if(i===1)return poly(3,()=>r*1.25);
  if(i===2)return`M${-r*.9},${-r*.9}H${r*.9}V${r*.9}H${-r*.9}Z`;
  return poly(10,k=>k%2?r*.56:r*1.3);
}
function symEl(i,size,disc){
  const s=document.createElementNS('http://www.w3.org/2000/svg','svg');s.setAttribute('viewBox','-12 -12 24 24');s.setAttribute('width',size);s.setAttribute('height',size);s.setAttribute('role','img');s.setAttribute('aria-label',SYMS[i]);
  const add=(d,f)=>{const p=document.createElementNS(s.namespaceURI,'path');p.setAttribute('d',d);p.setAttribute('fill',f);s.append(p)};
  if(disc)add(symD(0,12),COL[i]);add(symD(i,disc?5.4:8.5),INK);return s;
}
const el=(tag,cls,...kids)=>{const e=document.createElement(tag);if(cls)e.className=cls;e.append(...kids);return e};
async function wake(){try{lock=await navigator.wakeLock?.request('screen')}catch{}}
document.addEventListener('visibilitychange',async()=>{
  if(document.hidden||!(K||M))return;
  wake();ac?.resume();
  if(M?.joined&&!mic?.active)try{await openMic(false)}catch{}
});
let libs;
function klibs(){
  const load=src=>new Promise((ok,no)=>{const s=document.createElement('script');s.src=src;s.onload=ok;s.onerror=no;document.head.append(s)});
  return libs||=Promise.all([load('lib/peerjs.min.js'),load('lib/qrcode.js')]).catch(e=>{libs=null;throw e});
}
/* Röstdata går i en egen kanal som får tappa paket. Den öppnas på båda sidor med samma nummer. */
const lossy=c=>c.peerConnection.createDataChannel('rost',{negotiated:true,id:100,ordered:false,maxRetransmits:0});

/* ---------- Storskärmen: rummet ---------- */
async function kroom(){
  readCfg();show('err',false);audio();useMouse=false;$('go').disabled=true;
  try{await klibs()}catch{$('err').textContent='Kör! kunde inte laddas. Kontrollera att datorn har internet och försök igen.';show('err',true);return}finally{$('go').disabled=false}
  K={code:'',err:'',peer:null,players:[],roster:[],lost:null,sent:0,dbg:0};
  K.beat=setInterval(()=>K?.players.forEach(p=>ksend(p,{t:'hb'})),1000);
  G=null;note=null;wave=null;trail=[];tonic=57;setScale(cfg.scale);kopen();screen('lobby');klobby();wake();
}
function kopen(){
  const k=K,code=Array.from({length:4},()=>ABC[Math.random()*ABC.length|0]).join(''),peer=k.peer=new Peer('tonfall-'+code,{debug:0});
  const mine=()=>K===k&&k.peer===peer;
  peer.on('open',()=>{if(mine()){k.code=code;k.err='';klobby()}});
  peer.on('connection',c=>mine()&&kjoin(k,c));
  peer.on('disconnected',()=>setTimeout(()=>mine()&&!peer.destroyed&&peer.disconnected&&peer.reconnect(),1500));
  peer.on('error',e=>{
    if(!mine()||k.code)return;
    if(e.type==='unavailable-id'){peer.destroy();return kopen()}
    k.err='Rummet gick inte att öppna. Kontrollera att datorn har internet. Vi försöker igen.';klobby();
    if(peer.destroyed)setTimeout(()=>mine()&&kopen(),2500)});
}
function kclose(){
  if(!K)return;
  const k=K;K=null;clearInterval(k.beat);k.players.forEach(p=>ksend(p,{t:'bye'}));setTimeout(()=>k.peer?.destroy(),300);
  $('cue').style.color='';$('kstat').replaceChildren();
}
const ksend=(p,d)=>{if(p.conn?.open)p.conn.send(d)};
const kview=(p,v)=>{p.view=v;ksend(p,{t:'view',i:p.i,name:p.name,...v})};
const ready=()=>K.players.filter(p=>p.live&&p.cal);
const playing=()=>state==='play'||state==='pause';
const inRound=p=>playing()&&K.roster.includes(p);
function kjoin(k,c){
  let p=null;
  c.on('open',()=>{
    const ch=lossy(c);c.rost=ch;
    ch.onmessage=e=>{
      let d;try{d=JSON.parse(e.data)}catch{return}
      if(!p||p.conn!==c||!(d.n>p.n))return;
      if(p.n<0)p.n0=d.n;p.n=d.n;p.got++;p.seen=now();
      const s={t:p.seen,m:Number.isFinite(d.m)?d.m:null,l:Number.isFinite(d.l)?d.l:0};p.last=s;p.hist.push(s);if(p.hist.length>60)p.hist.shift();
    }});
  c.on('data',d=>{
    if(K!==k||!d)return;
    if(d.t==='join'){
      const id=String(d.pid||'').slice(0,40);p=k.players.find(q=>q.id===id);
      if(!p){
        let i=[0,1,2,3].find(i=>!k.players.some(q=>q.i===i));
        if(i==null){const gone=k.players.find(q=>!q.live&&!inRound(q));if(!gone)return c.send({t:'full'});i=gone.i;k.players.splice(k.players.indexOf(gone),1)}
        p={id,i,cal:0,hit:0,of:0,view:null};k.players.push(p);k.players.sort((a,b)=>a.i-b.i)}
      const old=p.conn;
      Object.assign(p,{conn:c,name:String(d.name||'').trim().slice(0,12)||'Spelare '+(p.i+1),agc:!!d.agc,n:-1,got:0,hist:[],last:null,seen:now(),live:true,st:0,on:false});
      if(old&&old!==c)old.close();
      kview(p,p.cal&&p.view?p.view:{k:p.cal?'ready':'cal'});if(state==='pause')ksend(p,{t:'pause',on:true});
      klobby();
    }else if(d.t==='cal'&&p&&Number.isFinite(d.m)&&d.l>0){
      p.cal=d.l;p.m=d.m;
      if(!inRound(p))kview(p,{k:playing()?'wait':'ready'});
      if(!playing()){const m=k.players.filter(q=>q.cal).map(q=>q.m).sort((a,b)=>a-b);tonic=clamp(Math.round(m[m.length>>1])-2,43,62)}
      klobby()}
  });
  c.on('close',()=>{if(K===k&&p?.conn===c){p.conn=null;p.live=false;klobby()}});
}
function klobby(){
  if(!K||state!=='lobby')return;
  const url=BASE+'#'+K.code;
  if(K.code&&K.qr!==K.code){
    K.qr=K.code;const q=qrcode(0,'M');q.addData(url);q.make();const n=q.getModuleCount();let d='';
    for(let y=0;y<n;y++)for(let x=0;x<n;x++)if(q.isDark(y,x))d+=`M${x+3},${y+3}h1v1h-1z`;
    $('qr').innerHTML=`<svg viewBox="0 0 ${n+6} ${n+6}" shape-rendering="crispEdges" role="img" aria-label="QR-kod till rummet"><path d="${d}" fill="${INK}"/></svg>`}
  $('kcode').textContent=K.code||'····';$('kurl').textContent=BASE.replace(/^https?:\/\//,'').replace(/\/$/,'');
  $('kerr').textContent=K.err;show('kerr',!!K.err);
  $('kslots').replaceChildren(...[0,1,2,3].map(i=>{
    const p=K.players.find(p=>p.i===i);if(!p)return el('li','free',el('i'),el('span','','Ledig plats'));
    const x=el('button','quiet','Ta bort');x.setAttribute('aria-label','Ta bort '+p.name);x.onclick=()=>{ksend(p,{t:'bye'});const c=p.conn;p.conn=null;setTimeout(()=>c?.close(),300);K.players=K.players.filter(q=>q!==p);klobby()};
    return el('li','',symEl(i,34,true),el('b','',p.name),el('span','',!p.live?'Tappade kontakten':p.cal?'Redo':'Hummar in sig'),x)}));
  const n=ready().length,min=DEBUG?1:2,all=n===K.players.length&&n>=min;
  $('kgo').disabled=!all;$('kmsg').textContent=all?'Alla är redo.':K.players.length<min?'Minst två spelare behövs.':'Väntar på att alla blir redo.';
}

/* ---------- Storskärmen: vem hörs ---------- */
/* Hur starkt mobilen har hört tonen T den senaste stunden, jämfört med sin egen kalibrering */
const rel=(p,T,t)=>p.cal?p.hist.reduce((a,s)=>s.m!=null&&t-s.t<KOR.WIN&&Math.abs(diff(s.m,T))<TOL?Math.max(a,s.l/p.cal):a,0):0;
function judge(p,T){
  const t=now(),v=p.last;
  if(!v||t-v.t>KOR.FRESH||v.m==null)return{s:'tyst'};
  const d=diff(v.m,T);
  if(v.l/p.cal<KOR.MIN)return{s:'svag'};
  if(Math.abs(d)>=TOL)return{s:d<0?'lag':'hog',d};
  const r=rel(p,T,t),q=K.players.filter(q=>q!==p&&q.live).map(q=>[rel(q,T,t),q]).sort((a,b)=>b[0]-a[0])[0];
  if(q&&q[0]>r*KOR.MARGIN)return{s:'block',by:q[1].name,d};
  return{s:'ok',d};
}
function ktick(){
  const t=now();
  for(const p of K.players){
    const live=!!p.conn?.open&&t-p.seen<KOR.LOST;if(live!==p.live){p.live=live;klobby()}
    const v=p.last;p.on=!!v&&t-v.t<KOR.FRESH&&v.m!=null&&p.cal>0&&v.l/p.cal>=KOR.MIN;
    if(p.on){
      const n=wave?.notes.find(n=>n.own===p),hi=S.at(-1)+2.5;let st=v.m-tonic;while(st<-2.5)st+=12;while(st>hi)st-=12;
      if(n&&Math.abs(diff(v.m,tonic+n.st))<1.5)st=n.st+diff(v.m,tonic+n.st);
      p.st=p.was&&Math.abs(st-p.st)<5?p.st+(st-p.st)*.35:st}
    p.was=p.on;
  }
  if(state==='play'){const gone=K.roster.filter(p=>!p.live);if(gone.length){K.lost=gone;pause()}}
  else if(state==='pause'&&K.lost&&K.roster.every(p=>p.live)){K.lost=null;resume()}
  if(t-K.sent>66&&state==='play'){K.sent=t;
    for(const p of K.roster){const n=wave?.notes.find(n=>n.own===p&&n.phase==='fall'),ch=p.conn?.rost;
      if(n&&ch?.readyState==='open')ch.send(JSON.stringify({h:+(n.held/KOR.HOLD).toFixed(2),s:wave.open?n.s||'tyst':'lyssna',by:n.by}))}}
  if(DEBUG&&t-K.dbg>100){K.dbg=t;kdebug(t)}
}

/* ---------- Storskärmen: rundan ---------- */
function kbegin(){
  K.roster=ready();if(!K.roster.length||(!DEBUG&&K.roster.length<2))return screen('lobby'),klobby();
  K.lost=null;K.roster.forEach(p=>{p.hit=p.of=0;p.hist=[];kview(p,{k:'soon'})});
  setScale(cfg.scale==='3'&&K.roster.length>3?'5':cfg.scale);   // fyra spelare behöver minst fyra olika toner
  G={i:0,hit:0,pts:0,total:0,last:null,wait:mute()?3.1:2.4};note=null;wave=null;screen('play');khud();
  kcue((mute()?'Starttonen är ':'Grundton ')+name(tonic));$('again').textContent=mute()?'Hör starttonen':'Hör igen';
  tone(tonic,mute()?2:1.3,.45,.3);setTimeout(()=>state==='play'&&kick(0,.8),300);
}
const shuffle=a=>{for(let i=a.length-1;i>0;i--){const j=Math.random()*(i+1)|0;[a[i],a[j]]=[a[j],a[i]]}return a};
function kwave(){
  if(G.i>=KOR.WAVES)return kfinish();
  const n=K.roster.length,all=chords(),pool=all.length>1?all.filter(c=>c.join()!==G.last):all,ch=[...pool[Math.random()*pool.length|0]];G.last=ch.join();
  if(n>3){const ex=S.filter(x=>!ch.some(c=>pc(c)===pc(x)));if(ex.length)ch.push(ex[Math.random()*ex.length|0])}
  while(ch.length>n)ch.splice(Math.random()*ch.length|0,1);
  ch.sort((a,b)=>a-b);
  const who=shuffle([...K.roster]),speed=1-(1-KOR.FAST)*G.i/(KOR.WAVES-1),pace=shuffle(ch.map((_,i)=>Math.max(KOR.SHORTEST+i*.4,cfg.tempo*speed*(.75+.3*i)))),arp=mute()?.2:ARP;
  wave={t:0,gate:ch.length*arp+GATE,arp,notes:ch.map((st,i)=>({st,own:who[i],y:topY(),phase:'listen',t:-i*arp,p:0,dur:pace[i],held:0,offs:[],shown:true,s:''}))};
  G.i++;wave.notes.forEach(n=>kview(n.own,{k:'sing',tone:name(tonic+n.st)}));
  if(!mute())playWave();kcue(mute()?'Gör er redo':'Lyssna');
}
function kstep(dt){
  if(!wave){G.wait-=dt;if(G.wait<=0)kwave();return}
  const y0=topY(),y1=R.b-8,w=wave;w.t+=dt;
  w.open=w.t>w.gate+KOR.LAG;
  if(!w.open)K.players.forEach(p=>{p.hist=[];p.last=null});       // ekospärr: allt som hörs nu kan vara högtalaren
  if(!w.fall&&w.open){w.fall=true;w.notes.forEach(n=>n.phase='fall');kcue('Humma din ton')}
  if(w.open)for(const p of K.roster)if(p.on)strings.forEach(s=>{const c=1-Math.abs(p.st-s.st)/.5;if(c>0)s.amp=Math.max(s.amp,c*.7)});
  for(const n of w.notes){
    const was=n.t;n.t+=dt;
    if(n.phase==='listen'){n.y=y0;if(was<=0&&n.t>0)kick(n.st,.7)}
    else if(n.phase==='fall'){
      n.p+=dt/n.dur;n.y=y0+(y1-y0)*n.p;
      const j=w.open?judge(n.own,tonic+n.st):{s:'lyssna'};n.s=j.s;n.by=j.by;
      if(j.s==='ok'){n.held+=dt;n.offs.push(Math.abs(j.d))}else{n.held=Math.max(0,n.held-dt*.8);if(!n.held)n.offs=[]}
      if(n.held>=KOR.HOLD)kresolve(true,n);else if(n.p>=1)kresolve(false,n);
    }
  }
  if(!w.end&&!left().length){w.end=w.t;
    if(w.notes.length>1&&w.notes.every(n=>n.ok)){G.pts+=50;khud();kcue('Full klang, 50 extra','#fff4ec');w.notes.forEach(n=>{if(!mute())tone(tonic+n.st,1.1,.2,.35);kick(n.st,1)})}}
  if(w.end&&w.t-w.end>1.7){wave=null;G.wait=.2}
}
function kresolve(ok,n){
  const p=n.own,s=strings.find(s=>s.st===n.st),t=name(tonic+n.st);n.phase='after';n.t=0;n.ok=ok;
  s.hits.push(ok?{i:p.i}:false);if(s.hits.length>14)s.hits.shift();G.total++;p.of++;
  if(ok){const off=n.offs.reduce((a,b)=>a+b,0)/n.offs.length*100;G.hit++;p.hit++;G.pts+=Math.round(100-off*1.1);
    kick(n.st,1);rings.push({x:xOf(n.st),y:n.y,t:0,c:COL[p.i]});if(!mute())tone(tonic+n.st,.3,.12)}
  kcue(`${p.name} ${ok?'satte':'missade'} ${t}`,ok?COL[p.i]:'');kview(p,{k:ok?'hit':'miss',tone:t});khud();
}
function kcue(t,c=''){cue(t);$('cue').style.color=c}
function khud(){
  $('kstat').replaceChildren(el('div','stat',el('span','num',String(G.pts)),el('span','','poäng tillsammans')),
    ...K.roster.map(p=>el('div','stat',symEl(p.i,22,true),el('span','who',p.name),el('span','num',String(p.hit)))));
}
function kpause(on){
  const l=K.lost?.map(p=>p.name).join(' och ');
  $('pHead').textContent=l?l+' tappade kontakten':'Pausat';$('pText').textContent=l?'Rundan fortsätter av sig själv när mobilen är tillbaka.':'';show('pText',!!l);
  $('bResume').textContent=l?'Fortsätt utan '+l:'Fortsätt';K.players.forEach(p=>ksend(p,{t:'pause',on}));
}
/* Körs innan rundan fortsätter. Den som fortfarande är borta lämnar rundan, men behåller sin färg i rummet. */
function kresume(){
  const gone=K.roster.filter(p=>!p.live);K.lost=null;K.roster=K.roster.filter(p=>p.live);gone.forEach(p=>p.view={k:'wait'});
  if(wave){wave.notes=wave.notes.filter(n=>!gone.includes(n.own));if(!wave.notes.length){wave=null;G.wait=.5}}
  kpause(false);khud();if(!K.roster.length){krest();return false}
  return true;
}
function krest(){wave=null;G=null;K.lost=null;K.players.forEach(p=>{kview(p,{k:p.cal?'ready':'cal'});ksend(p,{t:'pause',on:false})});strings.forEach(s=>s.hits=[]);screen('lobby');klobby()}
function kfinish(){
  wave=null;const key=['kor',K.roster.length,cfg.snd?'klang':'startton',cfg.scale,cfg.tempo].join('-'),old=store.get(key)||0,rec=G.pts>old;if(rec)store.set(key,G.pts);
  $('rHead').textContent=`${G.hit} av ${G.total} satt`;
  $('rText').textContent=G.hit===G.total?'Full pott, hela kören. Prova fler toner eller ett snabbare tempo.':'Fyllda pärlor är toner ni satte, tomma är missar.';
  const row=(a,b)=>{const d=el('div');d.append(el('dt','',...a),el('dd','',b));return d};
  $('rList').replaceChildren(row(['Poäng tillsammans'],G.pts+(rec&&old?', nytt rekord':old&&!rec?`, rekord ${old}`:'')),...K.roster.map(p=>row([symEl(p.i,22,true),' '+p.name],`${p.hit} av ${p.of}`)));
  K.players.forEach(p=>p.cal&&kview(p,K.roster.includes(p)?{k:'done',hit:p.hit,of:p.of}:{k:'ready'}));
  screen('done');$('bRe').focus({preventScroll:true});
}

/* ---------- Storskärmen: bild ---------- */
function kpearl(x,y,r,i,a=1){
  g.globalAlpha=a;g.fillStyle='#2b060f55';g.beginPath();g.ellipse(x+r*.25,y+r*.4,r,r,0,0,7);g.fill();
  const q=g.createRadialGradient(x-r*.4,y-r*.5,r*.05,x,y,r);q.addColorStop(0,'#fff');q.addColorStop(.35,COL[i]);q.addColorStop(1,COL[i]);
  g.fillStyle=q;g.beginPath();g.arc(x,y,r,0,7);g.fill();
  g.save();g.translate(x,y);g.fillStyle=INK;g.fill(new Path2D(symD(i,r*.42)));g.restore();g.globalAlpha=1;
}
function kbeams(){
  if(state!=='lobby'&&!(state==='play'&&wave?.open))return;
  g.lineCap='butt';
  for(const p of K.players){if(!p.on||(state==='play'&&!K.roster.includes(p)))continue;
    const x=clamp(xOf(p.st),R.l-6,R.r+6),y0=neck(x)+10,l=Math.min(1,p.last.l/p.cal);g.strokeStyle=g.fillStyle=COL[p.i];
    g.globalAlpha=.17;g.lineWidth=14+l*18;g.beginPath();g.moveTo(x,y0);g.lineTo(x,R.b);g.stroke();
    g.globalAlpha=.95;g.lineWidth=2.5;g.beginPath();g.moveTo(x,y0);g.lineTo(x,R.b);g.stroke();
    g.save();g.globalAlpha=1;g.translate(x,R.b+1);g.fill(new Path2D(symD(p.i,7)));g.restore()}
}
const BAR=2;   // felsökningsstaplarna går till två gånger kalibrerad styrka
function kdebug(t){
  show('dbg',true);
  if(!$('dbgRows').dataset.on){$('dbgRows').dataset.on=1;
    for(const[k,a,b,s,txt]of[['MIN',.05,1,.05,'Lägsta styrka'],['MARGIN',.3,3,.1,'Marginal mot andra']]){
      const i=el('input'),o=el('b','',String(KOR[k]));Object.assign(i,{type:'range',min:a,max:b,step:s,value:KOR[k]});i.oninput=()=>{KOR[k]=+i.value;o.textContent=i.value};$('dbgSet').append(el('label','',txt+' ',o,i))}}
  $('dbgRows').replaceChildren(...K.players.map(p=>{
    const v=p.last,n=wave?.notes.find(n=>n.own===p),r=v&&p.cal?v.l/p.cal:0,c=v?.m!=null?Math.round((v.m-Math.round(v.m))*100):0;
    const bar=el('div','bar'),f=el('i'),m=el('u');f.style.cssText=`width:${Math.min(100,r/BAR*100)}%;background:${COL[p.i]}`;m.style.left=KOR.MIN/BAR*100+'%';bar.append(f,m);
    return el('div','dr',el('b','',p.name),el('span','',v?.m!=null?`${name(v.m)} ${c>=0?'+':''}${c} cent`:'tyst'),bar,
      el('span','',`styrka ${r.toFixed(2)} (${(v?.l||0).toFixed(3)} / ${(p.cal||0).toFixed(3)})`),
      el('span','',`${Math.round(t-p.seen)} ms, tappat ${p.got?Math.round(100-p.got/(p.n-p.n0+1)*100):0} %${p.agc?', AUTOSTYRKA PÅ':''}`),
      el('span','',n?`${name(tonic+n.st)}: ${n.phase==='after'?n.ok?'satt':'missad':n.s||'lyssna'}${n.by&&n.s==='block'?' av '+n.by:''}`:''))}));
}

/* ---------- Mobilen ---------- */
const NOREACH='Mobilen når inte storskärmen. Anslut båda till samma wifi. Gästnät blockerar ofta sådant, och då kan ni dela internet från en mobil i stället.';
function kmob(code){
  G=null;note=null;wave=null;const old=store.get('kor')||{};
  M={code,joined:false,view:null,st:{},n:0,sent:0,seen:0,fails:0,cal:{t:0,ref:0,l:[],m:[]}};
  $('mCode').value=code;show('mCodeL',!code);$('mName').value=old.name||'';screen('mob');mform();
  klibs().catch(()=>{});
}
function mform(err){M.joined=false;closeMic();$('mob').style.setProperty('--c','');$('mob').classList.remove('on');document.body.style.background='';show('mJoin',true);show('mPlay',false);$('mErr').textContent=err||'';show('mErr',!!err);$('mGo').disabled=false;$('mGo').textContent='Gå med'}
async function mjoin(e){
  e.preventDefault();
  const m=M,code=$('mCode').value.trim().toUpperCase(),nm=$('mName').value.trim();
  if(!/^[A-Z]{4}$/.test(code))return mform('Skriv de fyra bokstäverna som står på storskärmen.');
  if(!nm)return mform('Skriv ditt namn först.');
  $('mGo').disabled=true;$('mGo').textContent='Ansluter';show('mErr',false);audio();
  try{await openMic(false)}catch(e){return mform(e.name==='NotAllowedError'?'Mikrofonen är blockerad. Tillåt den i webbläsarens inställningar för sidan och försök igen.':'Mikrofonen gick inte att starta. Öppna länken i Safari eller Chrome och försök igen.')}
  try{await klibs()}catch{return mform('Sidan kunde inte laddas helt. Kontrollera mobilens internet och försök igen.')}
  const old=store.get('kor')||{};m.code=code;m.name=nm;m.fails=0;
  m.pid=old.code===code&&old.pid?old.pid:Array.from(crypto.getRandomValues(new Uint8Array(12)),b=>b.toString(16).padStart(2,'0')).join('');
  store.set('kor',{code,pid:m.pid,name:nm});wake();mconnect();
}
function mconnect(){
  const m=M;clearTimeout(m.to);m.peer?.destroy();m.conn=m.ch=null;
  const peer=m.peer=new Peer({debug:0}),mine=()=>M===m&&m.peer===peer;
  m.to=setTimeout(()=>mine()&&!m.conn&&mfail(NOREACH),12000);
  peer.on('open',()=>{
    if(!mine()||m.conn)return;
    const c=peer.connect('tonfall-'+m.code,{reliable:true,serialization:'json'});
    c.on('open',()=>{
      if(!mine())return;clearTimeout(m.to);m.conn=c;m.ch=lossy(c);m.seen=now();
      m.ch.onmessage=e=>{if(!mine())return;m.seen=now();try{m.st=JSON.parse(e.data)}catch{}mdraw()};
      c.send({t:'join',pid:m.pid,name:m.name,agc:mic?.getAudioTracks()[0]?.getSettings?.().autoGainControl===true})});
    c.on('data',d=>mine()&&mdata(d));c.on('close',()=>mine()&&m.conn&&mfail('Kontakten bröts. Försök igen.'))});
  peer.on('error',e=>{if(!mine()||m.conn)return;
    mfail(e.type==='peer-unavailable'?'Rummet finns inte. Kontrollera koden, eller skanna QR-koden igen.':e.type==='webrtc'?NOREACH:'Ingen kontakt med internet. Kontrollera mobilens nät och försök igen.')});
}
function mfail(msg){
  const m=M;clearTimeout(m.to);m.peer?.destroy();m.peer=m.conn=m.ch=null;
  if(!m.joined||++m.fails>8)return mform(msg);          // den som varit med försöker själv ansluta igen
  m.view={...m.view,lost:true};mdraw();m.to=setTimeout(()=>M===m&&mconnect(),1500);
}
function mdata(d){
  const m=M;m.seen=now();
  if(d.t==='view'){m.joined=true;m.fails=0;m.i=d.i;if(d.k==='cal'&&m.view?.k!=='cal')m.cal={t:0,ref:0,l:[],m:[]};m.view=d;m.st={};mdraw()}
  else if(d.t==='pause'){m.paused=d.on;mdraw()}
  else if(d.t==='full'||d.t==='bye'){m.peer?.destroy();m.peer=m.conn=m.ch=null;mform(d.t==='full'?'Rummet är fullt. Fyra kan vara med samtidigt.':'Rummet är stängt.')}
}
function mstep(dt){
  const m=M,t=now();if(!m.joined)return;
  if(m.conn&&t-m.seen>6000&&!document.hidden)return mfail(NOREACH);
  if(m.ch?.readyState==='open'&&t-m.sent>=KOR.SEND-4&&m.ch.bufferedAmount<2000){m.sent=t;m.ch.send(JSON.stringify({n:m.n++,m:voice.on?+voice.midi.toFixed(2):null,l:voice.on?+voice.raw.toFixed(4):0}))}
  if(m.view?.k==='cal'&&!m.view.lost&&!m.paused){
    const c=m.cal;
    if(voice.on&&voice.raw>KOR.CALMIN){
      if(!c.m.length||Math.abs(voice.midi-c.ref)>.8)m.cal={t:0,ref:voice.midi,l:[],m:[]};
      const q=m.cal;q.t+=dt;q.m.push(voice.midi);q.l.push(voice.raw);
      if(q.t>=1.1){const mid=a=>a.sort((x,y)=>x-y)[a.length>>1];m.conn?.send({t:'cal',m:mid(q.m),l:mid(q.l)});m.view={...m.view,k:'ready'}}
    }else{c.t=Math.max(0,c.t-dt*1.5);if(!c.t)c.m=[]}
    mdraw()}
}
const SAY={tyst:'Humma din ton',svag:'Sjung starkare, närmare mobilen',lag:'För lågt',hog:'För högt',ok:'Håll kvar',lyssna:'Lyssna'};
function mdraw(){
  const m=M,v=m.view;if(!m.joined||!v)return;
  if(!$('mob').classList.contains('on')||m.drawn!==m.i){m.drawn=m.i;$('mob').classList.add('on');$('mob').style.setProperty('--c',COL[m.i]);document.body.style.background=COL[m.i];show('mJoin',false);show('mPlay',true);$('mSym').replaceChildren(symEl(m.i,26));$('mBig').replaceChildren(symEl(m.i,120))}
  $('mWho').textContent=v.name||m.name;
  let tone='',msg='',sub='',arc=0,k=v.k;
  if(v.lost){msg='Tappade kontakten';sub='Ansluter igen'}
  else if(m.paused){msg='Paus';sub='Rundan fortsätter snart'}
  else if(k==='cal'){tone=m.cal.t?name(voice.midi):'';arc=m.cal.t/1.1;msg='Humma en bekväm ton';sub='Håll mobilen nära munnen, som när du ska spela'}
  else if(k==='ready'){msg='Du är med';sub='Vänta tills storskärmen startar'}
  else if(k==='wait'){msg='Rundan är i gång';sub='Du är med i nästa'}
  else if(k==='soon'){msg='Gör dig redo';sub='Håll mobilen nära munnen'}
  else if(k==='sing'){tone=v.tone;const s=m.st.s||'lyssna';msg=s==='block'?`${m.st.by} tar din ton`:SAY[s];arc=m.st.h||0;sub=s==='block'?'Sjung starkare':''}
  else if(k==='hit'){tone=v.tone;arc=1;msg='Den satt'}
  else if(k==='miss'){tone=v.tone;msg='Missad'}
  else if(k==='done'){msg=`Du satte ${v.hit} av ${v.of}`;sub='Titta på storskärmen'}
  if(m.tone!==tone){m.tone=tone;$('mTone').replaceChildren(tone[0]||'',...(tone[1]?[el('small','','♯')]:[]))}
  show('mBig',!tone);$('mMsg').textContent=msg;$('mSub').textContent=sub;
  $('mArc').setAttribute('stroke-dasharray',`${Math.max(.001,Math.min(1,arc))} 2`);$('mArc').style.opacity=arc>0?1:0;
  $('mPlay').classList.toggle('hit',k==='hit'&&!v.lost&&!m.paused);show('mRecal',k==='ready'&&!v.lost&&!m.paused);
}
$('kgo').onclick=()=>kbegin();$('kback').onclick=()=>screen('menu');
$('goJoin').onclick=()=>kmob('');$('mJoin').onsubmit=mjoin;
$('mBack').onclick=()=>{history.replaceState(null,'',location.pathname);location.reload()};
$('mRecal').onclick=()=>{M.view={...M.view,k:'cal'};M.cal={t:0,ref:0,l:[],m:[]};mdraw()};
addEventListener('hashchange',()=>location.reload());
