// Isolated, real Chromium Web Audio graph; no microphone, production rooms or paid calls.
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_CORE_PATH||'playwright-core');
const data=await mkdtemp(join(tmpdir(),'yuci-music-recovery-'));
const server=spawn(process.execPath,[new URL('../server.mjs',import.meta.url).pathname],{env:{...process.env,PORT:'0',HOST:'127.0.0.1',YUCI_DATA:data,VOICE_ENABLED:'0'},stdio:['ignore','pipe','pipe']});
let browser;
try {
  const url=await new Promise((ok,no)=>{
    server.stdout.on('data',d=>{const m=String(d).match(/localhost:(\d+)/);if(m)ok('http://127.0.0.1:'+m[1])});
    server.once('exit',()=>no(Error('server exited')));server.once('error',no);
  });
  browser=await chromium.launch({executablePath:process.env.CHROME_PATH||undefined,args:['--mute-audio','--disable-background-networking']});
  async function setup(failMusic=false,stallMusic=false) {
    const ctx=await browser.newContext({viewport:{width:1060,height:680}});
    const p=await ctx.newPage();let count=0,releaseStall;
    await p.addInitScript(()=>{
      window.testAudio=[];
      const Base=window.AudioContext;
      window.AudioContext=class extends Base {
        constructor(...args){super(...args);this.testGains=0;this.testMusic=[];window.testAudio.push(this)}
        createGain(){
          const gain=super.createGain();
          if(++this.testGains===1){
            this.testAnalyser=this.createAnalyser();gain.connect(this.testAnalyser);
          }
          return gain;
        }
        createBufferSource(){
          const source=super.createBufferSource(),start=source.start.bind(source);
          source.start=(...args)=>{if(source.buffer?.duration>60)this.testMusic.push(source);start(...args)};
          return source;
        }
      };
    });
    await p.route('**/festival.mp3',async route=>{
      count++;
      if(failMusic&&count===1)await route.abort();
      else if(stallMusic&&count===1){
        await new Promise(ok=>{releaseStall=ok});
        await route.abort().catch(()=>{});
      }else await route.continue();
    });
    await p.goto(url);
    await p.locator('[data-k=createDialog]').click();
    await p.locator('#sheet .x').click();
    return {ctx,p,count:()=>count,release:()=>releaseStall?.()};
  }
  const signal=p=>p.waitForFunction(()=>{
    const a=window.testAudio.at(-1);
    if(a?.state!=='running'||!a.testAnalyser)return false;
    const values=new Float32Array(a.testAnalyser.fftSize);
    a.testAnalyser.getFloatTimeDomainData(values);
    return a.testMusic.length>=1&&values.some(x=>Math.abs(x)>0.00001);
  },undefined,{timeout:8000});
  const wake=async p=>{
    // Tap the non-button home backdrop, then try the original room entry as well.
    await p.locator('.jade-home').click({position:{x:5,y:5}});
    await p.locator('[data-k=createDialog]').click();await p.locator('#sheet .x').click();
  };
  let failures=[];
  async function check(name,task){
    try{await task();console.log('PASS',name)}
    catch(e){console.log('FAIL',name,String(e.stack || e.message).slice(0,1500));failures.push(name)}
  }
  await check('a failed soundtrack request retries on subsequent actual taps',async()=>{
    const {ctx,p,count}=await setup(true);
    try{
      await p.waitForFunction(()=>document.querySelector('#toast')?.textContent.includes('配乐未加载'));
      await wake(p);
      await signal(p);
      assert.equal(count(),2,'soundtrack never requested again');
      await wake(p); assert.equal(count(),2);
    }finally{await ctx.close()}
  });
  await check('a stalled soundtrack request times out, then the next tap retries',async()=>{
    const {ctx,p,count,release}=await setup(false,true);
    try{
      await p.waitForFunction(()=>document.querySelector('#toast')?.textContent.includes('配乐未加载'),undefined,{timeout:19000});
      await wake(p);
      await signal(p);
      assert.equal(count(),2);
    }finally{release();await ctx.close()}
  });
  await check('a closed audio output context recovers on an actual tap, without duplicate music',async()=>{
    const {ctx,p,count}=await setup();
    try{
      await signal(p);
      await p.evaluate(()=>window.testAudio[0].close());
      await wake(p);
      await signal(p);
      const states=await p.evaluate(()=>window.testAudio.map(a=>({state:a.state,sources:a.testMusic.length})));
      assert.deepEqual(states,[{state:'closed',sources:1},{state:'running',sources:1}]);
      assert.equal(count(),1); // decoded soundtrack reused across output rebuild.
      await wake(p);await signal(p);
      assert.equal(await p.evaluate(()=>window.testAudio.length),2);
    }finally{await ctx.close()}
  });
  await check('a real suspended context whose resume rejects can recover on a fresh trusted tap',async()=>{
    const {ctx,p,count}=await setup();
    try{
      await signal(p);
      await p.evaluate(async()=>{
        const a=window.testAudio[0];
        await a.suspend();
        // Inject an output-device refusal; the underlying real context is suspended.
        a.resume=()=>Promise.reject(new DOMException('controlled device refusal','NotAllowedError'));
      });
      await wake(p);
      await signal(p);
      assert.equal(await p.evaluate(()=>window.testAudio.length),2);
      assert.equal(count(),1);
    }finally{await ctx.close()}
  });
  await check('a stalled resume promise cannot trap subsequent trusted taps',async()=>{
    const {ctx,p,count}=await setup();
    try{
      await signal(p);
      await p.evaluate(async()=>{
        const a=window.testAudio[0];
        await a.suspend();
        a.resume=()=>new Promise(()=>{});
      });
      await wake(p);
      await new Promise(ok=>setTimeout(ok,2350));
      await wake(p);
      await signal(p);
      assert.equal(await p.evaluate(()=>window.testAudio.length),2);
      assert.equal(count(),1);
    }finally{await ctx.close()}
  });
  await check('rapid background/foreground suspend completion, recovery and settings preserve volume',async()=>{
    const {ctx,p}=await setup();
    try{
      await signal(p);
      await p.evaluate(async()=>{
        window.yuSound.level('music',23);
        const a=window.testAudio[0],suspend=a.suspend.bind(a);
        let resolve;
        a.suspend=()=>new Promise(ok=>{resolve=()=>suspend().then(ok)});
        Object.defineProperty(document,'hidden',{configurable:true,get:()=>true});
        document.dispatchEvent(new Event('visibilitychange'));
        Object.defineProperty(document,'hidden',{configurable:true,get:()=>false});
        document.dispatchEvent(new Event('visibilitychange'));
        // Complete the real AudioContext suspension after the return-to-foreground notification.
        await resolve();
      });
      await signal(p);
      assert.equal(await p.evaluate(()=>window.yuSound.level('music')),23);
      await p.locator('[data-k=audio]').click();
      await p.locator('#music-toggle').click();
      await p.locator('#sheet .x').click();
      await wake(p);
      assert.equal(await p.evaluate(()=>window.yuSound.on()),false);
      assert.equal(await p.evaluate(()=>localStorage.getItem('yuci.audio')),'off');
      await p.locator('[data-k=audio]').click();
      await p.locator('#music-toggle').click();
      await p.locator('#sheet .x').click();
      await signal(p);
      assert.equal(await p.evaluate(()=>window.yuSound.level('music')),23);
    }finally{await ctx.close()}
  });
  await check('ordinary game polling disconnect and rejoin keep seat, soundtrack and saved volume',async()=>{
    const {ctx,p,count}=await setup();
    try{
      await signal(p);
      await p.evaluate(()=>{window.yuSound.level('music',29);window.beforeMusic=window.testAudio[0].testMusic[0]});
      let polls=0;
      await p.route('**/api/state?*',async route=>{
        polls++;
        if(polls===1)await route.abort();
        else await route.continue();
      });
      await p.locator('[data-k=createDialog]').click();
      await p.locator('#nick').fill('断线回归');
      await p.locator('#entry [type=submit]').click();
      await p.locator('.room-grid').waitFor();
      const seat=await p.evaluate(()=>sessionStorage.getItem('jinchun.seat.v1'));
      await p.waitForFunction(()=>document.querySelector('#toast')?.textContent.includes('正在重连'),undefined,{timeout:15000});
      await p.waitForFunction(()=>document.querySelector('#app').classList.contains('offline'),undefined,{timeout:5000});
      await p.waitForFunction(()=>!document.querySelector('#app').classList.contains('offline')&&state?.phase==='lobby',undefined,{timeout:15000});
      await signal(p);
      assert.equal(await p.evaluate(()=>sessionStorage.getItem('jinchun.seat.v1')),seat);
      assert.equal(await p.evaluate(()=>window.yuSound.level('music')),29);
      assert.equal(await p.evaluate(()=>window.testAudio.length),1);
      assert(await p.evaluate(()=>window.testAudio[0].testMusic[0]===window.beforeMusic));
      assert.equal(count(),1);
      assert(polls>=2);
    }finally{await ctx.close()}
  });
  assert.equal(failures.length,0,failures.join('; '));
}finally{
  await browser?.close();
  if(server.exitCode===null){server.kill();await once(server,'exit')}
  await rm(data,{recursive:true,force:true});
}
