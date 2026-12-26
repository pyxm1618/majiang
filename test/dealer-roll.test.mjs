import test from 'node:test';
import assert from 'node:assert/strict';
import { room, join, start, rollDice, view, updateRoom, advanceIfReady } from '../engine.mjs';
import { createPractice, advancePractice } from '../practice.mjs';

function table() {
  const r = room('432109', '甲');
  for (const n of ['乙', '丙', '丁']) join(r, n);
  r.seats.forEach((p) => (p.ready = true));
  start(r, 0);
  return r;
}
function cast(r, a, b) {
  const values = [a - 1, b - 1];
  rollDice(r, r.game.turn, r.turnSeq, r.game.rollReadyAt, () => values.shift());
  assert.equal(values.length, 0);
}

test('四人按座次掷骰，最高同点先掷者坐庄，定庄点数不加入开门', () => {
  let r = table();
  const rolls = [
    [1, 4],
    [3, 6],
    [5, 4],
    [4, 2],
  ];
  for (let i = 0; i < 4; i++) {
    const g = r.game;
    assert.equal(g.dealer, null);
    assert.equal(g.turn, i);
    assert(g.players.every((p) => !p.hand.length));
    assert.throws(() => rollDice(r, (i + 1) % 4, r.turnSeq, g.rollReadyAt));
    assert.throws(() => rollDice(r, i, r.turnSeq, g.rollReadyAt - 1));
    const turn = r.turnSeq;
    cast(r, ...rolls[i]);
    assert.throws(() => rollDice(r, i, turn, g.rollReadyAt));
    r = JSON.parse(JSON.stringify(r));
    for (let k = 0; k < 4; k++) {
      const v = view(r, k).game;
      assert.deepEqual(
        v.dealerRolls.map((x) => x.pair),
        rolls.slice(0, i + 1),
      );
      assert.equal(v.wallCount, 136);
      assert.equal(v.opening, null);
    }
  }
  assert.equal(r.game.dealer, 1);
  assert.equal(r.game.turn, 1);
  assert.deepEqual(
    view(r, 0).seats.map((s) => s.wind),
    ['北', '东', '南', '西'],
  );
  cast(r, 1, 1);
  assert.equal(r.game.turn, 2);
  cast(r, 3, 5);
  assert.equal(r.game.opening.skip, 10);
  assert.deepEqual(
    r.game.players.map((p) => p.hand.length),
    [13, 14, 13, 13],
  );
  assert.equal(r.game.turn, 1);
});

test('任一座位掷出十二点即结束定庄，包括第一位', () => {
  for (let winner = 0; winner < 4; winner++) {
    const r = table();
    for (let i = 0; i < winner; i++) cast(r, 5, 6);
    cast(r, 6, 6);
    assert.equal(r.game.dealer, winner);
    assert.equal(r.game.turn, winner);
    assert.equal(r.game.dealerRolls.length, winner + 1);
    assert.equal(r.game.opening, null);
    cast(r, 1, 2);
    assert.equal(r.game.opening.roller, (winner + 2) % 4);
  }
});

test('原桌重开换风、换对家，首庄坐东，累计分跟人而不是跟座位', () => {
  for (let first = 0; first < 4; first++) {
    let r = table();
    for (let i = 0; i < first; i++) cast(r, 1, 1);
    cast(r, 6, 6);
    const tokens = r.seats.map((p) => p.token),
      totals = [0, 0, 0, 0];
    r.host = 2;
    for (let m = 1; m <= 12; m++) {
      const old = r.seats.map((p) => p.token);
      const starter = old[r.game.dealer];
      r.game.dealer = m % 4;
      const scores = [53, 0, 51, 96];
      r.phase = 'result';
      r.game.matchFinal = true;
      r.game.result = { after: scores, players: r.seats.map((p) => p.name) };
      r.seats.forEach((p, i) => {
        p.ready = false;
        p.score = scores[i];
        totals[tokens.indexOf(p.token)] += p.score - 50;
      });
      for (const i of [2, 0, 3, 1]) {
        updateRoom(r, i, { type: 'rematch', on: true, matchId: m, round: 1 });
        advanceIfReady(r, 10000);
      }
      r = JSON.parse(JSON.stringify(r));
      assert.equal(r.matchId, m + 1);
      assert.deepEqual(
        r.seats.map((p) => p.score),
        [50, 50, 50, 50],
      );
      const next = r.seats.map((p) => p.token);
      assert.equal(next[r.host], tokens[2]);
      assert.notEqual(next[r.game.dealer], starter);
      assert.equal(r.game.dealerRolls, null);
      assert.equal(r.game.turn, r.game.dealer);
      assert.equal(view(r, 0).seats[r.game.turn].wind, '东');
      for (let j = 0; j < 4; j++) {
        const k = next.indexOf(old[j]);
        assert(k >= 0);
        assert.notEqual((j + 4 - (m % 4)) % 4, (k + 4 - r.game.dealer) % 4);
        assert.notEqual(old[(j + 2) % 4], next[(k + 2) % 4]);
        const board = view(r, k).game.scoreboard;
        assert.equal(board.me, tokens.indexOf(old[j]));
        assert.deepEqual(board.names, ['甲', '乙', '丙', '丁']);
        assert.equal(board.rows.length, m);
        assert.deepEqual(board.live.changes, [0, 0, 0, 0]);
        assert.equal(board.avatars[board.me], tokens.indexOf(old[j]));
        assert.deepEqual(board.totals, totals);
        assert.equal(board.totals[board.me], board.rows.reduce((sum, row) => sum + row.changes[board.me], 0));
      }
    }
  }
});

test('试打由本人先掷，电脑只在轮到自己时掷，不会替本人投骰', () => {
  const r = createPractice('388888', '本人', 0);
  assert.equal(advancePractice(r, 600000), false);
  cast(r, 1, 1);
  assert.equal(r.game.turn, 1);
  assert(advancePractice(r, 601000));
  assert.equal(r.game.dealerRolls.length, 2);
});
