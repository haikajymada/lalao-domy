'use strict';

const { pips } = require('./engine');

// Chooses a move using only what a real player at that seat would know:
// its own hand, the table, hand sizes, and which numbers others failed to follow.
function chooseMove(game, seat) {
  const moves = game.legalMoves(seat);
  if (!moves.length) return null;
  const hand = game.hands[seat];
  const next = (seat + 1) % game.playerCount;

  let best = null;
  for (const move of moves) {
    const [a, b] = move.tile;
    const rest = hand.filter((t) => t !== move.tile);
    let ends;
    if (!game.chain.length) ends = [a, b];
    else {
      const [l, r] = game.ends;
      const joined = move.side === 'left' ? l : r;
      const open = a === joined ? b : a;
      ends = move.side === 'left' ? [open, r] : [l, open];
    }

    let score = pips(move.tile);             // shed heavy tiles
    if (a === b) score += 4;                 // doubles are hard to place later
    for (const end of new Set(ends)) {
      score += 2 * rest.filter((t) => t.includes(end)).length; // keep follow-ups
    }
    if (rest.length && !rest.some((t) => t.includes(ends[0]) || t.includes(ends[1]))) score -= 6;
    for (let other = 0; other < game.playerCount; other++) {
      if (other === seat) continue;
      const stuck = ends.filter((e) => game.voids[other].has(e)).length;
      const threat = game.hands[other].length <= 2 ? 2 : 1;
      score += stuck * threat * (other === next ? 3 : 1);      // block opponents
    }
    score += game.rng() * 0.5;
    if (!best || score > best.score) best = { ...move, score };
  }
  return best;
}

// Performs one visible action (play, draw one tile, or pass) for a computer seat.
function step(game) {
  const seat = game.turn;
  const move = chooseMove(game, seat);
  if (move) game.play(seat, move.tile, move.side);
  else if (game.boneyard.length) game.draw(seat);
  else game.pass(seat);
}

module.exports = { chooseMove, step };
