// Optional QA only. Uses a synthetic microphone, temp room store and a loopback game server.
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
const require = createRequire(import.meta.url);
const {chromium} = require(process.env.PLAYWRIGHT_CORE_PATH || 'playwright-core');
const relay = process.argv.includes('--relay');
if (relay && !(process.env.VOICE_TURN_SECRET && process.env.VOICE_TURN_URLS)) throw Error('Configure a test-only TURN instance');
const data = await mkdtemp(join(tmpdir(),'yuci-voice-e2e-'));
// The relay run also crosses an issuance window, using a test-only clock and
// compressed client renew timer. Real production code contains no test clock.
const preload = "const wall=Date.now; let offset=-900000; Date.now=()=>wall()+offset; process.on('message',m=>{if(m==='advance-voice-clock'){offset=0;process.send('clock-advanced')}});";
const server = spawn(process.execPath,[...(relay?['--import','data:text/javascript,'+encodeURIComponent(preload)]:[]),
  new URL('../server.mjs',import.meta.url).pathname],{env:{...process.env,
  PORT:'0', HOST:'127.0.0.1', YUCI_DATA:data, VOICE_ENABLED:'1'},stdio:['ignore','pipe','pipe','ipc']});
let browser;
try {
  const url = await new Promise((ok,no) => {
    server.stdout.on('data',d => {const m=String(d).match(/localhost:(\d+)/); if(m) ok('http://127.0.0.1:'+m[1]);});
    server.once('error',no); server.once('exit',()=>no(Error('Server exited')));
  });
  browser = await chromium.launch({executablePath:process.env.CHROME_PATH || undefined,
    args:['--use-fake-device-for-media-stream','--no-proxy-server','--host-resolver-rules=MAP insecure-yuci.test 127.0.0.1','--mute-audio','--disable-background-networking']});
  const pages=[], errors=[];
  async function player(name, code) {
    const ctx = await browser.newContext({viewport:{width:1060,height:680},reducedMotion:'reduce'});
    await ctx.grantPermissions(['microphone'],{origin:url});
    const p = await ctx.newPage();
    p.on('pageerror',e=>errors.push(e.message));
    if(relay) await p.route('**/room-voice.js',async route=>{
      const response=await route.fetch();
      const original=await response.text();
      // Exercise the actual renew handler without waiting 30 real minutes.
      assert(original.includes('30*60_000'));
      await route.fulfill({response,body:original.replaceAll('30*60_000','10000')});
    });
    await p.addInitScript(force => {
      const Base = window.RTCPeerConnection;
      window.pcs=[]; window.testTracks=[]; window.gumCount=0;
      window.RTCPeerConnection=class extends Base {
        constructor(cfg) { super({...cfg,...(force?{iceTransportPolicy:'relay'}:{})}); window.pcs.push(this); }
      };
      const original=navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
      navigator.mediaDevices.getUserMedia=async (c)=>{window.gumCount++;const s=await original(c);window.testTracks.push(...s.getTracks());return s};
    }, relay);
    await p.goto(url);
    await p.locator(code?'[data-k=joinDialog]':'[data-k=createDialog]').click();
    await p.locator('#nick').fill(name);
    if(code) await p.locator('#code').fill(code);
    await p.locator('#entry [type=submit]').click(); await p.locator('.room-grid').waitFor();
    assert.equal(await p.evaluate(()=>window.gumCount),0);
    await p.locator('[data-k=roomVoice]').first().click();
    await p.waitForFunction(()=>document.querySelector('[data-k=roomVoice]')?.classList.contains('voice-live'));
    assert(!await p.locator('#sheet').evaluate(s=>s.open));
    assert.equal(await p.locator('[data-k=roomVoice]').first().getAttribute('aria-pressed'),'true');
    return p;
  }
  const roomCode=p=>p.evaluate(()=>localStorage.getItem('jinchun.seat.v1.lastRoom'));
  // waitForFunction treats a Promise as truthy in the installed Playwright.
  // Await real getStats results before deciding whether a connection is ready.
  const waitForStats=async (p,predicate,arg,timeout=35000)=>{
    const deadline=Date.now()+timeout;
    while(Date.now()<deadline){
      if(await p.evaluate(predicate,arg))return;
      await p.waitForTimeout(100);
    }
    throw Error('Audio stats timed out: '+JSON.stringify(await p.evaluate(()=>({
      pcs:window.pcs.map(pc=>pc.connectionState),voice:window.roomChat.on,
      status:document.querySelector('[data-k=roomVoice]')?.getAttribute('aria-label')
    }))));
  };
  const linked=async (p,n)=>waitForStats(p,async (n)=>{
    const live=window.pcs.filter(pc=>pc.connectionState!=='closed');
    if(live.length!==n) return false;
    for(const pc of live) {
      if(pc.connectionState!=='connected') return false;
      if(![...(await pc.getStats()).values()].some(v=>v.type==='inbound-rtp' && v.kind==='audio' && v.bytesReceived>0 && v.totalSamplesReceived>0)) return false;
    }
    return true;
  },n);
  const stats = p=>p.evaluate(async()=>Promise.all(window.pcs.filter(pc=>pc.connectionState==='connected').map(async pc=>{
    const r=await pc.getStats();
    const t=[...r.values()].find(v=>v.type==='transport');
    const pair=r.get(t.selectedCandidatePairId), local=r.get(pair.localCandidateId);
    const input=[...r.values()].find(v=>v.type==='inbound-rtp' && v.kind==='audio');
    return {type:local.candidateType, packets:input.packetsReceived, samples:input.totalSamplesReceived, energy:input.totalAudioEnergy, cap:pc.getSenders().find(s=>s.track?.kind==='audio')?.getParameters()?.encodings?.[0]?.maxBitrate};
  })));
  pages.push(await player('东'));
  const code=await roomCode(pages[0]);
  for(const name of ['南','西','北']) {
    pages.push(await player(name,code)); await Promise.all(pages.map(p=>linked(p,pages.length-1)));
  }
  const isolated=await player('另桌');
  await linked(isolated,0); // four active participants in the first room; none advertised/called across rooms.
  const rows=(await Promise.all(pages.map(stats))).flat();
  assert.equal(rows.length,12);
  assert(rows.every(x=>relay?x.type==='relay':x.type!=='relay'));
  assert(rows.every(x=>x.cap===24000 && x.packets>0));
  // Packet counts alone could be silence: wait for genuine non-zero synthesized microphone energy.
  await Promise.all(pages.map(p=>waitForStats(p,async()=>{
    const inputs=(await Promise.all(window.pcs.filter(pc=>pc.connectionState==='connected').map(async pc=>[...(await pc.getStats()).values()].find(s=>s.type==='inbound-rtp'&&s.kind==='audio'))));
    return inputs.length===3 && inputs.every(v=>v?.totalAudioEnergy>0);
  })));
  console.log(relay?'TURN':'P2P', '4 seats / 6 two-way connections / 12 non-silent receiver streams:', JSON.stringify((await Promise.all(pages.map(stats))).flat()));
  if(relay) {
    for(const p of pages) await p.evaluate(()=>{
      window.beforeRenew=window.pcs.filter(pc=>pc.connectionState==='connected').map(pc=>({
        pc, username:pc.getConfiguration().iceServers.find(i=>i.username).username
      }));
    });
    const changed=once(server,'message'); server.send('advance-voice-clock');
    assert.equal((await changed)[0],'clock-advanced');
    await Promise.all(pages.map(p=>p.waitForFunction(()=>window.beforeRenew.length===3 &&
      window.beforeRenew.every(({pc,username})=>{
        const next=pc.getConfiguration().iceServers.find(i=>i.username)?.username;
        return pc.connectionState==='connected' && next && username!==next && username.split(':')[1]===next.split(':')[1];
      }),undefined,{timeout:35000})));
    await Promise.all(pages.map(p=>linked(p,3)));
    // Verify fresh media after (not merely accumulated stats from before) renewal.
    for(const p of pages) await p.evaluate(async()=>{
      window.afterRenew=await Promise.all(window.beforeRenew.map(async ({pc})=>({
        pc,samples:[...(await pc.getStats()).values()].find(s=>s.type==='inbound-rtp' && s.kind==='audio').totalSamplesReceived
      })));
    });
    await Promise.all(pages.map(p=>waitForStats(p,async()=>{
      const advanced=await Promise.all(window.afterRenew.map(async ({pc,samples})=>
        pc.connectionState==='connected' &&
        [...(await pc.getStats()).values()].some(s=>s.type==='inbound-rtp' && s.kind==='audio' && s.totalSamplesReceived>samples)));
      return advanced.length===3 && advanced.every(Boolean);
    },undefined,10000)));
    console.log('PASS: actual 12 active relay sender/receiver legs receive fresh audio after credential timestamp rollover and retain seat quota identities');
  }
  const a=pages[0]; await a.locator('[data-k=roomVoice]').first().click();
  assert(await a.evaluate(()=>window.testTracks.every(t=>t.readyState==='ended') &&
    window.pcs.every(pc=>pc.connectionState==='closed') && !document.querySelector('audio[src]') &&
    [...document.querySelectorAll('audio')].every(a=>!a.srcObject)));
  assert.equal(await a.locator('[data-k=roomVoice]').first().getAttribute('aria-pressed'),'false');
  await Promise.all(pages.slice(1).map(p=>linked(p,2)));
  await a.locator('[data-k=roomVoice]').first().click();
  await Promise.all(pages.map(p=>linked(p,3)));
  for (const p of pages) await p.evaluate(()=>{window.beforeGamePCs=window.pcs.filter(pc=>pc.connectionState==='connected');window.beforeGameGum=window.gumCount;});
  for(const p of pages.slice(1)) await p.locator('[data-k=ready]').click();
  await a.locator('[data-k=start]').click();
  await Promise.all(pages.map(p=>p.locator('#world').waitFor()));
  const afterStart=await Promise.all(pages.map(p=>p.evaluate(()=>({gum:window.gumCount,beforeGum:window.beforeGameGum,
    original:window.beforeGamePCs.map(pc=>pc.connectionState),all:window.pcs.map(pc=>pc.connectionState),
    on:window.roomChat.on,status:document.querySelector('[data-k=roomVoice]')?.getAttribute('aria-label')}))));
  assert(afterStart.every(s=>s.gum===s.beforeGum&&s.original.length===3&&s.original.every(state=>state==='connected')),JSON.stringify(afterStart));
  // Play a full real hand through the normal authenticated game API; audio stays attached at settlement.
  const seats=await Promise.all(pages.map(p=>p.evaluate(()=>JSON.parse(sessionStorage.getItem('jinchun.seat.v1')))));
  const get=async i=>(await (await fetch(url+'/api/state?code='+code,{headers:{authorization:'Bearer '+seats[i].token}})).json()).state;
  const action=async (i,s,type,extra={})=>{
    const response=await fetch(url+'/api/act',{method:'POST',headers:{'content-type':'application/json',authorization:'Bearer '+seats[i].token},
      body:JSON.stringify({code,matchId:s.matchId,round:s.round,turn:s.turnSeq,type,...extra})});
    assert.equal(response.status,200,await response.text());
  };
  for(let step=0;step<450;step++){
    const all=await Promise.all(seats.map((_,i)=>get(i))),s=all[0];
    if(s.phase==='result')break;
    if(step===449)throw Error('Did not reach actual settlement');
    if(s.phase==='roll'){
      await new Promise(ok=>setTimeout(ok,Math.max(0,s.game.rollReadyAt-Date.now()+10)));
      await action(s.game.turn,s,'roll');continue;
    }
    if(s.game.playAt>Date.now())await new Promise(ok=>setTimeout(ok,s.game.playAt-Date.now()+10));
    for(let i=0;i<4;i++){
      const g=all[i].game, options=g.claims?.options;
      if(options?.length)await action(i,all[i],options.includes('hu')?'hu':'pass');
      else if(!g.claims && g.actions)await action(i,all[i],g.actions.hu?'hu':'discard',{tile:g.drawn??g.actions.discards[0]});
    }
  }
  await Promise.all(pages.map(p=>linked(p,3)));
  assert((await Promise.all(pages.map(p=>p.evaluate(()=>window.beforeGamePCs.every(pc=>pc.connectionState==='connected'))))).every(Boolean));
  const last=pages.pop();
  // Reload simulates a socket close + seat restoration, no automatic microphone permission request.
  await last.reload(); await last.locator('#world').waitFor();
  assert.equal(await last.evaluate(()=>window.gumCount),0);
  await Promise.all(pages.map(p=>linked(p,2)));
  await last.locator('[data-k=roomVoice]').first().click();
  await Promise.all([...pages,last].map(p=>linked(p,3)));
  await last.locator('[data-k=table-menu]').click(); await last.locator('#sheet [data-k=leave]').click(); await last.locator('[data-k=confirm-leave]').click();
  await last.locator('.jade-home').waitFor();
  assert(await last.evaluate(()=>window.testTracks.every(t=>t.readyState==='ended') && window.pcs.every(pc=>pc.connectionState==='closed')));
  await Promise.all(pages.map(p=>linked(p,2)));
  await Promise.all(pages.map(p=>p.locator('.room-grid').waitFor()));
  await linked(isolated,0);
  // A real insecure origin and browser-level permission denial never block the room UI.
  async function fallback(origin, insecure) {
    const ctx=await browser.newContext(); await ctx.grantPermissions([],{origin});
    const p=await ctx.newPage();await p.goto(origin);await p.locator('[data-k=createDialog]').click();
    await p.locator('#entry [type=submit]').click();await p.locator('.room-grid').waitFor();
    assert.equal(await p.evaluate(()=>window.isSecureContext), !insecure);
    await p.locator('[data-k=roomVoice]').first().click();
    await p.waitForFunction(insecure=>document.querySelector('[data-room-voice-state]')?.textContent.includes(insecure?'HTTPS':'未获许可'), insecure);
    assert.equal(await p.locator('[data-k=roomVoice]').first().getAttribute('aria-pressed'),'false');
    await p.locator('[data-k=share]').first().click();await p.locator('#sheet[open]').waitFor();await ctx.close();
  }
  await fallback(url, false); await fallback(url.replace('127.0.0.1','insecure-yuci.test'), true);
  // A 503 on voice admission leaves gameplay operational and a pending reconnect can be cancelled.
  await isolated.locator('[data-k=roomVoice]').first().click();
  await isolated.route('**/api/voice-ticket',r=>r.fulfill({status:503,contentType:'application/json',body:'{}'}));
  await isolated.locator('[data-k=roomVoice]').first().click();
  await isolated.waitForFunction(()=>document.querySelector('[data-room-voice-state]')?.textContent.includes('正在重连'));
  await isolated.locator('[data-k=roomVoice]').first().click();
  await isolated.locator('[data-k=share]').first().click();await isolated.locator('#sheet[open]').waitFor();
  assert.deepEqual(errors,[]);
  console.log('PASS: pre-ready one-click voice; independent room; joint mic/speaker off/on; start and full hand preserve connections; denied mic, insecure HTTP, signaling outage; reload, rejoin and confirmed exit; remaining seats returned to lobby with audio');
} finally {
  await browser?.close(); if(server.exitCode===null) {const done=once(server,'exit');server.kill();await done;}
  await rm(data,{recursive:true,force:true});
}
