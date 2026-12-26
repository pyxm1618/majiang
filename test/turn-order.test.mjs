import test from 'node:test';
import assert from 'node:assert/strict';
import { act, join, room, start, view } from '../engine.mjs';
import { advancePractice } from '../practice.mjs';
import { waits } from '../rules.mjs';
import { completeThrows, dealRound } from './deal-round.mjs';

const move = (r, seat, type, tile) => act(r, seat, { type, tile, turn: r.turnSeq }, 50000);

function readyTable(dealer) {
  const r = room('311444', '甲');
  for (const name of ['乙', '丙', '丁']) join(r, name);
  for (const player of r.seats) player.ready = true;
  dealRound(r, 0, (n) => dealer % n, dealer);
  return r;
}

function listen(player, hand, pungs) {
  const meld = pungs.map((t) => ({ kind: 'peng', t }));
  Object.assign(player, { hand, meld, ting: true, ws: waits(hand, meld) });
  assert(player.ws.length > 0);
}

// Minimal reconstruction of the five-bamboo discard. No room data or real identities.
function contestedFive(dealer = 3) {
  const r = readyTable(dealer);
  const g = r.game;
  const east = dealer, south = (east + 1) % 4, west = (east + 2) % 4, north = (east + 3) % 4;
  listen(g.players[east], [10, 10, 21, 23], [17, 18, 27]);
  listen(g.players[south], [19, 19, 22, 22, 26, 26, 26], [24, 20]);
  listen(g.players[west], [4, 5, 10, 11, 12, 14, 14], [7, 15]);
  g.players[north].hand = [0, 1, 3, 3, 4, 5, 5, 6, 25, 26, 22];
  g.players[north].meld = [{ kind: 'peng', t: 29 }];
  g.turn = north;
  g.drawn = 22;
  g.turnActions = { discards: [22], ting: {}, hu: false, an: [], bu: [] };
  move(r, north, 'discard', 22);
  return { r, g, east, south, west, north };
}

test('北打五条，东家坎五条先胡，南家清一色碰胡不出现无效按钮，四席都能核对截胡和包庄', () => {
  for (let d = 0; d < 4; d++) {
    const { r, g, east, south, west, north } = contestedFive(d);
    const first = r.turnSeq;
    assert.deepEqual(g.players[south].ws, [19, 22]);
    assert.deepEqual(view(r, east).game.claims.options, ['hu']);
    for (const seat of [south, west, north]) {
      const game = view(r, seat).game;
      assert.deepEqual(game.claims.options, []);
      assert.equal(game.ruling, undefined);
      assert.equal(game.players[east].ws, undefined);
      assert(!('pending' in game.claims));
    }
    assert.throws(() => move(r, south, 'hu'));
    move(r, east, 'hu');
    assert.equal(r.phase, 'result');
    assert.equal(g.result.winner, east);
    assert.equal(g.result.row, 'good');
    assert.equal(g.result.column, '包庄');
    assert.deepEqual([east, south, west, north].map((i) => g.result.delta[i]), [13, 0, 0, -13]);
    assert(!g.players[south].dead);
    for (const seat of [east, south, west, north]) {
      const ruling = view(r, seat).game.ruling;
      assert.deepEqual(ruling.intercepted, [{ seat: south, row: 'purePung', label: '清一色碰胡' }]);
      assert.deepEqual(ruling.factors, ['坎张']);
      assert.equal(ruling.nextDealer, east);
    }
    assert.throws(() => act(r, south, { type: 'hu', turn: first }));
    assert.equal(r.seats[east].score, 63);
  }
});

test('东家过后才轮到南家，断线重连、迟到操作均不改变清碰大包 53 分', () => {
  const { r, east, south } = contestedFive();
  const first = r.turnSeq;
  move(r, east, 'pass');
  const saved = JSON.parse(JSON.stringify(r));
  assert(saved.turnSeq > first);
  assert.deepEqual(view(saved, south).game.claims.options, ['hu']);
  assert.deepEqual(view(saved, east).game.claims.options, []);
  assert.throws(() => act(saved, south, { type: 'pass', turn: first }));
  move(saved, south, 'hu');
  const { result } = saved.game;
  assert.equal(result.row, 'purePung');
  assert.equal(result.column, '大包');
  assert.deepEqual(result.nominal, [53, 0, -53, 0]);
  assert.deepEqual(result.after, [100, 50, 0, 50]);
  assert.deepEqual(result.zeroSeats, [2]);
  assert.equal(saved.game.matchFinal, true);
  assert.equal(saved.game.continueAt, null);
  assert.deepEqual(view(saved, south).game.ruling.intercepted, []);
  assert.equal(saved.game.nextDealer, south);
});

test('单人桌同样只问最近可胡者，电脑不能抢在真人前，也不用等待被截者回应', () => {
  for (const dealer of [0, 3]) {
    const { r, g, east } = contestedFive(dealer);
    r.practice = true;
    for (const bot of r.seats.slice(1)) Object.assign(bot, { bot: true, token: null });
    if (east === 0) {
      assert.equal(advancePractice(r, 1000000), false);
      move(r, east, 'hu');
    } else {
      assert.equal(advancePractice(r, 50001), false);
      assert(advancePractice(r, 52000));
    }
    assert.equal(r.phase, 'result');
    assert.equal(g.result.winner, east);
  }
});

test('逆时针从出牌者算起，两家过胡后才可碰或杠', () => {
  for (const type of ['hu', 'pass']) {
    const r = readyTable(0), g = r.game;
    g.turn = 1;
    g.players[1].hand = [2];
    g.drawn = 2;
    g.turnActions = { discards: [2], ting: {}, hu: false, an: [], bu: [] };
    g.players[0].hand = [2, 2, 2, 7];
    listen(g.players[2], [0, 1, 31, 31], [27, 28, 29]);
    listen(g.players[3], [3, 4, 32, 32], [30, 13, 15]);
    move(r, 1, 'discard', 2);
    assert.deepEqual(view(r, 0).game.claims.options, []);
    assert.deepEqual(view(r, 3).game.claims.options, []);
    move(r, 2, 'pass');
    assert.deepEqual(view(r, 3).game.claims.options, ['hu']);
    move(r, 3, type);
    if (type === 'hu') {
      assert.equal(g.result.winner, 3);
      assert.equal(g.nextDealer, 1);
    } else {
      assert.deepEqual(view(r, 0).game.claims.options, ['gang', 'peng']);
      move(r, 0, 'peng');
      assert.equal(g.turn, 0);
      assert.equal(g.drawn, null);
      assert(g.players[1].river.at(-1).taken);
    }
  }
});

test('三家能胡同一张，逐个轮到，闲家在前时不会让位给庄家', () => {
  for (let from = 0; from < 4; from++) for (let priority = 0; priority < 3; priority++) {
    const seats = [1, 2, 3].map((offset) => (from + offset) % 4);
    const r = readyTable(seats[2]), g = r.game;
    listen(g.players[seats[0]], [0, 1, 31, 31], [27, 28, 29]);
    listen(g.players[seats[1]], [3, 4, 32, 32], [30, 5, 6]);
    listen(g.players[seats[2]], [1, 3, 33, 33], [7, 8, 0]);
    g.turn = from;
    g.drawn = 2;
    g.players[from].hand = [2];
    g.turnActions = { discards: [2], ting: {}, hu: false, an: [], bu: [] };
    move(r, from, 'discard', 2);
    for (let i = 0; i <= priority; i++) {
      assert.deepEqual(seats.filter((s) => view(r, s).game.claims.options.includes('hu')), [seats[i]]);
      move(r, seats[i], i === priority ? 'hu' : 'pass');
    }
    assert.equal(g.result.winner, seats[priority]);
    assert.deepEqual(view(r, from).game.ruling.intercepted.map((p) => p.seat), seats.slice(priority + 1));
    assert.equal(g.result.column, priority === 2 ? '包庄' : '大包');
    assert.equal(g.nextDealer, priority === 2 ? seats[2] : from);
  }
});

test('四个庄位分别验证庄胡、三个闲家胡、无杠荒庄和有杠荒庄，下一局座风和起牌一致', () => {
  for (let dealer = 0; dealer < 4; dealer++) {
    for (const outcome of [0, 1, 2, 3, 'draw', 'drawKong']) {
      const r = readyTable(dealer), g = r.game;
      const draw = typeof outcome === 'string';
      if (draw) {
        g.kongs = outcome === 'drawKong' ? 1 : 0;
        g.wall.length = 14 + g.kongs;
        for (const p of g.players) p.hand = [];
        g.players[dealer].hand = [30];
        g.drawn = 30;
        g.turnActions = { discards: [30], ting: {}, hu: false, an: [], bu: [] };
        move(r, dealer, 'discard', 30);
        assert.deepEqual(g.result.delta, [0, 0, 0, 0]);
      } else {
        g.turn = outcome;
        listen(g.players[outcome], [0, 1, 31, 31], [27, 28, 29]);
        g.players[outcome].hand.push(2);
        g.drawn = 2;
        g.turnActions = { discards: [2], ting: {}, hu: true, an: [], bu: [] };
        move(r, outcome, 'hu');
      }
      const next = outcome === dealer || outcome === 'draw' ? dealer : (dealer + 1) % 4;
      assert.equal(g.nextDealer, next);
      assert.equal(view(r, 0).game.ruling.nextDealer, next);
      const balances = g.result.after;
      for (const player of r.seats) player.ready = true;
      start(r, 54000);
      assert.equal(r.game.turn, next);
      assert.equal(r.game.dealer, next);
      assert.deepEqual(r.seats.map((s) => s.score), balances);
      assert.deepEqual([0, 1, 2, 3].map((k) => view(r, k).seats[(next + k) % 4].wind), ['东', '南', '西', '北']);
      completeThrows(r);
      assert.equal(r.game.turn, next);
      assert.deepEqual(r.game.players.map((p) => p.hand.length), r.seats.map((_, i) => (i === next ? 14 : 13)));
    }
  }
});

function robWindow() {
  const r = readyTable(0), g = r.game;
  g.players[0].hand = [2, 4, 5, 6, 9, 10, 11, 14, 15, 16, 32];
  g.players[0].meld = [{ kind: 'peng', t: 2, from: 2 }];
  g.drawn = 32;
  g.turnActions = { discards: [2, 32], ting: {}, hu: false, an: [], bu: [2] };
  listen(g.players[1], [0, 1, 31, 31], [27, 28, 29]);
  listen(g.players[2], [3, 4, 30, 30], [13, 17, 15]);
  g.players[3].hand = [];
  g.last = { seat: 3, t: 23 };
  move(r, 0, 'bu', 2);
  return r;
}

test('抢杠胡按出杠人逆时针顺位，原碰不动，只将第四张交给胡家，不能扣错别的摸牌', () => {
  for (const winner of [1, 2]) {
    const r = robWindow(), g = r.game;
    const wall = g.wall.slice();
    assert.deepEqual(view(r, 1).game.claims.options, ['hu']);
    assert.deepEqual(view(r, 2).game.claims.options, []);
    if (winner === 2) move(r, 1, 'pass');
    move(r, winner, 'hu');
    assert.equal(g.result.winner, winner);
    assert.equal(g.result.rob, true);
    assert.equal(g.result.tile, 2);
    assert.equal(g.result.source, 0);
    assert.equal(g.result.column, '大包');
    assert.deepEqual(g.result.delta.filter((v) => v < 0), [-g.result.delta[winner]]);
    assert.equal(g.result.delta[0], -g.result.delta[winner]);
    assert.deepEqual(g.players[0].hand, [4, 5, 6, 9, 10, 11, 14, 15, 16, 32]);
    assert.equal(g.players[0].meld[0].kind, 'peng');
    assert.equal(g.players[0].river.length, 0);
    assert.equal(g.drawn, null);
    assert.deepEqual(g.last, { seat: 0, t: 2, rob: true });
    assert.equal(g.kongs, 0);
    assert.deepEqual(g.wall, wall);
    assert.deepEqual(view(r, 0).game.ruling.intercepted.map((p) => p.seat), winner === 1 ? [2] : []);
  }
});

test('两家都过才确认补杠，尾部只补一张，不能抢暗杠或把补牌当作上架后的胡牌', () => {
  const r = robWindow(), g = r.game;
  const wall = g.wall.slice();
  move(r, 1, 'pass');
  assert.deepEqual(g.wall, wall);
  assert.equal(g.kongs, 0);
  move(r, 2, 'pass');
  assert.equal(g.players[0].meld[0].kind, 'bu');
  assert.equal(g.drawn, wall.at(-2));
  assert.equal(g.kongs, 1);
  assert.equal(g.wall.length, wall.length - 1);
  assert.equal(g.turnActions.hu, false);
  const second = readyTable(0);
  const a = second.game;
  a.players[0].hand = [2, 2, 2, 2, 4, 5, 6, 9, 10, 11, 14, 15, 16, 32];
  a.drawn = 32;
  a.turnActions = { discards: [2, 32], ting: {}, hu: false, an: [2], bu: [] };
  listen(a.players[1], [0, 1, 31, 31], [27, 28, 29]);
  move(second, 0, 'an', 2);
  assert.equal(a.claims, null);
  assert.equal(a.kongs, 1);
  assert.equal(a.turnActions.hu, false);
  assert.equal(view(second, 1).game.players[0].meld[0].t, -1);
});
