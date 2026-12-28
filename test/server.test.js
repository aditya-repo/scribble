// Starts the real server and plays through real sockets.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';

const PORT = 38_417;
const base = `http://127.0.0.1:${PORT}`;

function client(hello) {
  const ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws`);
  const got = [];
  const waiting = [];
  const check = () => waiting.forEach((w, i) => { const m = got.find(w.want); if (m) { waiting.splice(i, 1); w.done(m); } });
  ws.on('message', (d) => { got.push(JSON.parse(d)); check(); });
  ws.on('open', () => ws.send(JSON.stringify(hello)));
  return {
    ws, got,
    send: (m) => ws.send(JSON.stringify(m)),
    until: (want) => new Promise((done, no) => {
      waiting.push({ want, done });
      check();
      setTimeout(() => no(new Error(`timed out waiting for ${want}`)), 4000).unref();
    }),
  };
}

test('page, rooms, drawing, guessing and reconnecting over the network', async (t) => {
  const server = spawn(process.execPath, [fileURLToPath(new URL('../server/index.js', import.meta.url))], {
    env: { ...process.env, PORT, HOST: '127.0.0.1' },
  });
  t.after(() => server.kill());
  await new Promise((ok) => server.stdout.once('data', ok));

  const page = await fetch(base);
  assert.equal(page.status, 200);
  assert.match(await page.text(), /Squiggle Party/);
  assert.equal((await fetch(`${base}/..%2fpackage.json`)).status, 404);
  assert.equal((await fetch(`${base}/server/room.js`)).status, 404);

  const a = client({ t: 'create', name: 'Asha', avatar: [1, 2, 3, 4] });
  const { room } = await a.until((m) => m.t === 'welcome');
  const b = client({ t: 'join', room: room.toLowerCase(), name: '<b>Ravi</b>', avatar: 'junk' });
  const hi = await b.until((m) => m.t === 'welcome');
  assert.equal((await client({ t: 'join', room: 'ZZZZZ', name: 'x' }).until((m) => m.t === 'fail')).code, 'missing');

  await a.until((m) => m.t === 'state' && m.players.length === 2);
  a.ws.send('not json');
  a.send({ t: 'start' });
  const { choices } = await a.until((m) => m.choices);
  a.send({ t: 'choose', i: 1 });
  await b.until((m) => m.phase === 'drawing');
  a.send({ t: 'draw', o: [['s', 2, 1, 100, 100], ['p', 200, 200]] });
  assert.deepEqual((await b.until((m) => m.t === 'draw')).o[1], ['p', 200, 200]);

  b.ws.terminate();
  await a.until((m) => m.t === 'state' && m.players.some((p) => !p.online));
  const b2 = client({ t: 'join', room, resume: hi.token });
  assert.equal((await b2.until((m) => m.t === 'canvas')).ops.length, 1);
  b2.send({ t: 'chat', text: choices[1] });
  const end = await a.until((m) => m.phase === 'reveal');
  assert.equal(end.reveal.word, choices[1]);
  assert.ok(end.players.every((p) => p.score > 400));
  a.ws.close();
  b2.ws.close();
});
