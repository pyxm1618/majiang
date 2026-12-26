import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { win, settle } from '../rules.mjs';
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
