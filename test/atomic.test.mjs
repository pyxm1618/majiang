import {dealRound} from './deal-round.mjs';
// The fixture is test-only; production exposes no seed/score mutation API.
import test from 'node:test';import assert from 'node:assert/strict';import {DatabaseSync} from 'node:sqlite';import fs from 'node:fs';import {execFileSync} from 'node:child_process';
import {room,join} from '../engine.mjs';
test('已打包 Worker + 真实SQLite：重复胡、并发四端、断线重取、同房同时重开与旧请求均不产生第二笔',async()=>{
 const root=new URL('..',import.meta.url);execFileSync(process.execPath,['build.mjs'],{cwd:root});const worker=(await import('../dist/server/index.js')).default;
 const db=new DatabaseSync(':memory:');db.exec(fs.readFileSync(new URL('../drizzle/0000_yuci_rooms.sql',import.meta.url),'utf8'));const env={DB:{prepare(q){let st=db.prepare(q),args=[];return{bind(...p){args=p;return this},async first(){return st.get(...args)},async run(){return{meta:{changes:st.run(...args).changes}}}}}}};
 const r=room('622233','甲');for(const name of ['乙','丙','丁'])join(r,name);r.seats.forEach(s=>s.ready=true);dealRound(r);const g=r.game;g.dealer=g.turn=0;g.drawn=13;g.players[0]={...g.players[0],hand:[12,12,12,13,13],meld:[1,3,10].map(t=>({kind:'peng',t})),ting:true,dead:false,ws:[13],afterKong:false};g.turnActions={discards:[13],hu:true,an:[],bu:[],ting:{}};[145,5,150,100].forEach((n,i)=>r.seats[i].score=n);
 db.prepare('INSERT INTO yuci_rooms(code,ver,touched,data) VALUES(?,?,?,?)').run(r.code,r.seq,r.updated,JSON.stringify(r));
 async function call(i,type,extra={}){const headers={authorization:'Bearer '+r.seats[i].token,'content-type':'application/json'},op=type?'act':'state?code='+r.code;const req=new Request('https://unit.test/api/'+op,{headers,method:type?'POST':'GET',...(type?{body:JSON.stringify({code:r.code,type,turn:r.turnSeq,matchId:1,round:1,...extra})}:{})});const res=await worker.fetch(req,env);return {status:res.status,...await res.json()}}
 const doubles=await Promise.all([call(0,'hu'),call(0,'hu')]);assert.deepEqual(doubles.map(a=>a.status).sort(),[200,409]);
 const states=await Promise.all([0,1,2,3].map(i=>call(i)));assert(states.every(a=>a.status===200&&a.state.matchFinal));const result=states[0].state.game.result;assert.deepEqual(result.after,[186,0,132,82]);for(const a of states)assert.deepEqual(a.state.game.result,result);
 assert.equal((await call(0,'start')).status,409);assert.equal((await call(0,'restart')).status,409);assert.deepEqual((await Promise.all([1,2,3].map(i=>call(i,'rematch')))).map(a=>a.status),[200,200,200]);
 assert.deepEqual((await Promise.all([call(0,'restart'),call(0,'restart')])).map(a=>a.status).sort(),[200,409]);const fresh=await Promise.all([0,1,2,3].map(i=>call(i)));for(const a of fresh){assert.deepEqual(a.state.seats.map(s=>s.score),[100,100,100,100]);assert.equal(a.state.round,1);assert.equal(a.state.matchId,2);assert.equal(a.state.phase,'roll');assert.equal(a.state.game.wallCount,136);assert.equal(a.state.game.opening,null)}
 assert.equal((await call(1,'rematch')).status,409);assert.equal((await call(0,'hu')).status,409);db.close();
});
