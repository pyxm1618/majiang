import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { act, join, room, view } from '../engine.mjs';
import { classicPayment, settle, win } from '../rules.mjs';
import { settleLedger } from '../ledger.mjs';
import { dealRound } from './deal-round.mjs';

const red = { kind: 'ming', t: 31 };
const winTiles = [0, 1, 2, 5, 6, 9, 10, 11, 14, 14];
const context = { winner: 0, dealer: 3, from: 2, fromTing: false };

function discardFive(before, kind = 'ming', reported = false) {
  const r = room('100001', '南');
  for (const n of ['西', '北', '东']) join(r, n);
  r.seats.forEach((p, i) => { p.ready = true; p.score = before[i]; });
  dealRound(r, 0, () => 0, 3);
  const g = r.game;
  for (const player of g.players) player.hand = [];
  Object.assign(g.players[0], { hand: [...winTiles], meld: [{ ...red, kind }], ting: true, ws: [4, 7] });
  g.players[1].meld = [{ kind: 'an', t: 27 }];
  Object.assign(g.players[2], { hand: [4], ting: reported });
  g.kongs = 2;
  g.turn = 2;
  g.drawn = 4;
  g.turnActions = { hu: false, ting: {}, discards: [4], an: [], bu: [] };
  act(r, 2, { type: 'discard', turn: r.turnSeq, tile: 4 });
  act(r, 0, { type: 'hu', turn: r.turnSeq });
  return r;
}

test('南家明杠红中，两面听五八万，北家未听放五万，大包 8 加三份明杠共 11', () => {
  const value = win(winTiles, 4, [red]);
  assert.deepEqual(value.rows, ['plain']);
  assert.deepEqual(value.waits, [4, 7]);
  assert.deepEqual(settle({ ...context, value }).delta, [11, 0, -11, 0]);
  const r = discardFive([76, 42, 40, 42]);
  for (let i = 0; i < 4; i++) {
    const { result: w, scoreboard } = view(r, i).game;
    assert.equal(w.row, 'plain');
    assert.equal(w.column, '大包');
    assert.deepEqual(w.nominal, [11, 0, -11, 0]);
    assert.deepEqual(w.after, [87, 42, 29, 42]);
    assert.deepEqual(scoreboard.live.changes, [37, -8, -21, -8]);
  }
  const scope = {};
  scope.window = scope;
  for (const f of ['tiles.js', 'actions-v4.js', 'results.js'])
    runInNewContext(readFileSync(new URL('../public/' + f, import.meta.url), 'utf8'), scope);
  const html = scope.JCResult.details(view(r, 0));
  assert.match(html, /明杠/);
  assert.match(html, /8.*3.*11/);
});

test('赢家补杠按明杠，输家暗杠不加分，已听者点炮三家各多付 1', () => {
  const r = discardFive([50, 50, 50, 50], 'bu', true);
  assert.deepEqual(r.game.result.delta, [10, -3, -3, -4]);
  assert.deepEqual(discardFive([50, 50, 50, 50], 'peng', true).game.result.delta, [7, -2, -2, -3]);
});

test('庄闲、自摸、包付、抢补杠都先查表，明暗杠只按每家一份且自摸不翻倍', () => {
  for (const dealer of [0, 3]) for (const from of [null, 2]) for (const fromTing of [true, false]) {
    for (const rob of from === null ? [false] : [false, true]) {
      const ctx = { ...context, dealer, from, fromTing, rob };
      const base = classicPayment('purePung', ctx);
      const melds = [red, { kind: 'an', t: 16 }, { kind: 'bu', t: 28 }, { kind: 'peng', t: 20 }];
      const w = classicPayment('purePung', { ...ctx, melds });
      const packed = from !== null && (rob || !fromTing);
      const extra = packed ? [12, 0, -12, 0] : [12, -4, -4, -4];
      assert.deepEqual(w.delta, base.delta.map((v, i) => v + extra[i]));
      assert.equal(w.column, base.column);
      assert.deepEqual(w.items[1], base.items[1]);
    }
  }
});

test('合并杠分后再封顶，余额不足按实付清零，不向另两家追补', () => {
  const r = discardFive([106, 42, 10, 42]);
  const w = r.game.result;
  assert.deepEqual(w.nominal, [11, 0, -11, 0]);
  assert.deepEqual(w.delta, [10, 0, -10, 0]);
  assert.deepEqual(w.after, [116, 42, 0, 42]);
  assert.equal(r.game.matchFinal, true);
  assert.deepEqual(settleLedger([106, 42, 10, 42], w.nominal, 0).after, w.after);
  assert.deepEqual(view(r, 0).game.scoreboard.totals, [66, -8, -50, -8]);
});
