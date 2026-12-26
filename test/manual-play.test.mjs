import test from 'node:test';
import assert from 'node:assert/strict';
import {room,join,start,addBot,act,tick,view,migrateRoom,autoMove,updateRoom} from '../engine.mjs';
import {handleApi} from '../app-api.mjs';

const seeded=()=>{let seed=123;return n=>(seed=(Math.imul(seed,1664525)+1013904223)>>>0)%n};
function table(bots=0){const r=room('731521','甲',{},0);for(let j=1;j<4-bots;j++)join(r,'家'+j);for(let j=0;j<bots;j++)addBot(r);r.seats.forEach(s=>s.ready=true);start(r,1000,seeded());return r}
const move=(r,i,type,now=10000000)=>updateRoom(r,i,{type,matchId:r.matchId,round:r.round,turn:r.turnSeq},now);
function claim(r){
 const g=r.game;
 g.turn=0;g.players[0].ting=false;g.players[0].river=[{t:2,hidden:false,taken:false}];
 g.claims={from:0,t:2,rob:false,opts:{1:['hu'],2:['hu'],3:['peng']},replies:{},since:1000};
 g.due=16000;g.turnActions=null;
 for(const i of [1,2])Object.assign(g.players[i],{ting:true,dead:false,ws:[2],hand:[0,1,31,31],meld:[27,28,29].map(t=>({kind:'peng',t}))});
 g.players[3].hand.push(2,2);
}
test('过期的真人应牌窗口等所有本人，不能自动胡/过/碰，迟到应牌仍按原有优先级',()=>{
 const r=table();claim(r);const before=structuredClone(r);
 for(const n of [16001,99999999])assert.equal(tick(r,n),false);
 assert.deepEqual(r,before);
 move(r,3,'peng');move(r,2,'hu');assert.equal(r.phase,'play');
 move(r,1,'hu');assert.equal(r.game.result.winner,1);assert.equal(r.game.result.after.reduce((a,b)=>a+b,0),400);
});
test('混合房间只有主动补齐的电脑应牌，真人候选胡仍保留，实际本人可过且不能被电脑接席',()=>{
 const r=table(1);claim(r);
 assert(r.seats[3].bot);assert.equal(tick(r,1000000),true);assert.equal(r.game.claims.replies[3],'peng');
 assert.equal(r.game.claims.replies[1],undefined);assert.equal(r.game.claims.replies[2],undefined);
 assert.equal(tick(r,2000000),false);
 move(r,1,'pass');move(r,2,'hu');assert.equal(r.game.result.winner,2);
 assert.throws(()=>addBot(r));
});
test('旧V5保存的进行中auto字段全部移除、过期短计时恢复为提示，不动身份、牌和积分',()=>{
 const r=table();claim(r);delete r.manualPlayVersion;
 for(const s of r.seats)s.auto=true;
 const hand=structuredClone(r.game.players),balances=r.seats.map(s=>s.score),tokens=r.seats.map(s=>s.token),q=structuredClone(r.game.claims);
 assert.equal(migrateRoom(r,25000),true);assert.equal(migrateRoom(r,25001),false);
 assert(r.seats.every(s=>!Object.hasOwn(s,'auto')));
 assert.deepEqual(r.game.players,hand);assert.deepEqual(r.game.claims,q);
 assert.deepEqual(r.seats.map(s=>s.token),tokens);assert.deepEqual(r.seats.map(s=>s.score),balances);
 assert.equal(tick(r,1e8),false);move(r,1,'hu');move(r,2,'pass');move(r,3,'pass');assert.equal(r.game.result.winner,1);
});
test('旧客户端trust API失败；无操作超时轮询无状态变化，四席原凭证刷新后手动出牌',async()=>{
 let saved=table();delete saved.manualPlayVersion;const now=Date.now();saved.created=saved.updated=now-100000;saved.game.due=now-60000;saved.seats.forEach(s=>s.auto=true);
 const tokens=saved.seats.map(s=>s.token);const store={get:async()=>structuredClone(saved),cas:async(r,old)=>{if(saved.seq!==old)return false;saved=structuredClone(r);return true}};
 async function call(i,b){
  const res=await handleApi(new Request('http://test.invalid/api/'+(b?'act':'state?code='+saved.code),{method:b?'POST':'GET',headers:{authorization:'Bearer '+tokens[i],'content-type':'application/json'},...(b?{body:JSON.stringify({code:saved.code,matchId:1,round:1,...b})}:{})}),store);
  return [res.status,await res.json()];
 }
 const before=structuredClone(saved.game.players);const turn=saved.game.turn;
 const state=await call(turn);assert.equal(state[0],200);assert.deepEqual(saved.game.players,before);
 let s=structuredClone(saved);assert.equal((await call(turn,{type:'trust',on:true}))[0],409);assert.deepEqual(saved,s);
 saved.game.due=Date.now()-99999;
 s=structuredClone(saved);
 for(let i=0;i<4;i++){const [status,v]=await call(i);assert.equal(status,200);assert.equal(v.state.game.players.filter(p=>p.tiles).length,1);assert(v.state.seats.every(p=>!Object.hasOwn(p,'auto')))}
 assert.deepEqual(saved,s);
 const [status,v]=await call(turn,autoMove(saved,turn));assert.equal(status,200);assert(v.state.turnSeq>s.turnSeq||v.state.phase==='result');
 assert.equal(saved.seats.reduce((a,b)=>a+b.score,0),400);
});
test('明确选择的单人练习保留，电脑能出牌，但任意长的时间不会自动操作真人',()=>{
 const r=table(3);let n=0;while(r.phase==='play'&&(r.game.claims?r.game.claims.opts[0]===undefined||r.game.claims.replies[0]:r.game.turn!==0)&&n++<40)tick(r,1000000+n*1000);
 assert(n<40);if(r.phase==='play'){const before=structuredClone(r);assert.equal(tick(r,999999999),false);assert.deepEqual(r,before)}
});
