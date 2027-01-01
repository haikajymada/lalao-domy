'use strict';

// Draw dominoes with a double-six set. Seat 0 is the human; seats run clockwise.
const HAND_SIZE = 7;
const TARGET = 100;

const pips = (t) => t[0] + t[1];
const handPips = (hand) => hand.reduce((sum, t) => sum + pips(t), 0);
const sameTile = (a, b) => (a[0] === b[0] && a[1] === b[1]) || (a[0] === b[1] && a[1] === b[0]);

function fullSet() {
  const set = [];
  for (let a = 0; a <= 6; a++) for (let b = a; b <= 6; b++) set.push([a, b]);
  return set;
}

function shuffle(list, rng) {
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
}

class RuleError extends Error {}

class Game {
  constructor(playerCount, rng = Math.random) {
    if (![2, 3, 4].includes(playerCount)) throw new RuleError('Choose 2, 3 or 4 players.');
    this.playerCount = playerCount;
    this.rng = rng;
    this.scores = Array(playerCount).fill(0);
    this.round = 0;
    this.starter = null; // null: whoever holds the highest double opens
    this.phase = 'roundOver';
    this.startRound();
  }

  startRound() {
    if (this.phase !== 'roundOver') throw new RuleError('The round is still being played.');
    const deck = shuffle(fullSet(), this.rng);
    this.hands = Array.from({ length: this.playerCount }, () => deck.splice(0, HAND_SIZE));
    this.boneyard = deck;
    this.chain = []; // tiles oriented [left, right]
    this.origin = 0; // index in chain of the opening tile
    this.voids = Array.from({ length: this.playerCount }, () => new Set());
    this.result = null;
    this.last = null;
    this.seq = 0;
    this.round++;
    this.phase = 'playing';
    this.opening = null; // tile the opener is obliged to play
    if (this.starter === null) {
      const rank = (t) => (t[0] === t[1] ? 100 : 0) + pips(t) + Math.max(...t) / 10;
      let best = null;
      this.hands.forEach((hand, seat) => hand.forEach((tile) => {
        if (!best || rank(tile) > rank(best.tile)) best = { seat, tile };
      }));
      this.turn = best.seat;
      this.opening = best.tile;
    } else {
      this.turn = this.starter;
    }
  }

  get ends() {
    return this.chain.length ? [this.chain[0][0], this.chain[this.chain.length - 1][1]] : null;
  }

  // Each move: { tile, side }, side being 'left' or 'right'.
  legalMoves(seat = this.turn) {
    if (this.phase !== 'playing') return [];
    const hand = this.hands[seat];
    if (!this.chain.length) {
      return (this.opening ? [this.opening] : hand).map((tile) => ({ tile, side: 'right' }));
    }
    const [l, r] = this.ends;
    const moves = [];
    for (const tile of hand) {
      if (tile.includes(l)) moves.push({ tile, side: 'left' });
      if (tile.includes(r)) moves.push({ tile, side: 'right' });
    }
    return moves;
  }

  play(seat, tile, side) {
    this.#assertTurn(seat);
    const move = this.legalMoves(seat).find((m) => m.side === side && sameTile(m.tile, tile));
    if (!move) throw new RuleError('That tile cannot be played there.');
    const hand = this.hands[seat];
    const [a, b] = hand.splice(hand.indexOf(move.tile), 1)[0];
    if (!this.chain.length) {
      this.chain.push([a, b]);
      this.opening = null;
    } else if (side === 'left') {
      const end = this.ends[0];
      this.chain.unshift(b === end ? [a, b] : [b, a]);
      this.origin++;
    } else {
      const end = this.ends[1];
      this.chain.push(a === end ? [a, b] : [b, a]);
    }
    this.#record({ type: 'play', seat, tile: [a, b], side });
    if (!hand.length) return this.#finish(seat, 'domino');
    this.#advance();
  }

  draw(seat) {
    this.#assertTurn(seat);
    if (this.legalMoves(seat).length) throw new RuleError('You have a tile you can play.');
    if (!this.boneyard.length) throw new RuleError('The boneyard is empty.');
    this.ends.forEach((v) => this.voids[seat].add(v));
    const tile = this.boneyard.pop();
    this.hands[seat].push(tile);
    this.#record({ type: 'draw', seat });
    this.#checkBlocked();
  }

  pass(seat) {
    this.#assertTurn(seat);
    if (this.legalMoves(seat).length) throw new RuleError('You have a tile you can play.');
    if (this.boneyard.length) throw new RuleError('Draw from the boneyard first.');
    this.ends.forEach((v) => this.voids[seat].add(v));
    this.#record({ type: 'pass', seat });
    this.#advance();
  }

  #assertTurn(seat) {
    if (this.phase !== 'playing') throw new RuleError('The round is over.');
    if (seat !== this.turn) throw new RuleError('It is not your turn.');
  }

  #record(event) {
    this.last = { ...event, seq: ++this.seq };
  }

  #advance() {
    this.turn = (this.turn + 1) % this.playerCount;
    this.#checkBlocked();
  }

  #checkBlocked() {
    if (this.boneyard.length) return;
    if (this.hands.some((_, seat) => this.legalMoves(seat).length)) return;
    const totals = this.hands.map(handPips);
    const low = Math.min(...totals);
    const winners = totals.flatMap((t, seat) => (t === low ? [seat] : []));
    this.#finish(winners.length === 1 ? winners[0] : null, 'blocked');
  }

  #finish(winner, reason) {
    const totals = this.hands.map(handPips);
    const points = winner === null ? 0 : totals.reduce((s, t, seat) => s + (seat === winner ? 0 : t), 0);
    if (winner !== null) {
      this.scores[winner] += points;
      this.starter = winner;
    }
    const matchWinner = winner !== null && this.scores[winner] >= TARGET ? winner : null;
    this.result = { winner, reason, points, totals, matchWinner };
    this.phase = matchWinner === null ? 'roundOver' : 'matchOver';
  }

  // What the human may see: opponents' tiles stay hidden until the round ends.
  view() {
    const over = this.phase !== 'playing';
    const mine = !over && this.turn === 0;
    const moves = mine ? this.legalMoves(0) : [];
    return {
      playerCount: this.playerCount,
      round: this.round,
      target: TARGET,
      phase: this.phase,
      turn: this.turn,
      scores: this.scores,
      hand: this.hands[0],
      counts: this.hands.map((h) => h.length),
      revealed: over ? this.hands : null,
      boneyard: this.boneyard.length,
      chain: this.chain,
      origin: this.origin,
      ends: this.ends,
      moves,
      mustDraw: mine && !moves.length && this.boneyard.length > 0,
      mustPass: mine && !moves.length && !this.boneyard.length,
      last: this.last,
      result: this.result,
    };
  }
}

module.exports = { Game, RuleError, fullSet, sameTile, pips, handPips, TARGET };
