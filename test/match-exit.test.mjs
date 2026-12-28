import test from 'node:test';
import assert from 'node:assert/strict';
import { room, join, start, view } from '../engine.mjs';
import { completeThrows } from './deal-round.mjs';
import { handleApi } from '../app-api.mjs';

const code = '611234';
const names = ['甲', '乙', '丙', '丁'];
function fixture(phase = 'play') {
  const r = room(code, names[0]);
  names.slice(1).forEach(n => join(r, n));
  r.seats.forEach((p, i) => { p.ready = true; p.guestId = 'Q000000000' + i; });
  if (phase !== 'lobby') start(r, 0);
  if (phase === 'play') completeThrows(r, () => 0, 0);
  return r;
}
function server(r) {
  let saved = structuredClone(r);
  const tokens = r.seats.map(s => s.token);
  const store = {
    get: () => structuredClone(saved),
    cas(next, old) {
      if (saved.seq !== old) return false;
      saved = structuredClone(next);
      return true;
    },
  };
  async function call(i, cmd, op = cmd ? 'act' : 'state') {
    const get = op === 'state';
    const response = await handleApi(new Request('https://mahjong.test/api/' + op + (get ? '?code=' + code : ''), {
      method: get ? 'GET' : 'POST',
      headers: { 'content-type': 'application/json', authorization: 'Bearer ' + tokens[i] },
      ...(get ? {} : { body: JSON.stringify({ code, matchId: saved.matchId, round: saved.round, ...cmd }) }),
    }), store);
    return { status: response.status, ...await response.json() };
  }
  return { call, snapshot: store.get };
}
test('四个独立凭证：断线读回同一手牌；不确认不退；一人确认后立即腾座，新玩家不继承分数或手牌', async () => {
  const r = fixture();
  r.seats.forEach((s, i) => { s.score = [70, 30, 50, 50][i]; });
  const { call, snapshot } = server(r);
  assert.deepEqual((await call(3)).state.game.players[3].tiles, r.game.players[3].hand);
  assert.equal((await call(3, { type:'leave' })).status, 409);
  assert.equal((await call(1, { type:'requestEnd', turn:r.turnSeq })).status, 409);
  assert.equal((await call(1, { type:'voteEnd', on:true, turn:r.turnSeq })).status, 409);
  assert.deepEqual(snapshot(), r);
  // Seat 3 never responds to the leaver. A duplicate request commits just once.
  const left = await Promise.all([0, 0].map(i => call(i, { type:'leave', confirmed:true })));
  assert.deepEqual(left.map(x => x.status).sort(), [200,403]);
  assert.deepEqual(left.find(x=>x.status===200), {status:200, left:true});
  assert.equal((await call(0)).status,403);
  for (const seat of [1,2,3]) {
    const s = (await call(seat)).state;
    assert.equal(s.phase,'lobby');
    assert.equal(s.host,1);
    assert.equal(s.seats[0],null);
    assert.equal(s.game,undefined);
    assert.match(s.roomNotice,/甲已退出/);
    assert(s.seats.slice(1).every(p=>p.score===50 && !p.ready));
  }
  assert.equal(snapshot().history,undefined);
  assert.equal((await call(1,{type:'discard',turn:r.turnSeq,tile:2})).status,409);
  const replacement = await call(0,{name:'戊'},'join');
  assert.equal(replacement.status,201);
  assert.equal(replacement.state.seat,0);
  assert.notEqual(replacement.token,r.seats[0].token);
  assert.equal((await call(0)).status,403);
});
test('等待室和掷骰阶段都能确认退出；旧版未决投票升级后不阻塞，已完成结算仍可看',async()=>{
  for (const phase of ['lobby','roll','play']) {
    const r=fixture(phase);
    if (phase!=='lobby') r.endVote={by:2,yes:[2,1]};
    const {call}=server(r);
    const s=(await call(0)).state;
    assert(!('endVote' in s));
    assert.deepEqual((await call(1,{type:'leave',confirmed:true})),{status:200,left:true});
    assert.equal((await call(1)).status,403);
    assert.equal((await call(0)).state.phase,'lobby');
  }
  const r=fixture();
  r.game.agreement={players:names,avatars:[0,1,2,3],after:[65,45,50,40],hands:3};
  r.game.matchFinal=true; r.phase='result';
  const {call}=server(r);
  const before=(await call(0)).state.game.scoreboard;
  await call(2,{type:'leave',confirmed:true});
  assert.deepEqual((await call(0)).state.game.scoreboard,before);
  assert.equal((await call(2)).status,403);
});
test('旧版并发应牌窗口下，四个客户端只能获悉自己的动作，直到真正碰牌才公开',async()=>{
  const r=fixture(), g=r.game;
  g.players[0].river.push({t:2,hidden:false,taken:false,turn:r.turnSeq});
  g.last={seat:0,t:2};
  g.players[1].hand=[2,2,5]; g.players[2].hand=[2,7];
  g.claims={from:0,t:2,rob:false,opts:{1:['peng'],2:['hu']},replies:{},pending:[],id:r.turnSeq,since:0};
  g.turn=0; g.playAt=0;
  const {call}=server(r);
  for (const seat of [0,1,2,3]) {
    const s=(await call(seat)).state;
    assert.equal(s.game.turn,null);
    assert.equal(s.game.actions,null);
    assert(!('waitingFor' in s.game.claims));
    assert.deepEqual(s.game.claims.options,seat===1?['peng']:seat===2?['hu']:[]);
    if (seat===0 || seat===3) assert.deepEqual(s.game.claims,{options:[]});
  }
  const chosen=await call(1,{type:'peng',turn:r.turnSeq});
  assert.equal(chosen.state.game.claims.responded,true);
  assert.deepEqual((await call(3)).state.game.claims,{options:[]});
  assert.equal((await call(3)).state.game.players[1].meld.length,0);
  await call(2,{type:'pass',turn:r.turnSeq});
  const resolved=(await call(3)).state;
  assert.equal(resolved.game.claims,null);
  assert.equal(resolved.game.players[1].meld[0].kind,'peng');
  assert.equal(resolved.game.turn,1);
});
