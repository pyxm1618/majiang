// Four independent real browsers, real local Node HTTP, isolated synthetic saved rooms.
// Fixture construction sets deterministic preconditions; all tested plays and network
// transitions then go through the ordinary product UI, not directly through the engine.
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {mkdtemp,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join as pathJoin} from 'node:path';
import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
import {room,join,view} from '../engine.mjs';
import {tileWall,counts} from '../rules.mjs';
import {dealRound} from '../test/deal-round.mjs';
const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_CORE_PATH||'playwright-core');
const data=await mkdtemp(pathJoin(tmpdir(),'yuci-round-browser-'));
const seeded=seed=>n=>(seed=(Math.imul(seed,1664525)+1013904223)>>>0)%n;
const players=['东','南','西','北'];
function table(code, dealer, seed) {
  const r=room(code,players[0]);players.slice(1).forEach(name=>join(r,name));
  r.seats.forEach(p=>p.ready=true);
  dealRound(r,Date.now()-60_000,seeded(seed),dealer);
  return r;
}
function allTiles(g){
  return [...g.wall,...g.players.flatMap(p=>[...p.hand,...p.meld.flatMap(m=>Array(m.kind==='peng'?3:4).fill(m.t))])];
}
let kong;
for(let seed=1;seed<1000;seed++){
  const r=table('810001',0,seed);
  if(r.game.turnActions.an.length){kong=r;break}
}
assert(kong,'No seeded legal concealed kong fixture');
assert.deepEqual(counts(allTiles(kong.game)),Array(34).fill(4));
const tile=kong.game.turnActions.an[0], who=kong.game.turn;
function lastDealer(code,final) {
  const r=table(code,3,10),g=r.game;
  r.round=4;r.openingDealer=0;g.circle.position=4;
  const winner=2;
  Object.assign(g.players[winner],{hand:[0,1,2,31,31],ws:[2],ting:true,meld:[27,28,29].map(t=>({kind:'peng',t}))});
  const pool=tileWall(seeded(76));
  for(const t of [...g.players[winner].hand,...g.players[winner].meld.flatMap(m=>Array(3).fill(m.t))]){
    const i=pool.indexOf(t);assert(i>=0);pool.splice(i,1);
  }
  for(const i of [0,1,3])g.players[i].hand=pool.splice(0,13);
  g.wall=pool;g.turn=winner;g.drawn=2;g.turnActions={hu:true,ting:{},discards:[2],an:[],bu:[]};
  if(final)[1,99,50,50].forEach((n,i)=>r.seats[i].score=n);
  g.circle.before=r.seats.map(p=>p.score);
  r.seats.forEach(p=>p.ready=false);
  assert.deepEqual(counts(allTiles(g)),Array(34).fill(4));
  return r;
}
const circle=lastDealer('810002',false),final=lastDealer('810003',true);
for(const r of [kong,circle,final])await writeFile(pathJoin(data,r.code+'.json'),JSON.stringify(r),{mode:0o600});
const env={...process.env,PORT:'0',HOST:'127.0.0.1',YUCI_DATA:data};
for(const key of ['VOICE_ENABLED','VOICE_STUN_URLS','VOICE_TURN_URLS','VOICE_TURN_SECRET'])delete env[key];
const server=spawn(process.execPath,[new URL('../server.mjs',import.meta.url).pathname],{env,stdio:['ignore','pipe','pipe']});
let browser;
try {
  const url=await new Promise((ok,no)=>{
    server.stdout.on('data',d=>{const m=String(d).match(/localhost:(\d+)/);if(m)ok('http://127.0.0.1:'+m[1])});
    server.once('error',no);server.once('exit',()=>no(Error('server exited')));
  });
  browser=await chromium.launch({executablePath:process.env.CHROME_PATH||undefined,args:['--use-fake-device-for-media-stream','--mute-audio','--disable-background-networking']});
  const errors=[],acts=[];
  async function four(r) {
    const pages=await Promise.all(r.seats.map(async (person,seat)=>{
      const ctx=await browser.newContext({viewport:seat%2?{width:420,height:900}:{width:1060,height:680},reducedMotion:'reduce'});
      await ctx.grantPermissions(['microphone'],{origin:url});
      const p=await ctx.newPage();
      p.on('pageerror',e=>errors.push(e.message));
      p.on('request',req=>{if(req.url().endsWith('/api/act'))acts.push(req.postDataJSON().type)});
      await p.addInitScript(({code,token})=>{
        localStorage.setItem('jinchun.seat.v1.'+code,JSON.stringify({code,token}));
        window.testPCs=[];window.testMicCount=0;
        const Base=window.RTCPeerConnection;
        window.RTCPeerConnection=class extends Base{constructor(cfg){super(cfg);window.testPCs.push(this)}};
        const gum=navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
        navigator.mediaDevices.getUserMedia=async c=>{window.testMicCount++;return gum(c)};
      },{code:r.code,token:person.token});
      await p.goto(url+'/?room='+r.code);
      await p.locator('#world[data-ready="1"]').waitFor();
      return p;
    }));
    return {pages,close:()=>Promise.all(pages.map(p=>p.context().close()))};
  }
  async function api(r,i){
    const res=await fetch(url+'/api/state?code='+r.code,{headers:{authorization:'Bearer '+r.seats[i].token}});
    assert.equal(res.status,200);return (await res.json()).state;
  }
  async function meld(p,viewer){
    const relative=(who-viewer+4)%4;
    await p.evaluate(()=>{document.querySelector('#world').setAttribute('data-check-layout','');window.JCTable.refresh()});
    await p.waitForFunction(rel=>{
      const raw=document.querySelector('#world')?.dataset.layout;
      return raw&&JSON.parse(raw).melds?.[rel]?.length===4;
    },relative);
    const models=await p.evaluate(rel=>JSON.parse(document.querySelector('#world').dataset.layout).melds[rel],relative);
    assert.equal(models.filter(m=>m.face===tile&&m.kind==='meld').length,1);
    assert.equal(models.filter(m=>m.face===-1&&m.kind==='back').length,3);
  }
  const a=await four(kong);
  try{
    await a.pages[who].locator('[data-act=an][data-t="'+tile+'"]').click();
    await Promise.all(a.pages.map((p,i)=>meld(p,i)));
    for(let i=0;i<4;i++){
      const s=await api(kong,i);
      assert.equal(s.game.players[who].meld[0].t,tile);
      assert.equal(s.game.players.filter(p=>p.tiles).length,1);
    }
    await Promise.all(a.pages.map(p=>p.reload()));
    await Promise.all(a.pages.map(p=>p.locator('#world[data-ready="1"]').waitFor()));
    await Promise.all(a.pages.map((p,i)=>meld(p,i)));
    console.log('PASS concealed kong: real action / four portrait+landscape browsers / refresh, one rendered face and three backs each, other hands not public');
  }finally{await a.close()}

  async function linked(p,n) {
    await p.waitForFunction(async n=>{
      const pcs=window.testPCs.filter(pc=>pc.connectionState==='connected');
      return pcs.length===n&&(await Promise.all(pcs.map(async pc=>[...(await pc.getStats()).values()].some(v=>v.type==='inbound-rtp'&&v.kind==='audio'&&v.totalAudioEnergy>0)))).every(Boolean);
    },n,{timeout:35000});
  }
  const b=await four(circle);
  try{
    for(let i=0;i<4;i++){
      const p=b.pages[i];await p.locator('[data-k=roomVoice]').first().click();await p.locator('[data-voice=join]').click();
      await p.waitForFunction(()=>document.querySelector('#room-voice-state')?.textContent.startsWith('语音中'));
      await p.locator('#sheet .x').click();
    }
    await Promise.all(b.pages.map(p=>linked(p,3)));
    await Promise.all(b.pages.map(p=>p.evaluate(()=>{window.beforeRoundPCs=window.testPCs.filter(pc=>pc.connectionState==='connected')})));
    const n=acts.length;
    await b.pages[2].locator('[data-act=hu]').click();
    await Promise.all(b.pages.map(p=>p.locator('.hand-break').waitFor({timeout:5000})));
    for(const p of b.pages){
      assert.equal(await p.locator('.results').count(),0);
      assert.equal(await p.locator('[data-k=ready]').count(),0);
      assert.match(await p.locator('.break-next').innerText(),/秒后开下一盘/);
    }
    await Promise.all(b.pages.map(p=>p.waitForFunction(()=>state?.phase==='roll'&&state.round===5)));
    assert.deepEqual(acts.slice(n),['hu']);
    for(let i=0;i<4;i++){
      const s=await api(circle,i);
      assert.equal(s.matchId,1);assert.equal(s.round,5);assert.equal(s.game.dealer,0);
      assert.equal(s.game.circle.number,2);assert.equal(s.game.circle.position,1);
      assert.deepEqual(s.seats.map(p=>p.score),s.game.previous.result.after);
      assert.equal(s.game.previous.circleEnd,true);
      assert.equal(s.game.previous.round,4);
      assert.equal(await b.pages[i].locator('.results').count(),0);
      assert(await b.pages[i].evaluate(()=>window.testMicCount===1&&window.beforeRoundPCs.every(pc=>pc.connectionState==='connected')));
    }
    await Promise.all(b.pages.map(p=>linked(p,3)));
    console.log('PASS fourth dealer ends / all four remain at tabletop, automatically enter next deal with same scores and original voice connections (12 non-silent receiver streams)');
    // Next hand is genuinely actionable; original dealer may roll normally.
    await b.pages[0].locator('[data-k=roll]').click({timeout:12000});
  }finally{await b.close()}
  const c=await four(final);
  try{
    await c.pages[2].locator('[data-act=hu]').click();
    await Promise.all(c.pages.map(p=>p.locator('.final-match').waitFor()));
    const s=await api(final,0);
    assert(s.matchFinal);assert(s.game.result.zeroSeats.length);assert.equal(s.game.continueAt,null);
    const values=s.game.result.after.map(v=>v-50);
    for(const p of c.pages){
      const actual=await p.locator('.final-board strong').allTextContents();
      assert.deepEqual(actual.map(Number),values);assert.equal(actual.length,4);
      assert.equal(await p.locator('[data-k=rematch]').count(),1);
      assert.equal(await p.locator('[data-k=ready]').count(),0);
    }
    await new Promise(ok=>setTimeout(ok,6700));
    for(const p of c.pages)assert.equal(await p.locator('.final-match').count(),1);
    console.log('PASS zero balance ends match: all four retain final net changes and rematch gate beyond six-second intermission');
  }finally{await c.close()}
  assert.deepEqual(errors,[]);
}finally{
  await browser?.close();
  if(server.exitCode===null){server.kill();await once(server,'exit')}
  await rm(data,{recursive:true,force:true});
}
