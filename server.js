'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { Game, RuleError } = require('./lib/engine');
const ai = require('./lib/ai');

const PORT = Number(process.env.PORT) || 3230;
const HOST = process.env.HOST || '127.0.0.1';
const MAX_GAMES = 500;

const FILES = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/style.css': ['style.css', 'text/css; charset=utf-8'],
  '/layout.js': ['layout.js', 'text/javascript; charset=utf-8'],
  '/sound.js': ['sound.js', 'text/javascript; charset=utf-8'],
  '/app.js': ['app.js', 'text/javascript; charset=utf-8'],
};
for (const clip of ['tie', ...[0, 1, 2, 3].flatMap((seat) => [`round-${seat}`, `match-${seat}`])]) {
  FILES[`/voice/${clip}.wav`] = [`voice/${clip}.wav`, 'audio/wav'];
}

const games = new Map(); // id -> Game, least recently used first

function send(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
}

async function readJson(req) {
  let text = '';
  for await (const chunk of req) {
    text += chunk;
    if (text.length > 4096) throw new RuleError('Request too large.');
  }
  try {
    const body = JSON.parse(text || '{}');
    if (body && typeof body === 'object') return body;
  } catch { /* fall through */ }
  throw new RuleError('Invalid JSON.');
}

const actions = {
  play(game, { tile, side }) {
    if (!Array.isArray(tile) || tile.length !== 2) throw new RuleError('Invalid tile.');
    game.play(0, tile, side);
  },
  draw: (game) => game.draw(0),
  pass: (game) => game.pass(0),
  next: (game) => game.startRound(),
  step(game) {
    if (game.phase !== 'playing' || game.turn === 0) throw new RuleError('No computer player to move.');
    ai.step(game);
  },
};

async function api(req, res, parts) {
  const [id, action] = parts;
  if (!id) {
    if (req.method !== 'POST') return send(res, 405, { error: 'Use POST.' });
    const game = new Game((await readJson(req)).players);
    const newId = randomUUID();
    games.set(newId, game);
    if (games.size > MAX_GAMES) games.delete(games.keys().next().value);
    return send(res, 201, { id: newId, state: game.view() });
  }
  const game = games.get(id);
  if (!game) return send(res, 404, { error: 'Game not found.' });
  games.delete(id);
  games.set(id, game);
  if (!action && req.method === 'GET') return send(res, 200, { state: game.view() });
  if (req.method !== 'POST' || !Object.hasOwn(actions, action)) return send(res, 404, { error: 'Unknown action.' });
  actions[action](game, await readJson(req));
  return send(res, 200, { state: game.view() });
}

const server = http.createServer(async (req, res) => {
  try {
    const { pathname } = new URL(req.url, 'http://localhost');
    if (pathname === '/api/games' || pathname.startsWith('/api/games/')) {
      return await api(req, res, pathname.split('/').slice(3));
    }
    const file = Object.hasOwn(FILES, pathname) && FILES[pathname];
    if (!file) return send(res, 404, { error: 'Not found.' });
    const data = await fs.promises.readFile(path.join(__dirname, 'public', file[0]));
    res.writeHead(200, { 'Content-Type': file[1], 'Cache-Control': 'no-cache' });
    res.end(data);
  } catch (err) {
    if (err instanceof RuleError) return send(res, 400, { error: err.message });
    console.error(err);
    if (!res.headersSent) send(res, 500, { error: 'Server error.' });
    else res.end();
  }
});

if (require.main === module) {
  server.listen(PORT, HOST, () => console.log(`Lalao Dômy running at http://localhost:${PORT}`));
}

module.exports = server;
