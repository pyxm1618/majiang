import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { win, settle, classicPayment, waits, tingOptions } from '../rules.mjs';
import { settleLedger } from '../ledger.mjs';
import { SCOREBOOK } from '../public/scorebook.js';
import { scoreSheet } from '../public/score-sheet.js';

// Fixed hands for every row, including the formerly reference-only mixed hands.
// Each tuple holds the concealed tiles, the winning tile and exposed pungs.
const examples = {
  plain: [[12, 12, 13, 14, 15, 15, 16, 16, 17, 17], 15, [5]],
  good: [[5, 5, 12, 13, 13, 13, 14, 14, 14, 15, 15, 16, 17], 15, []],
  double: [[0, 3, 3, 3, 6, 7, 8, 9, 10, 11, 12, 12, 12], 0, []],
  triple: [[3, 3, 3, 4, 5, 5, 5, 5, 14, 16, 16, 16, 16], 15, []],
  pung: [[0, 0, 0, 9, 15, 15, 15], 9, [4, 7]],
  pungSimple: [[6, 6, 6, 7, 7, 16, 16], 7, [1, 10]],
  pungClosedSimple: [[1, 1, 1, 4, 4, 4, 5, 7, 7, 7, 11, 11, 11], 5, []],
  mix: [[5, 6, 6, 7, 8, 28, 28, 33, 33, 33], 7, [2]],
  mixOne: [[1, 2, 3, 3, 3, 6, 6, 28, 28, 28, 30, 30, 30], 6, []],
  mixTwo: [[0, 1, 2, 2, 3, 4, 27, 30, 30, 30, 33, 33, 33], 27, []],
  mixPung: [[0, 0, 0, 7, 7, 28, 28, 28, 32, 32], 32, [31]],
  mixClosedPung: [[6, 6, 6, 8, 8, 8, 27, 27, 28, 28, 30, 30, 30], 28, []],
  dragon: [[0, 1, 2, 3, 4, 5, 7, 7, 7, 8], 6, [13]],
  dragonOne: [[0, 1, 3, 4, 5, 6, 7, 8, 10, 10], 2, [15]],
  dragonTwo: [[0, 2, 3, 3, 3, 3, 4, 5, 6, 7, 8, 16, 16], 1, []],
  mixDragon: [[0, 1, 2, 3, 5, 6, 7, 8, 8, 8], 4, [33]],
  mixDragonOne: [[0, 1, 2, 3, 4, 5, 6, 7, 8, 29], 29, [28]],
  mixDragonTwo: [[0, 1, 2, 3, 4, 5, 6, 7, 8, 8, 8, 8, 29], 29, []],
  pureDragon: [[0, 1, 2, 4, 5, 5, 5, 6, 7, 8], 3, [8]],
  pureDragonOne: [[0, 1, 2, 2, 2, 3, 4, 5, 5, 5, 6, 7, 8], 5, []],
  pureDragonTwo: [[0, 1, 3, 4, 5, 5, 5, 6, 7, 7, 7, 7, 8], 2, []],
  pairs: [[3, 3, 7, 7, 8, 12, 12, 13, 13, 16, 16, 17, 17], 8, []],
  simplePairs: [[2, 2, 5, 5, 7, 7, 10, 12, 12, 14, 14, 16, 16], 10, []],
  mixPairs: [[2, 2, 6, 6, 28, 28, 29, 29, 30, 31, 31, 32, 32], 30, []],
  purePairs: [[0, 0, 1, 1, 3, 4, 4, 6, 6, 7, 7, 8, 8], 3, []],
  honorPairs: [[27, 27, 28, 28, 29, 29, 30, 30, 31, 32, 32, 33, 33], 31, []],
  pure: [[3, 4, 4, 4, 5, 5, 6, 6, 7, 8], 4, [0]],
  pureOne: [[1, 1, 1, 5, 6, 6, 7, 7, 7, 7, 8, 8, 8], 4, []],
  pureTwo: [[9, 9, 9, 10, 11, 12, 12, 14, 15, 16, 16, 16, 17], 13, []],
  purePung: [[1, 1, 2, 2, 2, 4, 4, 4, 7, 7], 1, [5]],
  pureClosedPung: [[0, 0, 0, 3, 3, 3, 5, 5, 5, 6, 6, 6, 8], 8, []],
  pureClosedSimplePung: [[2, 2, 3, 3, 3, 4, 4, 4, 5, 5, 6, 6, 6], 2, []],
  honorWait: [[27, 29, 29, 29], 27, [30, 31, 28]],
  honorClosedWait: [[27, 27, 27, 28, 28, 28, 29, 29, 29, 32, 33, 33, 33], 32, []],
  honorPung: [[27, 27, 32, 32, 32, 33, 33], 27, [30, 31]],
  honorClosedPung: [[27, 27, 28, 28, 28, 29, 29, 31, 31, 31, 33, 33, 33], 27, []],
};
const approved = readFileSync(new URL('score-table.tsv', import.meta.url), 'utf8')
  .trim()
  .split(/\r?\n/)
  .slice(1)
  .map((row) => row.split('\t'));
test('用户确认的 36 行点数表与书本中的 216 格完全一致', () => {
  assert.deepEqual(Object.keys(examples), Object.keys(SCOREBOOK));
  assert.equal(approved.length, 36);
  const markup = scoreSheet();
  const rows = [...markup.matchAll(/<tr data-score="(\w+)">([\s\S]*?)<\/tr>/g)];
  assert.equal(rows.length, 36);
  rows.forEach(([, id, row], index) => {
    const [, label, ...payments] = approved[index];
    assert.equal(id, Object.keys(examples)[index]);
    assert(row.includes('>' + label + '</th>'));
    assert.deepEqual(
      [...row.matchAll(/<td>([^<]*)<\/td>/g)].map((x) => x[1]),
      payments,
    );
  });
});
test('从具体手牌识别到六种支付方向，逐行覆盖 36 种牌型', () => {
  for (const [index, [id, [hand, tile, pungs]]] of Object.entries(examples).entries()) {
    const melds = pungs.map((t) => ({ kind: 'peng', t }));
    const value = win(hand, tile, melds);
    const [, label, ...payments] = approved[index];
    const [open, banker, pack, packDealer, draw, drawDealer] = payments.map((v) =>
      v.includes('/') ? v.split('/').map(Number) : Number(v),
    );
    for (const [dealer, from, fromTing, charges] of [
      [2, 0, true, open],
      [3, 0, true, [banker, banker, banker]],
      [2, 0, false, [pack, 0, 0]],
      [3, 0, false, [packDealer, 0, 0]],
      [2, null, false, draw],
      [3, null, false, [drawDealer, drawDealer, drawDealer]],
    ]) {
      const result = settle({ value, winner: 3, dealer, from, fromTing, melds });
      assert.equal(result.row, id, label);
      assert.equal(result.label, label);
      assert.deepEqual(result.delta, [...charges.map((n) => (n ? -n : 0)), charges.reduce((a, b) => a + b, 0)], label);
    }
  }
});

test('36 行牌型遍历庄位、赢家、出牌人及上架、未上架、抢杠、自摸共 5760 笔，逐席核对收付', () => {
  const seats = [0, 1, 2, 3];
  let cases = 0;
  for (const [index, [id, [hand, tile, pungs]]] of Object.entries(examples).entries()) {
    const value = win(hand, tile, pungs.map((t) => ({ kind: 'peng', t })));
    const [, label, ...cells] = approved[index];
    for (const dealer of seats) for (const winner of seats) {
      const banker = winner === dealer;
      for (const from of [null, ...seats.filter((i) => i !== winner)]) {
        for (const type of from === null ? ['自摸'] : ['已听', '未听', '抢杠']) {
          const pack = type === '未听' || type === '抢杠';
          const bill = settle({ value, winner, dealer, from, fromTing: type === '已听', rob: type === '抢杠' });
          const column = (pack ? 2 : type === '自摸' ? 4 : 0) + Number(banker);
          const charges = cells[column].split('/').map(Number);
          const expected = [0, 0, 0, 0];
          if (pack) expected[from] = -charges[0];
          else {
            const others = seats.filter((i) => i !== winner && i !== dealer);
            others.forEach((i, j) => (expected[i] = -charges[banker ? 0 : j]));
            if (!banker) expected[dealer] = -charges[2];
          }
          expected[winner] = -expected.reduce((x, y) => x + y);
          assert.equal(bill.row, id, label);
          assert.equal(bill.column, ['闲家点胡', '庄家点胡', '大包', '包庄', '闲家自摸', '庄家自摸'][column]);
          assert.deepEqual(bill.delta, expected, label);
          const ledger = settleLedger([50, 50, 50, 50], bill.delta, winner);
          const paid = expected.map((v) => v < 0 ? Math.min(-v, 50) : 0);
          const received = paid.reduce((a, b) => a + b, 0);
          assert.deepEqual(ledger.after, paid.map((v, i) => i === winner ? 50 + received : 50 - v));
          assert.equal(ledger.after.reduce((a, b) => a + b), 200);
          cases++;
        }
      }
    }
  }
  assert.equal(cases, 5760);
});

test('无效赢家、庄位、来源、未确认的上架状态或空赢分不能记账', () => {
  const context = { winner: 1, dealer: 0, from: 2, fromTing: false };
  for (const bad of [
    { winner: -1 }, { winner: 2 }, { dealer: 4 }, { dealer: '0' }, { from: undefined }, { from: -1 },
    { fromTing: undefined }, { fromTing: 'false' }, { rob: 'no' }, { from: null, rob: true },
  ]) assert.throws(() => classicPayment('purePung', { ...context, ...bad }), /座位|点炮|上架|抢杠/);
  assert.throws(() => settleLedger([50, 50, 50, 50], [0, 0, 0, 0], 1), /凭证/);
  assert.throws(() => settleLedger([50, 50, 100, ,], [0, 0, 0, 0], null), /账目/);
  assert.throws(() => settleLedger([50, 50, 50, 50], [-13, 13, , 0], 1), /凭证/);
});

test('非法吃牌、错误牌号或第五张不可借报听和胡牌进入计分', () => {
  const valid = [{ kind: 'peng', t: 13 }, { kind: 'ming', t: 33 }];
  for (const bad of [{ kind: 'chi', t: 3 }, { kind: 'an', t: -1 }, { t: 10 }, null]) {
    const melds = [bad, ...valid];
    assert.equal(win([0, 1, 31, 31], 2, melds), null);
    assert.deepEqual(waits([0, 1, 31, 31], melds), []);
    assert.deepEqual(tingOptions([0, 1, 31, 31, 9], melds), {});
  }
  assert.deepEqual(tingOptions([0, 1, 31, 31, 33], [{ kind: 'an', t: 3 }, ...valid]), {});
  assert.deepEqual(tingOptions([0, 1, 31, 31, -1], [{ kind: 'an', t: 3 }, ...valid]), {});
});
