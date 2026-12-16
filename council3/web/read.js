'use strict';
/* 회담 화면: 왼쪽과 오른쪽이 맞서고, 가운데 줄이 진행자다. 끝날 때까지 2초마다 다시 읽는다. */
const $ = id => document.getElementById(id);
const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
const num = n => (n || 0).toLocaleString('ko-KR');
const ID = new URLSearchParams(location.search).get('id') || '';
const BRAIN = { 'cli:claude': '클로드', 'cli:codex': '코덱스', 'cli:antigravity': '안티그래비티', claude: '클로드', codex: '코덱스', antigravity: '안티그래비티', mock: '시험용', 'mock:slow': '시험용' };
/* 자리와 색은 AI DEV DIRECTOR 와 같다: 색은 AI를 따라간다. 역할이 없는 "내가 사회자"에서는 위 코덱스 · 왼쪽 안티그래비티 · 오른쪽 클로드로 앉는다. */
const AI = { codex: '#3df2c0', antigravity: '#6aa5ff', claude: '#ff8a5c' }, SEATS = ['chair', 'a', 'b'];
const aiOf = (R, s) => (R.brains[s] || '').replace('cli:', '');
const allThree = R => Object.keys(AI).every(k => SEATS.some(s => aiOf(R, s) === k));
const order = R => R.mode === 'host' && allThree(R) ? Object.keys(AI).map(k => SEATS.find(s => aiOf(R, s) === k)) : SEATS;
const tint = (R, s, box) => { if (s !== 'me') box.style.setProperty('--c', allThree(R) ? AI[aiOf(R, s)] : Object.values(AI)[SEATS.indexOf(s)]); return box; };
const FIND = (new URLSearchParams(location.search).get('q') || '').split(/\s+/).filter(Boolean);
let shown = -1, timer = null, R0 = null, view = localStorage.getItem('council3-view') === 'side' ? 'side' : 'doc', jumped = false, drawn = '', csrf = '', busy = false;

/* 글 넣기: 첫 문장은 굵게(훑어보기), 찾던 낱말은 표시한다. 모두 textContent 로만 넣는다. */
function fill(box, text, lead) {
  const put = (to, s) => {
    if (!FIND.length) { to.append(s); return; }
    const safe = FIND.map(w => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
    s.split(new RegExp('(' + safe + ')', 'gi')).forEach((p, i) => { if (p) to.append(i % 2 ? el('mark', '', p) : p); });
  };
  const cut = lead ? text.search(/[.?!]["”’)]?(\s|$)/) : -1;
  if (cut > 0 && cut < 220) { const b = el('b'); put(b, text.slice(0, cut + 1)); box.append(b); text = text.slice(cut + 1); }
  put(box, text); return box;
}

/* 문서로 보기: 결론을 맨 위에, 그 아래 안건 · 자료 · 발언을 한 줄로 길게. */
function drawDoc(R) {
  const key = R.turns.length + '|' + R.done + '|' + R.live + '|' + (R.now ? R.now.left.join() : '');
  if (key === drawn) return;
  drawn = key;
  const host = R.mode === 'host', names = R.seats, body = $('body'), toc = $('toc'), out = [], links = [];
  const head = (tag, text, id, cls) => { const h = el(tag, cls, text); h.id = id; out.push(h); return h; };
  const link = (id, text, cls) => { const a = el('a', cls, text); a.href = '#' + id; links.push(a); };
  const say = (t, i, top) => {
    const to = t.stage === '질문' && t.to.length < 3 ? ' → ' + t.to.map(s => names[s]).join(' · ') : '', id = (top ? 'end-' : 'say-') + i;
    const box = el('article', 'd-say ' + t.seat + (host ? ' host' : '')); box.id = id; tint(R, t.seat, box);
    const h = el('h3', '', names[t.seat] + ' · ' + t.stage + to); if (t.model) h.append(el('small', '', t.model));
    box.append(h, fill(el('p'), t.text, t.seat !== 'me' && (host || t.seat !== 'chair') && !top));
    out.push(box); return id;
  };
  const ends = !R.done ? [] : host ? R.turns.filter(t => t.stage === '결론' || t.stage === '요약') : R.turns.slice(-1);
  if (ends.length) { head('h2', '결론부터', 'd-end'); link('d-end', '결론부터'); ends.forEach((t, i) => say(t, i, true)); }
  if (R.materials.trim()) {
    const d = el('details', 'mat'), m = R.materials.trim(); d.id = 'd-mat';
    d.append(el('summary', '', '함께 읽은 자료'), fill(el('pre'), m)); d.open = FIND.some(w => m.toLowerCase().includes(w.toLowerCase())); out.push(d);
  }
  head('h2', '회의록', 'd-all');
  R.turns.forEach((t, i) => {
    if (ends.includes(t)) return;
    const id = say(t, i), q = t.seat === 'me';
    link(id, q ? t.stage + ': ' + (t.text.length > 22 ? t.text.slice(0, 22) + ' …' : t.text) : names[t.seat] + (host ? '' : ' · ' + t.stage), q ? 'q' : host ? 'in' : '');
  });
  if (R.live) {
    const n = R.turns.length, who = host ? (R.now.together ? R.now.left : R.now.left.slice(0, 1)) : R.stages[n] ? [R.stages[n].seat] : [];
    if (who.length) { const w = el('p', 'd-wait'); w.append(el('i'), who.map(s => names[s]).join(' · ') + ' 생각하는 중'); out.push(w); }
  }
  body.replaceChildren(...out); toc.replaceChildren(...links);
  if (FIND.length && !jumped) { const m = body.querySelector('mark'); if (m) { jumped = true; m.scrollIntoView({ block: 'center' }); } }
}

function setView(v) {
  view = v; localStorage.setItem('council3-view', v);
  $('v-doc').setAttribute('aria-pressed', String(v === 'doc')); $('v-side').setAttribute('aria-pressed', String(v === 'side'));
  $('doc').hidden = v !== 'doc'; $('stage').hidden = $('sheet').hidden = v === 'doc';
  if (R0) paint(R0);
}

/* 사회자 자리: 문서를 보면서 바로 묻는다. */
function askbox(R) {
  const open = !!R.my_turn;
  $('askbox').hidden = !open; if (!open) return;
  if (!$('to').options.length) {
    const add = (sel, v, t) => { const o = el('option', '', t); o.value = v; sel.append(o); };
    add($('to'), '', '셋 모두에게'); add($('sumup'), '', '요약 안 함');
    order(R).forEach(s => { add($('to'), s, R.seats[s] + '에게만'); add($('sumup'), s, R.seats[s] + '가 요약 (AI 호출 1번)'); });
  }
  $('again').hidden = !R.now.left.length;
}
async function tell(path, body) {
  if (busy) return false;
  busy = true; $('msg').textContent = ''; const all = $('askbox').querySelectorAll('button'); all.forEach(b => { b.disabled = true; });
  try {
    if (!csrf) csrf = (await (await fetch('/api/state')).json()).csrf;
    const r = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Council3-Token': csrf }, body: JSON.stringify({ id: ID, ...body }) }), j = await r.json();
    if (r.status === 403) { csrf = ''; throw Error('서버가 다시 켜졌습니다. 한 번 더 눌러 주세요'); }
    if (!r.ok) throw Error(j.error || '보내지 못했습니다');
    await load(); const w = document.querySelector('.d-wait'); if (w && view === 'doc') w.scrollIntoView({ block: 'center' });
    return true;
  } catch (e) { $('msg').textContent = e instanceof TypeError ? '화면 서버가 꺼져 있습니다' : e.message; return false; }
  finally { busy = false; all.forEach(b => { b.disabled = false; }); }
}
async function ask() {
  const text = $('q').value.trim(); if (text.length < 2) { $('msg').textContent = '물을 말을 적어 주세요'; return; }
  if (await tell('/api/ask', { text, to: $('to').value ? [$('to').value] : [] })) $('q').value = '';
}

/* 내가 사회자: 사회자의 말은 한 줄 전체, 한 바퀴의 답은 세 칸에 나란히. 몇 번째로 말했는지도 적는다. */
function rounds(R) {
  const out = []; let group = [];
  const flush = () => {
    if (!group.length) return;
    const row = el('div', 'round'), many = group.length > 1;
    const boxes = group.map((t, i) => {
      const box = el('article', 'turn ' + t.seat + (many ? '' : ' solo')), k = el('div', 'k');
      k.append(el('span', '', R.seats[t.seat]), el('span', '', t.stage + (many ? ' · ' + (i + 1) + '번째로 말함' : '')));
      box.append(k, el('p', '', t.text)); return [order(R).indexOf(t.seat), tint(R, t.seat, box)];
    });
    row.append(...boxes.sort((x, y) => x[0] - y[0]).map(b => b[1])); out.push(row); group = [];
  };
  R.turns.forEach(t => {
    if (t.seat !== 'me') { if (group.length && group[0].stage !== t.stage) flush(); group.push(t); return; }
    flush();
    const box = el('article', 'turn me'), k = el('div', 'k'), to = t.stage === '질문' && t.to.length < 3 ? ' → ' + t.to.map(s => R.seats[s]).join(' · ') : '';
    k.append(el('span', '', R.seats.me), el('span', '', t.stage + to)); box.append(k, el('p', '', t.text)); out.push(box);
  });
  flush(); return out;
}

function paint(R) {
  const host = R.mode === 'host', names = R.seats, n = R.turns.length, last = R.stages.length - 1;
  document.title = 'TRIPLE AI · ' + R.pack_title;
  $('stage-link').href = '/talk?id=' + encodeURIComponent(R.id);
  const state = R.live ? ['진행 중', 'live'] : R.my_turn ? ['내 차례', 'live'] : R.error ? ['멈춤', 'bad'] : R.stopped ? ['끊김', 'bad'] : ['끝남', ''];
  $('state').textContent = state[0]; $('state').className = 'chip ' + state[1];
  $('pack').textContent = R.pack_title;
  const d = new Date((R.started || 0) * 1000);
  $('when').textContent = R.started ? d.toLocaleString('ko-KR', { month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';
  $('topic').textContent = R.topic.trim();
  $('mat').hidden = !R.materials.trim(); $('materials').textContent = R.materials.trim();

  R0 = R; askbox(R); $('save').href = '/api/doc?id=' + encodeURIComponent(R.id);
  if (view === 'doc') drawDoc(R);
  $('mat').hidden = view === 'doc' || !R.materials.trim();
  $('steps').hidden = host || view === 'doc';
  if (!host) $('steps').replaceChildren(...R.stages.map((s, i) => {
    const li = el('li', i < n ? 'done' : (i === n && R.live ? 'now' : ''));
    li.append(el('b', '', s.stage), el('span', '', names[s.seat])); return li;
  }));

  const speaking = !R.live || n > last ? [] : host && R.now.together ? R.now.left : [R.stages[n].seat];
  $('stage').classList.toggle('host', host);
  $('stage').replaceChildren(...(host ? order(R) : ['a', 'chair', 'b']).map(seat => {
    const box = el('div', 'seat ' + seat + (speaking.includes(seat) ? ' on' : ''));
    box.append(el('b', '', names[seat]), el('span', '', (R.turns.filter(t => t.seat === seat && t.model).pop() || {}).model || BRAIN[R.brains[seat]] || R.brains[seat])); return tint(R, seat, box);
  }));

  if (n !== shown || !R.live) {
    const sheet = $('sheet');
    sheet.replaceChildren(...host ? rounds(R) : R.turns.map((t, i) => {
      const box = el('article', 'turn ' + t.seat + (i === last ? ' close' : ''));
      const k = el('div', 'k'); k.append(el('span', '', names[t.seat]), el('span', '', t.stage));
      box.append(k, el('p', '', t.text)); return tint(R, t.seat, box);
    }));
    if (R.live && n <= last) {
      const wait = el('div', 'turn wait'); wait.append(el('i'), document.createTextNode(host ? speaking.map(s => names[s]).join(' · ') + ' 생각하는 중' : names[R.stages[n].seat] + '가 ' + R.stages[n].stage + '을(를) 준비하고 있습니다'));
      sheet.append(wait);
      if (view === 'side' && shown >= 0 && n > shown) wait.scrollIntoView({ block: 'nearest', behavior: matchMedia('(prefers-reduced-motion:reduce)').matches ? 'auto' : 'smooth' });
    }
    shown = n;
  }

  const missed = host && !R.live && !R.done && R.missed || [];
  $('err').hidden = !(R.error || R.stopped || missed.length);
  $('err').textContent = missed.length ? '답하지 못한 자리: ' + missed.map(m => names[m.seat] + ' (' + m.why + ')').join(', ') : R.error ? '회담이 멈췄습니다. ' + R.error : '서버가 꺼지면서 회담이 끊겼습니다. 대시보드에서 다시 열어 주세요.';
  const secs = R.turns.reduce((s, t) => s + t.seconds, 0), tok = R.tokens;
  $('sum').textContent = (host ? 'AI 발언 ' + R.turns.filter(t => t.seat !== 'me').length + '개' : n + ' / ' + R.calls + '차례') + ' · ' + secs + '초' + (tok ? ' · 토큰 읽음 ' + num(tok.in) + ', 씀 ' + num(tok.out) + (tok.unreported ? ' (사용량을 알려 주지 않은 차례 ' + tok.unreported + ')' : '') : '');
  if (!R.live && !R.my_turn && timer) { clearInterval(timer); timer = null; }
}

async function load() {
  try {
    const r = await fetch('/api/council?id=' + encodeURIComponent(ID)), j = await r.json();
    if (!r.ok) throw Error(j.error || '불러오지 못했습니다');
    paint(j);
  } catch (e) {
    $('state').textContent = '없음'; $('state').className = 'chip bad';
    $('err').hidden = false; $('err').textContent = e.message;
    if (timer) { clearInterval(timer); timer = null; }
  }
}

$('v-doc').addEventListener('click', () => setView('doc')); $('v-side').addEventListener('click', () => setView('side'));
$('ask').addEventListener('click', ask); $('again').addEventListener('click', () => tell('/api/again', {}));
$('q').addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && e.keyCode !== 229) { e.preventDefault(); ask(); } });
$('end').addEventListener('click', () => tell('/api/close', { text: $('fin').value.trim(), summary: $('sumup').value || null }));
$('copy').addEventListener('click', async () => {
  let ok = true;
  try { await navigator.clipboard.writeText(await (await fetch('/api/doc?id=' + encodeURIComponent(ID))).text()); } catch (e) { ok = false; }
  $('tool-msg').textContent = ok ? '복사했습니다' : '복사하지 못했습니다. 파일로 받기를 써 주세요'; setTimeout(() => { $('tool-msg').textContent = ''; }, 3000);
});
setView(view);
timer = setInterval(load, 2000); load();
