import { dealRound } from './deal-round.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { room, join, act, view } from '../engine.mjs';
import { chooseMove } from '../practice.mjs';
import { wallSlots, wallSeat, stackNumber, openingPlan, dealSteps, wrapSlot, replacementSlot } from '../public/wall.js';
import { tileWall } from '../rules.mjs';

test('四个庄位与两轮各两骰共 5184 种组合，核对第二掷方位、跨墙开门与跳牌', () => {
  const roles = [0, 0, 1, 2, 3, 0, 1, 2, 3, 0, 1, 2, 3];
  for (let dealer = 0; dealer < 4; dealer++) {
    const deal = dealSteps(dealer),
      taken = deal.flatMap((g) => g.offsets);
    assert.deepEqual(
      [...taken].sort((a, b) => a - b),
      Array.from({ length: 53 }, (_, i) => i),
    );
    assert.deepEqual(taken.slice(-5), [48, 52, 49, 50, 51]);
    for (let i = 0; i < 16; i++) assert.equal(deal[i].seat, (dealer + i) % 4);
    for (let a = 1; a <= 6; a++)
      for (let b = 1; b <= 6; b++)
        for (let c = 1; c <= 6; c++)
          for (let d = 1; d <= 6; d++) {
            const plan = openingPlan(dealer, [a, b], [c, d]);
            assert.equal(plan.roller, (dealer + roles[a + b]) % 4);
            assert.equal(plan.skip, a + b + c + d);
            assert.equal(wallSeat(plan.cut), (plan.roller + 4 - Math.floor(plan.skip / 17)) % 4);
            assert.equal(stackNumber(plan.cut), (plan.skip % 17) + 1);
            assert.equal(plan.cut % 2, 0);
          }
  }
});
test('配牌顺序与实墙一致，摸牌和杠补每次从正确一端减一张，四席看到同一位置', () => {
  let draws = 0,
    kongs = 0;
  for (let seed = 1; seed <= 24; seed++) {
    let history = [],
      x = seed;
    const rand = (n) => {
      x = (Math.imul(x, 1664525) + 1013904223) >>> 0;
      const v = x % n;
      history.push(v);
      return v;
    };
    const r = room('377221', '甲');
    for (const name of ['乙', '丙', '丁']) join(r, name);
    r.seats.forEach((s) => (s.ready = true));
    dealRound(r, 0, rand);
    const g = r.game,
      { cut } = g.opening;
    const order = history.slice(0, 135);
    const shuffled = tileWall(() => order.shift());
    const expected = Array.from({ length: 4 }, () => []);
    for (const { seat, offsets } of dealSteps(g.dealer))
      for (const off of offsets) expected[seat].push(shuffled[wrapSlot(cut + off)]);
    assert.deepEqual(
      g.players.map((p) => p.hand),
      expected,
    );
    let slots = wallSlots(cut, 83, 0),
      steps = 0;
    assert.deepEqual(
      g.wall,
      slots.map((i) => shuffled[i]),
    );
    while (r.phase === 'play' && steps++ < 400) {
      const seat = g.claims ? Number(Object.keys(g.claims.opts).find((k) => !g.claims.replies[k])) : g.turn;
      const previous = g.wall.length,
        prevKongs = g.kongs;
      act(r, seat, chooseMove(r, seat), steps * 10000);
      const current = wallSlots(cut, g.wall.length, g.kongs);
      assert.equal(new Set(current).size, current.length);
      if (g.wall.length < previous) {
        draws++;
        const removed = slots.filter((slot) => !current.includes(slot));
        assert.deepEqual(removed, [g.drawEvent.slot]);
        assert.equal(g.drawn, shuffled[removed[0]]);
        assert.deepEqual(
          g.wall,
          current.map((i) => shuffled[i]),
        );
        assert.equal(g.drawEvent.who, g.turn);
        assert.equal(g.drawEvent.turn, r.turnSeq);
        if (g.kongs > prevKongs) {
          kongs++;
          assert(g.drawEvent.tail);
          assert.equal(removed[0], replacementSlot(cut, prevKongs));
        } else {
          assert(!g.drawEvent.tail);
          assert.equal(removed[0], slots[0]);
        }
        for (let k = 0; k < 4; k++) {
          const v = view(r, k).game;
          assert.deepEqual(v.drawEvent, g.drawEvent);
          assert.equal(v.wallCount, current.length);
          if (k !== g.turn) assert.equal(v.drawn, null);
          assert(!('wall' in v));
          assert(!('tile' in v.drawEvent));
        }
      } else assert.deepEqual(current, slots);
      slots = current;
    }
    assert.equal(r.phase, 'result');
  }
  assert(draws > 0 && kongs > 0);
});
