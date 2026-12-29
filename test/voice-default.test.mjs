import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {mkdtemp, mkdir, copyFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
for (const [scenario, vars, available, bare] of [
  ['installed Node, no opt-in', {}, true],
  ['operator explicitly enables', {VOICE_ENABLED:'1'}, true],
  ['operator disables', {VOICE_ENABLED:'0'}, false],
  ['invalid flag does not enable', {VOICE_ENABLED:'false'}, false],
  ['invalid relay configuration', {VOICE_TURN_URLS:'turn:relay.example.org:3478'}, false],
  ['no dependencies installed', {}, false, true],
]) {
  test('Node voice at startup: ' + scenario, {timeout:12000}, async () => {
    const dir = await mkdtemp(join(tmpdir(), 'yuci-startup-'));
    let proc;
    try {
      let code = root;
      if (bare) {
        code = join(dir, 'offline-build');
        await mkdir(join(code, 'public'), {recursive:true});
        for (const file of ['server.mjs','app-api.mjs','engine.mjs','ledger.mjs','rules.mjs','room-key.mjs','practice.mjs','voice-server.mjs','package.json','public/wall.js','public/scorebook.js'])
          await copyFile(join(root,file), join(code,file));
      }
      const env = {...process.env, PORT:'0', HOST:'127.0.0.1', YUCI_DATA:join(dir,'rooms')};
      for (const key of ['VOICE_ENABLED','VOICE_STUN_URLS','VOICE_TURN_URLS','VOICE_TURN_SECRET']) delete env[key];
      proc = spawn(process.execPath, [join(code, 'server.mjs')], {env:{...env,...vars}, stdio:['ignore','pipe','pipe']});
      const url = await new Promise((resolve,reject) => {
        const timer = setTimeout(() => reject(Error('Server did not become ready')), 4000);
        proc.stdout.on('data', d => {
          const port=String(d).match(/localhost:(\d+)/)?.[1];
          if (port) {clearTimeout(timer);resolve('http://127.0.0.1:'+port);}
        });
        proc.once('exit', c => {clearTimeout(timer);reject(Error('Server exit '+c));});
        proc.once('error', e => {clearTimeout(timer);reject(e);});
      });
      const api = (op, body, token) => fetch(url+'/api/'+op, {method:'POST',
        signal:AbortSignal.timeout(3500), headers:{'content-type':'application/json', ...(token?{authorization:'Bearer '+token}:{})},body:JSON.stringify(body)});
      const r = await api('create',{name:'测试房主'});assert.equal(r.status,201);
      const room = await r.json();assert.equal(room.state.phase,'lobby');
      assert.equal(Boolean(room.roomVoice),available);
      const guest = await api('join',{code:room.state.code,name:'测试牌友'});assert.equal(guest.status,201);
      const joined = await guest.json();assert.equal(Boolean(joined.roomVoice),available);
      const ticket=await api('voice-ticket',{code:room.state.code},joined.token);
      assert.equal(ticket.status, available?200:404);
      if(available) assert.deepEqual((await ticket.json()).iceServers,[]);
    } finally {
      if (proc?.pid && proc.exitCode===null && proc.signalCode===null) {
        const stopped=once(proc,'exit');proc.kill();await stopped;
      }
      await rm(dir,{recursive:true,force:true});
    }
  });
}
