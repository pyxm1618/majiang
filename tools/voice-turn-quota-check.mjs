// Optional loopback-only coturn acceptance. The fixture requires per-user
// allocation quota 1, allowing the smallest possible resource accounting check.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {createVoice} from '../voice-server.mjs';
import {room, join} from '../engine.mjs';
const require = createRequire(import.meta.url);
const {chromium}=require(process.env.PLAYWRIGHT_CORE_PATH || 'playwright-core');
const url=process.env.VOICE_TURN_URLS;
if(!/^turn:127\.0\.0\.1:\d+\?transport=udp$/.test(url || '') ||
    !process.env.VOICE_TURN_SECRET) throw Error('Requires a dedicated loopback test TURN server');
let now=Date.now()-900000;
const table=room('123456','one',{},now);
for(let i=0;i<3;i++)join(table,'fixture-player-'+i);
const voice=createVoice({lookup:c=>c===table.code?table:null,now:()=>now,
  env:{VOICE_TURN_URLS:url,VOICE_TURN_SECRET:process.env.VOICE_TURN_SECRET}});
const issue=p=>voice.grant(table.code,p.token);
const original=issue(table.seats[0]);
now+=900000;
const renewed=issue(table.seats[0]);
assert.notEqual(original.iceServers[0].username,renewed.iceServers[0].username);
assert.equal(original.iceServers[0].username.split(':')[1],renewed.iceServers[0].username.split(':')[1]);
const others=table.seats.slice(1).map(issue);
const browser=await chromium.launch({executablePath:process.env.CHROME_PATH || undefined});
try{
  const page=await browser.newPage();
  await page.evaluate(()=>{window.checks=[];});
  const gather=async grant=>page.evaluate(async iceServers=>{
    const pc=new RTCPeerConnection({iceServers,iceTransportPolicy:'relay'});
    window.checks.push(pc);
    const relays=[];
    pc.onicecandidate=e=>{if(e.candidate?.type==='relay')relays.push(e.candidate.type);};
    pc.createDataChannel('isolated-qa');
    const completed=new Promise((ok,no)=>{
      const timeout=setTimeout(()=>no(Error('ICE gathering timeout')),20000);
      pc.onicegatheringstatechange=()=>{if(pc.iceGatheringState==='complete'){clearTimeout(timeout);ok();}};
    });
    await pc.setLocalDescription(await pc.createOffer()); await completed;
    return {relay:relays.length>0,index:window.checks.indexOf(pc)};
  },grant.iceServers);
  const first=await gather(original);
  assert(first.relay,'first allocation should work');
  const rollover=await gather(renewed);
  assert(!rollover.relay,'concurrent allocation limit must account both timestamps as one occupancy');
  for(const other of others)assert((await gather(other)).relay,'independent occupancy should have its own quota');
  await page.evaluate(i=>window.checks[i].close(),first.index);
  await page.evaluate(i=>window.checks[i].close(),rollover.index);
  let resumed=false;
  for(let attempt=0;attempt<3&&!resumed;attempt++){
    await new Promise(ok=>setTimeout(ok,1000));
    const check=await gather(renewed); resumed=check.relay;
    if(!resumed)await page.evaluate(i=>window.checks[i].close(),check.index);
  }
  assert(resumed,'renewed credential works after normal allocation release');
  console.log('PASS: real coturn per-user quota preserved across credential windows; all four seats independently entitled; normal allocation release restores capacity');
}finally{await browser.close();}
