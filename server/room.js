// One game room: players, turns, words, scoring, chat and the shared drawing.
// The server owns the secret word, the clock and the scores. Clients only draw and guess.
import { randomInt, randomUUID } from 'node:crypto';
import { PACKS } from './words.js';

export const TIMES = {
  choose: 15_000,
  reveal: 6_000,
  over: 15_000,
  autostart: 10_000,
  offline: 30_000, // how long a dropped player keeps their seat
  drawerOffline: 8_000,
};
const MAX_POINTS = 40_000;
const MAX_OPS = 4_000;
const W = 1600;
const H = 1200;
export const COLOURS = 22;
export const SIZES = 5;

export const DEFAULTS = {
  maxPlayers: 8, rounds: 3, drawTime: 80, hints: 2, pack: 'mix', custom: [], customOnly: false,
};

const clampInt = (v, lo, hi, d) => (Number.isInteger(v) ? Math.min(hi, Math.max(lo, v)) : d);
export const normal = (s) =>
  s.normalize('NFKD').toLowerCase().replace(/[^\p{L}\p{M}\p{N}]/gu, '').replace(/[\u0300-\u036f]/g, '');
const words = (s) => s.toLowerCase().split(/[^\p{L}\p{M}\p{N}]+/u).filter(Boolean).join(' ');

export function cleanText(v, max) {
  if (typeof v !== 'string') return '';
  return [...v.replace(/[\p{Cc}\p{Cf}]/gu, ' ').replace(/\s+/g, ' ').trim()].slice(0, max).join('');
}

/** True when a and b differ by one typo: insert, delete, replace or swap. */
export function oneOff(a, b) {
  if (a === b || Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  if (a.length === b.length) {
    return a.slice(i + 1) === b.slice(i + 1)
      || (a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2));
  }
  return a.length > b.length ? a.slice(i + 1) === b.slice(i) : a.slice(i) === b.slice(i + 1);
}

export function cleanSettings(s, old = DEFAULTS) {
  if (!s || typeof s !== 'object') return { ...old };
  const custom = Array.isArray(s.custom)
    ? [...new Set(s.custom.slice(0, 500).map((w) => cleanText(w, 30)).filter((w) => normal(w).length > 1))]
    : old.custom;
  return {
    maxPlayers: clampInt(s.maxPlayers, 2, 16, old.maxPlayers),
    rounds: clampInt(s.rounds, 1, 10, old.rounds),
    drawTime: clampInt(s.drawTime, 30, 180, old.drawTime),
    hints: clampInt(s.hints, 0, 5, old.hints),
    pack: Object.hasOwn(PACKS, s.pack) ? s.pack : old.pack,
    custom,
    customOnly: typeof s.customOnly === 'boolean' ? s.customOnly : old.customOnly,
  };
}

export class Room {
  constructor(id, { isPublic = false, onEmpty = () => {} } = {}) {
    this.id = id;
    this.isPublic = isPublic;
    this.onEmpty = onEmpty;
    this.settings = { ...DEFAULTS };
    this.players = new Map();
    this.hostId = null;
    this.phase = 'lobby';
    this.round = 0;
    this.turn = 0;
    this.drawerId = null;
    this.word = null;
    this.choices = [];
    this.shown = new Set();
    this.used = new Set();
    this.reveal = null;
    this.timer = null;
    this.endsAt = 0;
    this.total = 0;
    this.hintTimers = [];
    this.resetCanvas();
  }

  // ---------- players ----------
  get online() { return [...this.players.values()].filter((p) => p.conn); }
  get full() { return this.players.size >= this.settings.maxPlayers; }

  join(conn, name, avatar) {
    const p = {
      id: randomUUID().slice(0, 8), token: randomUUID(), conn, name, avatar,
      score: 0, gain: 0, guessed: false, drew: false, reaction: 0, votes: new Set(), dropTimer: null,
    };
    this.players.set(p.id, p);
    this.hostId ??= p.id;
    this.welcome(p);
    this.say('join', `${name} joined`);
    this.sync();
    this.maybeAutostart();
    return p;
  }

  resume(conn, token) {
    const p = [...this.players.values()].find((x) => x.token === token);
    if (!p) return null;
    clearTimeout(p.dropTimer);
    const old = p.conn;
    p.conn = conn;
    old?.close(4001, 'opened elsewhere');
    this.welcome(p);
    this.sync();
    this.maybeAutostart();
    return p;
  }

  welcome(p) {
    p.conn.send({ t: 'welcome', room: this.id, you: p.id, token: p.token });
    p.conn.send({ t: 'canvas', ops: this.ops });
  }

  /** The connection dropped. Keep the seat for a while so a refresh or bad signal is harmless. */
  drop(p, conn) {
    if (p.conn !== conn || !this.players.has(p.id)) return;
    p.conn = null;
    const turn = this.turn;
    if (p.id === this.drawerId && (this.phase === 'choosing' || this.phase === 'drawing')) {
      p.dropTimer = setTimeout(() => {
        if (this.turn === turn && this.phase === 'choosing') this.nextTurn();
        else if (this.turn === turn && this.phase === 'drawing') this.endTurn('left');
        p.dropTimer = setTimeout(() => this.remove(p), TIMES.offline - TIMES.drawerOffline);
      }, TIMES.drawerOffline);
    } else {
      p.dropTimer = setTimeout(() => this.remove(p), TIMES.offline);
    }
    this.sync();
    this.maybeAutostart();
    this.checkAllGuessed();
  }

  remove(p, how = 'left') {
    if (!this.players.delete(p.id)) return;
    clearTimeout(p.dropTimer);
    for (const o of this.players.values()) o.votes.delete(p.id);
    if (this.players.size === 0) {
      this.stop();
      this.onEmpty(this);
      return;
    }
    this.say('leave', how === 'kicked' ? `${p.name} was removed` : `${p.name} left`);
    if (this.hostId === p.id) {
      this.hostId = (this.online[0] ?? [...this.players.values()][0]).id;
      if (!this.isPublic) this.say('info', `${this.players.get(this.hostId).name} is now the host`);
    }
    const playing = ['choosing', 'drawing', 'reveal'].includes(this.phase);
    if (playing && this.players.size < 2) {
      this.say('info', 'Not enough players to go on');
      this.toLobby();
    } else if (p.id === this.drawerId && this.phase === 'choosing') this.nextTurn();
    else if (p.id === this.drawerId && this.phase === 'drawing') this.endTurn('left');
    else {
      this.sync();
      this.checkAllGuessed();
    }
    this.maybeAutostart();
  }

  // ---------- timers ----------
  setTimer(ms, fn) {
    clearTimeout(this.timer);
    this.total = ms;
    this.endsAt = Date.now() + ms;
    this.timer = setTimeout(() => { this.timer = null; fn(); }, ms);
  }

  stop() {
    clearTimeout(this.timer);
    this.timer = null;
    this.endsAt = 0;
    this.hintTimers.forEach(clearTimeout);
    this.hintTimers = [];
  }

  // ---------- game flow ----------
  maybeAutostart() {
    if (!this.isPublic || this.phase !== 'lobby') return;
    if (this.online.length < 2) {
      if (this.timer) { this.stop(); this.sync(); }
    } else if (!this.timer) {
      this.setTimer(TIMES.autostart, () => this.start());
      this.sync();
    }
  }

  toLobby() {
    this.stop();
    this.phase = 'lobby';
    this.drawerId = this.word = this.reveal = null;
    this.resetCanvas();
    this.sync();
    this.maybeAutostart();
  }

  start() {
    if (this.phase !== 'lobby' || this.online.length < 2) return;
    this.round = 1;
    for (const p of this.players.values()) { p.score = 0; p.drew = false; }
    this.nextTurn();
  }

  nextTurn() {
    this.stop();
    if (this.players.size < 2 || this.online.length === 0) return this.toLobby();
    let next = this.online.find((p) => !p.drew);
    if (!next) {
      if (this.round >= this.settings.rounds) return this.gameOver();
      this.round++;
      for (const p of this.players.values()) p.drew = false;
      next = this.online[0];
    }
    this.turn++;
    this.phase = 'choosing';
    this.drawerId = next.id;
    next.drew = true;
    this.word = null;
    this.reveal = null;
    this.shown.clear();
    this.resetCanvas();
    for (const p of this.players.values()) { p.guessed = false; p.gain = 0; p.reaction = 0; }
    this.choices = this.pickWords(3);
    this.setTimer(TIMES.choose, () => this.choose(randomInt(this.choices.length)));
    this.sync();
  }

  pickWords(n) {
    const { pack, custom, customOnly } = this.settings;
    const all = customOnly && custom.length >= n ? custom : [...new Set([...custom, ...PACKS[pack]])];
    let pool = all.filter((w) => !this.used.has(w));
    if (pool.length < n) { this.used.clear(); pool = [...all]; }
    const out = [];
    while (out.length < n) out.push(pool.splice(randomInt(pool.length), 1)[0]);
    return out;
  }

  choose(i) {
    if (this.phase !== 'choosing' || !this.choices[i]) return;
    this.word = this.choices[i];
    this.used.add(this.word);
    this.choices = [];
    this.phase = 'drawing';
    const ms = this.settings.drawTime * 1000;
    this.setTimer(ms, () => this.endTurn('time'));

    const letters = [...this.word].map((c, k) => (normal(c) ? k : -1)).filter((k) => k >= 0);
    const n = Math.min(this.settings.hints, Math.floor(letters.length / 2));
    for (let k = 1; k <= n; k++) {
      this.hintTimers.push(setTimeout(() => {
        this.shown.add(letters.splice(randomInt(letters.length), 1)[0]);
        this.sync();
      }, ms * (0.25 + (0.6 * k) / n)));
    }
    this.sync();
    this.checkAllGuessed();
  }

  checkAllGuessed() {
    if (this.phase !== 'drawing') return;
    const guessers = this.online.filter((p) => p.id !== this.drawerId);
    if (guessers.length && guessers.every((p) => p.guessed)) this.endTurn('all');
  }

  endTurn(reason) {
    if (this.phase !== 'drawing') return;
    this.stop();
    const drawer = this.players.get(this.drawerId);
    const guessers = [...this.players.values()].filter((p) => p !== drawer);
    if (drawer && guessers.length) {
      drawer.gain = Math.round(guessers.reduce((s, p) => s + p.gain, 0) / guessers.length);
      drawer.score += drawer.gain;
    }
    this.phase = 'reveal';
    this.reveal = { word: this.word, reason };
    this.say('word', `The word was “${this.word}”`);
    this.setTimer(TIMES.reveal, () => this.nextTurn());
    this.sync();
  }

  gameOver() {
    this.phase = 'over';
    this.drawerId = this.word = this.reveal = null;
    this.setTimer(TIMES.over, () => this.toLobby());
    this.sync();
  }

  // ---------- messages from players ----------
  handle(p, m) {
    const isHost = p.id === this.hostId && !this.isPublic;
    switch (m.t) {
      case 'chat': return this.chat(p, m.text);
      case 'draw': return this.draw(p, m.o);
      case 'choose': if (p.id === this.drawerId && Number.isInteger(m.i)) this.choose(m.i); return;
      case 'settings':
        if (!isHost || this.phase !== 'lobby') return;
        this.settings = cleanSettings(m.s, this.settings);
        this.settings.maxPlayers = Math.max(this.settings.maxPlayers, this.players.size);
        return this.sync();
      case 'start': if (isHost) this.start(); return;
      case 'again': if (isHost && this.phase === 'over') this.toLobby(); return;
      case 'react': return this.react(p, m.v);
      case 'kick': return this.kick(p, this.players.get(m.id), isHost);
    }
  }

  react(p, v) {
    if (this.phase !== 'drawing' || p.id === this.drawerId || p.reaction || (v !== 1 && v !== -1)) return;
    p.reaction = v;
    this.say(v === 1 ? 'like' : 'dislike', `${p.name} ${v === 1 ? 'likes' : 'dislikes'} the drawing`);
    this.sync();
  }

  kick(p, target, isHost) {
    if (!target || target === p) return;
    if (!isHost) {
      if (target.id === this.hostId && !this.isPublic) return;
      if (target.votes.has(p.id)) return;
      target.votes.add(p.id);
      const need = Math.max(2, Math.ceil((this.online.length - 1) / 2));
      this.say('info', `${p.name} votes to remove ${target.name} (${target.votes.size}/${need})`);
      if (target.votes.size < need) return;
    }
    const conn = target.conn;
    this.remove(target, 'kicked');
    conn?.close(4002, 'removed');
  }

  chat(p, raw) {
    const text = cleanText(raw, 100);
    if (!text) return;
    const msg = { t: 'msg', kind: 'chat', from: p.id, name: p.name, text };
    if (this.phase !== 'drawing') return this.send(msg);

    // Whoever knows the word talks only to others who know it.
    if (p.guessed || p.id === this.drawerId) {
      return this.send({ ...msg, kind: 'secret' }, (o) => o.guessed || o.id === this.drawerId);
    }
    const guess = normal(text);
    const answer = normal(this.word);
    if (guess === answer) {
      p.guessed = true;
      p.gain = 100 + Math.round(400 * Math.max(0, this.endsAt - Date.now()) / this.total);
      p.score += p.gain;
      this.say('good', `${p.name} guessed the word!`);
      this.sync();
      return this.checkAllGuessed();
    }
    // Near misses would spoil the word for the others, so only the sender sees them.
    if (answer.length > 3 && oneOff(guess, answer)) {
      p.conn?.send(msg);
      return p.conn?.send({ t: 'msg', kind: 'close', text: `“${text}” is very close!` });
    }
    if (` ${words(text)} `.includes(` ${words(this.word)} `)) {
      p.conn?.send(msg);
      return p.conn?.send({ t: 'msg', kind: 'close', text: 'So close! Send just the word.' });
    }
    this.send(msg);
  }

  // ---------- drawing ----------
  resetCanvas() { this.ops = []; this.points = 0; }

  draw(p, ops) {
    if (this.phase !== 'drawing' || p.id !== this.drawerId || !Array.isArray(ops) || ops.length > 50) return;
    const xy = (x, y) => Number.isInteger(x) && Number.isInteger(y) && Math.abs(x) <= 2 * W && Math.abs(y) <= 2 * H;
    const colour = (c) => Number.isInteger(c) && c >= 0 && c < COLOURS;
    const ok = [];
    let refused = false;
    for (const o of ops) {
      if (!Array.isArray(o)) { refused = true; continue; }
      const room = this.points < MAX_POINTS && this.ops.length < MAX_OPS;
      const last = this.ops.at(-1);
      if (o[0] === 's' && o.length === 5 && room && colour(o[1]) && Number.isInteger(o[2]) && o[2] >= 0 && o[2] < SIZES && xy(o[3], o[4])) {
        this.ops.push([...o]);
        this.points++;
      } else if (o[0] === 'p' && room && last?.[0] === 's' && o.length % 2 === 1 && o.length > 1 && o.length < 402
        && o.every((v, i) => i === 0 || (i % 2 === 0 || xy(v, o[i + 1])))) {
        for (let i = 1; i < o.length; i++) last.push(o[i]);
        this.points += (o.length - 1) / 2;
      } else if (o[0] === 'f' && o.length === 4 && room && colour(o[1]) && xy(o[2], o[3])) {
        this.ops.push([...o]);
      } else if (o[0] === 'c' && o.length === 1 && this.ops.length < MAX_OPS + 50) {
        if (last?.[0] !== 'c') this.ops.push(['c']);
      } else if (o[0] === 'u' && o.length === 1) {
        const gone = this.ops.pop();
        if (gone?.[0] === 's') this.points -= (gone.length - 3) / 2;
      } else { refused = true; continue; }
      ok.push(o);
    }
    if (ok.length) this.send({ t: 'draw', o: ok }, (o) => o !== p);
    if (refused) p.conn?.send({ t: 'canvas', ops: this.ops });
  }

  // ---------- output ----------
  send(msg, filter = () => true) {
    for (const p of this.players.values()) if (p.conn && filter(p)) p.conn.send(msg);
  }

  say(kind, text) { this.send({ t: 'msg', kind, text }); }

  hint() {
    if (!this.word) return null;
    return [...this.word].map((c, i) => (!normal(c) || this.shown.has(i) ? c : null));
  }

  sync() {
    const { custom, ...open } = this.settings;
    const base = {
      t: 'state', room: this.id, public: this.isPublic, host: this.hostId, phase: this.phase,
      round: this.round, turn: this.turn, drawer: this.drawerId, total: this.total,
      left: this.timer ? Math.max(0, this.endsAt - Date.now()) : 0,
      hint: this.hint(), reveal: this.reveal,
      players: [...this.players.values()].map((p) => ({
        id: p.id, name: p.name, avatar: p.avatar, score: p.score, gain: p.gain, guessed: p.guessed, online: !!p.conn,
      })),
    };
    for (const p of this.players.values()) {
      if (!p.conn) continue;
      const drawer = p.id === this.drawerId;
      p.conn.send({
        ...base,
        settings: { ...open, customCount: custom.length, ...(p.id === this.hostId ? { custom } : {}) },
        word: drawer || p.guessed ? this.word : null,
        choices: drawer && this.phase === 'choosing' ? this.choices : null,
        reaction: p.reaction,
      });
    }
  }
}
