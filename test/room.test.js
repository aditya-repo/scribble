import test from 'node:test';
import assert from 'node:assert/strict';
import { Room, TIMES, oneOff, cleanSettings } from '../server/room.js';

/** A room with n pretend players on a pretend clock. */
function setup(t, n, { isPublic = false, settings = {} } = {}) {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  let emptied = false;
  const room = new Room('TESTS', { isPublic, onEmpty: () => { emptied = true; } });
  room.settings = cleanSettings({ rounds: 1, hints: 0, ...settings });
  const add = (name) => {
    const conn = { got: [], closed: null, send(m) { this.got.push(structuredClone(m)); }, close(c) { this.closed = c; } };
    const p = room.join(conn, name, [0, 0, 0, 0]);
    p.link = conn;
    return p;
  };
  const players = Array.from({ length: n }, (_, i) => add(`P${i}`));
  return {
    room, players, add,
    pass: (ms) => t.mock.timers.tick(ms),
    state: (p) => p.link.got.findLast((m) => m.t === 'state'),
    texts: (p) => p.link.got.filter((m) => m.t === 'msg').map((m) => m.text),
    begin() { room.handle(players[0], { t: 'start' }); room.handle(players[0], { t: 'choose', i: 0 }); },
    get emptied() { return emptied; },
  };
}

test('only the host starts, and only with two players', (t) => {
  const g = setup(t, 1);
  g.room.handle(g.players[0], { t: 'start' });
  assert.equal(g.room.phase, 'lobby');
  const b = g.add('B');
  g.room.handle(b, { t: 'start' });
  assert.equal(g.room.phase, 'lobby');
  g.room.handle(g.players[0], { t: 'start' });
  assert.equal(g.room.phase, 'choosing');
});

test('the word reaches only the drawer until someone earns it', (t) => {
  const g = setup(t, 3);
  g.begin();
  const [a, b, c] = g.players;
  const { word } = g.room;
  assert.equal(g.state(a).word, word);
  for (const p of [b, c]) assert.ok(!JSON.stringify(p.link.got).includes(word), 'word leaked');
  assert.ok(g.state(b).hint.every((ch) => ch === null || !/[a-z]/i.test(ch)));

  g.room.handle(b, { t: 'chat', text: `  ${word.toUpperCase()} ` });
  assert.equal(b.score, 500);
  assert.equal(g.state(b).word, word);
  g.room.handle(b, { t: 'chat', text: `haha ${word}` });
  g.room.handle(a, { t: 'chat', text: word });
  assert.ok(!JSON.stringify(c.link.got).includes(word), 'word leaked through chat');
});

test('near misses and sentences holding the word stay private', (t) => {
  const g = setup(t, 3, { settings: { custom: ['tiger', 'horse', 'zebra'], customOnly: true } });
  g.begin();
  const [, b, c] = g.players;
  const { word } = g.room;
  g.room.handle(b, { t: 'chat', text: word.slice(1) });
  g.room.handle(b, { t: 'chat', text: `is it a ${word}?` });
  assert.equal(b.guessed, false);
  assert.ok(g.texts(b).some((x) => x.includes('very close')));
  assert.ok(!g.texts(c).some((x) => x.includes(word.slice(1))));
});

test('faster guesses score more and the drawer earns the average', (t) => {
  const g = setup(t, 3, { settings: { drawTime: 80 } });
  g.begin();
  const [a, b, c] = g.players;
  const { word } = g.room;
  g.room.handle(b, { t: 'chat', text: word });
  g.pass(40_000);
  g.room.handle(c, { t: 'chat', text: word });
  assert.equal(b.score, 500);
  assert.equal(c.score, 300);
  assert.equal(a.score, 400);
  assert.equal(g.room.phase, 'reveal');
  assert.equal(g.state(c).reveal.word, word);
});

test('a full game gives everyone a turn each round, then a podium, then the lobby', (t) => {
  const g = setup(t, 3, { settings: { rounds: 2, drawTime: 30 } });
  g.room.handle(g.players[0], { t: 'start' });
  const drawers = [];
  while (g.room.phase !== 'over') {
    drawers.push(g.room.drawerId);
    g.pass(TIMES.choose);
    assert.equal(g.room.phase, 'drawing', 'a word is picked for a slow drawer');
    g.pass(30_000);
    assert.equal(g.room.phase, 'reveal');
    g.pass(TIMES.reveal);
  }
  const ids = g.players.map((p) => p.id);
  assert.deepEqual(drawers, [...ids, ...ids]);
  g.pass(TIMES.over);
  assert.equal(g.room.phase, 'lobby');
});

test('hints appear over time and never give away more than half', (t) => {
  const g = setup(t, 2, { settings: { hints: 5, drawTime: 60, custom: ['abcd', 'efgh', 'ijkl'], customOnly: true } });
  g.begin();
  const shown = () => g.state(g.players[1]).hint.filter(Boolean).length;
  assert.equal(shown(), 0);
  g.pass(59_000);
  assert.equal(shown(), 2);
});

test('a dropped player can come back with their score, others are removed', (t) => {
  const g = setup(t, 3);
  g.begin();
  const [, b, c] = g.players;
  g.room.handle(b, { t: 'chat', text: g.room.word });
  g.room.drop(b, b.link);
  g.pass(10_000);
  const conn = { got: [], send(m) { this.got.push(m); }, close() {} };
  assert.equal(g.room.resume(conn, b.token), b);
  assert.equal(conn.got.findLast((m) => m.t === 'state').players.find((p) => p.id === b.id).score, 500);
  assert.equal(g.room.resume(conn, 'wrong'), null);
  g.room.drop(c, c.link);
  g.pass(TIMES.offline);
  assert.ok(!g.room.players.has(c.id));
  assert.ok(g.room.players.has(b.id));
});

test('the turn ends when the drawer leaves, and the host role moves on', (t) => {
  const g = setup(t, 3);
  g.begin();
  g.room.remove(g.players[0]);
  assert.equal(g.room.phase, 'reveal');
  assert.equal(g.room.hostId, g.players[1].id);
  g.room.remove(g.players[1]);
  assert.equal(g.room.phase, 'lobby');
  g.room.remove(g.players[2]);
  assert.ok(g.emptied);
});

test('a drawer who drops does not hold up the game', (t) => {
  const g = setup(t, 3);
  g.begin();
  g.room.drop(g.players[0], g.players[0].link);
  g.pass(TIMES.drawerOffline);
  assert.equal(g.room.phase, 'reveal');
  g.pass(TIMES.offline);
  assert.equal(g.room.players.size, 2);
});

test('public rooms start by themselves', (t) => {
  const g = setup(t, 1, { isPublic: true });
  g.pass(60_000);
  assert.equal(g.room.phase, 'lobby');
  g.add('B');
  g.pass(TIMES.autostart);
  assert.equal(g.room.phase, 'choosing');
});

test('only the drawer draws, bad strokes are refused, undo and late joiners work', (t) => {
  const g = setup(t, 3);
  g.begin();
  const [a, b] = g.players;
  g.room.handle(b, { t: 'draw', o: [['s', 1, 1, 5, 5]] });
  assert.equal(g.room.ops.length, 0);
  g.room.handle(a, { t: 'draw', o: [['s', 1, 1, 5, 5], ['p', 9, 9, 20, 20], ['f', 2, 100, 100]] });
  assert.deepEqual(g.room.ops, [['s', 1, 1, 5, 5, 9, 9, 20, 20], ['f', 2, 100, 100]]);
  for (const bad of [['s', 99, 1, 5, 5], ['s', 1, 1, 'x', 5], ['p', 1], ['p', 1, null], ['f', 1, 1e9, 2], ['zz'], null, 7]) {
    g.room.handle(a, { t: 'draw', o: [bad] });
  }
  assert.equal(g.room.ops.length, 2);
  g.room.handle(a, { t: 'draw', o: [['u']] });
  assert.equal(g.room.ops.length, 1);
  assert.equal(g.room.points, 3);
  const late = g.add('Late');
  assert.deepEqual(late.link.got.find((m) => m.t === 'canvas').ops, g.room.ops);
});

test('players vote to remove, the host removes at once', (t) => {
  const g = setup(t, 4);
  const [a, b, c, d] = g.players;
  g.room.handle(b, { t: 'kick', id: d.id });
  g.room.handle(b, { t: 'kick', id: d.id });
  assert.ok(g.room.players.has(d.id));
  g.room.handle(c, { t: 'kick', id: d.id });
  assert.ok(!g.room.players.has(d.id));
  assert.equal(d.link.closed, 4002);
  g.room.handle(a, { t: 'kick', id: c.id });
  assert.ok(!g.room.players.has(c.id));
});

test('settings are limited and custom words are shown only to the host', (t) => {
  const g = setup(t, 2);
  const [a, b] = g.players;
  g.room.handle(b, { t: 'settings', s: { rounds: 9 } });
  assert.equal(g.room.settings.rounds, 1);
  g.room.handle(a, { t: 'settings', s: { rounds: 999, drawTime: -5, pack: '__proto__', custom: ['our secret', 'x', 5] } });
  assert.equal(g.room.settings.rounds, 10);
  assert.equal(g.room.settings.drawTime, 30);
  assert.equal(g.room.settings.pack, 'mix');
  assert.deepEqual(g.state(a).settings.custom, ['our secret']);
  assert.ok(!JSON.stringify(b.link.got).includes('our secret'));
});

test('oneOff spots single typos', () => {
  for (const [a, b] of [['tigr', 'tiger'], ['tigger', 'tiger'], ['tiget', 'tiger'], ['tigre', 'tiger']]) assert.ok(oneOff(a, b), a);
  for (const [a, b] of [['tiger', 'tiger'], ['lion', 'tiger'], ['tg', 'tiger']]) assert.ok(!oneOff(a, b), a);
});
