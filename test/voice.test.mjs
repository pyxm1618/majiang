import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { voiceIce } from '../voice-server.mjs';

test('no third-party server or static client credential; only a temporary TURN identity', () => {
  assert.deepEqual(voiceIce({}, 'seat', 1000), []);
  assert.throws(() => voiceIce({VOICE_TURN_URLS:'turn:turn.example.org:3478'}, 'seat', 1000));
  const secret = 'A'.repeat(36);
  const result = voiceIce({VOICE_STUN_URLS:'stun:turn.example.org:3478', VOICE_TURN_URLS:'turn:turn.example.org:3478?transport=udp', VOICE_TURN_SECRET:secret}, 'abcd', 1000);
  assert.equal(result.length, 2);
  assert.equal(result[1].username, '3601:abcd');
  assert.equal(result[1].credential, createHmac('sha1', secret).update(result[1].username).digest('base64'));
  assert.ok(!JSON.stringify(result).includes(secret));
});

import { once } from 'node:events';
import { createServer } from 'node:http';
import { WebSocket } from 'ws';
import { createVoice } from '../voice-server.mjs';
import { handleApi, TTL } from '../app-api.mjs';

test('authenticated audio is scoped to current human seats; ordinary game APIs need no voice service',async () => {
  let now = Date.now();
  const rows = new Map(), voice = createVoice({lookup:c=>rows.get(c), now:()=>now, env:{}});
  const store = { get:c=>structuredClone(rows.get(c)), insert:r=>{rows.set(r.code,r);return true;},
    cas:(r,v)=>{if(rows.get(r.code)?.seq!==v)return false;rows.set(r.code,r);voice.reconcile(r.code);return true;},
    cleanup(){},count:()=>rows.size,grantVoice:voice.grant };
  async function api(op,body,token, backend=store) {
    const res = await handleApi(new Request('https://room.test/api/'+op,{method:'POST',headers:{
      'content-type':'application/json', ...(token?{authorization:'Bearer '+token}:{})},body:JSON.stringify(body)}),backend);
    return {status:res.status, data:await res.json()};
  }
  const p = (await api('create',{name:'owner'})).data;
  const code=p.state.code;
  assert.equal(p.roomVoice,true);
  const q=(await api('join',{code,name:'other'})).data, b=(await api('create',{})).data;
  const trivial=(await api('practice',{})).data;
  assert(!trivial.roomVoice);
  assert.equal((await api('voice-ticket',{code:trivial.state.code},trivial.token)).status,404);
  assert.equal((await api('voice-ticket',{code},p.token,{...store,grantVoice:null})).status,404);
  assert.equal((await api('voice-ticket',{code},b.token)).status,403);
  assert.equal((await api('voice-ticket',{code})).status,403);
  const server=createServer();voice.attach(server);server.listen(0,'127.0.0.1');await once(server,'listening');
  const host='127.0.0.1:'+server.address().port, sockets=[];
  async function grant(player,code=player.state.code){ const a=await api('voice-ticket',{code},player.token);assert.equal(a.status,200);return a.data; }
  const connect=(g,origin='http://'+host)=>new Promise((resolve,reject)=>{
    const ws=new WebSocket('ws://'+host+'/voice/peerjs?id='+g.id+'&token='+g.ticket, {origin});
    sockets.push(ws);
    ws.once('error',reject);
    ws.once('message',raw=>{try{assert.equal(JSON.parse(raw).type,'OPEN');resolve(ws);}catch(e){reject(e)}});
  });
  try{
    const old=await grant(p), cur=await grant(p);
    await assert.rejects(connect(old)); // newest pending ticket replaces old tab
    await assert.rejects(connect(cur,'https://other.test'));
    const ps=await connect(cur); await assert.rejects(connect(cur)); // consumed once
    assert.equal((await api('voice-ticket',{code},p.token)).status,409);
    const gs=await grant(q), qs=await connect(gs), gb=await grant(b), bs=await connect(gb);
    const rooms=[], relay=[]; for (const [ws,tag] of [[qs,'q'],[ps,'p'],[bs,'b']]) ws.on('message',r=>{
      const event=JSON.parse(r); if(event.type==='OFFER') relay.push([tag,event.src]); if(event.type==='ROOM') rooms.push([tag,event.members]);
    });
    const [caller,src,callee,dst,tag]=cur.id<gs.id?[ps,cur,qs,gs,'q']:[qs,gs,ps,cur,'p'];
    const payload={type:'media',connectionId:'mc_demo',sdp:{type:'offer',sdp:'v=0\r\nm=audio 9 RTP/SAVPF 111\r\n'}};
    caller.send(JSON.stringify({type:'OFFER',dst:gb.id,payload})); // no routing between two legitimate but unrelated rooms
    const delivered=new Promise(ok=>{const watch=raw=>{if(JSON.parse(raw).type==='OFFER'){callee.off('message',watch);ok();}};callee.on('message',watch);});
    caller.send(JSON.stringify({type:'OFFER',dst:dst.id,src:'browser-supplied',payload}));
    await delivered;
    assert.deepEqual(relay,[[tag,src.id]]);
    const closed=once(qs,'close'); const seatLeft=await api('act',{code,round:0,matchId:1,type:'leave',confirmed:true},q.token);
    assert.equal(seatLeft.status,200); await closed;
    assert.equal((await api('voice-ticket',{code},q.token)).status,403);
    // There must be no previous member in the new roster, including a player reusing that chair.
    const replacement=(await api('join',{code,name:'replacement'})).data;
    const r=await grant(replacement);assert.notEqual(r.id,gs.id);
    now+=30001; await assert.rejects(connect(r)); // ticket timeout independent of table
    assert.equal((await api('voice-lease',{code,peer:cur.id},replacement.token)).status,403);
    assert.equal((await api('voice-lease',{code,peer:cur.id},p.token)).status,200);
    const liveClosed=once(ps,'close'); now+=45*60_000;voice.reconcile(code);await liveClosed;
    const expired=structuredClone(rows.get(code));expired.updated=Date.now()-TTL-1;rows.set(code,expired);
    assert.equal((await api('voice-ticket',{code},p.token)).status,404);
    assert(rooms.filter(([tag])=>tag==='b').every(([,ids])=>ids.length===1&&ids[0]===gb.id));
  } finally{
    for(const ws of sockets) if(ws.readyState===WebSocket.OPEN) ws.terminate();
    await new Promise(ok=>server.close(ok));
  }
});
