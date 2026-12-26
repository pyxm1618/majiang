import test from 'node:test';
import assert from 'node:assert/strict';
import { act, room, join, view } from '../engine.mjs';
import { completeThrows, dealRound } from './deal-round.mjs';
import { handleApi } from '../app-api.mjs';

function table(dealer) {
  const r = room('533826', '甲');
  for (const name of ['乙','丙','丁']) join(r, name);
  r.seats.forEach((s) => s.ready = true);
  dealRound(r, Date.now() - 60000, (n) => dealer % n, dealer);
  return r;
}

function finish(r, outcome, now) {
  const g = r.game;
  if (outcome === 'draw' || outcome === 'kong') {
    g.kongs = outcome === 'kong' ? 1 : 0;
    g.wall.length = 14 + g.kongs;
    for (const p of g.players) p.hand = [];
    g.players[g.dealer].hand = [1];
    g.drawn = 1;
    g.turnActions = { discards:[1], an:[], bu:[], ting:{}, hu:false };
    act(r, g.dealer, { type:'discard', tile:1, turn:r.turnSeq }, now);
  } else {
    const winner = outcome === 'dealer' ? g.dealer : (g.dealer + 2) % 4;
    g.turn = winner;
    g.drawn = 15;
    Object.assign(g.players[winner], {
      hand:[12,12,13,14,15,15,16,16,17,17,15], meld:[{kind:'peng', t:5}], ws:[15], ting:true,
    });
    g.turnActions = { discards:[15], an:[], bu:[], ting:{}, hu:true };
    act(r, winner, { type:'hu', turn:r.turnSeq }, now);
  }
  assert.equal(r.phase, 'result');
}

function api(r) {
  const storage = {
    get: () => structuredClone(r),
    cas(next, seq) {
      if (r.seq !== seq) return false;
      Object.assign(r, structuredClone(next));
      return true;
    },
  };
  return async (i, cmd) => {
    const url = cmd ? 'act' : 'state?code=' + r.code;
    const reply = await handleApi(new Request('https://test.invalid/api/' + url, {
      method: cmd ? 'POST' : 'GET',
      headers: { 'content-type':'application/json', authorization:'Bearer ' + r.seats[i].token },
      ...(cmd ? { body:JSON.stringify({ code:r.code, matchId:r.matchId, round:r.round, ...cmd }) } : {}),
    }), storage);
    return { status:reply.status, ...(await reply.json()) };
  };
}

test('连庄和无杠荒庄不占新庄位，第四家下庄才停一圈，下一圈续分且从首庄开始', async () => {
  for (let first = 0; first < 4; first++) {
    const r = table(first);
    const call = api(r);
    const hands = ['dealer','draw','other','kong','other','dealer','draw','other'];
    const positions = [1,1,1,2,3,4,4,4];
    for (const [index, outcome] of hands.entries()) {
      const position = positions[index], g = r.game;
      assert.equal(g.circle.number, 1);
      assert.equal(g.circle.position, position);
      assert.equal(g.dealer, (first + position - 1) % 4);
      const now = Date.now() - 60000;
      finish(r, outcome, now);
      assert(!g.matchFinal);
      assert.equal(g.circleEnd, index === hands.length - 1);
      const balances = g.result.after;
      if (!g.circleEnd) {
        assert.equal(g.continueAt, now + 6000);
        const seq = r.seq;
        const all = await Promise.all([0,1,2,3].map((i) => call(i)));
        assert.equal(r.seq, seq + 1);
        assert(all.every((reply) => reply.state.phase === 'roll' && reply.state.round === index + 2));
        assert.equal(r.game.turn, g.nextDealer);
        assert.deepEqual(r.game.previous.result.after, balances);
        assert(!JSON.stringify(r.game.previous).includes(r.seats[0].token));
        assert(!('previous' in r.game.previous));
        assert.deepEqual(r.seats.map((s) => s.score), balances);
        completeThrows(r);
      } else {
        assert.equal(g.continueAt, null);
        assert.equal((await call(0)).state.phase, 'result');
        await Promise.all([0,1,2].map((i) => call(i, {type:'ready', on:true})));
        assert.equal(r.phase, 'result');
        await call(1,{type:'ready',on:false});
        await call(3,{type:'ready',on:true});
        assert.equal(r.phase, 'result');
        await call(1,{type:'ready',on:true});
        assert.equal(r.phase, 'roll');
        assert.equal(r.game.circle.number, 2);
        assert.equal(r.game.circle.position, 1);
        assert.equal(r.game.dealer, first);
        assert.deepEqual(r.game.circle.before, balances);
        assert.deepEqual(r.seats.map((s) => s.score), balances);
      }
    }
  }
});

test('盘间未到时间不能抢开或准备；重连不重置倒计时，过期只进入掷骰，不替人操作', async () => {
  const r = table(1), call = api(r);
  finish(r, 'other', Date.now());
  const oldTurn = r.turnSeq;
  const until = r.game.continueAt;
  assert(until > Date.now());
  const initial = structuredClone(r);
  for (const type of ['ready','start','rematch','roll']) assert.equal((await call(0,{type,turn:oldTurn})).status,409);
  for (let i = 0; i < 4; i++) assert.equal((await call(i)).state.game.continueAt, until);
  assert.deepEqual(r, initial);
  r.game.continueAt = Date.now() - 1;
  const saved = JSON.parse(JSON.stringify(r));
  const resume = api(saved);
  await resume(0);
  assert.equal(saved.phase, 'roll');
  assert.equal(saved.game.dealer, 2);
  assert.equal(saved.game.opening, null);
  assert.equal(saved.game.wall.length, 136);
  assert.equal((await resume(2, {type:'roll',turn:oldTurn})).status,409);
  assert.equal(saved.game.opening, null);
});

test('清零立即结算，圈末未清零仍需四人同意才能退出，不能替换原桌成员', async () => {
  const r = table(0);
  [1,99,50,50].forEach((n,i) => r.seats[i].score = n);
  finish(r,'other',Date.now()-60000);
  assert(r.game.matchFinal);
  assert.equal(r.game.continueAt,null);
  assert.equal((await api(r)(1)).state.phase,'result');
  const q = table(1);
  q.game.circle.position = 4;
  finish(q,'other',Date.now()-60000);
  const call = api(q);
  assert.equal((await call(2,{type:'leave'})).status,409);
  assert.equal((await call(2,{type:'requestEnd',turn:q.turnSeq})).status,200);
  for (const i of [1,0,3]) assert.equal((await call(i,{type:'voteEnd',turn:q.turnSeq,on:true})).status,200);
  assert.equal((await call(2,{type:'leave'})).status,200);
  assert.equal((await call(0,{type:'ready',on:true})).status,409);
  assert.equal(q.phase,'result');
  assert.throws(()=>join(q,'路人'));
  assert.equal(view(q,0).game.result.players[2],'丙');
});

test('升级前已结算的首盘保持可查，玩家确认后按已知庄位继续，圈初积分不丢失', async () => {
  const r = table(0);
  finish(r, 'other', Date.now() - 120000);
  const receipt = structuredClone(r.game.result);
  delete r.game.circle;
  delete r.game.circleEnd;
  delete r.game.continueAt;
  const call = api(r);
  assert.equal((await call(0)).state.phase, 'result');
  assert.deepEqual(r.game.result, receipt);
  for (let i = 0; i < 4; i++) await call(i, {type:'ready',on:true});
  assert.equal(r.game.circle.position, 2);
  assert.equal(r.game.circle.firstRound, 1);
  assert.deepEqual(r.game.circle.before, receipt.before);
  assert.deepEqual(r.seats.map((s)=>s.score), receipt.after);
  assert.deepEqual(r.game.previous.result, receipt);
});
