import { dealRound, completeThrows } from './deal-round.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { room, join, act, start, updateRoom, view } from '../engine.mjs';
import { tileWall, counts } from '../rules.mjs';
import { handleApi } from '../app-api.mjs';
import { advancePractice, chooseMove, createPractice } from '../practice.mjs';

test('随机洗牌从 136 张等量牌中抽取，初庄十四张，闲家各十三，墙上八十三', () => {
  const openings = new Set();
  for (let j = 0; j < 48; j++) {
    const wall = tileWall();
    assert.deepEqual(counts(wall), Array(34).fill(4));
    const r = createPractice('811135', '小晋', 1000);
    completeThrows(r);
    const g = r.game;
    openings.add(g.players[0].hand.join(','));
    assert.equal(g.wall.length, 83);
    assert.deepEqual(counts([...g.wall, ...g.players.flatMap((p) => p.hand)]), Array(34).fill(4));
    for (let k = 0; k < 4; k++) assert.equal(g.players[k].hand.length, k === g.dealer ? 14 : 13);
  }
  assert(openings.size > 1);
});

test('试打只给本人凭证，试打房不可加入、电脑席不可认领，允许局中退出', async () => {
  let saved;
  const store = {
    cleanup() {},
    count: () => 0,
    insert(r) {
      saved = structuredClone(r);
      return true;
    },
    get() {
      return structuredClone(saved);
    },
    cas(r, v) {
      assert.equal(saved.seq, v);
      saved = structuredClone(r);
      return true;
    },
  };
  async function call(op, body, token) {
    const res = await handleApi(
      new Request('https://game.invalid/api/' + op, {
        method: body ? 'POST' : 'GET',
        headers: { 'content-type': 'application/json', ...(token ? { authorization: 'Bearer ' + token } : {}) },
        ...(body ? { body: JSON.stringify(body) } : {}),
      }),
      store,
    );
    return [res.status, await res.json()];
  }
  const [created, { token, state }] = await call('practice', { name: '小晋' });
  assert.equal(created, 201);
  assert(state.practice);
  assert.equal(state.seat, 0);
  assert.equal(state.seats.filter((s) => s.bot).length, 3);
  assert.equal(state.game.players.filter((s) => s.tiles).length, 1);
  assert(saved.seats.slice(1).every((s) => s.token === null));
  assert(!JSON.stringify(state).includes(token));
  const code = state.code;
  assert.equal((await call('join', { name: '访客', code }))[0], 409);
  assert.equal((await call('state?code=' + code, null, 'null'))[0], 403);
  const [status, resume] = await call('state?code=' + code, null, token);
  assert.equal(status, 200);
  assert.deepEqual(resume.state.game.players[0].tiles, state.game.players[0].tiles);
  assert.equal((await call('act', { type: 'leave', confirmed: true, round: 1, matchId: 1, code }, token))[0], 200);
  assert.equal((await call('state?code=' + code, null, token))[0], 404);
});

test('试打遇到本人的出牌、碰杠胡窗口必须等本人，整盘可结算、续盘，积分守恒', () => {
  for (let j = 0; j < 12; j++) {
    const r = createPractice('811135', '小晋', 1000);
    let now = 1000,
      manual = 0,
      steps = 0;
    while (['roll', 'play'].includes(r.phase) && steps++ < 360) {
      now += 120000;
      const { game: g } = r;
      if (advancePractice(r, now)) continue;
      const snapshot = structuredClone(r);
      assert(!advancePractice(r, now + 3600000));
      assert.deepEqual(r, snapshot);
      if (r.phase === 'roll') {
        assert.equal(g.turn, 0);
        updateRoom(r, 0, { type: 'roll', turn: r.turnSeq }, now);
        continue;
      }
      if (g.claims) assert(g.claims.opts[0] && !g.claims.replies[0]);
      else assert.equal(g.turn, 0);
      const action = chooseMove(r, 0);
      act(r, 0, action, now);
      manual++;
    }
    assert.equal(r.phase, 'result');
    assert(manual > 0);
    assert.equal(
      r.game.result.after.reduce((a, b) => a + b, 0),
      200,
    );
    assert(r.seats.slice(1).every((s) => s.ready));
    if(r.game.matchFinal){
      r.seats[0].ready = true;
      updateRoom(r, 0, { type:'restart', matchId: 1, round: 1 }, now);
    }else{
      assert.throws(()=>updateRoom(r,0,{type:'ready',matchId:1,round:1},now));
      assert.throws(()=>start(r,r.game.continueAt-1));
      start(r,r.game.continueAt);
    }
    assert.equal(r.phase, 'roll');
    completeThrows(r);
    assert.equal(r.phase, 'play');
    assert(r.practice);
  }
});

test('四人房不能转试打，真人超时无动作，缺人不准补位', () => {
  const r = room('123789', '晋阳');
  for (const n of ['知夏', '云舟', '清秋']) join(r, n);
  r.seats.forEach((s) => (s.ready = true));
  dealRound(r, 0);
  const before = structuredClone(r);
  for (const type of ['practice', 'trust', 'bots']) {
    assert.throws(() => updateRoom(r, 0, { type, turn: r.turnSeq, matchId: 1, round: 1 }));
  }
  assert.equal(advancePractice(r, 12 * 3600 * 1000), false);
  assert.deepEqual(r, before);
  assert.equal(view(r, 0).practice, false);
});

test('陪练不碰第三门，不窥看别家手牌及牌墙', () => {
  const r = createPractice('811135', '小晋', 1000);
  completeThrows(r);
  const p = r.game.players[1];
  p.hand = [18, 18, 0, 1, 2, 4, 5];
  p.meld = [
    { kind: 'peng', t: 6 },
    { kind: 'peng', t: 12 },
  ];
  r.game.claims = { t: 18, opts: { 1: ['peng'] }, replies: {} };
  assert.equal(chooseMove(r, 1).type, 'pass');
  const expected = chooseMove(r, 1);
  r.game.wall = [];
  r.game.players[0].hand = [];
  r.game.players[3].hand = [];
  assert.deepEqual(chooseMove(r, 1), expected);
});
