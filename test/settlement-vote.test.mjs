import test from 'node:test';
import assert from 'node:assert/strict';
import { room, join, act, start, updateRoom, advanceIfReady, view } from '../engine.mjs';
import { completeThrows } from './deal-round.mjs';
import { createPractice } from '../practice.mjs';
import { handleApi } from '../app-api.mjs';

function table() {
  const r = room('611234', '甲');
  for (const n of ['乙', '丙', '丁']) join(r, n);
  r.seats.forEach((p,i) => { p.ready = true; p.guestId = 'Q000000000'+i; });
  start(r);
  return r;
}
function send(r,i,type,on,turn=r.turnSeq) {
  updateRoom(r,i,{matchId:r.matchId,round:r.round,turn,type,on});
  advanceIfReady(r,Date.now());
}
test('发起不离席，三人都同意才结算，结算不泄露未完成的手牌，继续须再次全员确认',()=>{
  const r=table();
  completeThrows(r,()=>0,3);
  r.seats.forEach((s,i)=>s.score=[87,42,29,42][i]);
  const ids=r.seats.map(p=>p.guestId);
  send(r,1,'requestEnd');
  const id=r.turnSeq;
  assert.deepEqual(view(r,3).endVote,{by:1,yes:[1]});
  assert.throws(()=>send(r,1,'leave'));
  assert.throws(()=>send(r,1,'voteEnd',true));
  assert.throws(()=>send(r,0,'voteEnd','false'));
  assert.throws(()=>send(r,3,'discard'));
  assert.throws(()=>act(r,3,{type:'discard',turn:id,tile:r.game.drawn}));
  send(r,0,'voteEnd',true);
  send(r,3,'voteEnd',true);
  assert(!r.game.matchFinal && r.seats.every(Boolean));
  send(r,2,'voteEnd',true);
  assert.equal(r.phase,'result');
  assert.equal(r.game.matchFinal,true);
  assert(r.seats.every(s=>!s.ready));
  assert.throws(()=>send(r,2,'voteEnd',true,id));
  assert.equal(r.history.length,1);
  const s=view(r,0);
  assert.equal(s.endVote,undefined);
  assert(s.game.agreement);
  assert.equal(s.game.scoreboard.live,null);
  assert.deepEqual(s.game.scoreboard.totals,[37,-8,-21,-8]);
  assert(!('players' in s.game));
  assert(!JSON.stringify(s).includes(r.seats[1].token));
  for(const i of [0,2,3])send(r,i,'rematch',true);
  assert.equal(r.phase,'result');
  send(r,1,'rematch',true);
  assert.equal(r.phase,'roll');
  assert.equal(r.matchId,2);
  assert.equal(r.history.length,1);
  assert.deepEqual(r.seats.map(p=>p.score),[50,50,50,50]);
  assert.deepEqual(r.seats.map(p=>p.guestId),r.order.map(i=>ids[i]));
});

test('撤回或有人拒绝保留原牌和行动人，断线恢复投票，拒绝过期投票',()=>{
  let r=table();
  const old=structuredClone(r.game);
  send(r,0,'requestEnd');
  const vote=r.turnSeq;
  send(r,1,'voteEnd',true);
  r=JSON.parse(JSON.stringify(r));
  assert.deepEqual(view(r,3).endVote.yes,[0,1]);
  assert.throws(()=>send(r,0,'roll'));
  send(r,2,'voteEnd',false);
  assert.deepEqual(r.game,old);
  assert.equal(r.history,undefined);
  send(r,0,'requestEnd');
  assert.throws(()=>send(r,3,'voteEnd',true,vote));
  send(r,0,'voteEnd',false);
  assert.deepEqual(r.game,old);
  assert.throws(()=>send(createPractice('644445','甲'),0,'requestEnd'));
});
test('定庄前也可全票结束，退出后其余人能看同一份结算，不能再原桌重开',()=>{
  const r=table();
  send(r,3,'requestEnd');
  for(const i of [0,1,2])send(r,i,'voteEnd',true);
  assert.deepEqual(view(r,3).game.scoreboard.totals,[0,0,0,0]);
  const bill=view(r,1).game.scoreboard;
  send(r,0,'leave');
  assert.deepEqual(view(r,1).game.scoreboard,bill);
  assert.throws(()=>send(r,1,'rematch',true));
});

test('盘间全票结算不会自动跳到下一盘，最后投票重发只结算一次',async()=>{
  const r=table();
  completeThrows(r,()=>0,0);
  const g=r.game;
  g.wall.length=0;
  for(const p of g.players) p.hand=[];
  g.players[0].hand=[2];
  g.drawn=2;
  g.turnActions={discards:[2],hu:false,an:[],bu:[],ting:{}};
  act(r,0,{turn:r.turnSeq,type:'discard',tile:2});
  assert(g.continueAt);
  send(r,2,'requestEnd');
  send(r,0,'voteEnd',true);
  send(r,1,'voteEnd',true);
  g.continueAt=Date.now()-100;
  let current=structuredClone(r);
  const store={get:()=>structuredClone(current),cas:(next,seq)=>{
    if(current.seq!==seq)return false;
    current=structuredClone(next);
    return true;
  }};
  const call=b=>handleApi(new Request('https://test.invalid/api/'+(b?'act':'state?code='+r.code),{
    method:b?'POST':'GET',headers:{authorization:'Bearer '+r.seats[3].token,'content-type':'application/json'},
    body:b?JSON.stringify({code:r.code,turn:r.turnSeq,matchId:1,round:1,type:'voteEnd',on:true}):undefined,
  }),store);
  assert.equal((await (await call(false)).json()).state.round,1);
  const res=await Promise.all([call(true),call(true)]);
  assert.deepEqual(res.map(a=>a.status).sort(),[200,409]);
  assert.equal(current.history.length,1);
  assert.equal(current.game.continueAt,null);
  assert(current.seats.every(s=>!s.ready));
});
