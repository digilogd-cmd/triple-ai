'use strict';
/* 대시보드: 회담 열기와 지금까지의 회담. 사용자가 적은 글은 모두 textContent 로만 넣는다. */
const $ = id => document.getElementById(id);
const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
const num = n => (n || 0).toLocaleString('ko-KR');
let S = null, pack = null, built = false, found = null, asked = '', wait = null;

function when(sec) {
  if (!sec) return '';
  const d = new Date(sec * 1000), p = n => String(n).padStart(2, '0');
  return (d.getMonth() + 1) + '월 ' + d.getDate() + '일 ' + p(d.getHours()) + ':' + p(d.getMinutes());
}

function build() {
  built = true;
  pack = 'host';
  {                                                    // 내가 사회자: 사람이 묻고 셋이 답한다
    const b = el('button', 'pack'); b.type = 'button'; b.dataset.key = 'host';
    b.append(el('i', 'dot'), el('b', '', '내가 사회자'), el('span', 'who', '나  ·  AI 셋'), el('span', '', '셋의 의견을 듣고 직접 캐묻고 싶을 때. 더 물을지 끝낼지 내가 정합니다'));
    b.lastChild.style.gridColumn = '2';
    b.addEventListener('click', () => { pack = 'host'; paint(); });
    $('packs').append(b);
  }
  S.packs.forEach(p => {
    const b = el('button', 'pack'); b.type = 'button'; b.dataset.key = p.key;
    b.append(el('i', 'dot'), el('b', '', p.title), el('span', 'who', Object.values(p.seats).join('  ·  ')), el('span', '', p.for));
    b.lastChild.style.gridColumn = '2';
    b.addEventListener('click', () => { pack = p.key; paint(); });
    $('packs').append(b);
  });
  {                                                    // 커스텀: 세 자리의 이름과 입장을 직접 적는다
    const b = el('button', 'pack'); b.type = 'button'; b.dataset.key = 'custom';
    b.append(el('i', 'dot'), el('b', '', '커스텀 회담'), el('span', 'who', '자리 이름 · 입장 · 승부 여부를 직접 정합니다'), el('span', '', '정해진 틀 없이 원하는 주제로 맞붙이고 싶을 때'));
    b.lastChild.style.gridColumn = '2';
    b.addEventListener('click', () => { pack = 'custom'; paint(); });
    $('packs').append(b);
    const old = JSON.parse(localStorage.getItem('council3-custom') || 'null');
    if (old) { $('cu-title').value = old.title || ''; $('cu-verdict').checked = !!old.verdict;
      ['chair', 'a', 'b'].forEach(s => { $('cu-n-' + s).value = (old.seats || {})[s] || ''; $('cu-s-' + s).value = (old.stances || {})[s] || ''; }); }
    $('cu-title').maxLength = S.limits.title;
    ['chair', 'a', 'b'].forEach(s => { $('cu-n-' + s).maxLength = S.limits.name; $('cu-s-' + s).maxLength = S.limits.stance; $('cu-n-' + s).addEventListener('input', paint); });
  }
  ['chair', 'a', 'b'].forEach(seat => {
    const lab = el('label', seat === 'chair' ? 'chair' : ''), name = el('span', '', ''), sel = el('select');
    name.id = 'n-' + seat; sel.id = 'b-' + seat;
    S.brains.forEach(b => { const o = el('option', '', b.label + (b.ready ? '' : ' · ' + b.why)); o.value = b.key; o.disabled = !b.ready; sel.append(o); });
    lab.append(name, sel); $('seats').append(lab);
  });
  const saved = JSON.parse(localStorage.getItem('council3-seats') || 'null') || { chair: 'cli:codex', a: 'cli:antigravity', b: 'cli:claude' };
  const ready = S.brains.filter(b => b.ready).map(b => b.key);
  ['chair', 'a', 'b'].forEach(seat => { $('b-' + seat).value = ready.includes(saved[seat]) ? saved[seat] : ready[0]; });   // 설치된 것만 고른다
  const count = (box, out, max) => { const f = () => { out.textContent = num(box.value.length) + ' / ' + num(max); out.style.color = box.value.length > max ? 'var(--bad)' : ''; }; box.addEventListener('input', f); f(); };
  count($('topic'), $('c-topic'), S.limits.topic_max);
  count($('opinion'), $('c-op'), S.limits.say);
  count($('materials'), $('c-mat'), S.limits.materials_max);
  $('send').addEventListener('click', () => send('/talk'));
  $('send-doc').addEventListener('click', () => send('/read'));
  $('find').addEventListener('input', () => { clearTimeout(wait); wait = setTimeout(find, 200); });
}

/* 지난 회담 찾기: 띄어 쓴 낱말이 모두 들어 있는 회담만 남긴다. */
async function find() {
  const q = $('find').value.trim(); asked = q;
  if (!q) { found = null; paint(); return; }
  try { const r = await fetch('/api/search?q=' + encodeURIComponent(q)), j = await r.json(); if (asked === q && r.ok) { found = j; paint(); } } catch (e) { /* 다음 글자에서 다시 찾는다 */ }
}

function paint() {
  const isCustom = pack === 'custom', isHost = pack === 'host';
  $('f-opinion').hidden = !isHost;
  $('calls').textContent = isHost ? '한 바퀴에 AI 호출 3번' : 'AI 호출 ' + S.calls + '번';
  $('custom').hidden = !isCustom;
  const p = isHost ? { seats: { chair: '첫째', a: '둘째', b: '셋째' } } : isCustom ? { seats: { chair: $('cu-n-chair').value.trim() || '진행자', a: $('cu-n-a').value.trim() || '가', b: $('cu-n-b').value.trim() || '나' } } : S.packs.find(x => x.key === pack);
  document.querySelectorAll('.pack').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.key === pack)));
  ['chair', 'a', 'b'].forEach(seat => { $('n-' + seat).textContent = p.seats[seat] + ' 자리의 AI'; });
  $('hint').textContent = isHost ? '셋이 각자 ' + S.limits.turn + '자 안으로 답하면 내 차례가 됩니다. 셋 모두에게 물으면 3번, 한 명에게만 물으면 1번 부릅니다. 내 구독 한도나 API 요금이 나갑니다.' : '한 번 말할 때 ' + S.limits.turn + '자 안, 맺음말은 ' + S.limits.close + '자 안입니다. 회담 한 번에 AI를 ' + S.calls + '번 부르고, 내 구독 한도나 API 요금이 나갑니다.';
  $('s-all').textContent = num(S.totals.all); $('s-live').textContent = num(S.totals.live);
  $('s-in').textContent = num(S.totals.tokens_in); $('s-out').textContent = num(S.totals.tokens_out);
  const full = S.totals.live >= S.max_live;
  $('send').disabled = $('send-doc').disabled = full; $('send').textContent = full ? '회담이 ' + S.max_live + '개 열려 있습니다' : '회담 열기';

  const rows = S.items.filter(t => !found || found[t.id]).map(t => {
    const id = encodeURIComponent(t.id), hit = found && found[t.id], box = el('div', 'row'), a = el('a', 't', t.topic), play = el('a', '', '▶ 무대');
    a.href = '/read?id=' + id + (hit ? '&q=' + encodeURIComponent(asked) : ''); play.href = '/talk?id=' + id;
    const state = t.sample ? ['견본', ''] : t.live ? ['진행 중', 'live'] : t.my_turn ? ['내 차례', 'live'] : t.error ? ['멈춤', 'bad'] : t.stopped ? ['끊김', 'bad'] : ['끝남', ''];
    const n = el('span', 'n', t.mode === 'host' ? '발언 ' + t.turns + '개' : t.turns + ' / ' + t.calls + '차례'), doc = el('a', '', '문서'), go = el('span', 'go2');
    doc.href = a.href; go.append(doc, play);
    box.append(el('span', 'state ' + state[1], state[0]), a, n,
      el('span', 'm', t.pack_title + '  ·  ' + when(t.started) + (t.tokens_in ? '  ·  토큰 ' + num(t.tokens_in) + ' + ' + num(t.tokens_out) : '')), go);
    if (hit) box.append(el('span', 'hit', hit.where + ': ' + hit.text));
    return box;
  });
  $('list').replaceChildren(...(rows.length ? rows : [el('p', 'empty', found ? '찾는 말이 들어 있는 회담이 없습니다.' : '아직 연 회담이 없습니다. 왼쪽에서 안건을 적고 열어 보세요.')]));
}

async function load() {
  try {
    const r = await fetch('/api/state'); S = await r.json();
    if (!r.ok) throw Error(S.error || '불러오지 못했습니다');
    if (!built) build();
    paint();
  } catch (e) { $('msg').textContent = '서버에 닿지 못했습니다. ' + e.message; }
}

async function send(page) {
  const brains = { chair: $('b-chair').value, a: $('b-a').value, b: $('b-b').value };
  const topic = $('topic').value.trim();
  $('msg').textContent = '';
  if (topic.length < S.limits.topic_min) { $('msg').textContent = '안건을 ' + S.limits.topic_min + '자 이상 적어 주세요.'; $('topic').focus(); return; }
  let custom = null;
  if (pack === 'custom') {
    custom = { title: $('cu-title').value, verdict: $('cu-verdict').checked, seats: {}, stances: {} };
    ['chair', 'a', 'b'].forEach(s => { custom.seats[s] = $('cu-n-' + s).value; custom.stances[s] = $('cu-s-' + s).value; });
    localStorage.setItem('council3-custom', JSON.stringify(custom));
  }
  $('send').disabled = $('send-doc').disabled = true; $('send').textContent = '여는 중';
  try {
    const r = await fetch('/api/council', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Council3-Token': S.csrf },
      body: JSON.stringify({ pack, topic, opinion: pack === 'host' ? $('opinion').value : '', materials: $('materials').value, brains, custom }) });
    const j = await r.json();
    if (!r.ok) throw Error(j.error || '열지 못했습니다');
    localStorage.setItem('council3-seats', JSON.stringify(brains));
    location.href = page + '?id=' + encodeURIComponent(j.id);
  } catch (e) { $('msg').textContent = e.message; $('send').disabled = $('send-doc').disabled = false; $('send').textContent = '회담 열기'; }
}

/* 머리 무대: 세 자리 입자 무대. 회담이 열려 있으면 밝아지고, 없으면 조용히 돈다. */
let heroOn = false, beat = 0;
function hero() {
  const c = $('hero');
  if (!heroOn) {
    heroOn = true;
    Trinity.init(c, {});
    Trinity.set({ colors: [[.24, .95, .75], [.42, .65, 1], [1, .54, .36]] });
    const fit = () => Trinity.focus(innerWidth > 860 ? { x: .46, y: .02, w: .54, h: .96 } : { x: 0, y: .0, w: 1, h: 1 });
    fit(); addEventListener('resize', fit);
  }
  const live = S ? S.totals.live : 0;
  beat = (beat + 1) % 3;
  if (live) { const act = [.12, .12, .12]; act[beat] = 1; Trinity.set({ act, edge: act.map(v => v > .5 ? .7 : 0), core: .7 }); }
  else Trinity.set({ act: [.22, .18, .18], edge: [0, 0, 0], core: .2 });
}
load().then(hero); setInterval(() => load().then(hero), 4000);
