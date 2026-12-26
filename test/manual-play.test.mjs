import {dealRound} from './deal-round.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {room,join,start,act,view,migrateRoom,updateRoom} from '../engine.mjs';
import {handleApi} from '../app-api.mjs';

const seeded=()=>{let seed=123;return n=>(seed=(Math.imul(seed,1664525)+1013904223)>>>0)%n};
function table(){const r=room('731521','甲',{},0);for(let j=1;j<4;j++)join(r,'家'+j);r.seats.forEach(s=>s.ready=true);dealRound(r,1000,seeded());return r}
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
 for(let i=0;i<4;i++)view(r,i);
 assert.deepEqual(r,before);
 move(r,3,'peng');move(r,2,'hu');assert.equal(r.phase,'play');
 move(r,1,'hu');assert.equal(r.game.result.winner,1);assert.equal(r.game.result.after.reduce((a,b)=>a+b,0),400);
});
test('旧V5保存的进行中auto字段全部移除、过期短计时恢复为提示，不动身份、牌和积分',()=>{
 const r=table();claim(r);delete r.manualPlayVersion;
 for(const s of r.seats)s.auto=true;
 const hand=structuredClone(r.game.players),balances=r.seats.map(s=>s.score),tokens=r.seats.map(s=>s.token),q=structuredClone(r.game.claims);
 assert.equal(migrateRoom(r,25000),true);assert.equal(migrateRoom(r,25001),false);
 assert(r.seats.every(s=>!Object.hasOwn(s,'auto')));
 assert.deepEqual(r.game.players,hand);assert.deepEqual(r.game.claims,q);
 assert.deepEqual(r.seats.map(s=>s.token),tokens);assert.deepEqual(r.seats.map(s=>s.score),balances);
 move(r,1,'hu');move(r,2,'pass');move(r,3,'pass');assert.equal(r.game.result.winner,1);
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
 const [status,v]=await call(turn,{type:'discard',turn:saved.turnSeq,tile:saved.game.drawn});assert.equal(status,200);assert(v.state.turnSeq>s.turnSeq||v.state.phase==='result');
 assert.equal(saved.seats.reduce((a,b)=>a+b.score,0),400);
});
const request=(op,body,token)=>new Request('https://game.invalid/api/'+op,{
 method:body?'POST':'GET', headers:{'content-type':'application/json',...(token?{authorization:'Bearer '+token}:{})},
 ...(body?{body:JSON.stringify(body)}:{})
});

test('四位真人凭证缺一不可，同一凭证或旧版电脑席都不能开局',()=>{
 const r=room('712334','房主');
 for(let i=0;i<3;i++){
   r.seats[i].ready=true;
   assert.throws(()=>start(r),/四位/);
   join(r,'朋友'+i)
 }
 r.seats[3].ready=true;
 const token=r.seats[3].token;
 r.seats[3].token=r.seats[2].token;
 assert.throws(()=>start(r),/四位/);
 r.seats[3].token=token;
 r.seats[3].bot=true;
 assert.throws(()=>start(r),/四位/);
 delete r.seats[3].bot;
 start(r);
 for(let i=0;i<4;i++)assert(view(r,i).seats.every(p=>!('bot' in p)&&!('auto' in p)));
});

test('旧版练习和补位命令均明确拒绝，不能把旧电脑房冒充真人桌或修改原局',async()=>{
 const r=room('811206','甲');
 const store={get:()=>structuredClone(r),cas:()=>assert.fail('拒绝操作不能落库')};
 for(const body of [{practice:true},{bot:true},{auto:true},{bots:true}]){
  assert.equal((await handleApi(request('create',body),store)).status,409);
 }
 const command={type:'bots',code:r.code,matchId:1,round:0};
 assert.equal((await handleApi(request('act',command,r.seats[0].token),store)).status,409);
 r.seats[1]={bot:true,token:'',ready:true,score:100};
 for(const req of [request('state?code='+r.code,null,r.seats[0].token),request('join',{code:r.code}),request('act',command,r.seats[0].token)]){
  assert.equal((await handleApi(req,store)).status,410);
 }
});
test('超过应牌时限后四端轮询均无代过、代胡，下一位本人仍能确认',async()=>{
 const r=table();claim(r);r.updated=Date.now();
 const store={get:()=>structuredClone(r),cas:()=>assert.fail('查看桌面不能推进对局')};
 for(let i=0;i<4;i++){
  const res=await handleApi(request('state?code='+r.code,null,r.seats[i].token),store);
  assert.equal(res.status,200);
  const {state}=await res.json();
  assert.equal(state.phase,'play');
  assert.deepEqual(state.game.claims.options,r.game.claims.opts[i]||[]);
 }
 move(r,3,'pass');move(r,1,'hu');move(r,2,'pass');assert.equal(r.game.result.winner,1);
});
test('上架牌四个视角一致暗扣，不能报出牌名，留墩和实际墙张数分开',()=>{
 const r=table(),g=r.game,i=g.turn,t=8;
 g.players[i].hand=[0,1,31,31,t];
 g.players[i].meld=[27,28,29].map(t=>({kind:'peng',t}));
 g.turnActions={discards:[t],ting:{[t]:[2]},hu:false,an:[],bu:[]};
 act(r,i,{type:'ting',turn:r.turnSeq,tile:t});
 for(let k=0;k<4;k++){
   const v=view(r,k);
   assert.equal(v.game.players[i].river[0].t,-1);
   assert.equal(v.game.last.t,-1);
   assert.equal(v.game.wallCount,g.wall.length);
   assert.equal(v.game.wallCount-v.game.left,14);
   assert.equal(v.game.claims,null);
 }
});
