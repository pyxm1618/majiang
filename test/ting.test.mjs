import test from 'node:test';
import assert from 'node:assert/strict';
import { act, room, join, view } from '../engine.mjs';
import { tingOptions, waits, win } from '../rules.mjs';
import { dealRound } from './deal-round.mjs';

const play = (r, type, tile) => {
  const g = r.game;
  const seat = g.claims ? Number(Object.keys(g.claims.opts)[0]) : g.turn;
  act(r, seat, { turn: r.turnSeq, type, tile }, 90000);
};

// Test the server's actual announcement, draw, claim and pass paths.
function announce(hand, pung, wall) {
  const r = room('388822', '庄');
  for (const name of ['南', '西', '北']) join(r, name);
  r.seats.forEach((p) => (p.ready = true));
  dealRound(r, 0, () => 0, 0);
  const g = r.game, p = g.players[0];
  const meld = [{ kind: 'peng', t: pung }];
  for (const other of g.players.slice(1)) other.hand = [];
  Object.assign(p, { hand: [...hand, 33], meld });
  g.wall = [...wall, ...g.wall.slice(wall.length)];
  g.drawn = 33;
  g.turnActions = { discards: [33], ting: tingOptions(p.hand, meld), hu: false, an: [], bu: [] };
  play(r, 'ting', 33);
  assert(p.ting);
  assert.deepEqual(p.ws, waits(hand, meld));
  assert.equal(g.turn, 1);
  return r;
}

// 123 56 789 has two legal waits. Only 4 completes a dragon.
const core = [0, 1, 2, 4, 5, 6, 7, 8];

test('过七万仍可等四万，普通龙、凑龙、清龙都只保留龙口，不把原来的双面听变成单口加分', () => {
  for (const [pair, pung, row, points] of [[10, 12, 'dragon', 40], [27, 28, 'mixDragon', 55], [0, 8, 'pureDragon', 70]]) {
    const r = announce([...core, pair, pair], pung, [6, 6, 3]);
    play(r, 'discard', 6);
    const initial = view(r, 0).game;
    assert.deepEqual(initial.players[0].ws, [3, 6]);
    assert.deepEqual(initial.dragonWaits, [3]);
    for (let seat = 1; seat < 4; seat++) {
      assert.equal(view(r, seat).game.dragonWaits, undefined);
      assert.equal(view(r, seat).game.players[0].dragonOnly, undefined);
    }
    play(r, 'pass');
    const copy = JSON.parse(JSON.stringify(r));
    const player = view(copy, 0).game.players[0];
    assert(!player.dead);
    assert(player.dragonOnly);
    assert.deepEqual(player.ws, [3]);
    play(copy, 'discard', 6);
    assert.equal(copy.game.claims, null);
    assert.equal(copy.game.turn, 3);
    play(copy, 'discard', 3);
    assert.deepEqual(view(copy, 0).game.claims.options, ['hu']);
    assert.deepEqual(view(copy, 0).game.dragonWaits, []);
    play(copy, 'hu');
    assert.equal(copy.game.result.row, row);
    assert.deepEqual(copy.game.result.nominal, [points, 0, 0, -points]);
    const paid = Math.min(points, 50);
    assert.deepEqual(copy.game.result.delta, [paid, 0, 0, -paid]);
  }
});

test('过自摸的非龙后也只胡龙，再摸七万不许胡、摸四万按庄家一条龙自摸收 78', () => {
  const r = announce([...core, 10, 10], 12, [18, 19, 20, 6, 21, 22, 23, 6, 24, 25, 26, 3]);
  for (const t of [18, 19, 20]) play(r, 'discard', t);
  assert(view(r, 0).game.actions.hu);
  assert.deepEqual(view(r, 0).game.dragonWaits, [3]);
  play(r, 'discard', 6);
  for (const t of [21, 22, 23]) play(r, 'discard', t);
  assert(!view(r, 0).game.actions.hu);
  assert.throws(() => play(r, 'hu'));
  play(r, 'discard', 6);
  for (const t of [24, 25, 26]) play(r, 'discard', t);
  assert(view(r, 0).game.actions.hu);
  play(r, 'hu');
  assert.equal(r.game.result.row, 'dragon');
  assert.equal(r.game.result.column, '庄家自摸');
  assert.deepEqual(r.game.result.delta, [78, -26, -26, -26]);
});

test('直接过龙、等龙后再过龙、没有龙口的过胡都在本盘永久弃胡，次轮摸牌不恢复', () => {
  for (const [hand, opening] of [
    [[...core, 10, 10], [3]],
    [[...core, 10, 10], [6, 3]],
    [[0, 1, 2, 4, 5, 7, 7, 7, 10, 10], [6]],
  ]) {
    const r = announce(hand, 12, [...opening, 20, 21, 3].slice(0, 4));
    for (const t of opening) {
      play(r, 'discard', t);
      assert.deepEqual(view(r, 0).game.claims.options, ['hu']);
      play(r, 'pass');
    }
    assert(r.game.players[0].dead);
    r.game.wall[3 - r.game.turn] = 3;
    while (r.game.turn !== 0) play(r, 'discard', r.game.drawn);
    assert.equal(r.game.drawn, 3);
    assert.equal(view(r, 0).game.actions.hu, false);
    assert.throws(() => play(r, 'hu'));
  }
});

test('上架后所有杠和碰都禁止，同牌也只准摸打，不能借补牌胡或伪造动作改变听口', () => {
  const r = announce([31, 31, 31, 1, 2, 3, 4, 5, 10, 10], 12, [31, 19, 20, 12]);
  const g = r.game;
  // The fourth red dragon is discarded by another player.
  play(r, 'discard', 31);
  assert.equal(g.claims, null);
  for (const t of [19, 20]) play(r, 'discard', t);
  assert.deepEqual(g.turnActions.bu, []);
  assert.throws(() => play(r, 'bu', 12));
  assert.throws(() => play(r, 'discard', 31));
  play(r, 'discard', 12);
  // A separate draw test for the fourth copy without any prior discard of it.
  const other = announce([31, 31, 31, 1, 2, 3, 4, 5, 10, 10], 12, [18, 19, 20, 31]);
  for (const t of [18, 19, 20]) play(other, 'discard', t);
  assert.deepEqual(other.game.turnActions.an, []);
  assert.deepEqual(other.game.turnActions.discards, [31]);
  assert.throws(() => play(other, 'an', 31));
  assert(!other.game.players[0].dead);
  assert(!win(other.game.players[0].hand, 31, other.game.players[0].meld));
});

test('上架后即使旧房间留有错误动作也不能暗杠、补杠、换牌或重复报听', () => {
  const r = announce([31, 31, 31, 1, 2, 3, 4, 5, 10, 10], 12, [18, 19, 20, 31]);
  for (const t of [18, 19, 20]) play(r, 'discard', t);
  Object.assign(r.game.turnActions, { an: [31], bu: [12], discards: [31, 1], ting: { 31: [3] } });
  for (const [type, t] of [['an', 31], ['bu', 12], ['discard', 1], ['ting', 31]]) {
    const before = structuredClone(r);
    assert.throws(() => play(r, type, t), /上架/);
    assert.deepEqual(r, before);
  }
});
