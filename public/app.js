'use strict';

const COLORS = { 1: '#d81e34', 2: '#1769d8', 3: '#0c8f43', 4: '#8a2bc4', 5: '#f07a00', 6: '#1b1b1f' };
const SPOTS = {
  0: [],
  1: [[50, 50]],
  2: [[26, 26], [74, 74]],
  3: [[25, 25], [50, 50], [75, 75]],
  4: [[27, 27], [73, 27], [27, 73], [73, 73]],
  5: [[26, 26], [74, 26], [50, 50], [26, 74], [74, 74]],
  6: [[27, 22], [27, 50], [27, 78], [73, 22], [73, 50], [73, 78]],
};
const POSITIONS = {
  2: ['bottom', 'top'],
  3: ['bottom', 'left', 'right'],
  4: ['bottom', 'left', 'top', 'right'],
};
const FROM = { bottom: [0, 1], left: [-1, 0], top: [0, -1], right: [1, 0] };
const REDUCED = matchMedia('(prefers-reduced-motion: reduce)').matches;

const $ = (sel) => document.querySelector(sel);
const board = $('#board');
const panel = $('#panel');

let gameId = null;
let state = null;
let selected = null;   // tile awaiting a choice of end
let busy = false;
let timer = null;
let error = '';
let panelHidden = false;
const boardTiles = new Map();

/* ---------- Drawing tiles ---------- */

const pipsSvg = (v) => SPOTS[v].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="11" fill="${COLORS[v]}"/>`).join('');
const BODY = '<rect class="body" x="2" y="2" width="96" height="196" rx="14" fill="var(--tile)" stroke="var(--tile-edge)" stroke-width="3"/>';

// a is the top (or left) half, b the bottom (or right) half.
function tileSvg(a, b, horizontal = false) {
  const inner = a === null ? BODY
    : `${BODY}<path d="M16 100H84" stroke="#a9a69c" stroke-width="3"/><g>${pipsSvg(a)}</g><g transform="translate(0 100)">${pipsSvg(b)}</g>`;
  return horizontal
    ? `<svg viewBox="0 0 200 100" aria-hidden="true"><g transform="translate(0 100) rotate(-90)">${inner}</g></svg>`
    : `<svg viewBox="0 0 100 200" aria-hidden="true">${inner}</svg>`;
}
const tileHtml = (a, b, horizontal) => `<span class="tile">${tileSvg(a, b, horizontal)}</span>`;

const same = (t, u) => !!t && !!u && t[0] === u[0] && t[1] === u[1];
const nameOf = (seat) => (seat === 0 ? 'You' : `Computer ${seat}`);
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

/* ---------- Rendering ---------- */

function noteFor(seat) {
  const { last, turn, phase } = state;
  if (last && last.seat === seat && last.type === 'pass') return 'Passed';
  if (last && last.seat === seat && last.type === 'draw') return 'Drew a tile';
  if (phase === 'playing' && turn === seat) return 'Thinking…';
  return '';
}

function renderSeats() {
  const positions = POSITIONS[state.playerCount];
  for (const el of document.querySelectorAll('.seat:not(.bottom)')) {
    const seat = positions.indexOf(el.dataset.pos);
    if (seat < 0) { el.innerHTML = ''; continue; }
    el.classList.toggle('active', state.phase === 'playing' && state.turn === seat);
    const sideways = el.dataset.pos !== 'top';
    const tiles = state.revealed ? state.revealed[seat] : Array(state.counts[seat]).fill([null, null]);
    el.innerHTML = `
      <div class="label"><span class="name">${nameOf(seat)}</span>
        <span class="score">${plural(state.scores[seat], 'point')}</span>
        <span class="note">${noteFor(seat)}</span></div>
      <div class="backs" role="img" aria-label="${plural(state.counts[seat], 'tile')}">
        ${tiles.map(([a, b]) => `<div class="slot">${tileHtml(a, b, sideways)}</div>`).join('')}</div>`;
  }
}

function statusText() {
  if (error) return error;
  if (state.phase !== 'playing') return 'Round over';
  if (state.turn !== 0) return `${nameOf(state.turn)} is playing`;
  if (state.mustDraw) return 'Nothing fits. Draw from the boneyard.';
  if (state.mustPass) return 'Nothing fits and the boneyard is empty.';
  if (selected) return 'Choose which end to play it on.';
  if (!state.chain.length && state.moves.length === 1) return 'You hold the highest tile. Play it to open.';
  return state.chain.length ? 'Your turn. Play a matching tile.' : 'Your turn. Open with any tile.';
}

function renderHand() {
  const el = $('.seat.bottom');
  const mine = state.phase === 'playing' && state.turn === 0;
  const n = state.hand.length;
  const focused = document.activeElement?.dataset?.tile;
  el.classList.toggle('active', mine);
  el.innerHTML = `
    <div class="me">
      <div class="label"><span class="name">You</span><span class="score">${plural(state.scores[0], 'point')}</span></div>
      <div id="status" role="status">${statusText()}</div>
      ${state.mustPass ? '<button class="primary" id="pass" type="button">Pass</button>' : ''}
      ${state.phase !== 'playing' && panelHidden ? '<button class="primary" id="results" type="button">Show results</button>' : ''}
    </div>
    <div id="hand" class="${n > 16 ? 'huge' : n > 8 ? 'many' : ''} ${mine && state.moves.length ? 'choosing' : ''}">
      ${state.hand.map((t) => {
        const ok = state.moves.some((m) => same(m.tile, t));
        return `<button type="button" class="tile" data-tile="${t.join('-')}" aria-label="${t[0]} and ${t[1]}"
          aria-pressed="${same(t, selected)}" ${ok ? '' : 'disabled'}>${tileSvg(t[0], t[1])}</button>`;
      }).join('')}
    </div>`;
  if (focused) el.querySelector(`[data-tile="${focused}"]`)?.focus();
}

function renderBoneyard() {
  const el = $('#boneyard');
  el.hidden = state.playerCount === 4;
  el.disabled = !state.mustDraw;
  el.classList.toggle('call', state.mustDraw);
  el.innerHTML = `${tileHtml(null, null)}<span>Boneyard<small>${state.mustDraw ? 'Draw a tile' : `${state.boneyard} left`}</small></span>`;
}

function renderBoard(animate = true) {
  const items = state.chain.map(([l, r], i) => ({ l, r, i }));
  let origin = state.origin;
  if (selected && state.chain.length) {
    const [L, R] = state.ends;
    const other = (end) => (selected[0] === end ? selected[1] : selected[0]);
    items.unshift({ l: other(L), r: L, ghost: 'left' });
    items.push({ l: R, r: other(R), ghost: 'right' });
    origin++;
  }
  const W = board.clientWidth;
  const H = board.clientHeight;
  const limit = Math.max(4, Math.min(11, Math.round(7 * Math.sqrt(W / Math.max(H, 1)))));
  const placed = layoutChain(items, origin, limit);

  const box = { x0: 0, x1: 0, y0: 0, y1: 0 };
  for (const p of placed) {
    const [hw, hh] = p.horizontal ? [1, 0.5] : [0.5, 1];
    box.x0 = Math.min(box.x0, p.x - hw); box.x1 = Math.max(box.x1, p.x + hw);
    box.y0 = Math.min(box.y0, p.y - hh); box.y1 = Math.max(box.y1, p.y + hh);
  }
  const unit = Math.min(46, W / (box.x1 - box.x0 + 0.5), H / (box.y1 - box.y0 + 0.5));
  const ox = W / 2 - unit * (box.x0 + box.x1) / 2;
  const oy = H / 2 - unit * (box.y0 + box.y1) / 2;

  board.querySelectorAll('.ghost').forEach((g) => g.remove());
  const seen = new Set();
  for (const p of placed) {
    const w = unit * (p.horizontal ? 2 : 1) - 2;
    const h = unit * (p.horizontal ? 1 : 2) - 2;
    const rect = { left: `${ox + p.x * unit - w / 2}px`, top: `${oy + p.y * unit - h / 2}px`, width: `${w}px`, height: `${h}px` };
    if (p.ghost) {
      const g = document.createElement('button');
      g.type = 'button';
      g.className = 'ghost';
      g.dataset.side = p.ghost;
      g.setAttribute('aria-label', `Play on the ${p.ghost === 'left' ? 'first' : 'second'} end, next to ${state.ends[p.ghost === 'left' ? 0 : 1]}`);
      Object.assign(g.style, rect);
      board.append(g);
      continue;
    }
    const key = [...state.chain[p.i]].sort().join('-');
    seen.add(key);
    let el = boardTiles.get(key);
    const fresh = !el;
    if (fresh) {
      el = document.createElement('div');
      el.setAttribute('role', 'img');
      boardTiles.set(key, el);
      board.append(el);
    }
    const face = `${p.a}${p.b}${p.horizontal}`;
    if (el.dataset.face !== face) {
      el.dataset.face = face;
      el.innerHTML = tileSvg(p.a, p.b, p.horizontal);
      el.setAttribute('aria-label', `${p.a} and ${p.b}`);
    }
    const isLast = state.last?.type === 'play' && [...state.last.tile].sort().join('-') === key;
    el.className = `tile${isLast ? ' last' : ''}`;
    Object.assign(el.style, rect);
    if (fresh && isLast && animate && !REDUCED) {
      const [dx, dy] = FROM[POSITIONS[state.playerCount][state.last.seat]];
      el.animate([
        { transform: `translate(${dx * W / 2}px, ${dy * H / 2}px) scale(.8)`, opacity: 0.3 },
        { transform: 'none', opacity: 1 },
      ], { duration: 380, easing: 'cubic-bezier(.2,.8,.3,1)' });
    }
  }
  for (const [key, el] of boardTiles) if (!seen.has(key)) { el.remove(); boardTiles.delete(key); }
}

function startPanel() {
  panel.innerHTML = `
    <div class="sample">${[[1, 2], [3, 4], [5, 6]].map(([a, b]) => tileHtml(a, b)).join('')}</div>
    <h1 id="panelTitle">Lalao Dômy</h1>
    <p>How many players, counting you?<br>First to 100 points wins.</p>
    <div class="row">${[2, 3, 4].map((n) => `
      <button class="choice" type="button" data-players="${n}"><b>${n}</b>${plural(n - 1, 'computer')}</button>`).join('')}</div>
    ${state ? '<p class="row" style="margin:16px 0 0"><button class="choice" style="flex:none" type="button" data-close>Keep playing</button></p>' : ''}
    ${error ? `<p class="error" role="alert">${error}</p>` : ''}`;
  panel.hidden = false;
}

function resultPanel() {
  const { winner, reason, points, totals, matchWinner } = state.result;
  const match = matchWinner !== null;
  const has = winner === 0 ? 'You win' : `${nameOf(winner)} wins`;
  const title = winner === null ? 'Round tied' : `${has} the ${match ? 'match' : 'round'}`;
  const why = winner === null ? 'No one could move and the lowest hands were equal, so no points are scored.'
    : reason === 'blocked' ? `No one could move. The lowest hand scores ${plural(points, 'point')}.`
      : `${winner === 0 ? 'You' : nameOf(winner)} played every tile and scored ${plural(points, 'point')}.`;
  panel.innerHTML = `
    <h2 id="panelTitle">${title}</h2><p>${why}</p>
    <table><thead><tr><th>Player</th><th>Pips left</th><th>This round</th><th>Total score</th></tr></thead><tbody>
      ${state.scores.map((s, i) => `<tr class="${i === winner ? 'won' : ''}"><td>${nameOf(i)}</td><td>${totals[i]}</td><td>${i === winner ? `+${points}` : 0}</td><td class="total">${s}</td></tr>`).join('')}
    </tbody></table>
    <div class="row"><button class="primary" type="button" ${match ? 'data-new' : 'data-next'}>${match ? 'New game' : 'Next round'}</button>
      <button class="choice" style="flex:none;padding:8px 16px" type="button" data-close>See the table</button></div>`;
  panel.hidden = false;
}

function renderMute() {
  const on = !Sound.isMuted();
  $('#mute').setAttribute('aria-pressed', on);
  $('#mute').title = on ? 'Turn sound off' : 'Turn sound on';
}

function render(animate) {
  renderSeats();
  renderHand();
  renderBoneyard();
  renderBoard(animate);
}

/* ---------- Talking to the server ---------- */

async function request(url, body) {
  const res = await fetch(url, body === undefined ? {} : { method: 'POST', body: JSON.stringify(body) });
  const data = await res.json();
  if (!res.ok) throw Object.assign(new Error(data.error), { status: res.status });
  return data;
}

function adopt(next) {
  state = next;
  selected = null;
  error = '';
  render();
  clearTimeout(timer);
  if (state.phase !== 'playing') {
    timer = setTimeout(() => { panelHidden = false; resultPanel(); }, 1100);
  } else if (state.turn !== 0) {
    timer = setTimeout(() => act('step'), state.last?.type === 'draw' ? 550 : 1000);
  }
}

async function act(action, body = {}) {
  if (busy) return;
  busy = true;
  clearTimeout(timer);
  const id = gameId;
  try {
    const data = await request(`/api/games/${id}/${action}`, body);
    busy = false;
    if (id !== gameId) return;
    adopt(data.state);
    Sound.forState(state);
  } catch (err) {
    busy = false;
    if (id !== gameId) return;
    if (err.status === 404) return forget('The server no longer has this game. Start a new one.');
    error = err.status ? err.message : 'Cannot reach the server. Retrying…';
    render(false);
    timer = setTimeout(resync, 2000);
  }
}

async function resync() {
  try {
    adopt((await request(`/api/games/${gameId}`)).state);
  } catch (err) {
    if (err.status === 404) forget('The server no longer has this game. Start a new one.');
    else timer = setTimeout(resync, 2000);
  }
}

function forget(message) {
  sessionStorage.removeItem('lalao-domy');
  gameId = state = null;
  error = message;
  startPanel();
}

async function newGame(players) {
  if (busy) return;
  busy = true;
  clearTimeout(timer);
  try {
    const data = await request('/api/games', { players });
    gameId = data.id;
    Sound.stop();
    sessionStorage.setItem('lalao-domy', gameId);
    panel.hidden = true;
    panelHidden = false;
    adopt(data.state);
  } catch {
    error = 'Cannot reach the server. Check that it is running and try again.';
    startPanel();
  } finally {
    busy = false;
  }
}

/* ---------- Input ---------- */

function pick(tile) {
  const moves = state.moves.filter((m) => same(m.tile, tile));
  if (!moves.length || busy) return;
  if (moves.length === 1) return act('play', moves[0]);
  selected = same(tile, selected) ? null : tile;
  renderHand();
  renderBoard(false);
}

document.addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  if (b.dataset.tile) pick(b.dataset.tile.split('-').map(Number));
  else if (b.dataset.side) act('play', { tile: selected, side: b.dataset.side });
  else if (b.id === 'boneyard') act('draw');
  else if (b.id === 'pass') act('pass');
  else if (b.id === 'mute') { Sound.toggleMute(); renderMute(); }
  else if (b.id === 'newGame') { error = ''; startPanel(); }
  else if (b.id === 'results') { panelHidden = false; resultPanel(); renderHand(); }
  else if (b.dataset.players) newGame(Number(b.dataset.players));
  else if ('next' in b.dataset) { panel.hidden = true; Sound.stop(); act('next'); }
  else if ('new' in b.dataset) { error = ''; startPanel(); }
  else if ('close' in b.dataset) { panel.hidden = true; panelHidden = true; renderHand(); }
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && selected) { selected = null; renderHand(); renderBoard(false); }
});

new ResizeObserver(() => { if (state) renderBoard(false); }).observe(board);

renderMute();
gameId = sessionStorage.getItem('lalao-domy');
if (gameId) resync();
else startPanel();
