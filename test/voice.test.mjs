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
  assert.equal(result[1].username, '3600:abcd');
  assert.equal(result[1].credential, createHmac('sha1', secret).update(result[1].username).digest('base64'));
  assert.ok(!JSON.stringify(result).includes(secret));
});

import { once, EventEmitter } from 'node:events';
import { createServer } from 'node:http';
import { WebSocket } from 'ws';
import { createVoice } from '../voice-server.mjs';
import { handleApi, TTL } from '../app-api.mjs';

// Safe lifecycle simulation: no external connection, reset injection or load.
test('rejected upgrade owns raw transport errors and closes after response or deadline',async () => {
  const emitter = new EventEmitter();
  createVoice({lookup:()=>null,env:{}}).attach(emitter);
  class FixtureSocket extends EventEmitter {
    destroyed = false;
    end(text,callback) { this.reply=text; this.finish=callback; }
    destroy() { if(!this.destroyed){this.destroyed=true;this.emit('close');} }
  }
  const check = () => {
    const socket=new FixtureSocket();
    emitter.emit('upgrade',{url:'/voice/peerjs',headers:{host:'fixture.test'}},socket,Buffer.alloc(0));
    assert.match(socket.reply,/403 Forbidden/);
    assert.equal(socket.listenerCount('error'),1);
    return socket;
  };
  try {
    const normal=check(); normal.finish(); assert(normal.destroyed);
    const transport=check(); transport.emit('error',new Error('fixture transport ended')); assert(transport.destroyed);
    const deadline=check();
    const closed=once(deadline,'close',{signal:AbortSignal.timeout(2000)});
    await closed; assert(deadline.destroyed);
  } finally { emitter.emit('close'); }
});

function awaitFrame(ws, match) {
  return new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>{ws.off('message',watch);reject(Error('Expected signaling frame not received'));},2000);
    function watch(raw){
      const frame=JSON.parse(raw);
      if(match(frame)){clearTimeout(timer);ws.off('message',watch);resolve(frame);}
    }
    ws.on('message',watch);
  });
}
async function barrier(ws) {
  const pong=once(ws,'pong',{signal:AbortSignal.timeout(2000)});
  ws.ping(); await pong;
}
test('authenticated audio is scoped to current human seats; ordinary game APIs need no voice service',async () => {
  let now = Math.floor(Date.now()/900000)*900000+1000;
  const env = {VOICE_TURN_URLS:'turn:turn.example.org:3478?transport=udp', VOICE_TURN_SECRET:'isolated-test-not-a-production-secret'};
  const rows = new Map(), voice = createVoice({lookup:c=>rows.get(c), now:()=>now, env});
  const turn = grant => grant.iceServers.find(i=>i.credential);
  const quota = grant => turn(grant).username.split(':')[1];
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
    assert.notEqual(old.id,cur.id);
    assert.deepEqual(turn(old),turn(cur));
    assert.match(quota(cur),/^[a-f0-9]{64}$/);
    assert.ok(!JSON.stringify(cur.iceServers).includes(p.token));
    assert.ok(!JSON.stringify(cur.iceServers).includes(env.VOICE_TURN_SECRET));
    await assert.rejects(connect(old)); // newest pending ticket replaces old tab
    await assert.rejects(connect(cur,'https://other.test'));
    const ps=await connect(cur); await assert.rejects(connect(cur)); // consumed once
    assert.equal((await api('voice-ticket',{code},p.token)).status,409);
    const gs=await grant(q), qs=await connect(gs), gb=await grant(b), bs=await connect(gb);
    const third=(await api('join',{code,name:'third'})).data;
    const fourth=(await api('join',{code,name:'fourth'})).data;
    const gt=await grant(third), gf=await grant(fourth);
    assert.equal(new Set([cur,gs,gt,gf,gb].map(quota)).size,5);
    const lease=async player=>(await api('voice-lease',{code,peer:cur.id},player.token));
    const firstLease=await lease(p);
    assert.equal(firstLease.status,200); assert.deepEqual(turn(firstLease.data),turn(cur));
    // A rematch changes wind positions, not authenticated seat occupancy.
    const inRoom=structuredClone(rows.get(code));
    [inRoom.seats[0],inRoom.seats[1]]=[inRoom.seats[1],inRoom.seats[0]];
    rows.set(code,inRoom);
    // Advance the issuer to its next issuance window while the old one remains valid.
    now+=900000;
    const nextLease=await lease(p);
    assert.equal(nextLease.status,200);
    assert.notEqual(turn(nextLease.data).username,turn(cur).username);
    assert.equal(quota(nextLease.data),quota(cur));
    const again=await lease(p);assert.deepEqual(turn(again.data),turn(nextLease.data));
    assert.equal(ps.readyState,WebSocket.OPEN);
    [inRoom.seats[0],inRoom.seats[1]]=[inRoom.seats[1],inRoom.seats[0]];
    rows.set(code,inRoom);
    const rooms=[], relay=[]; for (const [ws,tag] of [[qs,'q'],[ps,'p'],[bs,'b']]) ws.on('message',r=>{
      const event=JSON.parse(r); if(event.type==='OFFER') relay.push([tag,event.src]); if(event.type==='ROOM') rooms.push([tag,event.members]);
    });
    const [caller,src,callee,dst,tag]=cur.id<gs.id?[ps,cur,qs,gs,'q']:[qs,gs,ps,cur,'p'];
    const payload={type:'media',connectionId:'mc_demo',sdp:{type:'offer',sdp:'v=0\r\nm=audio 9 RTP/SAVPF 111\r\n'}};
    // Cross-room check uses valid caller ordering and two socket barriers,
    // so rejection is due to membership, not incidental random ID ordering.
    const [foreignFrom,foreignTo,foreignDest]=cur.id<gb.id?[ps,bs,gb]:[bs,ps,cur];
    foreignFrom.send(JSON.stringify({type:'OFFER',dst:foreignDest.id,payload}));
    await barrier(foreignFrom); await barrier(foreignTo);
    assert.deepEqual(relay,[]);
    const delivered=awaitFrame(callee,f=>f.type==='OFFER');
    caller.send(JSON.stringify({type:'OFFER',dst:dst.id,src:'browser-supplied',payload}));
    await delivered;
    assert.deepEqual(relay,[[tag,src.id]]);
    // A normal call cancellation retires this exact pair's signaling state and
    // allows a later call. A second offer cannot silently replace a live one.
    const second={...payload,connectionId:'mc_next'};
    const refused=awaitFrame(caller,f=>f.type==='CANCEL'&&f.payload.connectionId===second.connectionId);
    caller.send(JSON.stringify({type:'OFFER',dst:dst.id,payload:second}));
    await refused; await barrier(callee);
    assert.deepEqual(relay,[[tag,src.id]]);
    const cancelled=awaitFrame(caller,f=>f.type==='CANCEL'&&f.payload.connectionId===payload.connectionId);
    callee.send(JSON.stringify({type:'CANCEL',dst:src.id,payload:{type:'media',connectionId:payload.connectionId}}));
    await cancelled;
    const resumedOffer=awaitFrame(callee,f=>f.type==='OFFER'&&f.payload.connectionId===second.connectionId);
    caller.send(JSON.stringify({type:'OFFER',dst:dst.id,payload:second}));
    await resumedOffer;
    assert.deepEqual(relay,[[tag,src.id],[tag,src.id]]);
    const closed=once(qs,'close'); const seatLeft=await api('act',{code,round:0,matchId:1,type:'leave',confirmed:true},q.token);
    assert.equal(seatLeft.status,200); await closed;
    assert.equal((await api('voice-ticket',{code},q.token)).status,403);
    // There must be no previous member in the new roster, including a player reusing that chair.
    const replacement=(await api('join',{code,name:'replacement'})).data;
    const r=await grant(replacement);assert.notEqual(r.id,gs.id);
    assert.notEqual(quota(r),quota(gs)); // new authorized occupant; former occupancy cannot renew
    assert.equal((await api('voice-lease',{code,peer:gs.id},q.token)).status,403);
    // Fresh signaling peer for a still-authorized occupancy retains its quota.
    const restored=(await api('voice-ticket',{code},replacement.token)).data;
    assert.notEqual(r.id,restored.id); assert.deepEqual(turn(r),turn(restored));
    now+=30001; await assert.rejects(connect(restored)); // ticket timeout independent of table
    assert.equal((await api('voice-lease',{code,peer:cur.id},replacement.token)).status,403);
    assert.equal((await api('voice-lease',{code,peer:cur.id},p.token)).status,200);
    const wasClosed=once(ps,'close'); ps.close(); await wasClosed;
    // The client close event can precede the server's close callback. Wait for
    // the server's actual retirement boundary before expecting a fresh ticket.
    let oldLease=await lease(p);
    for(let attempt=0;oldLease.status===200 && attempt<100;attempt++){
      await new Promise(ok=>setTimeout(ok,10));
      oldLease=await lease(p);
    }
    assert.equal(oldLease.status,403);
    const resumed=await grant(p);
    assert.notEqual(resumed.id,cur.id); assert.equal(quota(resumed),quota(cur));
    assert.equal((await api('voice-lease',{code,peer:cur.id},p.token)).status,403);
    const resumedSocket=await connect(resumed);
    const liveClosed=once(resumedSocket,'close'); now+=45*60_000;voice.reconcile(code);await liveClosed;
    const expired=structuredClone(rows.get(code));expired.updated=Date.now()-TTL-1;rows.set(code,expired);
    assert.equal((await api('voice-ticket',{code},p.token)).status,404);
    assert(rooms.filter(([tag])=>tag==='b').every(([,ids])=>ids.length===1&&ids[0]===gb.id));
  } finally{
    for(const ws of sockets) if(ws.readyState===WebSocket.OPEN) ws.terminate();
    await new Promise(ok=>server.close(ok));
  }
});
