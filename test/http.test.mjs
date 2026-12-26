import test from 'node:test';import assert from 'node:assert/strict';import {spawn} from 'node:child_process';import {mkdtemp,rm} from 'node:fs/promises';import os from 'node:os';import path from 'node:path';import {once} from 'node:events';
test('实际 HTTP：四个独立客户端建房/入座/准备/整局结算；断线刷新、服务进程重启、多端抢座、非法操作及隐私',async()=>{const dir=await mkdtemp(path.join(os.tmpdir(),'yuci-test-'));let proc,url;async function boot(){proc=spawn(process.execPath,[new URL('../server.mjs',import.meta.url).pathname],{env:{...process.env,PORT:'0',HOST:'127.0.0.1',YUCI_DATA:dir},stdio:['ignore','pipe','pipe']});await new Promise((yes,no)=>{proc.stdout.on('data',c=>{const m=c.toString().match(/localhost:(\d+)/);if(m){url='http://127.0.0.1:'+m[1];yes()}});proc.once('error',no);proc.once('exit',c=>no(Error('server exit '+c)))})}async function stop(){if(proc&&proc.exitCode===null){const done=once(proc,'exit');proc.kill();await done}}
async function call(op,p,token){const is=op.startsWith('state?');let res=await fetch(url+'/api/'+op,{method:is?'GET':'POST',headers:{'content-type':'application/json',...(token?{authorization:'Bearer '+token}:{})},...(!is?{body:JSON.stringify(p)}:{})});return [res.status,await res.json()]}
try{await boot();assert.equal((await fetch(url+'/')).status,200);const [cs,host]=await call('create',{name:'测试甲',cfg:{rounds:1}});assert.equal(cs,201);let code=host.state.code;
for(const file of ['tiles.mp3', 'mandarin-v2.mp3']){
const asset=await fetch(url+'/'+file);
assert.equal(asset.status,200);
assert.equal(asset.headers.get('content-type'),'audio/mpeg');
assert.deepEqual(new Uint8Array(await asset.arrayBuffer()).slice(0,3),new TextEncoder().encode('ID3'));
}
assert.deepEqual(await (await fetch(url+'/api/lan')).json(),{addresses:[]});
const waitingUrl=url+'/api/state?code='+code+'&since='+host.state.seq+'&wait=1';
assert.equal((await fetch(waitingUrl)).status,403);
const watch=fetch(waitingUrl,{headers:{authorization:'Bearer '+host.token},signal:AbortSignal.timeout(3500)});
const joins=await Promise.all([1,2,3,4].map(i=>call('join',{name:'测试'+i,code})));const wake=await watch;
assert.equal(wake.status,200);
const changed=(await wake.json()).state;
assert(changed.seq>host.state.seq);
assert.equal(changed.seat,0);
assert.equal(joins.filter(x=>x[0]===201).length,3);assert.equal(joins.filter(x=>x[0]===409).length,1);const seats=[host,...joins.filter(x=>x[0]===201).map(x=>x[1])].sort((a,b)=>a.state.seat-b.state.seat);assert.equal(new Set(seats.map(x=>x.token)).size,4);
const get=i=>call('state?code='+code,null,seats[i].token);const go=(i,type,ext={})=>call('act',{code,type,round:0,matchId:1,...ext},seats[i].token);assert.equal((await call('state?code='+code))[0],403);assert.equal((await go(1,'start'))[0],409);for(let i=1;i<=3;i++)assert.equal((await go(i,'ready'))[0],200);assert.equal((await go(0,'start'))[0],200);let s=(await get(0))[1].state;assert.equal(s.phase,'roll');
for(let n=0;n<6 && s.phase==='roll';n++){
 const turn=s.turnSeq,who=s.game.turn;
 assert(s.game.players.every(p=>p.n===0));
 assert.equal((await go((who+1)%4,'roll',{turn}))[0],409);
 await new Promise(done=>setTimeout(done,Math.max(0,s.game.rollReadyAt-Date.now()+20)));
 assert.equal((await go(who,'roll',{turn}))[0],200);
 assert.equal((await go(who,'roll',{turn}))[0],409);
 s=(await get(0))[1].state;
 if(n===0){await stop();await boot();assert.deepEqual((await get(0))[1].state,s)}
}
assert.equal(s.phase,'play');
assert.equal((await go(s.game.turn,'discard',{turn:s.turnSeq,tile:s.game.drawn}))[0],409);
await new Promise(done=>setTimeout(done,Math.max(0,s.game.playAt-Date.now()+20)));
let wrong=(s.game.turn+1)%4;assert.equal((await go(wrong,'discard',{turn:s.turnSeq,tile:0}))[0],409);
await stop();await boot();assert.deepEqual((await get(0))[1].state,s);for(let i=0;i<4;i++){let x=(await get(i))[1].state;assert.equal(x.game.players.filter(p=>p.tiles).length,1);assert(x.game.players[i].tiles)}
let steps=0,done=false;while(steps++<380){const all=await Promise.all([0,1,2,3].map(get));let views=all.map(x=>x[1].state);if(views[0].phase==='result'){assert(views.every(v=>JSON.stringify(v.game.result)===JSON.stringify(views[0].game.result)));assert.equal(views[0].game.result.delta.reduce((s,x)=>s+x,0),0);done=true;break}
let choices=[];for(let i=0;i<4;i++){let v=views[i],g=v.game;if(g.claims?.options.length){let a=g.claims.options;choices.push(go(i,a.includes('hu')?'hu':a.includes('gang')?'gang':a.includes('peng')?'peng':'pass',{turn:v.turnSeq}))}else if(!g.claims&&g.actions){let a=g.actions,ts=Object.keys(a.ting);choices.push(go(i,a.hu?'hu':ts.length?'ting':'discard',{turn:v.turnSeq,tile:ts.length?+ts[0]:a.discards[0]}))}}
const res=await Promise.all(choices);assert(choices.length);assert(res.every(([k])=>k===200))}assert(done);console.log('四 HTTP 玩家共同到达结算，交互循环',steps)}finally{await stop();await rm(dir,{recursive:true,force:true})}});

