'use strict';
/* 3자 회담장. 입자 무대는 trinity.js(AI DEV DIRECTOR 의 세 자리 무대를 그대로 가져온 것).
   자리: 0 진행(위) · 1 가(왼쪽 아래) · 2 나(오른쪽 아래). 대화창은 말하는 자리 옆에 뜬다.
   사용자가 적은 글은 textContent 로만 넣는다. */
(function(){
const $=id=>document.getElementById(id);
let ORDER=['chair','a','b'];                            // 무대의 위 · 왼쪽 · 오른쪽
const ROLE={chair:'CHAIR · 판을 잡는 자리',a:'LEFT · 먼저 치는 쪽',b:'RIGHT · 맞받는 쪽'};
/* 자리와 색은 AI DEV DIRECTOR 와 같다: 색은 AI를 따라간다. 역할이 없는 "내가 사회자"에서는 위 코덱스 · 왼쪽 안티그래비티 · 오른쪽 클로드로 앉는다. */
const AI={codex:'#3df2c0',antigravity:'#6aa5ff',claude:'#ff8a5c'};
let COLOR={chair:AI.codex,a:AI.antigravity,b:AI.claude};
function seatAs(){
 const who=s=>((data.brains||{})[s]||'').replace('cli:',''),seats=['chair','a','b'],mine=seats.map(who),all=Object.keys(AI);
 if(!all.every(k=>mine.includes(k)))return;               // 같은 AI가 두 자리에 앉았거나 다른 AI면 자리 색을 그대로 쓴다
 seats.forEach(s=>{COLOR[s]=AI[who(s)];});
 if(isHost())ORDER=all.map(k=>seats.find(s=>who(s)===k));
}
const BRAIN={'cli:claude':'클로드','cli:codex':'코덱스','cli:antigravity':'안티그래비티',claude:'클로드',codex:'코덱스',antigravity:'안티그래비티',mock:'시험용','mock:slow':'시험용'};
const SPEEDS=[1,2,4];
const PICK=new URLSearchParams(location.search).get('id')||'';
let tokenNote='';
let data={turns:[],seats:{},brains:{}},at=-1,timer=null,playing=false,speed=0,started=false,labels=[],speaker=-1,frame=null,parts=[],part=0,auto=null;

const rgb=hex=>[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16)/255);
const colorOf=seat=>COLOR[seat]||'#ffffff';
const isHost=()=>data.mode==='host';
const nameOf=seat=>(data.seats&&data.seats[seat])||seat;
const brainOf=seat=>BRAIN[(data.brains||{})[seat]]||(data.brains||{})[seat]||'';
const lastIndex=()=>isHost()?(data.done?data.turns.length-1:-1):(data.calls||7)-1;

function buildLabels(){
 const box=$('labels');box.replaceChildren();labels=[];
 ORDER.forEach((seat,i)=>{
  const el=document.createElement('div');el.className='slot-label';el.dataset.slot=i;el.style.setProperty('--c',colorOf(seat));
  const add=(tag,cls,text)=>{const n=document.createElement(tag);if(cls)n.className=cls;n.textContent=text;el.append(n);return n;};
  add('span','kicker',isHost()?'SEAT '+(i+1):ROLE[seat]);add('b','',nameOf(seat));
  const state=add('span','state','대기'),stat=add('span','stat','');
  const brain=add('span','brain','');
  box.append(el);labels.push({el,state,stat,seat,brain});
 });
}
function split(text){                                   // 긴 발언을 두세 문장씩 끊어 대화창에 차례로 띄운다
 const bits=text.split(/(?<=[.?!])\s+|\n+/).map(s=>s.trim()).filter(Boolean),out=[];let now='';
 bits.forEach(b=>{if(now&&(now+' '+b).length>150){out.push(now);now=b;}else now=now?now+' '+b:b;});
 if(now)out.push(now);
 return out.length?out:[text];
}
function place(f){                                      // 이름표와 대화창을 무대의 자리 옆에 붙인다
 frame=f;if(!labels.length)return;
 const u=f.unit,W=innerWidth,H=innerHeight,spot=[];
 labels.forEach((l,i)=>{
  const [x,y]=f.slots[i],w=l.el.offsetWidth,h=l.el.offsetHeight;
  let lx,ly;
  if(i===0){lx=x+u*.56;ly=y-h/2;}
  else{lx=x-w/2;ly=y+u*.5;}
  if(W<720&&i===0){lx=x-w/2;ly=y-u*.5-h;}
  lx=Math.max(8,Math.min(W-w-8,lx));ly=Math.max(70,Math.min(H-h-70,ly));spot.push([lx,ly,w,h]);
  l.el.style.transform='translate('+Math.round(lx)+'px,'+Math.round(ly)+'px)';
 });
 const said=$('said'),w=said.offsetWidth,h=said.offsetHeight,narrow=W<720,desk=$('desk').hidden?0:$('desk').offsetHeight+12,floor=H-desk-(document.body.classList.contains('clean')?18:narrow?132:62)+(desk&&narrow&&!document.body.classList.contains('clean')?16:0);
 let bx,by;
 if(speaker<0||narrow){bx=(W-w)/2;by=floor-h;}
 else{
  const [x,y]=f.slots[speaker],s=spot[speaker];
  if(speaker===0){bx=s[0];by=s[1]+s[3]+14;}                        // 진행자: 이름표 바로 아래(오른쪽 위)
  else if(speaker===1){bx=x-w*.5;by=y-u*.62-h;}                     // 가: 왼쪽 자리 위
  else{bx=x-w*.5;by=y-u*.62-h;}                                     // 나: 오른쪽 자리 위
 }
 const tk=$('tokens').getBoundingClientRect(),roof=tk.height&&tk.top>50?tk.bottom+10:74;
 bx=Math.max(16,Math.min(W-w-16,bx));by=Math.max(roof,Math.min(floor-h,by));
 said.style.transform='translate('+Math.round(bx)+'px,'+Math.round(by)+'px)';
 labels.forEach((l,i)=>{const s=spot[i];l.el.classList.toggle('hid',i!==speaker&&s[0]<bx+w+10&&s[0]+s[2]>bx-10&&s[1]<by+h+10&&s[1]+s[3]>by-10);});
}
function focus(){
 const narrow=innerWidth<720,top=narrow?96:70,desk=$('desk').hidden?0:$('desk').offsetHeight,bottom=innerHeight-desk-(narrow?(desk?200:330):document.body.classList.contains('clean')?30:96);
 Trinity.focus({x:.05,y:top/innerHeight,w:.90,h:Math.max(.3,(bottom-top)/innerHeight)});
}
function ticks(){
 const box=$('ticks');box.replaceChildren();
 const total=Math.max(data.turns.length,data.calls||0);
 for(let i=0;i<total;i++){
  const t=data.turns[i],b=document.createElement('button');b.className='tick'+(i<at?' done':'')+(t?'':' todo');
  if(t){b.title=nameOf(t.seat)+' · '+t.stage;b.setAttribute('aria-label',(i+1)+'번째 발언 · '+nameOf(t.seat));
   if(i===at)b.style.background=colorOf(t.seat);b.onclick=()=>{playing=false;show(i,true);};}
  else b.disabled=true;
  box.append(b);
 }
 $('count').textContent=Math.max(0,at+1)+' / '+total;
}
function stats(){
 labels.forEach(l=>{const t=data.turns.filter(t=>t.seat===l.seat&&t.model).pop();      // 실제로 답한 모델. 이름을 모르면 어느 AI인지만
  l.brain.textContent=t?t.model:nameOf(l.seat).startsWith(brainOf(l.seat))?'':brainOf(l.seat);});
 labels.forEach(l=>{const mine=data.turns.slice(0,at+1).filter(t=>t.seat===l.seat);
  l.stat.textContent=mine.length?'발언 '+mine.length+'회 · '+mine.reduce((n,t)=>n+t.text.length,0).toLocaleString()+'자':'';});
}
function spent(){                                       // 위쪽 띠: 지금까지 어느 자리가 토큰을 얼마나 썼나
 const k=n=>n>=10000?Math.round(n/1000)+'k':n>=1000?(n/1000).toFixed(1)+'k':String(n);
 const rows=ORDER.map(seat=>({seat,real:0,guess:0,calls:0}));let heard=0;
 data.turns.slice(0,at+1).forEach(t=>{
  const r=rows[ORDER.indexOf(t.seat)];if(!r){heard+=t.text.length;return;}r.calls++;       // 사회자(사람)의 말은 토큰이 아니다
  if(t.tokens)r.real+=t.tokens.in+t.tokens.out;
  else r.guess+=Math.round(((data.topic||'').length+900+Math.min(6000,heard)+t.text.length)/1.5);   // 사용량을 모르면 주고받은 글자 수로 어림
  heard+=t.text.length;
 });
 const box=$('tokens'),top=Math.max(1,...rows.map(r=>r.real+r.guess)),sum=rows.reduce((n,r)=>n+r.real+r.guess,0),anyReal=rows.some(r=>r.real),anyGuess=rows.some(r=>r.guess);
 const add=(p,tag,cls,text)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=text;p.append(n);return n;};
 box.replaceChildren();
 const head=add(box,'div','tok-head');add(head,'span','','TOKENS');add(head,'b','',(anyGuess?'≈ ':'')+k(sum));
 rows.forEach(r=>{
  const row=add(box,'div','tok-row'+(r.guess&&!r.real?' guess':''));row.style.setProperty('--c',colorOf(r.seat));
  const line=add(row,'div','tok-line');add(line,'span','tok-name',nameOf(r.seat));add(line,'span','tok-num',r.calls?(r.guess?'≈ ':'')+k(r.real+r.guess):'—');
  const bar=add(add(row,'span','tok-bar'),'i');bar.style.width=(r.calls?Math.max(4,(r.real+r.guess)/top*100):0)+'%';
 });
 box.title=tokenNote=!sum?'':anyReal&&anyGuess?'≈ 는 사용량을 내주지 않아 글자 수로 어림한 값':anyGuess?'토큰은 기록이 없어 글자 수로 어림':'토큰은 각 AI가 알려 준 실제 사용량';
}
function stage(seat,talking){
 const called=seat==='me'?data.turns[at].to||[]:[];      // 사회자가 부른 자리는 은은히 밝아진다
 const act=ORDER.map(w=>called.includes(w)?.45:w===seat?(talking?1:.55):(data.turns.slice(0,at+1).some(t=>t.seat===w)?.16:.07));
 const edge=[0,0,0];
 if(ORDER.includes(seat)&&at>0&&data.turns[at-1].seat!=='me'){const a=ORDER.indexOf(data.turns[at-1].seat),b=ORDER.indexOf(seat);if((a+1)%3===b)edge[a]=talking?.8:.25;else if((b+1)%3===a)edge[b]=talking?.8:.25;}
 const turn=data.turns[at],total=Math.max(data.turns.length,data.calls||1);
 Trinity.set({act,edge,core:.14+.62*Math.max(0,at+1)/total,verify:!isHost()&&turn&&seat==='chair'&&turn.stage!=='개회'&&talking?1:0});
 labels.forEach(l=>{const mine=l.seat===seat;l.el.classList.toggle('on',mine);l.state.textContent=mine?(talking?'말하는 중':'발언 끝'):(seat?'듣는 중':'대기');});
 document.documentElement.style.setProperty('--actor',seat?colorOf(seat):'#ffffff');
}
function pages(){
 const box=$('pages');box.replaceChildren();
 if(parts.length>1)parts.forEach((p,i)=>{const d=document.createElement('i');if(i<=part)d.className='on';box.append(d);});
}
/* 읽어 주기: 브라우저에 들어 있는 음성 합성을 쓴다. AI 호출도 비용도 없다. 한국어 음성이 셋보다 적으면 같은 목소리의 높낮이로 가른다. */
const synth=window.speechSynthesis||null;
const TONE={chair:{pitch:.72,rate:.96},a:{pitch:1.28,rate:1.06},b:{pitch:.92,rate:1.02}};
const RATES=[.9,1,1.1,1.2,1.35];let vrate=1;try{const k=parseFloat(localStorage.getItem('council3-vrate'));if(RATES.includes(k))vrate=k;}catch(e){}
let voiceOn=false,voices=[],cast={},voiceNote='',seq=0,speaking=null;
const WANT={chair:/InJoon/i,a:/SunHi/i,b:/Hyunsu/i};
function loadVoices(){
 if(!synth)return;
 const all=synth.getVoices(),nat=v=>/natural|online/i.test(v.name),ko=v=>/^ko/i.test(v.lang);
 let pool=all.filter(v=>ko(v)&&nat(v)).concat(all.filter(v=>!ko(v)&&nat(v)&&/multilingual/i.test(v.name)));
 if(!pool.length)pool=all.filter(ko);
 voices=pool;cast={};const used=new Set();
 ORDER.forEach(seat=>{const v=pool.find(x=>WANT[seat].test(x.name)&&!used.has(x));if(v){cast[seat]={voice:v,same:false};used.add(v);}});
 ORDER.forEach((seat,i)=>{if(cast[seat])return;const v=pool.find(x=>!used.has(x));
  if(v){cast[seat]={voice:v,same:false};used.add(v);}else cast[seat]={voice:pool.length?pool[i%pool.length]:null,same:true};});
 const short=v=>v?v.name.replace(/Microsoft |Online \(Natural\).*| - .*/g,'').trim():'기본';
 voiceNote='목소리: '+ORDER.map(w=>short(cast[w].voice)).join(' · ');
}
if(synth){loadVoices();synth.addEventListener('voiceschanged',loadVoices);}
function hush(){seq++;speaking=null;if(synth)synth.cancel();}
function read(text,seat,on){
 const u=new SpeechSynthesisUtterance(text.replace(/[`*_#]/g,' ')),c=cast[seat]||{};u.lang='ko-KR';
 if(c.voice)u.voice=c.voice;
 u.pitch=c.same?TONE[seat].pitch:1;u.rate=Math.min(2,(c.same?TONE[seat].rate:1)*vrate);
 u.onstart=on.start;u.onboundary=e=>{if(e.name!=='sentence')on.word(e.charIndex,e.charIndex+(e.charLength||1));};u.onend=u.onerror=on.done;
 speaking=u;synth.speak(u);
}
function say(k,instant){                                // 한 발언의 k번째 토막을 대화창에 쓴다(소리가 켜져 있으면 읽기도 한다)
 const turn=data.turns[at],said=$('said'),text=$('text');
 clearInterval(timer);clearTimeout(timer);               // 앞 토막의 시계가 남아 있으면 다음 장면으로 넘어가는 신호를 지워 버린다
 part=k;pages();hush();
 if(instant){text.textContent=parts[k];said.classList.add('still');if(frame)place(frame);return;}
 said.classList.remove('still');text.textContent='';
 const full=parts[k],my=seq,aloud=voiceOn&&!!synth&&turn.seat!=='me';
 let n=0,spoken=!aloud,began=false,cap=0,life=0,quiet=0,last=performance.now();
 const next=()=>{
  const hold=began?120:(900+full.length*16)/SPEEDS[speed];
  if(k+1<parts.length)timer=setTimeout(()=>{if(playing)say(k+1,false);},hold);
  else{stage(turn.seat,false);timer=setTimeout(()=>{if(playing)show(at+1);},hold+(began?350:700));}
 };
 if(aloud)read(full,turn.seat,{
  start:()=>{began=true;},
  word:(from,to)=>{began=true;n=Math.max(n,from);cap=Math.max(cap,to+1);},
  done:()=>{if(my===seq){spoken=true;if(began)n=full.length;}}});
 const id=timer=setInterval(()=>{
  if(my!==seq){clearInterval(id);return;}
  const now=performance.now(),dt=Math.min(250,now-last);last=now;
  if(!playing||(aloud&&!spoken&&synth.paused))return;
  if(spoken)n+=SPEEDS[speed]*dt/30;
  else{                                                  // 글자는 목소리를 따라간다: 소리가 나기 전에는 찍지 않고, 읽는 낱말보다 앞서지 않는다
   life+=dt;quiet=synth.speaking||synth.pending?0:quiet+dt;
   if(began)n=Math.min(cap||full.length,n+dt*.009*vrate);
   if(quiet>1500||(!began&&life>5000)||life>8000+full.length*260/vrate){spoken=true;if(began)n=full.length;}   // 음성이 끝났다는 신호를 빠뜨려도 멈추지 않는다
  }
  text.textContent=full.slice(0,Math.floor(n));if(frame)place(frame);
  if(spoken&&n>=full.length){clearInterval(id);said.classList.add('still');next();}
 },30);
}
function waiting(){                                     // 회담이 아직 도는 중이고 다음 발언이 안 왔을 때
 const n=data.turns.length,next=(data.stages||[])[n];
 if(!data.live||!next)return false;
 if(isHost()&&data.now.together&&data.now.left.length>1){  // 첫 바퀴: 여럿이 동시에 생각한다
  const left=data.now.left;stage(null,false);speaker=-1;Trinity.set({act:ORDER.map(s=>left.includes(s)?.85:.16)});
  labels.forEach(l=>{const on=left.includes(l.seat);l.el.classList.toggle('on',on);l.state.textContent=on?'생각하는 중':'답을 냈습니다';});
  $('said').classList.remove('agenda','close');$('said').classList.add('still','think');
  $('who').textContent=next.stage;$('stage').textContent=next.stage;$('text').textContent='서로의 답을 보지 않고 각자 생각하는 중입니다';parts=[];pages();if(frame)place(frame);
  return true;
 }
 stage(next.seat,true);speaker=ORDER.indexOf(next.seat);
 $('said').classList.remove('agenda','close');$('said').classList.add('still','think');
 $('who').textContent=nameOf(next.seat)+' · '+next.stage;$('stage').textContent=next.stage;
 $('text').textContent='생각하는 중입니다';parts=[];pages();if(frame)place(frame);
 return true;
}
function show(i,instant,last){
 clearInterval(timer);clearTimeout(timer);clearTimeout(auto);hush();
 if(i<0||i>=data.turns.length){playing=!!data.live;if(!waiting())stage(null,false);return;}
 const moved=at!==i;at=i;const turn=data.turns[i],said=$('said');
 speaker=ORDER.indexOf(turn.seat);parts=split(turn.text);said.classList.remove('agenda','think');
 said.classList.toggle('close',i===lastIndex());
 $('who').textContent=nameOf(turn.seat)+' · '+turn.stage+(turn.seat==='me'&&turn.stage==='질문'&&turn.to.length<3?' → '+turn.to.map(nameOf).join(' · '):'');$('stage').textContent=turn.stage;
 ticks();stats();spent();focus();
 $('note').textContent=turn.seat==='me'?'':'이 발언을 받는 데 '+turn.seconds+'초'+(voiceOn&&voiceNote?' · '+voiceNote:tokenNote?' · '+tokenNote:'');
 if(instant){stage(turn.seat,false);say(last?parts.length-1:0,true);return;}
 Trinity.pulse(rgb(colorOf(turn.seat)));stage(turn.seat,true);
 if(moved){said.classList.add('swap');$('text').textContent='';pages();if(frame)place(frame);timer=setTimeout(()=>{said.classList.remove('swap');say(0,false);},160);}
 else say(0,false);
}
function step(dir){                                     // 화살표: 발언 안의 토막을 먼저 넘기고, 끝이면 앞뒤 발언으로
 playing=false;clearInterval(timer);clearTimeout(timer);clearTimeout(auto);hush();
 if(at<0){if(dir>0&&data.turns.length)show(0,true);return;}
 const k=part+dir;
 if(k>=0&&k<parts.length){stage(data.turns[at].seat,false);say(k,true);}
 else if(dir>0&&at+1<data.turns.length)show(at+1,true);
 else if(dir<0&&at>0)show(at-1,true,true);
}
function start(){
 const info=Trinity.init($('trio-canvas'),{onFrame:place});
 Trinity.set({colors:ORDER.map(s=>rgb(colorOf(s)))});
 started=true;buildLabels();spent();focus();stage(null,false);
 setTimeout(()=>document.body.classList.add('ready'),info.webgl?2600:300);
}
/* 사회자 자리: 마지막 발언까지 보고 나면 열린다. 한 번 열리면 앞 발언을 다시 봐도 닫히지 않는다. */
let jump=false,sending=false,deskOn=false,to=[],deskNote='';
function buildDesk(){
 const box=$('to');box.replaceChildren();
 const add=(key,text)=>{const b=document.createElement('button');b.type='button';b.textContent=text;b.dataset.key=key;b.style.setProperty('--c',key?colorOf(key):'#ffffff');
  b.onclick=()=>{to=key?(to.includes(key)?to.filter(s=>s!==key):to.concat(key)):[];if(to.length===3)to=[];paintTo();};box.append(b);};
 add('','셋 모두');ORDER.forEach(s=>add(s,nameOf(s)));paintTo();
 const sel=$('sumup');sel.replaceChildren();
 [['','요약 안 함']].concat(ORDER.map(s=>[s,nameOf(s)+' · AI 호출 1번'])).forEach(([v,t])=>{const o=document.createElement('option');o.value=v;o.textContent=t;sel.append(o);});
}
function paintTo(){$('to').querySelectorAll('button').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.key?to.includes(b.dataset.key):!to.length)));}
function desk(){
 if(!isHost()||!started||!document.body.classList.contains('ready'))return;
 const n=data.turns.length,said=$('said').classList,seen=!n||(at===n-1&&said.contains('still')&&!said.contains('swap')&&part>=parts.length-1);
 if(!data.my_turn)deskOn=false;else if(seen)deskOn=true;
 const open=deskOn&&data.my_turn;
 $('desk-open').hidden=!data.my_turn||open;
 const miss=data.missed||[],left=(data.now||{}).left||[];
 $('again').hidden=!left.length;
 $('desk-msg').textContent=deskNote||(miss.length?miss.map(m=>nameOf(m.seat)+' 답 못 함 — '+m.why).join(' / '):left.length?left.map(nameOf).join(' · ')+'의 답이 빠졌습니다':'');
 if($('desk').hidden===open){$('desk').hidden=!open;focus();if(frame)place(frame);if(open&&innerWidth>=720)$('q').focus();}
}
async function tell(path,body){
 if(sending)return false;sending=true;deskNote='';const all=$('desk').querySelectorAll('button');all.forEach(b=>b.disabled=true);
 try{
  if(!csrf)csrf=(await(await fetch('/api/state')).json()).csrf;
  const r=await fetch(path,{method:'POST',headers:{'Content-Type':'application/json','X-Council3-Token':csrf},body:JSON.stringify(Object.assign({id:data.id},body))}),j=await r.json();
  if(r.status===403)csrf='';                            // 서버를 껐다 켜면 표가 바뀐다
  if(!r.ok)throw Error(r.status===403?'서버가 다시 켜졌습니다. 한 번 더 눌러 주세요':j.error||'보내지 못했습니다');
  jump=true;playing=true;$('pause').textContent='⏸ 멈춤';await load();return true;
 }catch(e){deskNote=e instanceof TypeError?'화면 서버가 꺼져 있습니다':e.message;return false;}
 finally{sending=false;all.forEach(b=>b.disabled=false);desk();}
}
let csrf='';
async function ask(){
 const text=$('q').value.trim();if(text.length<2){deskNote='물을 말을 적어 주세요';desk();$('q').focus();return;}
 if(await tell('/api/ask',{text,to:to.slice()})){$('q').value='';to=[];paintTo();}
}
const ending=on=>{$('desk-ask').hidden=on;$('desk-end').hidden=!on;focus();if(frame)place(frame);$(on?'fin':'q').focus();};
$('ask').onclick=ask;
$('q').addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing&&e.keyCode!==229){e.preventDefault();ask();}});
$('again').onclick=()=>tell('/api/again',{});
$('end').onclick=()=>ending(true);$('endno').onclick=()=>ending(false);
$('endgo').onclick=async()=>{if(await tell('/api/close',{text:$('fin').value.trim(),summary:$('sumup').value||null})){$('fin').value='';$('desk-ask').hidden=false;$('desk-end').hidden=true;}};
$('desk-open').onclick=()=>{deskOn=true;if(data.turns.length)show(data.turns.length-1,true,true);desk();};
setInterval(desk,250);
async function load(){
 try{
  const r=await fetch('/api/council?id='+encodeURIComponent(PICK));const fresh=await r.json();if(!r.ok)throw Error(fresh.error||'불러오지 못했습니다');
  if(fresh.turns.length<data.turns.length)return;       // 늦게 도착한 옛 회의록
  const before=data.turns.length,more=fresh.turns.length>before,wasLast=at===data.turns.length-1,wasLive=data.live;
  data=fresh;
  if(!started){
   seatAs();start();stats();if(isHost())buildDesk();document.title='TRIPLE AI · '+data.pack_title;$('sub').textContent=data.pack_title+' — '+(isHost()?['me'].concat(ORDER):ORDER).map(nameOf).join(' · ');
   $('read').href='/read?id='+encodeURIComponent(data.id);
   const topic=(data.topic||'').trim();
   $('said').classList.add('agenda');$('who').textContent='안건';$('text').textContent=topic.length>260?topic.slice(0,260)+' …':topic;ticks();focus();
   if(data.turns.length||data.live)auto=setTimeout(()=>{playing=true;show(0);},3600);     // 여는 장면이 지나면 스스로 시작한다
  }
  else if(more){ticks();if(jump){jump=false;playing=true;show(before);}
   else if(wasLast&&$('said').classList.contains('still')&&(at<0||!parts.length||part===parts.length-1)){playing=true;show(at+1);}}
  else if(wasLive&&!data.live&&$('said').classList.contains('think')){$('said').classList.remove('think');if(isHost()&&data.turns.length)show(data.turns.length-1,true,true);else stage(null,false);if(isHost()&&!data.turns.length)$('text').textContent='아직 나온 답이 없습니다';}
  else if(jump&&data.live){jump=false;show(data.turns.length);}       // 다시 부르기: 새 발언 없이 바로 생각하는 장면으로
  else if(jump){jump=false;}
  else if(isHost()&&data.live&&$('said').classList.contains('think'))waiting();
  desk();
  $('live').classList.toggle('on',!!data.live);
  if(data.error)$('note').textContent='회담이 멈췄습니다 · '+data.error;
  else if(isHost()&&data.done&&at===data.turns.length-1)$('note').textContent='회담을 마쳤습니다';
  else if(data.stopped)$('note').textContent='서버가 꺼지면서 회담이 끊겼습니다';
 }catch(e){                                             // 서버가 꺼졌을 때: 발언은 그대로 두고 아래 쪽지로만 알린다
  const off=e instanceof TypeError;
  $('note').textContent=off?'화면 서버가 꺼져 있습니다 · start 파일을 다시 켜면 이어집니다':e.message;
  if(!started)$('text').textContent=off?'화면 서버가 꺼져 있어 회담을 불러오지 못했습니다. start 파일을 켠 뒤 새로 고쳐 주세요.':e.message;
 }
}
$('play').onclick=()=>{if(!data.turns.length)return;playing=true;$('pause').textContent='⏸ 멈춤';at=-1;show(0);};
$('pause').onclick=()=>{clearTimeout(auto);playing=!playing;$('pause').textContent=playing?'⏸ 멈춤':'▶ 이어서';
 if(synth&&voiceOn){if(playing)synth.resume();else synth.pause();if(synth.speaking)return;}
 if(playing&&$('said').classList.contains('still')){if(at<0)show(0);else if(part+1<parts.length){stage(data.turns[at].seat,true);say(part+1,false);}else show(at+1);}};
$('prev').onclick=()=>step(-1);
$('next').onclick=()=>step(1);
$('voice').onclick=()=>{
 voiceOn=!voiceOn;$('voice').textContent=voiceOn?'🔊 소리 켬':'🔇 소리';
 if(!synth){voiceOn=false;$('note').textContent='이 브라우저는 읽어 주기를 지원하지 않습니다';return;}
 loadVoices();
 if(!voiceOn){const u=speaking;if(synth.speaking&&u&&u.onend){synth.cancel();}return;}
 $('note').textContent=voices.length?voiceNote:'이 브라우저에 한국어 음성이 없습니다';
 if(at>=0&&parts.length){playing=true;$('pause').textContent='⏸ 멈춤';stage(data.turns[at].seat,true);say(part,false);}
};
const showRate=()=>{$('vrate').textContent='말 '+vrate.toFixed(vrate===1.35?2:1)+'×';};showRate();
$('vrate').onclick=()=>{
 vrate=RATES[(RATES.indexOf(vrate)+1)%RATES.length];showRate();try{localStorage.setItem('council3-vrate',String(vrate));}catch(e){}
 if(voiceOn&&synth&&synth.speaking&&at>=0){clearInterval(timer);clearTimeout(timer);stage(data.turns[at].seat,true);say(part,false);}
};
$('fast').onclick=()=>{speed=(speed+1)%SPEEDS.length;$('fast').textContent=SPEEDS[speed]+'×';};
const clean=on=>{document.body.classList.toggle('clean',on);document.body.classList.remove('peek');focus();if(frame)place(frame);};
const isClean=()=>document.body.classList.contains('clean');
$('clean').onclick=()=>clean(true);
$('unclean').onclick=()=>clean(false);
let peek=null;
addEventListener('mousemove',()=>{if(!isClean())return;document.body.classList.add('peek');clearTimeout(peek);peek=setTimeout(()=>document.body.classList.remove('peek'),2500);});
addEventListener('keydown',e=>{
 if(/^(TEXTAREA|SELECT|INPUT)$/.test(e.target.tagName)){if(e.key==='Escape')e.target.blur();return;}   // 질문을 적는 동안에는 단축키를 쓰지 않는다
 if(e.key===' '&&e.target.closest&&e.target.closest('.desk'))return;
 if(e.key==='Escape'){if(isClean())clean(false);return;}
 if(e.key==='h'||e.key==='H'||e.key==='ㅗ')clean(!isClean());
 if(e.key==='s'||e.key==='S'||e.key==='ㄴ')$('voice').click();
 if(e.key===' '){e.preventDefault();$('pause').click();}if(e.key==='ArrowRight')step(1);if(e.key==='ArrowLeft')step(-1);});
addEventListener('resize',()=>{if(started)focus();});
load();setInterval(load,3000);
})();
