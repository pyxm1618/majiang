import { electDealer } from './deal-round.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { room, join, start, view, rollDice, updateRoom } from '../engine.mjs';
import { advancePractice, createPractice } from '../practice.mjs';
import { ROLL_MS, STACK_MS } from '../public/wall.js';
const scripted = (a, b) => {
  const results = [a - 1, b - 1];
  return () => results.shift();
};

test('第一掷和第二掷只由对应本人触发，等待、刷新、抢掷和重复操作均不会发牌', () => {
  const r = room('432189', '甲');
  for (const name of ['乙', '丙', '丁']) join(r, name);
  r.seats.forEach((s) => (s.ready = true));
  start(r, 300, () => 0);
  assert.equal(r.game.rollReadyAt, 300 + STACK_MS);
  electDealer(r, 0);
  const time = r.game.rollReadyAt;
  assert.equal(r.game.dealer, 0);
  const turn = r.turnSeq;
  const before = structuredClone(r);
  for (const who of [1, 2, 3]) {
    assert.throws(() => updateRoom(r, who, { turn, type: 'roll' }, time), /轮到/);
    assert.throws(() => updateRoom(r, who, { type: 'leave', matchId: 1, round: 1 }, time));
  }
  assert.throws(() => rollDice(r, 0, turn, time - 1), /落稳/);
  assert(!advancePractice(r, time + 7200000));
  assert.deepEqual(r, before);
  rollDice(r, 0, turn, time, scripted(3, 4));
  assert.equal(r.phase, 'roll');
  assert.equal(r.game.turn, 2);
  assert.throws(() => rollDice(r, 0, turn, time + ROLL_MS));
  assert.throws(() => rollDice(r, 2, r.turnSeq, time + ROLL_MS - 1));
  const fresh = JSON.parse(JSON.stringify(r));
  for (let k = 0; k < 4; k++) {
    const g = view(fresh, k).game;
    assert.equal(g.wallCount, 136);
    assert(g.players.every((p) => p.n === 0));
    assert.deepEqual(g.opening, { first: [3, 4], roller: 2 });
    assert.equal(g.actions, null);
    assert(!('wall' in g));
    assert.equal(g.turn, 2);
  }
  const second = fresh.turnSeq;
  rollDice(fresh, 2, second, time + ROLL_MS, scripted(5, 5));
  assert.equal(fresh.phase, 'play');
  assert.equal(fresh.game.opening.skip, 17);
  assert.equal(fresh.game.wall.length, 83);
  assert.throws(() => rollDice(fresh, 2, second, time + ROLL_MS * 2));
  assert.deepEqual(
    fresh.game.players.map((p) => p.hand.length),
    [14, 13, 13, 13],
  );
});
test('首掷 5 或 9 点回到东家，仍需另点一次，不接受第一个回合的重放', () => {
  for (const first of [
    [2, 3],
    [3, 6],
  ]) {
    const r = createPractice('521144', '本人', 0);
    electDealer(r, 0);
    const turn = r.turnSeq;
    rollDice(r, 0, turn, 10000, scripted(...first));
    assert.equal(r.game.turn, 0);
    assert(!advancePractice(r, 1e7));
    assert.throws(() => rollDice(r, 0, turn, 1e7));
    assert.equal(r.phase, 'roll');
    assert.equal(r.game.wall.length, 136);
    rollDice(r, 0, r.turnSeq, 1e7, scripted(1, 6));
    assert.equal(r.phase, 'play');
  }
});
test('试打里的电脑只负责自己的骰子，玩家在任一掷停留再久也不能被代掷', () => {
  const r = createPractice('111199', '本人', 1000);
  electDealer(r, 0);
  assert(!advancePractice(r, 1e7));
  assert.equal(r.game.opening, null);
  rollDice(r, 0, r.turnSeq, 1e7, scripted(1, 1));
  assert.equal(r.game.turn, 1);
  assert(!advancePractice(r, 1e7 + ROLL_MS));
  assert(advancePractice(r, 1e7 + ROLL_MS + 1200));
  assert.equal(r.phase, 'play');
  const next = createPractice('632541', '本人', 0);
  electDealer(next, 1);
  rollDice(next, 1, next.turnSeq, next.game.rollReadyAt, scripted(1, 3));
  assert.equal(next.game.turn, 0);
  assert(!advancePractice(next, 1e8));
  assert.equal(next.phase, 'roll');
});
