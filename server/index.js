// HTTP server for the page, and the WebSocket the game runs on.
import http from 'node:http';
import { readdirSync, readFileSync } from 'node:fs';
import { randomInt, createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { WebSocketServer } from 'ws';
import { Room, cleanText } from './room.js';

const PORT = Number(process.env.PORT ?? 3000);
const HOST = process.env.HOST ?? '0.0.0.0';
const MAX_ROOMS = Number(process.env.MAX_ROOMS ?? 500);
const MAX_CLIENTS = Number(process.env.MAX_CLIENTS ?? 3000);

// ---------- static files, read once at start ----------
const root = fileURLToPath(new URL('../public/', import.meta.url));
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8',
};
const files = new Map();
for (const e of readdirSync(root, { recursive: true, withFileTypes: true })) {
  if (!e.isFile()) continue;
  const full = path.join(e.parentPath, e.name);
  const body = readFileSync(full);
  files.set('/' + path.relative(root, full).split(path.sep).join('/'), {
    body,
    type: TYPES[path.extname(e.name)] ?? 'application/octet-stream',
    etag: `"${createHash('sha1').update(body).digest('hex').slice(0, 16)}"`,
  });
}
files.set('/', files.get('/index.html'));

const server = http.createServer((req, res) => {
  const url = req.url.split('?')[0];
  if (url === '/healthz') {
    res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
    return res.end(JSON.stringify({ ok: true, rooms: rooms.size, players: wss.clients.size }));
  }
  const f = files.get(url);
  if (!f || (req.method !== 'GET' && req.method !== 'HEAD')) {
    res.writeHead(f ? 405 : 404, { 'content-type': 'text/plain' });
    return res.end(f ? 'Method not allowed' : 'Not found');
  }
  const headers = {
    'content-type': f.type,
    etag: f.etag,
    'cache-control': url.startsWith('/fonts/') ? 'public, max-age=2592000' : 'no-cache',
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'same-origin',
    'content-security-policy': "default-src 'self'; connect-src 'self' ws: wss:; img-src 'self' data:; frame-ancestors 'self'",
  };
  if (req.headers['if-none-match'] === f.etag) { res.writeHead(304, headers); return res.end(); }
  res.writeHead(200, { ...headers, 'content-length': f.body.length });
  res.end(req.method === 'HEAD' ? undefined : f.body);
});

// ---------- rooms ----------
const rooms = new Map();
const LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ';

function createRoom(isPublic) {
  let id;
  do id = Array.from({ length: 5 }, () => LETTERS[randomInt(LETTERS.length)]).join(''); while (rooms.has(id));
  const room = new Room(id, { isPublic, onEmpty: (r) => rooms.delete(r.id) });
  rooms.set(id, room);
  return room;
}

function findPublic() {
  return [...rooms.values()].filter((r) => r.isPublic && !r.full).sort((a, b) => b.players.size - a.players.size)[0];
}

const cleanAvatar = (a) =>
  Array.from({ length: 4 }, (_, i) => (Array.isArray(a) && Number.isInteger(a[i]) && a[i] >= 0 && a[i] < 20 ? a[i] : 0));

// ---------- sockets ----------
const wss = new WebSocketServer({ server, maxPayload: 64 * 1024 });

/** Token bucket: allow `burst` at once, refilled at `rate` per second. */
function bucket(rate, burst) {
  let n = burst;
  let at = Date.now();
  return () => {
    const now = Date.now();
    n = Math.min(burst, n + ((now - at) / 1000) * rate);
    at = now;
    return n >= 1 && (n--, true);
  };
}

wss.on('connection', (ws) => {
  if (wss.clients.size > MAX_CLIENTS) return ws.close(1013, 'server full');
  const conn = {
    send: (m) => { if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(m)); },
    close: (code, why) => ws.close(code, why),
  };
  const allowMsg = bucket(60, 200);
  const allowChat = bucket(1.5, 5);
  let room = null;
  let player = null;
  ws.alive = true;
  ws.on('pong', () => { ws.alive = true; });
  ws.on('error', () => {});
  ws.on('close', () => { if (player) room.drop(player, conn); });

  const fail = (code, text) => conn.send({ t: 'fail', code, text });

  function enter(m) {
    if (m.resume) {
      const r = rooms.get(String(m.room));
      const p = r?.resume(conn, m.resume);
      if (!p) return fail('gone', 'That game has ended.');
      room = r;
      player = p;
      return;
    }
    const name = cleanText(m.name, 16) || 'Player';
    let r;
    if (m.t === 'join') {
      r = rooms.get(String(m.room).toUpperCase());
      if (!r) return fail('missing', 'No room has that code. Check it and try again.');
      if (r.full) return fail('full', 'That room is full.');
    } else {
      r = m.t === 'play' ? findPublic() : null;
      if (!r && rooms.size >= MAX_ROOMS) return fail('busy', 'The server is full right now. Try again soon.');
      r ??= createRoom(m.t === 'play');
    }
    room = r;
    player = r.join(conn, name, cleanAvatar(m.avatar));
  }

  ws.on('message', (data) => {
    if (!allowMsg()) return ws.close(1008, 'too many messages');
    let m;
    try { m = JSON.parse(data); } catch { return; }
    if (!m || typeof m !== 'object') return;
    if (!player) {
      if (['play', 'create', 'join'].includes(m.t)) enter(m);
      return;
    }
    if (!room.players.has(player.id)) return;
    if (m.t === 'leave') { room.remove(player); return ws.close(1000); }
    if (m.t === 'chat' && !allowChat()) {
      return conn.send({ t: 'msg', kind: 'info', text: 'Slow down a little.' });
    }
    room.handle(player, m);
  });
});

// Drop connections that died without saying so.
const beat = setInterval(() => {
  for (const ws of wss.clients) {
    if (!ws.alive) { ws.terminate(); continue; }
    ws.alive = false;
    ws.ping();
  }
}, 20_000);

server.listen(PORT, HOST, () => console.log(`Squiggle Party is on http://localhost:${server.address().port}`));

for (const sig of ['SIGTERM', 'SIGINT']) {
  process.on(sig, () => {
    clearInterval(beat);
    for (const ws of wss.clients) ws.close(1012, 'restarting');
    server.close();
    setTimeout(() => process.exit(0), 500);
  });
}
