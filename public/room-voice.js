// Room-level audio controller. Kept outside the game renderer; a new hand never requests the mic.
(() => {
  let room = null, session = null, sdk = null, hint = '';
  const controls = '<h2>房间语音</h2><p>仅同房牌友可听见，不录音、不转写。</p><p id="room-voice-state" role="status"></p>' +
    '<div class="doors"><button class="gold" data-voice="join">加入语音（开启麦克风）</button>' +
    '<button class="glass" data-voice="mic"></button><button class="glass" data-voice="speaker"></button>' +
    '<button class="glass" data-voice="leave">退出语音</button></div>';
  function paint() {
    const active = !!session?.peer?.open;
    for (const btn of document.querySelectorAll('[data-k="roomVoice"]')) {
      const label = !active ? '房间语音' : session.mic ? '语音中 · 麦克风开启' : '语音中 · 麦克风已关';
      btn.title = label; btn.setAttribute('aria-label',label);
      btn.classList.toggle('voice-live', active && session.mic);
      if (!btn.querySelector('svg')) btn.textContent = label;
    }
    const el = document.querySelector('#room-voice-state');
    if (!el) return;
    const s = session, live = !!s?.stream;
    el.textContent = hint || (!s ? '尚未加入，麦克风关闭' : !live ? '等待麦克风许可…' : !s.peer?.open ? '正在连接房间语音…' :
      '语音中 · ' + (1 + [...s.links.values()].filter(l => l.connected).length) + ' 人已连通');
    for (const [key, show, label, pressed] of [
      ['join', !s], ['leave', !!s], ['mic', live, s?.mic ? '关闭麦克风' : '开启麦克风', s?.mic],
      ['speaker', live, s?.speaker && !s?.blocked ? '关闭扬声器' : '开启扬声器', s?.speaker && !s?.blocked]
    ]) {
      const b = document.querySelector('[data-voice="' + key + '"]');
      if (!b) continue;
      b.hidden = !show; b.style.display = show ? '' : 'none';
      if (label) b.textContent = label;
      if (pressed !== undefined) b.setAttribute('aria-pressed', String(pressed));
    }
  }
  function loadSDK() {
    if (!sdk) sdk = new Promise((resolve, reject) => {
      const tag = document.createElement('script');
      tag.src = '/voice-sdk.js';
      tag.onload = () => window.Peer ? resolve(window.Peer) : reject(Error('SDK'));
      tag.onerror = () => { tag.remove(); reject(Error('SDK')); };
      document.head.appendChild(tag);
    }).catch(e => { sdk = null; throw e; });
    return sdk;
  }
  function unlink(s, id) {
    const link = s.links.get(id);
    if (!link) return;
    s.links.delete(id);
    link.audio.pause(); link.audio.srcObject = null; link.audio.remove();
    link.call.close();
    paint();
  }
  function detach(s) {
    const peer = s.peer; s.peer = null;
    for (const id of [...s.links.keys()]) unlink(s,id);
    s.members.clear(); s.nextDial.clear();
    peer?.destroy(); clearInterval(s.watch);
  }
  function end(message = '') {
    const s = session; session = null; hint = message;
    if (s) {
      s.abort.abort(); clearTimeout(s.retry);
      for (const t of s.stream?.getTracks() || []) t.stop();
      detach(s);
    }
    paint();
  }
  function micState(s) {
    for (const t of s.stream?.getAudioTracks() || []) t.enabled = !!(s.mic && s.peer?.open);
  }
  function play(s,link) {
    link.audio.muted = !s.speaker;
    if (s.speaker && link.audio.srcObject)
      link.audio.play().catch(() => {
        if (session === s && s.links.get(link.call.peer) === link) {
          s.blocked = true; hint = '请点“开启扬声器”播放牌友的声音'; paint();
        }
      });
  }
  function connectCall(s, call, incoming) {
    if (session !== s || !s.peer?.open || !call || !s.members.has(call.peer) || s.links.has(call.peer))
      return call?.close();
    const audio = document.createElement('audio');
    audio.setAttribute('playsinline',''); audio.autoplay = true; audio.hidden = true; audio.muted = !s.speaker;
    document.body.appendChild(audio);
    const link = {call, audio, connected:false, started:Date.now()}; s.links.set(call.peer,link);
    const lost = () => {
      if (s.links.get(call.peer) === link) {
        s.nextDial.set(call.peer,Date.now()+2500); unlink(s,call.peer);
      }
    };
    call.on('close',lost); call.on('error',lost);
    call.on('stream',stream => {
      if (s.links.get(call.peer) !== link) return;
      audio.srcObject = stream; play(s,link);
    });
    call.on('iceStateChanged', state => {
      if (s.links.get(call.peer) !== link) return;
      link.connected = state === 'connected' || state === 'completed';
      if (link.connected) {
        link.started = Date.now();
        for (const sender of call.peerConnection?.getSenders() || []) {
          if (sender.track?.kind !== 'audio') continue;
          const p = sender.getParameters();
          if (p.encodings?.length) {
            p.encodings[0].maxBitrate = 24000;
            sender.setParameters(p).catch(() => {}); // An unsupported cap is not a call failure.
          }
        }
      } else if (state === 'disconnected') link.started = Date.now();
      paint();
    });
    if (incoming) call.answer(s.stream);
  }
  function sync(s) {
    if (session !== s || !s.peer?.open) return;
    for (const [id,link] of s.links) {
      if (!s.members.has(id) || (!link.connected && Date.now()-link.started > 20000)) unlink(s,id);
    }
    for (const id of s.members) {
      // Exactly one caller per pair. Regenerated opaque IDs prevent a replacement inheriting an old call.
      if (id <= s.peer.id || s.links.has(id) || (s.nextDial.get(id)||0) > Date.now()) continue;
      s.nextDial.set(id,Date.now()+3000);
      connectCall(s, s.peer.call(id,s.stream), false);
    }
    paint();
  }
  function retry(s) {
    if (session !== s || s.retry) return;
    detach(s); micState(s);
    if (++s.failures > 5) return end('语音连接失败，请重试。打牌不受影响。');
    hint = '语音连接中断，正在重连…'; paint();
    s.retry = setTimeout(() => { s.retry = null; dial(s); }, Math.min(8000, 700 * 2**s.failures));
  }
  async function ticket(s, peer) {
    const abort = new AbortController();
    const cancel = () => abort.abort();
    s.abort.signal.addEventListener('abort',cancel,{once:true});
    const timer = setTimeout(cancel,12000);
    try {
      return await fetch(peer ? '/api/voice-lease' : '/api/voice-ticket', {
        method:'POST',headers:{'content-type':'application/json',authorization:'Bearer '+s.room.token},
        body:JSON.stringify({code:s.room.code,peer}),signal:abort.signal
      });
    } finally { clearTimeout(timer); s.abort.signal.removeEventListener('abort',cancel); }
  }
  async function renew(s,peer) {
    s.renewAt=Date.now()+60000;
    try {
      const r=await ticket(s,peer.id);
      if (!r.ok) { if ([403,404,410].includes(r.status) && s.peer===peer) retry(s); return; }
      const {iceServers}=await r.json(); if(session!==s || s.peer!==peer) return;
      peer.options.config.iceServers=iceServers;
      for (const link of s.links.values()) {
        const pc=link.call.peerConnection;
        if(pc && pc.signalingState!=='closed') try { pc.setConfiguration({...pc.getConfiguration(),iceServers}); } catch {}
      }
      s.renewAt=Date.now()+30*60_000;
    } catch { /* Retry next minute; server independently enforces lease expiration. */ }
  }
  async function dial(s) {
    if (session !== s) return;
    try {
      const [Peer,response] = await Promise.all([loadSDK(),ticket(s)]);
      if (session !== s) return;
      if (response.status === 409 && s.failures === 0) return end('该座位已在另一窗口加入语音。');
      if ([403,404,410].includes(response.status)) return end('该座位的语音已不可用。');
      if (!response.ok) throw Error('ticket');
      const g = await response.json();
      if (session !== s) return;
      const secure = location.protocol === 'https:';
      const peer = new Peer(g.id, {host:location.hostname, port:Number(location.port || (secure ? 443 : 80)),
        secure,path:'/voice/',token:g.ticket, config:{iceServers:g.iceServers, iceTransportPolicy:'all'}, debug:0});
      s.peer = peer; s.pulse = Date.now(); s.renewAt = Date.now()+30*60_000;
      const active = () => session === s && s.peer === peer;
      peer.on('open', () => {
        if (!active()) return;
        hint = ''; s.failures = 0; micState(s); paint();
      });
      peer.socket.on('message', m => {
        if (!active()) return;
        s.pulse = Date.now();
        if (m.type === 'ROOM' && Array.isArray(m.members)) { s.members = new Set(m.members); sync(s); }
      });
      peer.on('call', call => {
        if (!active() || !s.members.has(call.peer) || call.peer >= peer.id) return call.close();
        connectCall(s,call,true);
      });
      peer.on('disconnected', () => { if (active()) retry(s); });
      peer.on('error', e => { if (active() && !['peer-unavailable','webrtc'].includes(e.type)) retry(s); });
      s.watch = setInterval(() => {
        if (!active()) return;
        if (Date.now()-s.pulse > 27000) return retry(s);
        if (peer.open && Date.now() >= s.renewAt) renew(s,peer);
        sync(s);
      },3000);
    } catch { if (session === s) retry(s); }
  }
  async function join() {
    if (!room || session) return;
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      hint='请用 HTTPS 在支持麦克风的浏览器打开房间。'; paint(); return;
    }
    const s = session = {room, stream:null, peer:null, members:new Set(), links:new Map(), nextDial:new Map(),
      abort:new AbortController(), mic:true, speaker:true, failures:0};
    hint=''; paint();
    try {
      const stream = await navigator.mediaDevices.getUserMedia({audio:{channelCount:1, echoCancellation:true,
        noiseSuppression:true, autoGainControl:true}, video:false});
      if (s !== session) { stream.getTracks().forEach(t => t.stop()); return; }
      s.stream=stream; micState(s);
      for (const t of stream.getTracks()) t.addEventListener('ended',() => {
        if (session === s) end('麦克风已断开，请重新加入语音。');
      });
      paint(); await dial(s);
    } catch { if (s === session) end('没有可用的麦克风或未获许可。你仍然可以打牌。'); }
  }
  document.addEventListener('click', e => {
    const key = e.target.closest('[data-voice]')?.dataset.voice, s=session;
    if (key==='join') join();
    if (key==='leave') end();
    if (key==='mic' && s?.stream) { s.mic=!s.mic; micState(s); paint(); }
    if (key==='speaker' && s?.stream) {
      s.speaker = s.blocked || !s.speaker; s.blocked=false; hint='';
      for (const l of s.links.values()) play(s,l); paint();
    }
  });
  window.addEventListener('pagehide', () => end());
  window.roomChat = {controls, paint, get available(){return !!room;}, bind(next) {
    if (room?.code === next?.code && room?.token === next?.token) return;
    end(); room = next;
  }};
})();
