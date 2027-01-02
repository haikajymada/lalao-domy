'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { Game, RuleError, fullSet, handPips } = require('../lib/engine');
const ai = require('../lib/ai');
const { layoutChain } = require('../public/layout');
const server = require('../server');

function seeded(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const key = (t) => [...t].sort().join('-');

function assertNoOverlap(game, limit) {
  const placed = layoutChain(game.chain.map(([l, r]) => ({ l, r })), game.origin, limit);
  assert.equal(placed.length, game.chain.length);
  const box = (p) => (p.horizontal ? [p.x - 1, p.y - 0.5, p.x + 1, p.y + 0.5] : [p.x - 0.5, p.y - 1, p.x + 0.5, p.y + 1]);
  const boxes = placed.map(box);
  for (let i = 0; i < boxes.length; i++) for (let j = 0; j < i; j++) {
    const [a, b] = [boxes[i], boxes[j]];
    const w = Math.min(a[2], b[2]) - Math.max(a[0], b[0]);
    const h = Math.min(a[3], b[3]) - Math.max(a[1], b[1]);
    assert.ok(!(w > 0.01 && h > 0.01), `tiles ${i} and ${j} overlap (limit ${limit})`);
  }
}

test('the set has 28 distinct tiles', () => {
  const set = fullSet();
  assert.equal(new Set(set.map(key)).size, 28);
  assert.equal(handPips(set), 168);
});

test('full matches keep every rule, for 2 to 4 players', () => {
  const reasons = new Set();
  for (let seed = 0; seed < 300; seed++) {
    const game = new Game(2 + (seed % 3), seeded(seed));
    while (game.phase !== 'matchOver') {
      const before = [...game.scores];
      let steps = 0;
      while (game.phase === 'playing') {
        ai.step(game);
        assert.ok(++steps < 200, 'round must terminate');
        const all = [...game.hands.flat(), ...game.boneyard, ...game.chain];
        assert.equal(new Set(all.map(key)).size, 28);
        assert.equal(all.length, 28);
        for (let i = 1; i < game.chain.length; i++) assert.equal(game.chain[i - 1][1], game.chain[i][0]);
      }
      const { winner, points, totals, reason } = game.result;
      reasons.add(reason);
      if (winner !== null) {
        assert.equal(points, totals.reduce((a, b) => a + b, 0) - totals[winner]);
        assert.equal(game.scores[winner], before[winner] + points);
        if (reason === 'domino') assert.equal(game.hands[winner].length, 0);
      }
      for (const limit of [4, 5, 7, 9, 11]) assertNoOverlap(game, limit);
      if (game.phase === 'roundOver') game.startRound();
    }
    assert.ok(Math.max(...game.scores) >= 100);
  }
  assert.deepEqual([...reasons].sort(), ['blocked', 'domino']);
});

test('illegal actions are rejected', () => {
  assert.throws(() => new Game(5), RuleError);
  const game = new Game(4, seeded(1));
  const seat = game.turn;
  assert.throws(() => game.play((seat + 1) % 4, game.hands[0][0], 'right'), RuleError);
  const other = game.hands[seat].find((t) => t !== game.opening);
  assert.throws(() => game.play(seat, other, 'right'), RuleError, 'opener must play the highest double');
  assert.throws(() => game.draw(seat), RuleError);
  assert.throws(() => game.pass(seat), RuleError);
  assert.throws(() => game.startRound(), RuleError);
});

test('the HTTP API plays a round without leaking hidden tiles', async (t) => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => { server.close(); server.closeAllConnections(); });
  const base = `http://127.0.0.1:${server.address().port}`;
  const post = async (url, body = {}) => {
    const res = await fetch(base + url, { method: 'POST', body: JSON.stringify(body) });
    return { status: res.status, ...(await res.json()) };
  };
  assert.equal((await fetch(`${base}/`)).status, 200);
  assert.equal((await fetch(`${base}/../server.js`)).status, 404);
  for (const clip of ['tie', 'round-0', 'round-3', 'match-0', 'match-3']) {
    assert.equal((await fetch(`${base}/voice/${clip}.wav`)).headers.get('content-type'), 'audio/wav');
  }
  assert.equal((await post('/api/games', { players: 9 })).status, 400);
  assert.equal((await post('/api/games/nope/step')).status, 404);
  for (const players of [2, 3, 4]) {
    let { id, state, status } = await post('/api/games', { players });
    assert.equal(status, 201);
    while (state.phase === 'playing') {
      assert.equal(state.revealed, null);
      const url = `/api/games/${id}/`;
      let r;
      if (state.turn !== 0) r = await post(`${url}step`);
      else if (state.moves.length) {
        assert.equal((await post(`${url}step`)).status, 400);
        r = await post(`${url}play`, state.moves[0]);
      } else r = await post(url + (state.mustDraw ? 'draw' : 'pass'));
      assert.equal(r.status, 200, r.error);
      state = r.state;
    }
    assert.equal(state.revealed.length, players);
  }
});
