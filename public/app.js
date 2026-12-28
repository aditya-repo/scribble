import { Board, COLOURS, COLOUR_NAMES, SIZES, W, H } from './board.js';
import { avatar, randomAvatar, PARTS } from './avatar.js';
import { play, isMuted, toggleMute } from './sound.js';

const $ = (id) => document.getElementById(id);
/** Build an element. Children are always text or nodes, never markup. */
function el(tag, props = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) k.includes('-') ? e.setAttribute(k, v) : (e[k] = v);
  e.append(...kids.filter((k) => k !== null && k !== undefined && k !== false));
  return e;
}
/** Icons come from constants in this file. */
function icon(d) {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('viewBox', '0 0 24 24');
  const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  p.setAttribute('d', d);
  s.append(p);
  return s;
}
function read(store, key) {
  try { return JSON.parse(store.getItem(key)); } catch { return null; }
}

// ---------- home ----------
const params = new URLSearchParams(location.search);
let invited = params.get('room')?.toUpperCase().slice(0, 5) || null;
let face = read(localStorage, 'avatar');
if (!Array.isArray(face) || face.length !== PARTS.length) face = randomAvatar();
$('name').value = localStorage.getItem('name') ?? '';

function drawFace() {
  $('my-avatar').replaceChildren(avatar(face));
  localStorage.setItem('avatar', JSON.stringify(face));
}
['Colour', 'Eyes', 'Mouth', 'Top'].forEach((label, i) => {
  const step = (by) => () => { face[i] = (face[i] + by + PARTS[i]) % PARTS[i]; drawFace(); };
  $('face-controls').append(el('div', {},
    el('button', { type: 'button', onclick: step(-1), 'aria-label': `Previous ${label.toLowerCase()}` }, icon('M15 5l-7 7 7 7')),
    el('span', {}, label),
    el('button', { type: 'button', onclick: step(1), 'aria-label': `Next ${label.toLowerCase()}` }, icon('M9 5l7 7-7 7'))));
});
drawFace();
[[[5, 0, 3, 2], 'Lion?'], [[8, 1, 4, 5], 'Fox?'], [[3, 3, 1, 1], 'Cat!']].forEach(([a, text]) =>
  $('bubbles').append(el('div', { className: 'bubble' }, avatar(a), el('b', {}, text))));

function showHome(error) {
  document.title = 'Squiggle Party';
  delete document.body.dataset.phase;
  $('game').hidden = true;
  $('home').hidden = false;
  $('banner').hidden = true;
  if ($('who').open) $('who').close();
  $('home-error').hidden = !error;
  $('home-error').textContent = error ?? '';
  $('lede').textContent = invited ? `You're invited to room ${invited}.` : 'One of you draws. Everyone else races to guess it.';
  $('play').textContent = invited ? 'Join the game' : 'Play now';
  $('create').hidden = $('code-row').hidden = !!invited;
  $('own').hidden = !invited;
}
function forgetInvite() {
  invited = null;
  history.replaceState(null, '', location.pathname);
}
function enter(t, room) {
  const name = $('name').value.trim();
  if (!name) {
    $('home-error').hidden = false;
    $('home-error').textContent = 'Type a name first.';
    return $('name').focus();
  }
  localStorage.setItem('name', name);
  $('home-error').hidden = true;
  connect({ t, room, name, avatar: face });
}
$('join-form').onsubmit = (e) => {
  e.preventDefault();
  if (document.activeElement === $('code')) return $('join-code').click();
  invited ? enter('join', invited) : enter('play');
};
$('create').onclick = () => enter('create');
$('join-code').onclick = () => {
  const code = $('code').value.trim();
  code.length === 5 ? enter('join', code) : showHome('A room code has 5 letters.');
};
$('own').onclick = () => { forgetInvite(); showHome(); };

// ---------- connection ----------
let ws = null;
let session = read(sessionStorage, 'session');
let retry = null;
let lostAt = 0;

function connect(hello) {
  clearTimeout(retry);
  if (ws) { ws.onclose = null; ws.close(); }
  const url = new URL('ws', location.origin + location.pathname);
  url.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
  const sock = new WebSocket(url);
  ws = sock;
  $('play').disabled = $('create').disabled = $('join-code').disabled = true;
  const ready = () => { $('play').disabled = $('create').disabled = $('join-code').disabled = false; };
  sock.onopen = () => sock.send(JSON.stringify(hello));
  sock.onmessage = (e) => {
    ready();
    const m = JSON.parse(e.data);
    if (m.t === 'fail') {
      end();
      if (m.code === 'missing' || (m.code === 'gone' && invited === hello.room)) forgetInvite();
      return showHome(m.text);
    }
    receive(m);
  };
  sock.onclose = (e) => {
    ready();
    if (e.code === 4001) { end(false); return showHome('You opened this game in another tab.'); }
    if (e.code === 4002) { end(); forgetInvite(); return showHome('You were removed from that game.'); }
    if (!session) return showHome('Could not reach the game server. Try again.');
    lostAt ||= Date.now();
    if (Date.now() - lostAt > 40_000) { end(); return showHome('The connection was lost. Please join again.'); }
    $('banner').hidden = $('game').hidden;
    pen.down = false;
    retry = setTimeout(resume, 1200);
  };
}
const resume = () => connect({ t: 'join', room: session.room, resume: session.token });
const send = (m) => { if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify(m)); };
/** Leave the room for good; the session is only kept when another tab took it over. */
function end() {
  session = null;
  state = null;
  sessionStorage.removeItem('session');
  if (ws) { ws.onclose = null; ws.close(); ws = null; }
}

// ---------- messages ----------
const board = new Board($('canvas'));
let state = null;
let me = null;
let endsAt = 0;

function receive(m) {
  if (m.t === 'welcome') {
    if (session?.token !== m.token) $('log').replaceChildren();
    session = { room: m.room, token: m.token };
    sessionStorage.setItem('session', JSON.stringify(session));
    me = m.you;
    lostAt = 0;
    invited = m.room;
    history.replaceState(null, '', `?room=${m.room}`);
    $('home').hidden = true;
    $('game').hidden = false;
    $('banner').hidden = true;
  } else if (m.t === 'canvas') {
    pen.down = false;
    pen.queue = [];
    board.load(m.ops);
  } else if (m.t === 'draw') board.apply(m.o);
  else if (m.t === 'msg') addMessage(m);
  else if (m.t === 'state') {
    const old = state;
    state = m;
    endsAt = performance.now() + m.left;
    render(old);
  }
}

function addMessage(m) {
  const log = $('log');
  const atEnd = log.scrollHeight - log.scrollTop - log.clientHeight < 60;
  log.append(el('p', { className: `m-${m.kind}` }, m.name ? el('b', {}, `${m.name}: `) : null, m.text));
  while (log.children.length > 200) log.firstChild.remove();
  if (atEnd || m.from === me) log.scrollTop = log.scrollHeight;
  if (m.kind === 'join' || m.kind === 'leave' || m.kind === 'good' || m.kind === 'close') play(m.kind);
}

// ---------- drawing the screen ----------
const byId = (id) => state.players.find((p) => p.id === id);
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

function render(old) {
  const s = state;
  const drawer = byId(s.drawer);
  const mine = s.drawer === me;
  const newTurn = old?.turn !== s.turn || (old?.phase !== s.phase && (s.phase === 'choosing' || s.phase === 'lobby'));
  document.body.dataset.phase = s.phase;
  document.title = mine && s.phase !== 'reveal' ? 'Your turn to draw!' : 'Squiggle Party';

  if (newTurn && old) { pen.down = false; pen.queue = []; board.load([]); }
  if (old && old.phase !== s.phase) {
    if (s.phase === 'choosing') play('turn');
    if (s.phase === 'reveal') play('end');
    if (s.phase === 'over') play('win');
  }
  if (old && !byIdIn(old, me)?.guessed && byId(me)?.guessed) play('mine');

  $('round').textContent = s.phase === 'lobby' ? '' : `Round ${s.round} of ${s.settings.rounds}`;
  renderWord(s, mine, drawer);
  renderPlayers(s);

  const lobby = s.phase === 'lobby';
  $('lobby').hidden = !lobby;
  $('canvas-wrap').hidden = $('under').hidden = lobby;
  if (lobby) renderLobby(s);

  const drawing = mine && s.phase === 'drawing';
  $('canvas').classList.toggle('mine', drawing);
  if (!drawing) $('cursor').hidden = true;
  $('tools').hidden = !drawing;
  $('react').hidden = !(s.phase === 'drawing' && !mine && !s.reaction);
  renderOverlay(s, mine, drawer, old);

  const guessing = s.phase === 'drawing' && !mine && !byId(me)?.guessed;
  $('chat').placeholder = guessing ? 'Type your guess' : 'Say something';
  if (guessing && old && old.phase !== 'drawing' && matchMedia('(hover: hover)').matches) $('chat').focus();
  countLetters();
  tick();
}
const byIdIn = (s, id) => s.players.find((p) => p.id === id);

function renderWord(s, mine, drawer) {
  const box = $('word');
  const key = JSON.stringify([s.phase, s.hint, s.word, s.drawer, s.reveal?.word]);
  if (box.dataset.key === key) return;
  box.dataset.key = key;
  box.replaceChildren();
  if (s.phase === 'choosing') return box.append(mine ? 'Pick a word' : `${drawer?.name} is up next`);
  if (s.phase !== 'drawing') return;
  const chars = s.word ? [...s.word] : s.hint;
  const letters = el('div', { className: 'letters' });
  let group = el('span');
  letters.append(group);
  for (const c of chars) {
    if (c === ' ') letters.append((group = el('span')));
    else group.append(el('i', { className: c !== null && !/[\p{L}\p{N}]/u.test(c) ? 'mark' : '' }, c ?? ''));
  }
  const lengths = [...letters.children].map((g) => g.querySelectorAll('i:not(.mark)').length);
  letters.setAttribute('aria-label', s.word ?? `${lengths.join(' and ')} letters`);
  letters.setAttribute('role', 'img');
  box.append(el('small', {}, mine ? 'Draw this' : s.word ? 'You got it' : `Guess the word (${lengths.join(' + ')})`), letters);
}

function renderPlayers(s) {
  const ranked = [...s.players].sort((a, b) => b.score - a.score);
  $('players').replaceChildren(...ranked.map((p) => {
    const drawing = p.id === s.drawer && s.phase !== 'reveal';
    const note = !p.online ? 'Reconnecting' : drawing ? (s.phase === 'drawing' ? 'Drawing' : 'Choosing a word')
      : p.guessed ? `Guessed it, +${p.gain}` : p.id === me ? 'You' : p.id === s.host && !s.public ? 'Host' : '';
    return el('li', {}, el('button', {
      type: 'button',
      className: `${p.guessed ? 'guessed ' : ''}${p.online ? '' : 'off '}${drawing ? 'drawing' : ''}`,
      onclick: () => openWho(p),
    }, avatar(p.avatar),
    el('span', {}, el('span', { className: 'name' }, p.name), el('span', { className: 'note' }, note)),
    el('span', { className: 'score' }, p.score)));
  }));
}

function openWho(p) {
  const host = state.host === me && !state.public;
  $('who-face').replaceChildren(avatar(p.avatar));
  $('who-name').textContent = p.name;
  $('who-kick').hidden = p.id === me || (!host && p.id === state.host && !state.public);
  $('who-kick').textContent = host ? 'Remove from game' : 'Vote to remove';
  $('who-kick').onclick = () => { send({ t: 'kick', id: p.id }); $('who').close(); };
  $('who').showModal();
}

function renderOverlay(s, mine, drawer, old) {
  const box = $('overlay');
  box.hidden = !['choosing', 'reveal', 'over'].includes(s.phase);
  if (box.hidden) { box.dataset.key = ''; return; }
  // Rebuild only when something shown here changed, so a button is never swapped out mid-click.
  const key = JSON.stringify([s.phase, s.turn, s.drawer, s.choices, s.reveal, s.host, s.players.map((p) => [p.id, p.gain, p.score])]);
  if (box.dataset.key === key) return;
  box.dataset.key = key;

  if (s.phase === 'choosing') {
    if (mine) {
      box.replaceChildren(el('h2', {}, 'Your turn! What will you draw?'),
        el('div', { className: 'picks' }, ...s.choices.map((w, i) =>
          el('button', { type: 'button', className: 'btn', onclick: () => send({ t: 'choose', i }) }, w))));
    } else box.replaceChildren(avatar(drawer.avatar), el('h2', {}, `${drawer.name} is choosing a word`));
  } else if (s.phase === 'reveal') {
    const why = { time: "Time's up!", all: 'Everyone guessed it!', left: 'The artist left.' }[s.reveal.reason];
    box.replaceChildren(el('p', {}, why), el('h2', {}, `It was “${s.reveal.word}”`),
      el('ul', { className: 'gains' }, ...[...s.players].sort((a, b) => b.gain - a.gain).slice(0, 8).map((p) =>
        el('li', {}, el('span', {}, p.name), el('b', { className: p.gain ? '' : 'zero' }, `+${p.gain}`)))));
  } else {
    const top = [...s.players].sort((a, b) => b.score - a.score).slice(0, 3);
    const order = [top[1], top[0], top[2]].filter(Boolean);
    const tie = top[1] && top[0].score === top[1].score;
    box.replaceChildren(el('h2', {}, tie ? "It's a tie!" : `${top[0].name} wins!`),
      el('div', { className: 'podium' }, ...order.map((p) => el('div', { className: `p${top.indexOf(p) + 1}` },
        avatar(p.avatar), el('span', {}, p.name), el('b', {}, p.score)))),
      s.host === me && !s.public ? el('button', { type: 'button', className: 'btn', onclick: () => send({ t: 'again' }) }, 'Play again') : null);
    // replaceChildren turns null into text, so drop it.
    for (const n of [...box.childNodes]) if (n.nodeType === 3) n.remove();
  }
}

// ---------- lobby ----------
const form = $('lobby');
const field = (n) => form.elements[n];
const options = (name, values, label) =>
  field(name).append(...values.map((v) => el('option', { value: v }, label(v))));
options('maxPlayers', [2, 3, 4, 5, 6, 7, 8, 10, 12, 14, 16], String);
options('rounds', [1, 2, 3, 4, 5, 6, 8, 10], String);
options('drawTime', [30, 45, 60, 80, 100, 120, 150, 180], (v) => `${v} sec`);
options('hints', [0, 1, 2, 3, 4, 5], (v) => (v ? plural(v, 'letter') : 'None'));

function renderLobby(s) {
  const host = s.host === me && !s.public;
  const online = s.players.filter((p) => p.online).length;
  const link = new URL(location.href);
  link.search = `?room=${s.room}`;
  $('invite-link').value = link.href;
  $('lobby-title').textContent = s.public ? (online < 2 ? 'Looking for players' : 'Starting soon') : `Room ${s.room}`;
  $('lobby-note').textContent = s.public
    ? 'The game starts when a second player joins. Bring a friend with this link.'
    : 'Send this link to your friends. They can join from a phone or a computer.';
  $('settings').disabled = !host;
  $('settings').hidden = s.public;
  $('custom-box').hidden = !host;
  for (const n of ['maxPlayers', 'rounds', 'drawTime', 'hints', 'pack']) {
    const v = String(s.settings[n]);
    if (![...field(n).options].some((o) => o.value === v)) field(n).append(el('option', { value: v }, v));
    if (document.activeElement !== field(n)) field(n).value = v;
  }
  if (host && document.activeElement !== $('custom')) $('custom').value = s.settings.custom.join(', ');
  field('customOnly').checked = s.settings.customOnly;
  $('start').hidden = s.public;
  $('start').disabled = !host || online < 2;
  $('start').textContent = !host ? `Waiting for ${byId(s.host)?.name ?? 'the host'} to start`
    : online < 2 ? 'Waiting for one more player' : `Start with ${online} players`;
}
const pushSettings = () => send({
  t: 'settings',
  s: {
    maxPlayers: +field('maxPlayers').value, rounds: +field('rounds').value, drawTime: +field('drawTime').value,
    hints: +field('hints').value, pack: field('pack').value, customOnly: field('customOnly').checked,
    custom: $('custom').value.split(/[,\n]/).map((w) => w.trim()).filter(Boolean),
  },
});
form.onchange = (e) => { if (e.target !== $('invite-link')) pushSettings(); };
form.onsubmit = (e) => { e.preventDefault(); pushSettings(); send({ t: 'start' }); };
$('copy').onclick = async () => {
  const input = $('invite-link');
  try { await navigator.clipboard.writeText(input.value); } catch {
    // Clipboard access needs HTTPS; this older way also works on a plain address.
    input.select();
    document.execCommand('copy');
  }
  $('copy').textContent = 'Copied';
  setTimeout(() => { $('copy').textContent = 'Copy link'; }, 1600);
};

// ---------- clock ----------
let lastSecond = -1;
function tick() {
  if (!state) return;
  const left = state.left ? Math.max(0, endsAt - performance.now()) : 0;
  const sec = Math.ceil(left / 1000);
  $('clock').style.visibility = state.left ? '' : 'hidden';
  $('clock').style.setProperty('--left', state.total ? left / state.total : 0);
  const low = state.phase === 'drawing' && sec <= 10;
  $('clock').classList.toggle('low', low);
  if (sec !== lastSecond) {
    lastSecond = sec;
    $('seconds').textContent = sec;
    if (low && sec > 0) play('tick');
  }
}
setInterval(tick, 200);

// ---------- chat ----------
function countLetters() {
  const n = [...$('chat').value.trim()].length;
  $('count').textContent = n && state?.phase === 'drawing' ? n : '';
}
$('chat').oninput = countLetters;
$('chat-form').onsubmit = (e) => {
  e.preventDefault();
  const text = $('chat').value.trim();
  if (text) send({ t: 'chat', text });
  $('chat').value = '';
  countLetters();
  $('chat').focus();
};

// ---------- pen ----------
const pen = { down: false, x: 0, y: 0, colour: 11, size: 1, mode: 'brush', queue: [] };

function pressed(box, i) {
  [...box.children].forEach((b, k) => { if (b.hasAttribute('aria-pressed')) b.setAttribute('aria-pressed', k === i); });
}
COLOURS.forEach((c, i) => {
  const b = el('button', { type: 'button', title: COLOUR_NAMES[i], 'aria-label': COLOUR_NAMES[i], 'aria-pressed': i === pen.colour,
    onclick: () => { pen.colour = i; pressed($('swatches'), i); if (pen.mode === 'eraser') setMode('brush'); } });
  b.style.setProperty('--c', c);
  $('swatches').append(b);
});
SIZES.forEach((s, i) => {
  const dot = el('i');
  dot.style.width = dot.style.height = `${[5, 9, 14, 20, 27][i]}px`;
  $('sizes').append(el('button', { type: 'button', 'aria-label': `Brush size ${i + 1}`, 'aria-pressed': i === pen.size,
    onclick: () => { pen.size = i; pressed($('sizes'), i); } }, dot));
});
const MODES = ['brush', 'fill', 'eraser'];
function setMode(m) { pen.mode = m; pressed($('modes'), MODES.indexOf(m)); $('cursor').hidden = true; }
const tool = (label, d, onclick, toggles) => $('modes').append(el('button', {
  type: 'button', title: label, 'aria-label': label, onclick, ...(toggles === undefined ? {} : { 'aria-pressed': toggles }) }, icon(d)));
tool('Brush (B)', 'M4 20c3 0 5-1 5-4a3 3 0 0 0-5-2c0 3 0 4-1 5zM9 14L19 3l2 2-10 11', () => setMode('brush'), true);
tool('Fill (F)', 'M5 11l7-7 8 8-7 7a2 2 0 0 1-3 0l-5-5a2 2 0 0 1 0-3zM4 12h15M9 7L6 4M21 16c1 2 1.500 4 0 4s-1-2 0-4', () => setMode('fill'), false);
tool('Eraser (E)', 'M4 14L14 4l6 6-10 10H8zM9 9l6 6M12 20h9', () => setMode('eraser'), false);
tool('Undo (Ctrl+Z)', 'M8 5L4 9l4 4M4 9h10a5 5 0 0 1 0 10h-4', () => act(['u']));
tool('Clear the page', 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5', () => act(['c']));

const canDraw = () => state?.phase === 'drawing' && state.drawer === me && ws?.readyState === WebSocket.OPEN;
function act(op) {
  if (!canDraw() || (op[0] === 'u' && !board.ops.length) || (op[0] === 'c' && board.empty)) return;
  pen.down = false;
  board.apply([op]);
  pen.queue.push(op);
}
function spot(e) {
  const r = $('canvas').getBoundingClientRect();
  const lim = (v, n) => Math.max(-n / 2, Math.min(1.5 * n, Math.round(v)));
  return [lim(((e.clientX - r.left) / r.width) * W, W), lim(((e.clientY - r.top) / r.height) * H, H)];
}
function moveCursor(e) {
  const c = $('cursor');
  c.hidden = !canDraw() || e.pointerType === 'touch';
  if (c.hidden) return;
  const r = $('canvas').getBoundingClientRect();
  const d = pen.mode === 'fill' ? 12 : Math.max(5, (SIZES[pen.size] / W) * r.width);
  c.style.width = c.style.height = `${d}px`;
  c.style.background = pen.mode === 'eraser' ? '#fff' : COLOURS[pen.colour];
  c.style.transform = `translate(${e.clientX - r.left - d / 2}px, ${e.clientY - r.top - d / 2}px)`;
}
$('canvas').addEventListener('pointerdown', (e) => {
  if (!canDraw() || e.button !== 0 || !e.isPrimary) return;
  e.preventDefault();
  document.activeElement?.blur();
  const [x, y] = spot(e);
  let op;
  if (pen.mode === 'fill') op = ['f', pen.colour, x, y];
  else {
    op = ['s', pen.mode === 'eraser' ? 0 : pen.colour, pen.size, x, y];
    Object.assign(pen, { down: true, x, y });
    try { $('canvas').setPointerCapture(e.pointerId); } catch { /* the pointer is already up */ }
  }
  board.apply([op]);
  pen.queue.push(op);
});
$('canvas').addEventListener('pointermove', (e) => {
  moveCursor(e);
  if (!pen.down || !e.isPrimary) return;
  const op = ['p'];
  const all = e.getCoalescedEvents?.() ?? [];
  for (const c of all.length ? all : [e]) {
    const [x, y] = spot(c);
    if (Math.abs(x - pen.x) + Math.abs(y - pen.y) < 4) continue;
    op.push(x, y);
    pen.x = x;
    pen.y = y;
  }
  if (op.length === 1) return;
  board.apply([op]);
  const last = pen.queue.at(-1);
  if (last?.[0] === 'p' && last.length + op.length < 400) last.push(...op.slice(1));
  else pen.queue.push(op);
});
for (const t of ['pointerup', 'pointercancel']) $('canvas').addEventListener(t, (e) => { if (e.isPrimary) pen.down = false; });
$('canvas').addEventListener('pointerleave', () => { $('cursor').hidden = true; });
setInterval(() => {
  if (!pen.queue.length) return;
  if (canDraw()) send({ t: 'draw', o: pen.queue.splice(0, 50) });
  else pen.queue = [];
}, 40);

document.addEventListener('keydown', (e) => {
  if (!canDraw() || /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName)) return;
  const k = e.key.toLowerCase();
  if ((e.ctrlKey || e.metaKey) && k === 'z') { e.preventDefault(); act(['u']); }
  else if (!e.ctrlKey && !e.metaKey && !e.altKey) {
    const m = { b: 'brush', f: 'fill', e: 'eraser' }[k];
    if (m) setMode(m);
  }
});

// ---------- the rest ----------
$('react').onclick = (e) => { const b = e.target.closest('[data-v]'); if (b) send({ t: 'react', v: +b.dataset.v }); };
$('leave').onclick = () => { send({ t: 'leave' }); end(); forgetInvite(); showHome(); };
function drawMute() {
  $('mute').replaceChildren(icon(isMuted() ? 'M4 9v6h4l5 4V5L8 9zM17 9l5 6M22 9l-5 6' : 'M4 9v6h4l5 4V5L8 9zM17 9a4 4 0 0 1 0 6M19.500 6a8 8 0 0 1 0 12'));
  $('mute').title = isMuted() ? 'Turn sound on' : 'Turn sound off';
  $('mute').setAttribute('aria-label', $('mute').title);
}
$('mute').onclick = () => { toggleMute(); drawMute(); };
drawMute();
// iPhones slide the page under the keyboard instead of shrinking it, so size the game to what is visible.
visualViewport?.addEventListener('resize', () => {
  if (visualViewport.scale > 1.01) return; // pinch zoom, not a keyboard
  document.documentElement.style.setProperty('--vh', `${visualViewport.height}px`);
  if (state && state.phase !== 'lobby') scrollTo(0, 0);
});

showHome();
if (session && (!invited || invited === session.room)) resume();
else { session = null; sessionStorage.removeItem('session'); }
