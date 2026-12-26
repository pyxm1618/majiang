import { counts } from './rules.mjs';
import { room, start, act, rollDice } from './engine.mjs';
import { OPENING_CHIPS } from './ledger.mjs';

// This is a separate table from its first deal. No vacant or disconnected seat
// in a friends room can enter this path, and seat zero never receives a move.
export function createPractice(code, name, now) {
  const r = room(code, name, {}, now);
  r.practice = true;
  r.seats[0].ready = true;
  for (const [i, opponent] of ['云舟', '映月', '松风'].entries()) {
    r.seats[i + 1] = { name: opponent, token: null, bot: true, score: OPENING_CHIPS, ready: true };
  }
  start(r, now);
  return r;
}
export function advancePractice(r, now) {
  if (!r.practice) return false;
  if (r.phase === 'roll') {
    const { turn, rollReadyAt } = r.game;
    if (turn === 0 || !r.seats[turn].bot || now < rollReadyAt + 1200) return false;
    rollDice(r, turn, r.turnSeq, now);
    return true;
  }
  if (r.phase !== 'play') return false;
  const g = r.game,
    q = g.claims;
  if (!q) {
    if (!g.turn || !r.seats[g.turn].bot || now < (g.botMoveAt ?? g.due ?? g.playAt)) return false;
    act(r, g.turn, chooseMove(r, g.turn), now);
    return true;
  }
  if (now < q.since + 735) return false;
  let changed = false;
  for (const seat of [1, 2, 3]) {
    if (!q.opts[seat] || q.replies[seat] || !r.seats[seat].bot) continue;
    act(r, seat, chooseMove(r, seat), now);
    changed = true;
    if (g.claims !== q) break;
  }
  return changed;
}
// Only use the seat's own cards and open melds. Do not lock a third suit
// into the exposed sets: doing so would make a legal win impossible.
function suitToDrop(hand, meld) {
  const exposed = new Set(meld.filter((m) => m.t < 27).map((m) => Math.floor(m.t / 9)));
  const sizes = [0, 0, 0];
  for (const tile of hand) if (tile < 27) sizes[Math.floor(tile / 9)]++;
  const suits = [0, 1, 2];
  if (suits.some((suit) => !exposed.has(suit) && sizes[suit] === 0)) return -1;
  return suits.filter((suit) => !exposed.has(suit)).sort((a, b) => sizes[a] - sizes[b])[0] ?? -1;
}

export function chooseMove(r, i) {
  const g = r.game,
    q = g.claims,
    p = g.players[i],
    turn = r.turnSeq;
  const drop = suitToDrop(p.hand, p.meld);
  if (q) {
    const options = q.opts[i];
    if (!options || q.replies[i]) return null;
    if (options.includes('hu')) return { turn, type: 'hu' };
    if (Math.floor(q.t / 9) === drop) return { turn, type: 'pass' };
    if (options.includes('gang')) return { turn, type: 'gang' };
    return { turn, type: options.includes('peng') ? 'peng' : 'pass' };
  }
  if (g.turn !== i) return null;
  const a = g.turnActions;
  if (a.hu) return { turn, type: 'hu' };
  for (const type of ['an', 'bu']) {
    const tile = a[type].find((t) => Math.floor(t / 9) !== drop);
    if (tile !== undefined) return { turn, type, tile };
  }
  const listening = Object.keys(a.ting);
  if (listening.length) {
    const tile = Number(listening.sort((x, y) => a.ting[y].length - a.ting[x].length)[0]);
    return { turn, type: 'ting', tile };
  }
  const c = counts(p.hand);
  function keepValue(tile) {
    let value = c[tile] * 3 + (c[tile] >= 3 ? 3 : 0);
    if (tile >= 27) return value - 1;
    const rank = tile % 9;
    if (rank > 0 && c[tile - 1]) value += 1.55;
    if (rank < 8 && c[tile + 1]) value += 1.55;
    if (rank > 1 && c[tile - 2]) value += 0.8;
    if (rank < 7 && c[tile + 2]) value += 0.8;
    return value - (Math.floor(tile / 9) === drop ? 16 : 0);
  }
  const tile = [...a.discards].sort((x, y) => keepValue(x) - keepValue(y))[0];
  return { turn, type: 'discard', tile };
}
