// Optional loopback-only browser QA: synthetic microphone and bounded fault fixtures.
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {mkdtemp,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join as pathJoin} from 'node:path';
import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
import {room,join,act} from '../engine.mjs';
import {dealRound} from '../test/deal-round.mjs';
const require=createRequire(import.meta.url);
const {chromium}=require(process.env.PLAYWRIGHT_CORE_PATH || 'playwright-core');
const data=await mkdtemp(pathJoin(tmpdir(),'yuci-voice-lifecycle-'));
const final=room('166555','完整结算测试');
for(const name of ['南','西','北'])join(final,name);
final.seats.forEach(s=>s.ready=true);
dealRound(final,Date.now()-60000);
final.seats.forEach((s,i)=>s.score=[65,5,80,50][i]);
const g=final.game;g.dealer=g.turn=0;
Object.assign(g.players[0],{hand:[12,12,12,13,13],meld:[1,3,10].map(t=>({kind:'peng',t})),ting:true,dead:false,ws:[13],afterKong:false});
g.drawn=13;g.claims=null;g.turnActions={discards:[13],hu:true,an:[],bu:[],ting:{}};
act(final,0,{type:'hu',turn:final.turnSeq});
assert(final.game.matchFinal);
final.updated=Date.now();
await writeFile(pathJoin(data,final.code+'.json'),JSON.stringify(final),{mode:0o600});
// Test the real same-origin loading path under a restrictive script CSP.
const preload = `import {ServerResponse} from 'node:http'; const write=ServerResponse.prototype.writeHead; ServerResponse.prototype.writeHead=function(status,headers){if(headers&&String(headers['Content-Type']||headers['content-type']).startsWith('text/html'))this.setHeader('Content-Security-Policy',"script-src 'self'; connect-src 'self' ws://"+this.req.headers.host);return write.apply(this,arguments)};`;
const server=spawn(process.execPath,['--import','data:text/javascript,'+encodeURIComponent(preload),new URL('../server.mjs',import.meta.url).pathname],{
  env:{...process.env,VOICE_ENABLED:'1',VOICE_TURN_URLS:'',VOICE_TURN_SECRET:'',VOICE_STUN_URLS:'',
    PORT:'0',HOST:'127.0.0.1',YUCI_DATA:data},stdio:['ignore','pipe','pipe']
});
let browser;
try {
  const url=await new Promise((ok,no)=>{
    server.stdout.on('data',d=>{const m=String(d).match(/localhost:(\d+)/);if(m)ok('http://127.0.0.1:'+m[1]);});
    server.once('error',no);server.once('exit',()=>no(Error('Game server exited')));
  });
  const versioned=await fetch(url+'/voice-sdk.js?v=1.5.5');
  assert.equal(versioned.status,200);assert.match(versioned.headers.get('cache-control'),/immutable/);
  assert((await versioned.arrayBuffer()).byteLength>0);
  const unversioned=await fetch(url+'/voice-sdk.js');
  assert.equal(unversioned.headers.get('cache-control'),'no-cache');await unversioned.arrayBuffer();
  browser=await chromium.launch({executablePath:process.env.CHROME_PATH||undefined,
    args:['--use-fake-device-for-media-stream','--mute-audio','--no-proxy-server','--disable-background-networking']});
  const errors=[];
  async function page({accelerate=false,bodyFault='',speakerFault=false,code=null,name='测试玩家'}={}) {
    const ctx=await browser.newContext({viewport:{width:1060,height:680},reducedMotion:'reduce'});
    await ctx.grantPermissions(['microphone'],{origin:url});
    const p=await ctx.newPage();
    p.handshake=[];
    const cdp=await ctx.newCDPSession(p);
    await cdp.send('Network.enable');
    cdp.on('Network.webSocketHandshakeResponseReceived',e=>p.handshake.push({status:e.response.status,statusText:e.response.statusText}));
    p.on('pageerror',e=>errors.push(e.message));
    p.on('console',m=>{if(m.type()==='error'&&/content security policy|violates.*policy/i.test(m.text()))errors.push(m.text());});
    await p.addInitScript(({bodyFault,speakerFault})=>{
      window.testPeers=[];window.testPeerErrors=[];window.testTracks=[];window.testSources=[];window.testRequests={count:0,aborted:0,inflight:0,max:0};
      const Output=window.AudioContext;
      window.AudioContext=class extends Output {
        createMediaStreamSource(stream){const source=super.createMediaStreamSource(stream);window.testSources.push(source);return source;}
      };
      let sdk;
      Object.defineProperty(window,'Peer',{configurable:true,get:()=>sdk,set:Raw=>{
        sdk=class extends Raw { constructor(...args){super(...args);window.testPeers.push(this);this.on('error',e=>window.testPeerErrors.push({type:e.type,message:e.message}));} };
      }});
      const gum=navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
      navigator.mediaDevices.getUserMedia=async c=>{const s=await gum(c);window.testTracks.push(...s.getTracks());return s;};
      if(bodyFault){
        const actualFetch=window.fetch.bind(window), requests=window.testRequests;
        window.fetch=async (input,init)=>{
          const response=await actualFetch(input,init);
          if(!String(input).endsWith('/api/'+bodyFault))return response;
          ++requests.count;
          if(requests.count!==1)return response;
          // Completed legitimate response headers; hold only the body in a
          // bounded scripted fixture, no external network or service stress.
          await response.json();
          requests.inflight++;requests.max=Math.max(requests.max,requests.inflight);
          const stream=new ReadableStream({start(controller){
            let done=false;
            const finish=(aborted)=>{
              if(done)return;done=true;clearTimeout(guard);
              requests.inflight--;
              if(aborted){requests.aborted++;controller.error(new DOMException('Cancelled','AbortError'));}
              else controller.close();
            };
            const guard=setTimeout(()=>finish(false),3000);
            init.signal.addEventListener('abort',()=>finish(true),{once:true});
            if(init.signal.aborted)finish(true);
          }});
          return new Response(stream,{status:response.status,headers:{'content-type':'application/json'}});
        };
      }
      if(speakerFault){
        const play=HTMLMediaElement.prototype.play, seen=new WeakSet(), blocked=new WeakSet();
        window.blockNew=false;
        HTMLMediaElement.prototype.play=function(){
          if(this instanceof HTMLAudioElement&&this.srcObject){
            if(!seen.has(this)&&window.blockNew)blocked.add(this);
            seen.add(this);
            if(window.blockNew&&blocked.has(this))return Promise.reject(new DOMException('Fixture autoplay blocked','NotAllowedError'));
          }
          return play.call(this);
        };
      }
    },{bodyFault,speakerFault});
    if(accelerate)await p.route('**/room-voice.js',async route=>{
      const response=await route.fetch();const source=await response.text();
      // Only test time is shortened. Production retains its 12s deadline
      // and its normal 30-minute renewal rhythm.
      await route.fulfill({response,body:source.replaceAll('12000','500')
        .replaceAll('30*60_000','700').replaceAll('Date.now()+60000','Date.now()+100')
        .replace('},3000);','},100);')});
    });
    const navigation=await p.goto(url);
    assert.equal(navigation.headers()['content-security-policy'],"script-src 'self'; connect-src 'self' "+url.replace("http:","ws:"));
    await p.locator(code?'[data-k=joinDialog]':'[data-k=createDialog]').click();
    await p.locator('#nick').fill(name);
    if(code)await p.locator('#code').fill(code);
    await p.locator('#entry [type=submit]').click();
    await p.locator('.room-grid').waitFor();
    return p;
  }
  const enter=p=>p.locator('[data-k=roomVoice]').first().click();
  const quit=enter;
  const active=p=>p.waitForFunction(()=>document.querySelector('[data-k=roomVoice]')?.classList.contains('voice-live'),undefined,{timeout:15000});
  // SDK acquisition: timed-out or cancelled attempt must not poison the cache.
  for(const scenario of ['download-timeout','download-cancel','script-timeout','script-rejoin','script-left','script-error']){
    const prefetch=scenario.startsWith('download'), stage=prefetch?1:2;
    const p=await page({accelerate:true});
    let loads=0, abortedLoads=0, release;
    p.on('requestfailed',r=>{if(new URL(r.url()).pathname==='/voice-sdk.js')abortedLoads++;});
    const hold=new Promise(ok=>{release=ok;});
    await p.route('**/voice-sdk.js?*',async route=>{
      if(++loads===stage){
        if(scenario==='script-error'){await route.abort();return;}
        await Promise.race([hold,new Promise(ok=>setTimeout(ok,5000))]);
      }
      try{await route.continue();}catch{}
    });
    await enter(p);
    await p.waitForFunction(()=>window.testTracks.length===1);
    const started=Date.now();while(loads<stage&&Date.now()-started<2000)await new Promise(ok=>setTimeout(ok,20));
    assert(loads>=stage);
    if(['download-cancel','script-rejoin','script-left'].includes(scenario)){
      await quit(p);
      assert(await p.evaluate(()=>window.testTracks.every(t=>t.readyState==='ended')));
      if(scenario==='script-left'){
        release();
        await p.waitForFunction(()=>typeof window.Peer==='function');
        assert(await p.evaluate(()=>!window.testPeers.length&&window.testTracks.every(t=>t.readyState==='ended')));
      }
      const rejoining=p.waitForRequest(r=>new URL(r.url()).pathname==='/api/voice-ticket');
      await enter(p);await rejoining;
    }
    if(scenario==='script-timeout'){
      await p.waitForFunction(()=>document.querySelector('[data-room-voice-state]')?.textContent.includes('正在重连'));
    }
    if(!prefetch)release();
    try { await active(p); }
    catch(error) {
      console.log('SDK fixture diagnosis',scenario,{loads,abortedLoads,errors,handshake:p.handshake},
        await p.evaluate(()=>({status:document.querySelector('[data-room-voice-state]')?.textContent,peerType:typeof window.Peer,
          peers:window.testPeers.length,peerErrors:window.testPeerErrors,tracks:window.testTracks.map(t=>t.readyState)})));
      throw error;
    }
    if(prefetch){
      assert(loads>stage);
      assert(abortedLoads>=1,'obsolete SDK fetch must be cancelled by the browser');
    }else{
      assert.equal(loads,scenario==='script-error'?4:2,'one prefetch and one native script per actual attempt');
      assert.equal(await p.evaluate(()=>window.testPeers.length),1,'only the current session may construct a peer');
    }
    release();
    await p.waitForTimeout(200);
    assert.equal(await p.evaluate(()=>window.testPeers.filter(p=>p.open).length),1);
    await quit(p);await p.context().close();
  }
  console.log('PASS: SDK prefetch cancellation and page-wide single native load across timeout, departure and rejoin; native failure is retryable under script-src self');
  // Body deadline and explicit exit apply to the WHOLE ticket request.
  for(const cancel of [false,true]){
    const p=await page({accelerate:true,bodyFault:'voice-ticket'});
    await enter(p);
    await p.waitForFunction(()=>window.testRequests.inflight===1);
    if(cancel){
      await quit(p);
      await p.waitForFunction(()=>window.testRequests.aborted===1);
      assert(await p.evaluate(()=>window.testTracks.every(t=>t.readyState==='ended')));
      await enter(p);
    }
    await active(p);
    assert(await p.evaluate(()=>window.testRequests.aborted===1&&window.testRequests.inflight===0&&window.testRequests.count>=2));
    await quit(p);await p.context().close();
  }
  for(const cancel of [false,true]){
    const renew=await page({accelerate:true,bodyFault:'voice-lease'});
    await enter(renew);await active(renew);
    await renew.waitForFunction(()=>window.testRequests.inflight===1);
    await renew.waitForTimeout(150);
    assert(await renew.evaluate(()=>window.testRequests.count===1&&window.testRequests.max===1));
    if(cancel)await quit(renew);
    await renew.waitForFunction(()=>window.testRequests.aborted===1&&window.testRequests.inflight===0);
    if(!cancel){
      await renew.waitForFunction(()=>window.testRequests.count>=2&&window.testPeers.length===1&&window.testPeers[0].open);
      await quit(renew);
    }
    assert(await renew.evaluate(()=>window.testTracks.every(t=>t.readyState==='ended')));
    await renew.context().close();
  }
  console.log('PASS: complete ticket response body deadline, departure cancellation and single in-flight lease; game remains usable');
  // Two other seats: one plays, the second simulates a browser autoplay refusal.
  const a=await page({speakerFault:true,name:'东'});await enter(a);await active(a);
  const code=await a.evaluate(()=>localStorage.getItem('jinchun.seat.v1.lastRoom'));
  const b=await page({code,name:'南'});await enter(b);await active(b);
  await a.waitForFunction(()=>[...document.querySelectorAll('audio')].filter(a=>a.srcObject&&!a.paused).length===1);
  await a.evaluate(()=>{window.blockNew=true;});
  const c=await page({code,name:'西'});await enter(c);await active(c);
  await a.waitForFunction(()=>window.testSources.length===1&&window.testSources[0].context.state==='running');
  assert(await a.evaluate(()=>window.testTracks.every(t=>t.enabled)&&window.roomChat.on));
  assert.equal(await a.locator('[data-voice]').count(),0);
  await quit(a);
  assert(await a.evaluate(()=>window.testTracks.every(t=>t.readyState==='ended')&&
    window.testSources.every(source=>source.context.state==='closed')&&![...document.querySelectorAll('audio')].some(a=>a.srcObject)));
  await a.evaluate(()=>{window.blockNew=false;});
  await enter(a);await active(a);
  await a.waitForFunction(()=>[...document.querySelectorAll('audio')].filter(a=>a.srcObject&&!a.muted&&!a.paused).length===2);
  // Actual PeerJS integration: a normal local close must notify the remote
  // end, then the room can call again. No unknown-message backlog is retained.
  const old=await a.evaluate(()=>{
    const peer=window.testPeers.at(-1);
    const call=Object.values(peer.connections).flat()[0];
    const id=call.connectionId;call.close();return id;
  });
  await a.waitForFunction(old=>{
    const peer=window.testPeers.at(-1),calls=Object.values(peer.connections).flat();
    return calls.length===2&&calls.every(c=>c.connectionId!==old&&c.peerConnection.connectionState==='connected')&&peer._lostMessages.size===0;
  },old,{timeout:15000});
  // One harmless direct SDK cache fixture tests the installed version's
  // defensive hook, without sending any crafted network traffic.
  assert(await a.evaluate(()=>{
    const peer=window.testPeers.at(-1);peer._storeMessage('fixture',{});return peer._lostMessages.size===0;
  }));
  console.log('PASS: same-tap Web Audio fallback for blocked autoplay, joint mic/output off/on; normal close/cancel/reconnect and empty SDK unknown queue');
  for(const p of [a,b,c]){await quit(p);await p.context().close();}
  // Genuine, pre-seeded final match in the isolated test room store.
  const ctx=await browser.newContext({viewport:{width:568,height:280},reducedMotion:'reduce'});
  await ctx.grantPermissions(['microphone'],{origin:url});
  const p=await ctx.newPage();
  await p.addInitScript(({code,token})=>{
    localStorage.setItem('jinchun.seat.v1.'+code,JSON.stringify({code,token}));
  },{code:final.code,token:final.seats[0].token});
  await p.goto(url+'/?room='+final.code);await p.locator('.final-match').waitFor();
  for(const [width,height] of [[1366,320],[1280,280],[568,280],[667,300],[844,390]]){
    await p.setViewportSize({width,height});await p.waitForTimeout(100);
    const info=await p.evaluate(()=>{
      const footer=document.querySelector('.final-actions');
      const btn=footer.querySelector('[data-k=roomVoice]');
      const box=btn.getBoundingClientRect();
      const hit=document.elementFromPoint(box.x+box.width/2,box.y+box.height/2);
      return {inFooter:!!btn,hit:btn.contains(hit),visible:box.top>=0&&box.bottom<=innerHeight,height:box.height,
        controls:[...footer.querySelectorAll('button')].every(b=>{const r=b.getBoundingClientRect();return b.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));})};
    });
    assert(info.inFooter&&info.hit&&info.visible&&info.controls&&info.height>=44,JSON.stringify({width,height,info}));
    await p.locator('.final-actions [data-k=roomVoice]').click();
    await active(p);
    assert(!await p.locator('#sheet').evaluate(sheet=>sheet.open));
    await p.locator('.final-actions [data-k=roomVoice]').click();
    assert.equal(await p.evaluate(()=>window.roomChat.on),false);
    console.log('PASS final match voice button hit test',width,height,info.height);
  }
  await ctx.close();assert.deepEqual(errors,[]);
}finally{
  await browser?.close();
  if(server.exitCode===null){const done=once(server,'exit');server.kill();await done;}
  await rm(data,{recursive:true,force:true});
}
