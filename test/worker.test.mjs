import { test } from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import {DatabaseSync} from 'node:sqlite';import {execFileSync} from 'node:child_process';import {room,join,start,view,updateRoom} from '../engine.mjs';
test('本地与部署一致的打包 Worker + 真 SQLite：四席并发、绑定查询、更新可见性、重连及隐私', async()=>{const root=new URL('..',import.meta.url);execFileSync(process.execPath,['build.mjs'],{cwd:root});const {default:worker}=await import(new URL('../dist/server/index.js',import.meta.url));const db=new DatabaseSync(':memory:');db.exec(fs.readFileSync(new URL('../drizzle/0000_yuci_rooms.sql',import.meta.url),'utf8'));const env={DB:{prepare(q){const st=db.prepare(q);let args=[];return{bind(...p){args=p;return this},async first(){return st.get(...args)},async run(){return {meta:{changes:st.run(...args).changes}}}}}}};async function api(op,b,t){const get=op.startsWith('state?');const req=new Request('https://localhost.test/api/'+op,{method:get?'GET':'POST',headers:{'content-type':'application/json',...(t?{authorization:'Bearer '+t}:{})},...(!get?{body:JSON.stringify(b)}:{})});const res=await worker.fetch(req,env);return{status:res.status,...await res.json()}}const host=await api('create',{name:'东家'});assert.equal(host.status,201);assert.equal(host.state.cfg.preset,'classic');assert(!Object.hasOwn(host.state.cfg,'strict'));const code=host.state.code;const others=await Promise.all([1,2,3].map(i=>api('join',{code,name:'朋友'+i})));assert.equal(others.filter(x=>x.status===201).length,3);assert.equal(new Set(others.map(x=>x.state.seat)).size,3);await Promise.all(others.map(x=>api('act',{code,type:'ready',matchId:1,round:0},x.token)));const first=await api('act',{code,type:'start',matchId:1,round:0},host.token);assert.equal(first.state.phase,'roll');
const players=[host,...others];
let frame=first.state;
for(let n=0;n<6 && frame.phase==='roll';n++){
 const actor=players.find(p=>p.state.seat===frame.game.turn);
 const cmd={code,type:'roll',turn:frame.turnSeq};
 await new Promise(done=>setTimeout(done,Math.max(0,frame.game.rollReadyAt-Date.now()+20)));
 const race=await Promise.all([api('act',cmd,actor.token),api('act',cmd,actor.token)]);
 assert.deepEqual(race.map(v=>v.status).sort(),[200,409]);
 frame=race.find(v=>v.status===200).state;
}
assert.equal(frame.phase,'play');
assert.equal(frame.game.wallCount,83);
for(const x of [host,...others]){const got=await api('state?code='+code,null,x.token);assert.equal(got.status,200);assert.equal(got.state.game.players.filter(p=>p.tiles).length,1);assert(got.state.game.players[x.state.seat].tiles.length>=13)}for(const asset of ['/','/client.js','/lobby.webp','/table.webp','/hero-v2.webp','/arena-v2.webp','/portrait-0.webp','/portrait-1.webp','/portrait-2.webp','/portrait-3.webp'])assert.equal((await worker.fetch(new Request('https://localhost.test'+asset),env)).status,200);for(const [name,mime] of [['sunset.webp','image/webp'],['players.webp','image/webp'],['entry.webp','image/webp'],['crane.webp','image/webp'],['avatar.webp','image/webp'],['brush.woff','font/woff'],['tiles.mp3','audio/mpeg'],['chimes.mp3','audio/mpeg'],['moon.mp3','audio/mpeg'],['festival.mp3','audio/mpeg'],['dice.mp3','audio/mpeg'],
 ['mandarin-v2.mp3','audio/mpeg'],
 ['draw-hand.webp','image/webp'],['draw-scholar.webp','image/webp'],['wall-night.webp','image/webp'],
 ['wall.js','text/javascript;charset=utf-8'],['ceremony.js','text/javascript;charset=utf-8'],['casting.js','text/javascript;charset=utf-8'],['score-sheet.js','text/javascript;charset=utf-8']]){
 const res=await worker.fetch(new Request('https://localhost.test/'+name),env);
 assert.equal(res.status,200);
 assert.equal(res.headers.get('content-type'),mime);
 assert(Buffer.from(await res.arrayBuffer()).equals(fs.readFileSync(new URL('../public/'+name,import.meta.url))),name+' 二进制有变化')
}
const practice=await api('practice',{name:'试打'});
assert.equal(practice.status,201);
assert.equal(practice.state.practice,true);
assert.equal(practice.state.seats.filter(p=>p.bot).length,3);
assert.equal((await api('join',{code:practice.state.code})).status,409);
const pin=crypto.randomUUID().slice(-12);
const privateRoom=await api('create',{password:pin,name:'东家'});
assert.equal(privateRoom.status,201);
assert(privateRoom.state.locked);
const protectedCode=privateRoom.state.code;
assert.equal((await api('join',{code:protectedCode})).status,403);
assert.equal((await api('join',{code:protectedCode,password:pin})).status,201);
db.close()});
test('四个真人均拒绝旧版代打指令，超时不能代打，视图不再暴露旧字段',()=>{const r=room('118899','甲',{},0);for(let i=1;i<4;i++)join(r,'家'+i);r.seats.forEach(s=>s.ready=true);start(r,0);const before=structuredClone(r);for(let i=0;i<4;i++){assert.throws(()=>updateRoom(r,i,{type:'trust',matchId:1,round:1,on:true},1),/本人手动/);assert(view(r,i).seats.every(s=>!Object.hasOwn(s,'auto')))}assert.deepEqual(r,before)});

