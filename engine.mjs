import {
  STACK_MS,
  ROLL_MS,
  secondRoller,
  OPENING_MS,
  DRAW_MS,
  openingPlan,
  dealSteps,
  replacementSlot,
  wrapSlot,
} from './public/wall.js';
import { OPENING_CHIPS, settleLedger } from './ledger.mjs';

import { NAMES, randomBelow, tileWall, counts, win, winningGroups, tingOptions, settle, reserve } from './rules.mjs';
export const WIND = ['东', '南', '西', '北'];
export const stamp = () => Date.now();
export const ticket = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(20)), (x) => x.toString(16).padStart(2, '0')).join('');
export const nameOf = (n) =>
  [
    ...String(n || '牌友')
      .normalize()
      .replace(/[\u0000-\u001f\u007f<>]/g, '')
      .trim(),
  ]
    .slice(0, 12)
    .join('') || '牌友';
const remove = (a, t, k = 1) => {
  for (let i = 0; i < k; i++) {
    const j = a.indexOf(t);
    if (j < 0) throw Error('手中没有这张牌');
    a.splice(j, 1);
  }
};
export const fail = (s) => {
  throw Error(s);
};
function member(name) {
  return { name: nameOf(name), token: ticket(), ready: false, score: OPENING_CHIPS };
}
export function room(code, name, cfg = {}, now = stamp()) {
  return {
    code,
    host: 0,
    seq: 1,
    turnSeq: 0,
    created: now,
    updated: now,
    matchId: 1,
    openingChips: OPENING_CHIPS,
    manualPlayVersion: 1,
    round: 0,
    phase: 'lobby',
    seats: [member(name), null, null, null],
    cfg: { preset: 'classic' },
    log: [],
    game: null,
  };
}
export function log(r, text) {
  r.log.push(text);
  if (r.log.length > 20) r.log.shift();
}
export function join(r, name) {
  if (r.practice) fail('单人试打不开放入座');
  if (r.phase !== 'lobby') fail('这桌已经开局');
  const p = r.seats.indexOf(null);
  if (p < 0) fail('这桌已经坐满');
  r.seats[p] = member(name);
  log(r, r.seats[p].name + '入座');
  return p;
}
const blank = () => ({
  hand: [],
  meld: [],
  river: [],
  ting: false,
  dead: false,
  dragonOnly: false,
  missPeng: [],
  ws: [],
});
const windIndex = (seat, dealer) => (seat - dealer + 4) % 4;
// Seats advance counterclockwise, regardless of which client is viewing the table.
function followingDealer(g, winner) {
  const stays = winner === g.dealer || (winner === null && g.kongs === 0);
  return stays ? g.dealer : (g.dealer + 1) % 4;
}
function st(r) {
  r.turnSeq++;
}
function beforeWin(p, t, selfDraw) {
  const hand = p.hand.slice();
  if (selfDraw) remove(hand, t);
  return hand;
}

function eligibleWin(p, t, selfDraw = false) {
  if (!p.ting || p.dead || !p.ws.includes(t)) return null;
  const value = win(beforeWin(p, t, selfDraw), t, p.meld);
  return p.dragonOnly && !value?.dragon ? null : value;
}

// Only an existing dragon wait survives declining a non-dragon win.
// Re-evaluate the whole hand for scoring so a restricted wait cannot
// turn an originally two-sided hand into a paid single wait.
function dragonWaitsAfterPass(p, tile, selfDraw) {
  const hand = beforeWin(p, tile, selfDraw);
  if (p.dragonOnly || win(hand, tile, p.meld)?.dragon) return [];
  return p.ws.filter((t) => win(hand, t, p.meld)?.dragon);
}

function passWin(p, tile, selfDraw) {
  const dragons = dragonWaitsAfterPass(p, tile, selfDraw);
  p.dead = dragons.length === 0;
  p.dragonOnly = !p.dead;
  if (!p.dead) p.ws = dragons;
}

function legal(r) {
  let g = r.game,
    p = g.players[g.turn],
    hand = p.hand,
    m = p.meld,
    c = counts(hand),
    last = g.drawn;
  const active = last !== null;
  g.turnActions = {
    discards: p.ting ? (active ? [last] : []) : [...new Set(hand)],
    ting: p.ting ? {} : tingOptions(hand, m),
    hu: false,
    an: [],
    bu: [],
  };
  const a = g.turnActions;
  a.hu = active && !!eligibleWin(p, last, true);
  if (p.ting || !active || g.wall.length <= reserve(g.kongs + 1)) return;
  for (let t = 0; t < 34; t++) {
    if (c[t] === 4) a.an.push(t);
    if (c[t] && m.some((x) => x.t === t && x.kind === 'peng')) a.bu.push(t);
  }
}
function schedulePracticeMove(r, now, animation = 0) {
  if (r.practice) r.game.botMoveAt = r.seats[r.game.turn].bot ? now + animation + 760 : null;
}
function circleForNextHand(r, dealer) {
  const last = r.game;
  // In an older save only the very first hand establishes a known starting
  // dealer. For later saves there is no history of repeats to count.
  const first = r.round === 1 && last?.result?.before;
  const circle = last?.circle ?? (first && { number: 1, position: 1, firstRound: 1, before: first });
  if (circle && !last.circleEnd) {
    return { ...circle, position: circle.position + Number(last.dealer !== dealer) };
  }
  return {
    number: (last?.circle?.number || 0) + 1,
    position: 1,
    firstRound: r.round + 1,
    before: r.seats.map((p) => p.score),
  };
}

// Keep a single public receipt to consult after the brief in-table reveal.
// No concealed hands, deck, seat credentials, or preceding receipts.
function previousHand(r) {
  const g = r.game;
  if (!g?.result) return null;
  return {
    round: r.round, dealer: g.dealer, kongs: g.kongs,
    result: g.result, ruling: roundRuling(g),
    players: g.players.map((p) => ({ ting: p.ting })),
  };
}

export function start(r, now = stamp(), rand = randomBelow) {
  if (r.endVote) fail('请先处理结算申请');
  if (r.phase !== 'lobby' && r.phase !== 'result') fail('牌桌状态已变化');
  const continuing = r.phase === 'result' && r.game.continueAt != null && now >= r.game.continueAt;
  if (r.seats.length !== 4 || r.seats.some((x) => !x || (!continuing && !x.ready))) fail('四位牌友都准备后才能开局');
  if (r.practice) {
    if (!r.seats[0].token || r.seats[0].bot || r.seats.slice(1).some((s) => !s.bot || s.token)) fail('试打座位异常');
  } else if (r.seats.some((x) => x.bot || !x.token) || new Set(r.seats.map((s) => s.token)).size !== 4)
    fail('四位牌友都准备后才能开局');
  if (r.game?.matchFinal) fail('本场已清算');
  const dealer = r.game ? r.game.nextDealer : r.openingDealer ?? null;
  const circle = circleForNextHand(r, dealer);
  const previous = previousHand(r);
  r.round++;
  r.phase = 'roll';
  r.game = {
    players: Array.from({ length: 4 }, blank),
    circle,
    previous,
    dealer,
    dealerRolls: dealer === null ? [] : null,
    wall: tileWall(rand),
    opening: null,
    openedAt: now,
    rollReadyAt: now + STACK_MS,
    drawEvent: null,
    turn: dealer ?? r.host,
    drawn: null,
    kongs: 0,
    claims: null,
    last: null,
    result: null,
    turnActions: null,
    nextDealer: dealer,
  };
  r.log = [];
  log(r, dealer === null ? '新场 · 掷骰定庄' : '开局 · ' + r.seats[dealer].name + '坐庄');
  st(r);
}

// Only the acting seat may trigger a roll. Values come from the server,
// never the request. Until the second throw the complete deck stays in the wall.
export function rollDice(r, i, turn, now = stamp(), rand = randomBelow) {
  if (r.endVote) fail('请先处理结算申请');
  if (r.phase !== 'roll' || turn !== r.turnSeq) fail('骰子已交给下一位');
  const g = r.game;
  if (i !== g.turn) fail('还没轮到你掷骰子');
  if (now < g.rollReadyAt) fail('请等骰子落稳');
  const pair = [rand(6) + 1, rand(6) + 1];
  g.openedAt = now;
  st(r);
  log(r, r.seats[i].name + ' 掷出 ' + pair.join('、'));
  if (g.dealer === null) {
    const total = pair[0] + pair[1];
    g.dealerRolls.push({ seat: i, pair, total });
    g.rollReadyAt = now + ROLL_MS;
    if (total < 12 && g.dealerRolls.length < 4) {
      g.turn = (i + 1) % 4;
    } else {
      const best = g.dealerRolls.reduce((a, b) => b.total > a.total ? b : a);
      g.dealer = g.nextDealer = g.turn = best.seat;
      r.openingDealer = best.seat;
      log(r, r.seats[best.seat].name + '以' + best.total + '点坐庄');
    }
    return;
  }
  if (!g.opening) {
    const roller = secondRoller(g.dealer, pair);
    g.opening = { first: pair, roller };
    g.turn = roller;
    g.rollReadyAt = now + ROLL_MS;
    return;
  }
  const plan = openingPlan(g.dealer, g.opening.first, pair);
  const ordered = g.wall.slice(plan.cut).concat(g.wall.slice(0, plan.cut));
  for (const { seat, offsets } of dealSteps(g.dealer)) {
    for (const offset of offsets) g.players[seat].hand.push(ordered[offset]);
  }
  g.wall = ordered.slice(53);
  g.opening = plan;
  g.rollReadyAt = null;
  g.playAt = now + OPENING_MS;
  g.turn = g.dealer;
  g.drawn = ordered[52];
  r.phase = 'play';
  legal(r);
  schedulePracticeMove(r, now, OPENING_MS);
}
function end(r, info, now) {
  const g = r.game;
  if (r.phase !== 'play' || g.result) fail('本盘已结算');
  const ledger = settleLedger(
    r.seats.map((s) => s.score),
    info.delta,
    info.winner,
    r.openingChips,
  );
  r.phase = 'result';
  g.result = { ...info, ...ledger, players: r.seats.map((s) => s.name), avatars: r.seats.map((s, i) => s.avatar ?? i) };
  g.matchFinal = ledger.zeroSeats.length > 0;
  if (g.matchFinal) {
    r.history ??= [];
    r.history.push(matchRow(r, ledger.after));
  }
  g.claims = null;
  g.turnActions = null;
  g.nextDealer = followingDealer(g, info.winner);
  g.circleEnd = g.circle?.position === 4 && g.nextDealer !== g.dealer;
  g.continueAt = g.matchFinal || g.circleEnd ? null : now + 6000;
  for (let i = 0; i < 4; i++) {
    r.seats[i].score = ledger.after[i];
    r.seats[i].ready = !!r.seats[i].bot;
  }
  st(r);
  log(r, info.title);
}
function draw(r, who, tail, now) {
  const g = r.game;
  if (g.wall.length <= reserve(g.kongs)) {
    end(r, {
      title: '荒庄',
      winner: null,
      source: null,
      tile: null,
      delta: [0, 0, 0, 0],
      items: [],
      note: '牌墙留墩，本局不计分',
    }, now);
    return;
  }
  const cut = g.opening?.cut ?? 0;
  const slot = tail ? replacementSlot(cut, g.kongs - 1) : wrapSlot(cut + 136 - g.wall.length - g.kongs);
  g.drawEvent = { slot, tail, who, at: now, turn: r.turnSeq + 1 };
  const t = tail ? g.wall.splice(g.wall.length - (g.kongs % 2 ? 2 : 1), 1)[0] : g.wall.shift(),
    p = g.players[who];
  p.hand.push(t);
  p.missPeng = [];
  g.turn = who;
  g.drawn = t;
  g.claims = null;
  st(r);
  legal(r);
  schedulePracticeMove(r, now, DRAW_MS);
}
function finishWin(r, who, from, t, rob, now) {
  const g = r.game,
    p = g.players[who],
    v = eligibleWin(p, t, from === null);
  if (!v) fail('和牌条件不满足');
  const v2 = settle({
    value: v,
    winner: who,
    dealer: g.dealer,
    from,
    fromTing: from !== null && g.players[from].ting,
    rob,
  });
  if (rob) {
    // A robbed fourth tile occupies the winning slot. It never joins the
    // existing pung, enters the discard river, or triggers a replacement.
    remove(g.players[from].hand, t);
    g.drawn = null;
    g.last = { seat: from, t, rob: true };
  }
  end(r, {
    title: r.seats[who].name + ' · ' + (rob ? '抢杠胡' : from === null ? '自摸' : '点和'),
    winner: who,
    source: from,
    tile: t,
    rob,
    ...v2,
    note: v2.pack ? '未分摊：一人包三家' : '其余三家各付一份',
  }, now);
}
function ask(r, from, t, rob, now) {
  const g = r.game,
    wins = [],
    melds = [];
  for (let k = 1; k <= 3; k++) {
    let i = (from + k) % 4,
      p = g.players[i],
      c = p.hand.filter((x) => x === t).length,
      actions = [];
    if (eligibleWin(p, t)) wins.push([i, ['hu']]);
    if (!rob && !p.ting) {
      if (c === 3 && g.wall.length > reserve(g.kongs + 1)) actions.push('gang');
      if (c >= 2 && !p.missPeng.includes(t)) actions.push('peng');
    }
    if (actions.length) melds.push([i, actions]);
  }
  offerClaim(r, from, t, rob, [...wins, ...melds], now);
}

// Each prompt is actionable. Never ask a later seat to claim a tile that
// a preceding winner can still take. A pass opens a fresh, versioned turn.
function offerClaim(r, from, t, rob, pending, now) {
  const g = r.game;
  if (!pending.length) {
    if (rob) finishBu(r, from, t, now);
    else draw(r, (from + 1) % 4, false, now);
    return;
  }
  const [[seat, actions], ...rest] = pending;
  g.claims = { from, t, rob, opts: { [seat]: actions }, pending: rest, replies: {}, id: r.turnSeq + 1, since: now };
  g.turnActions = null;
  if (r.practice) g.botMoveAt = null;
  st(r);
}
function finishBu(r, who, t, now) {
  const g = r.game,
    p = g.players[who];
  remove(p.hand, t);
  const meld = p.meld.find((z) => z.kind === 'peng' && z.t === t);
  meld.kind = 'bu';
  meld.buTurn = r.turnSeq;
  g.kongs++;
  log(r, r.seats[who].name + ' 补杠');
  draw(r, who, true, now);
}
function resolve(r, now) {
  const g = r.game,
    q = g.claims;
  // Already saved simultaneous windows retain their submitted decisions.
  const ready = Object.keys(q.opts).every((i) => q.replies[i]);
  if (!ready) return;
  for (const pr of ['hu', 'gang', 'peng'])
    for (let k = 1; k < 4; k++) {
      const i = (q.from + k) % 4;
      if (q.replies[i] !== pr) continue;
      if (pr === 'hu') {
        finishWin(r, i, q.from, q.t, q.rob, now);
        return;
      }
      const p = g.players[i],
        kng = pr === 'gang';
      remove(p.hand, q.t, kng ? 3 : 2);
      p.meld.push({ kind: kng ? 'ming' : 'peng', t: q.t, from: q.from, turn: r.turnSeq });
      g.players[q.from].river.at(-1).taken = true;
      log(r, r.seats[i].name + ' ' + (kng ? '明杠' : '碰') + NAMES[q.t]);
      g.claims = null;
      if (kng) {
        g.kongs++;
        draw(r, i, true, now);
      } else {
        g.turn = i;
        g.drawn = null;
        st(r);
        legal(r);
        schedulePracticeMove(r, now);
      }
      return;
    }
  offerClaim(r, q.from, q.t, q.rob, q.pending || [], now);
}
export function act(r, i, b, now = stamp()) {
  if (r.endVote) fail('请先处理结算申请');
  if (!r.seats[i]?.token && !(r.practice && i > 0 && r.seats[i]?.bot)) fail('未入座');
  if (r.phase !== 'play') fail('对局尚未开始');
  const g = r.game,
    q = g.claims,
    p = g.players[i],
    k = b.type,
    t = b.tile;
  if (b.turn !== r.turnSeq) fail('牌局已更新，旧操作未执行');
  if (p.ting && k !== 'hu' && k !== 'pass' && !(k === 'discard' && t === g.drawn))
    fail('上架后只能胡牌或摸打，不能换牌碰杠');
  if (q) {
    if (!q.opts[i] || q.replies[i] || (!q.opts[i].includes(k) && k !== 'pass')) fail('当前不能这样应牌');
    if (k !== 'hu' && q.opts[i].includes('hu')) passWin(p, q.t, false);
    if (k === 'pass' && q.opts[i].includes('peng')) p.missPeng.push(q.t);
    q.replies[i] = k;
    resolve(r, now);
    return;
  }
  if (g.turn !== i) fail('还没轮到你');
  const a = g.turnActions;
  if (k === 'hu' && a.hu) {
    finishWin(r, i, null, g.drawn, false, now);
    return;
  }
  if (k === 'an' && a.an.includes(t)) {
    remove(p.hand, t, 4);
    p.meld.push({ kind: 'an', t, turn: r.turnSeq });
    g.kongs++;
    log(r, r.seats[i].name + ' 暗杠');
    draw(r, i, true, now);
    return;
  }
  if (k === 'bu' && a.bu.includes(t)) {
    ask(r, i, t, true, now);
    return;
  }
  if (k !== 'discard' && k !== 'ting') fail('不可用动作');
  if (!a.discards.includes(t) || (k === 'ting' && !Object.hasOwn(a.ting, t))) fail('这张牌不能这样打');
  if (a.hu) passWin(p, t, true);
  remove(p.hand, t);
  const hidden = k === 'ting';
  if (hidden) {
    p.ting = true;
    p.ws = a.ting[t];
    log(r, r.seats[i].name + ' 上架报听');
  } else log(r, r.seats[i].name + ' 打出' + NAMES[t]);
  // A client can receive a discard and the responding meld in one poll.
  p.river.push({ t, hidden, taken: false, turn: r.turnSeq });
  g.last = { seat: i, t: hidden ? -1 : t };
  g.drawn = null;
  if (hidden) draw(r, (i + 1) % 4, false, now);
  else ask(r, i, t, false, now);
}
// Seat indices change between matches. All score columns stay in original player order.
function inPlayerOrder(r, values) {
  return r.order ? [0, 1, 2, 3].map(id => values[r.order.indexOf(id)]) : [...values];
}

function matchRow(r, scores) {
  return { matchId: r.matchId, base: r.openingChips, scores: inPlayerOrder(r, scores) };
}

// Keep the receipt intact. Each match has its own opening balance, including old 100-point rooms.
function matchChanges({ matchId, scores, base }) {
  return { matchId, changes: scores.map(score => score - base) };
}

function scoreboard(r, i) {
  const g = r.game;
  const receipt = g.agreement ?? g.result;
  const names = receipt?.players ?? r.seats.map(s => s.name);
  const avatars = receipt?.avatars ?? r.seats.map((s, seat) => s?.avatar ?? seat);
  const current = matchRow(r, receipt?.after ?? r.seats.map(s => s.score));
  const rows = (r.history ?? []).map(matchChanges);
  // Pre-scoreboard saves can have a final receipt but no archived entry.
  if (g.matchFinal && rows.at(-1)?.matchId !== r.matchId) rows.push(matchChanges(current));
  const totals = [0, 0, 0, 0];
  for (const { changes } of rows) changes.forEach((n, k) => totals[k] += n);
  return {
    names: inPlayerOrder(r, names), avatars: inPlayerOrder(r, avatars), me: r.order?.[i] ?? i,
    live: g.matchFinal ? null : matchChanges(current),
    rows, totals,
  };
}

// New wind -> previous hand's wind. These are all permutations in which
// everyone changes wind AND opposite player. Keep seat 0 as the practice human.
function shuffleSeats(r) {
  const choices = [[1, 3, 0, 2], [2, 0, 3, 1], [2, 3, 1, 0], [3, 2, 0, 1]];
  const previous = r.game.dealer ?? r.host;
  const eligible = choices.filter(winds => (previous + winds[0]) % 4 !== r.openingDealer);
  const winds = eligible[randomBelow(eligible.length)];
  const byWind = winds.map(wind => (previous + wind) % 4);
  const zero = byWind.indexOf(0);
  const swap = byWind.slice(zero).concat(byWind.slice(0, zero));
  const order = r.order ?? [0, 1, 2, 3];
  r.seats.forEach((p, i) => { p.avatar ??= i; });
  r.order = swap.map(i => order[i]);
  r.seats = swap.map(i => r.seats[i]);
  r.host = swap.indexOf(r.host);
  r.openingDealer = swap.indexOf(byWind[0]);
}

function restartMatch(r, now) {
  r.history ??= [];
  if (r.history.at(-1)?.matchId !== r.matchId)
    r.history.push(matchRow(r, r.game.result.after));
  shuffleSeats(r);
  r.matchId++;
  r.openingChips = OPENING_CHIPS;
  r.round = 0;
  r.game = null;
  r.phase = 'lobby';
  r.seats.forEach((p) => {
    p.score = OPENING_CHIPS;
    p.ready = true;
  });
  start(r, now);
}

// Apply this in the same versioned write as the final ready vote. The
// initial lobby still needs the host to start the first hand explicitly.
export function advanceIfReady(r, now) {
  if (r.endVote || r.phase !== 'result' || r.game.continueAt != null || !r.seats.every((p) => p?.ready)) return;
  if (r.game.matchFinal) restartMatch(r, now);
  else start(r, now);
}

// Keep the hand intact while deciding. Only the authenticated seat can vote.
// Stop the current match without settling a second hand or revealing its tiles.
function decideEnd(r, i, b) {
  const g = r.game;
  if (!g || r.practice || g.matchFinal || !r.seats.every(Boolean)) fail('本桌不能申请结算');
  if (b.turn !== r.turnSeq) fail('申请已更新，请重试');
  const vote = r.endVote;
  if (b.type === 'requestEnd') {
    if (vote) fail('已有结算申请');
    r.endVote = { by: i, yes: [i] };
    st(r);
    return;
  }
  if (!vote || typeof b.on !== 'boolean') fail('结算表决无效');
  if (!b.on) {
    r.endVote = null;
    st(r);
    return;
  }
  if (vote.yes.includes(i)) fail('你已经同意');
  vote.yes.push(i);
  if (vote.yes.length < 4) return;
  r.endVote = null;
  g.agreement = {
    players: r.seats.map(s => s.name),
    avatars: r.seats.map((s, seat) => s.avatar ?? seat),
    after: r.seats.map(s => s.score),
    hands: r.round - (g.result ? 0 : 1),
  };
  g.matchFinal = true;
  g.continueAt = null;
  r.phase = 'result';
  r.history ??= [];
  r.history.push(matchRow(r, g.agreement.after));
  for (const p of r.seats) p.ready = false;
  st(r);
}

export function updateRoom(r, i, b, now = stamp()) {
  const s = r.seats[i];
  if (!s || s.bot) fail('身份无效');
  const scoped = ['start', 'ready', 'rematch', 'restart', 'leave', 'requestEnd', 'voteEnd'];
  if (scoped.includes(b.type) && (b.matchId !== r.matchId || b.round !== r.round)) fail('房间已更新，请刷新后重试');
  if (b.type === 'requestEnd' || b.type === 'voteEnd') return decideEnd(r, i, b);
  if (r.endVote) fail('请先处理结算申请');
  if (['ready', 'rematch'].includes(b.type) && b.on !== undefined && typeof b.on !== 'boolean') fail('准备状态无效');
  switch (b.type) {
    case 'avatar':
      if (!Number.isInteger(b.avatar) || b.avatar < 0 || b.avatar > 3) fail('人物不存在');
      s.avatar = b.avatar;
      break;
    case 'roll':
      rollDice(r, i, b.turn, now);
      break;
    case 'trust':
      fail('请由本人手动出牌');
    case 'ready':
      if ((r.phase !== 'lobby' && r.phase !== 'result') || r.game?.matchFinal) fail('不能准备');
      if (r.phase === 'result' && !r.seats.every(Boolean)) fail('已有牌友离席，原桌不能续局');
      s.ready = b.on !== false;
      break;
    case 'bots':
      fail('仅支持四位真人入座');
    case 'start':
      if (i !== r.host) fail('仅房主可开局');
      start(r, now);
      break;
    case 'rematch':
      if (r.phase !== 'result' || !r.game?.matchFinal) fail('本场尚未结束');
      if (r.seats.some((p) => !p)) fail('已有牌友离席，原桌不能重开');
      s.ready = b.on !== false;
      break;
    case 'restart':
      if (i !== r.host) fail('仅房主可重开');
      if (r.phase !== 'result' || !r.game?.matchFinal) fail('本场尚未结束');
      if (!r.seats.every((p, j) => p && (j === r.host || p.ready))) fail('等待四位玩家同意重开');
      restartMatch(r, now);
      break;
    case 'leave':
      if (r.practice) {
        r.phase = 'closed';
        break;
      }
      if (r.phase === 'result' && !r.game?.matchFinal && r.seats.every(Boolean)) fail('请先申请结算');
      if (r.phase === 'play' || r.phase === 'roll') fail('本局请留座，返回原房间可继续');
      r.seats[i] = null;
      if (i === r.host) {
        r.host = r.seats.findIndex(Boolean);
        if (r.host < 0) r.phase = 'closed';
      }
      break;
    default:
      act(r, i, b, now);
  }
}
// This also explains old finished rounds on read. It never alters a saved
// transfer, or reveals another player's waits before the hand is over.
function roundRuling(g) {
  const { winner, source, tile } = g.result;
  const ruling = { nextDealer: g.matchFinal ? null : g.nextDealer, intercepted: [], factors: [], groups: [] };
  if (winner === null) return ruling;
  const player = g.players[winner];
  const value = eligibleWin(player, tile, source === null);
  if (value) {
    ruling.factors = value.factors;
    ruling.groups = winningGroups(beforeWin(player, tile, source === null), tile, player.meld, g.result.row, value.shape);
  }
  if (source === null) return ruling;
  for (let step = 1; step < 4; step++) {
    const seat = (winner + step) % 4;
    if (seat === source) break;
    const other = eligibleWin(g.players[seat], tile);
    if (!other) continue;
    const { row, label } = settle({
      value: other, winner: seat, dealer: g.dealer, from: source,
      fromTing: g.players[source].ting, rob: g.result.rob ?? g.result.title.endsWith('抢杠胡'),
    });
    ruling.intercepted.push({ seat, row, label });
  }
  return ruling;
}

export function view(r, i) {
  const g = r.game,
    seats = r.seats.map(
      (s, z) =>
        s && {
          name: s.name,
          ...(s.guestId ? { guestId: s.guestId } : {}),
          avatar: s.avatar ?? z,
          ...(r.practice && s.bot ? { bot: true } : {}),
          score: s.score,
          ready: s.ready,
          wind: g?.dealer === null ? '' : WIND[windIndex(z, g?.dealer || 0)],
        },
    );
  const base = {
    locked: !!r.lock,
    practice: !!r.practice,
    migrationNote: r.migrationNote || '',
    matchId: r.matchId,
    matchFinal: !!g?.matchFinal,
    ...(r.endVote ? { endVote: { by: r.endVote.by, yes: [...r.endVote.yes] } } : {}),
    code: r.code,
    seat: i,
    host: r.host,
    seq: r.seq,
    turnSeq: r.turnSeq,
    phase: r.phase,
    round: r.round,
    cfg: { preset: 'classic' },
    seats,
    log: r.log,
  };
  if (!g) return base;
  if (g.agreement) {
    return { ...base, game: {
      agreement: true, dealer: g.dealer, result: g.agreement,
      scoreboard: scoreboard(r, i), previous: g.result ? previousHand(r) : g.previous,
    } };
  }
  const q = g.claims,
    end = r.phase === 'result',
    canPassWin = q ? !q.replies[i] && q.opts[i]?.includes('hu') : g.turn === i && g.turnActions?.hu;
  return {
    ...base,
    game: {
      dealer: g.dealer,
      scoreboard: scoreboard(r, i),
      dealerRolls: g.dealerRolls,
      circle: g.circle,
      circleEnd: !!g.circleEnd,
      continueAt: g.continueAt ?? null,
      previous: end ? undefined : g.previous,
      turn: g.turn,
      rollReadyAt: g.rollReadyAt,
      playAt: g.playAt,
      opening: g.opening,
      openedAt: g.openedAt,
      drawEvent: g.drawEvent,
      wallCount: g.wall.length,
      left: r.phase === 'roll' ? null : Math.max(0, g.wall.length - reserve(g.kongs)),
      kongs: g.kongs,
      last: g.last,
      drawn: g.turn === i && !q ? g.drawn : null,
      result: g.result,
      ruling: end ? roundRuling(g) : undefined,
      dragonWaits: canPassWin ? dragonWaitsAfterPass(g.players[i], q ? q.t : g.drawn, !q) : undefined,
      claims: q
        ? {
            from: q.from, t: q.t, rob: q.rob,
            // Only current responders are public. Later seats and their options stay private.
            waitingFor: Object.keys(q.opts).map(Number).filter((seat) => !q.replies[seat]),
            responded: !!q.replies[i],
            options: q.replies[i] ? [] : q.opts[i] || [],
          }
        : null,
      actions: !q && g.turn === i ? g.turnActions : null,
      players: g.players.map((p, z) => ({
        n: p.hand.length,
        tiles: z === i || end ? p.hand : undefined,
        ws: z === i && p.ting ? p.ws : undefined,
        dead: z === i ? p.dead : undefined,
        dragonOnly: z === i ? !!p.dragonOnly : undefined,
        ting: p.ting,
        meld: p.meld.map((m) => ({ ...m, t: m.kind === 'an' && z !== i && !end ? -1 : m.t })),
        river: p.river.map((d) => ({ t: d.hidden && !end ? -1 : d.t, taken: d.taken, hidden: d.hidden, turn: d.turn })),
      })),
    },
  };
}

// Live pre-ledger rooms retain identities and any in-flight hand. Old zero-based standings are never booked as chips.
export function migrateRoom(r, now = stamp()) {
  let changed = false;
  // Preserve older rooms, including their four credentials and in-flight tiles.
  if (r.cfg?.strict === true || r.cfg?.preset !== 'classic') {
    r.cfg = { preset: 'classic' };
    if (r.phase === 'play' && !r.game.claims) legal(r);
    changed = true;
  }
  if (r.matchId === undefined) {
    r.matchId = 1;
    delete r.cfg.rounds;
    for (const seat of r.seats) if (seat) seat.score = OPENING_CHIPS;
    r.openingChips = OPENING_CHIPS;
    r.migrationNote = '本桌已启用每人 50 点。旧赛制的分数不带入新积分。';
    if (r.phase === 'result') {
      r.round = 0;
      r.game = null;
      r.phase = 'lobby';
      r.log = [];
      r.seats.forEach((s) => {
        if (s) {
          s.ready = false;
        }
      });
    }
    st(r);
    log(r, r.migrationNote);
    changed = true;
  }
  // Rooms saved before the change started at 100. Never rebase a live ledger.
  if (r.openingChips === undefined) {
    r.openingChips = r.phase === 'lobby' ? OPENING_CHIPS : 100;
    if (r.phase === 'lobby') for (const seat of r.seats) if (seat) seat.score = OPENING_CHIPS;
    changed = true;
  }
  // Existing V5 rooms may have a stored auto flag or a short timer from the old mode.
  // Clear those flags even on already-upgraded rooms; do not change any moves, seats or points.
  const legacy = r.manualPlayVersion !== 1 || r.seats.some((s) => s && Object.hasOwn(s, 'auto'));
  if (legacy) {
    for (const s of r.seats) if (s) delete s.auto;
    r.manualPlayVersion = 1;
    if (r.phase === 'play' && !r.game.claims) schedulePracticeMove(r, now);
    changed = true;
  }
  return changed;
}
