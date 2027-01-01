// Room-level audio controller. Kept outside the game renderer; a new hand never requests the mic.
(() => {
  let room = null, session = null, sdk = null, hint = '';
  let sdkFlight = null; // The page owns the native SDK request; voice sessions only subscribe.
  const sdkURL = '/voice-sdk.js?v=1.5.5'; // Match the pinned dependency and server cache key.
  function paint() {
    const s = session, active = !!s?.peer?.open;
    const status = !s ? '已关闭' : !s.stream ? '授权中' : !active ? '连接中' : '已开启';
    const detail = hint || (!s ? '麦克风与人声已关闭' : !s.stream ? '请允许使用麦克风…' : !active ? '正在连接同桌语音…' :
      '麦克风与人声已开启 · ' + (1 + [...s.links.values()].filter(l => l.connected).length) + ' 人已连通');
    for (const btn of document.querySelectorAll('[data-k="roomVoice"]')) {
      const label = '语音，' + status + '，点击' + (s ? '关闭' : '开启') + (hint ? '。' + hint : '');
      btn.title = label; btn.setAttribute('aria-label',label);
      btn.setAttribute('aria-pressed',String(!!s));
      btn.setAttribute('aria-busy',String(!!s && !active));
      btn.classList.toggle('voice-live',active);
      btn.classList.toggle('voice-pending',!!s && !active);
      const state = btn.querySelector('.voice-state');
      if (state) state.textContent = btn.classList.contains('tool') ? (!s ? '关' : active ? '开' : '…') : status;
    }
    for (const el of document.querySelectorAll('[data-room-voice-state]')) el.textContent = detail;
  }
  async function startSDK(flight) {
    const {abort, waiters} = flight;
    function finish(error) {
      if (sdkFlight !== flight) return;
      sdkFlight = null;
      if (flight.tag) {
        flight.tag.onload = flight.tag.onerror = null;
        flight.tag.remove();
      }
      if (!error) sdk = window.Peer;
      for (const settle of waiters) settle(error);
    }
    try {
      // The initial request and its body can be cancelled. A real script tag
      // then executes the pinned, same-origin asset under script-src 'self'.
      const response = await fetch(sdkURL,{signal:abort.signal,redirect:'error',credentials:'same-origin',cache:'force-cache'});
      if (!response.ok) throw Error('SDK');
      await response.arrayBuffer();
      if (abort.signal.aborted || sdkFlight !== flight) return;
      const tag = flight.tag = document.createElement('script');
      tag.src = sdkURL;
      const previous = window.Peer;
      tag.onload = () => finish(typeof window.Peer === 'function' && window.Peer !== previous ? null : Error('SDK'));
      tag.onerror = () => finish(Error('SDK'));
      document.head.appendChild(tag);
    } catch (error) { abort.abort(); finish(error); }
  }
  function loadSDK(signal) {
    if (signal.aborted) return Promise.reject(Error('SDK cancelled'));
    if (sdk) return Promise.resolve(sdk);
    const existing = sdkFlight;
    const flight = existing || (sdkFlight = {abort:new AbortController(), tag:null, waiters:new Set()});
    return new Promise((resolve, reject) => {
      const cancel = () => settle(Error('SDK cancelled'));
      const timer = setTimeout(() => settle(Error('SDK timeout')),12000);
      function settle(error) {
        if (!flight.waiters.delete(settle)) return;
        clearTimeout(timer);
        signal.removeEventListener('abort',cancel);
        if (!flight.waiters.size && !flight.tag && sdkFlight === flight) {
          sdkFlight = null;
          flight.abort.abort();
        }
        // Removing an in-flight script tag does not cancel its network request.
        // Leave its native handlers attached, but retain no departed subscribers.
        // A new session joins this flight until actual load/error.
        if (error) reject(error);
        else resolve(sdk);
      }
      flight.waiters.add(settle);
      signal.addEventListener('abort',cancel,{once:true});
      if (!existing) startSDK(flight);
    });
  }
  function cancelCall(s, call) {
    if (call?.connectionId && s.peer?.open)
      s.peer.socket.send({type:'CANCEL', dst:call.peer, payload:{type:'media',connectionId:call.connectionId}});
  }
  function rejectCall(s, call) {
    cancelCall(s,call);
    call?.close();
  }
  function unlink(s, id, notify = true) {
    const link = s.links.get(id);
    if (!link) return;
    s.links.delete(id);
    if (notify) cancelCall(s,link.call);
    link.source?.disconnect();
    link.audio.muted = true; link.audio.pause(); link.audio.srcObject = null; link.audio.remove();
    link.call.close();
    paint();
  }
  function detach(s) {
    s.network?.abort(); s.network = null; s.renewing = null;
    const peer = s.peer; s.peer = null;
    for (const id of [...s.links.keys()]) unlink(s,id,false);
    s.members.clear(); s.nextDial.clear();
    peer?.destroy(); clearInterval(s.watch);
  }
  function end(message = '') {
    const s = session; session = null; hint = message;
    if (s) {
      clearTimeout(s.retry);
      for (const t of s.stream?.getTracks() || []) t.stop();
      detach(s);
      s.output?.close().catch(() => {});
    }
    window.yuSound?.duckMusic(false);
    paint();
    if (message) toast(message);
  }
  function micState(s) {
    for (const t of s.stream?.getAudioTracks() || []) t.enabled = !!s.peer?.open;
  }
  function unlockOutput(s) {
    // Unlock the fallback output during the same tap, before awaiting mic permission.
    // Safari/embedded browsers may refuse a new media element arriving much later.
    try {
      const Output = window.AudioContext || window.webkitAudioContext;
      if (Output) {
        s.output = new Output();
        s.outputReady = s.output.resume().then(() => s.output.state === 'running', () => false);
      }
    } catch { /* Native media playback is still available without Web Audio. */ }
  }
  function play(s,link) {
    const attempt = link.playAttempt = (link.playAttempt || 0) + 1;
    link.source?.disconnect(); link.source = null;
    link.audio.muted = false;
    if (!link.audio.srcObject) return;
    const attached = () => session === s && s.links.get(link.call.peer) === link;
    const current = () => attached() && link.playAttempt === attempt;
    link.audio.play().then(() => {
      if (!attached()) link.audio.pause();
    }, async () => {
      if (!current()) return;
      try {
        const ready = await s.outputReady;
        if (!current()) return;
        if (!ready || s.output.state !== 'running') throw Error('Output blocked');
        link.source = s.output.createMediaStreamSource(link.audio.srcObject);
        link.source.connect(s.output.destination);
        link.audio.pause(); // One output per caller, never both routes at once.
      } catch {
        if (current()) end('人声播放未获许可，语音已关闭。请再次点击语音重试。');
      }
    });
  }
  function connectCall(s, call, incoming) {
    if (session !== s || !s.peer?.open || !call || !s.members.has(call.peer) || s.links.has(call.peer))
      return rejectCall(s,call);
    const audio = document.createElement('audio');
    audio.setAttribute('playsinline',''); audio.hidden = true; audio.muted = false;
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
    for (const id of s.nextDial.keys()) if (!s.members.has(id)) s.nextDial.delete(id);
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
    if (++s.failures > 5) return end(sdkFlight?.tag
      ? '语音组件仍在下载，可刷新页面重试。打牌不受影响。'
      : '语音连接失败，请重试。打牌不受影响。');
    hint = '语音连接中断，正在重连…'; paint();
    s.retry = setTimeout(() => { s.retry = null; dial(s); }, Math.min(8000, 700 * 2**s.failures));
  }
  async function ticket(s, peer, signal) {
    const abort = new AbortController();
    const cancel = () => abort.abort();
    if (signal.aborted) cancel();
    else signal.addEventListener('abort',cancel,{once:true});
    const timer = setTimeout(cancel,12000);
    try {
      const response = await fetch(peer ? '/api/voice-lease' : '/api/voice-ticket', {
        method:'POST',headers:{'content-type':'application/json',authorization:'Bearer '+s.room.token},
        body:JSON.stringify({code:s.room.code,peer}),signal:abort.signal
      });
      // fetch resolves at headers; keep the deadline and cancellation through
      // complete body consumption. On errors we only need the HTTP status.
      if (!response.ok) {
        cancel();
        return {status:response.status,ok:false};
      }
      return {status:response.status,ok:true,data:await response.json()};
    } finally { clearTimeout(timer); signal.removeEventListener('abort',cancel); }
  }
  async function renew(s,peer) {
    const network = s.network;
    if (!network || network.signal.aborted || s.renewing) return;
    const marker = s.renewing = {};
    const active = () => session===s && s.peer===peer && s.network===network && !network.signal.aborted;
    s.renewAt=Date.now()+60000;
    try {
      const r=await ticket(s,peer.id,network.signal);
      if (!active()) return;
      if (!r.ok) { if ([403,404,410].includes(r.status)) retry(s); return; }
      const {iceServers}=r.data;
      peer.options.config.iceServers=iceServers;
      for (const link of s.links.values()) {
        const pc=link.call.peerConnection;
        if(pc && pc.signalingState!=='closed') try { pc.setConfiguration({...pc.getConfiguration(),iceServers}); } catch {}
      }
      s.renewAt=Date.now()+30*60_000;
    } catch { /* Retry next minute; server independently enforces lease expiration. */ }
    finally { if (s.renewing === marker) s.renewing = null; }
  }
  async function dial(s) {
    if (session !== s || s.network) return;
    const network = s.network = new AbortController();
    const activeAttempt = () => session===s && s.network===network && !network.signal.aborted;
    try {
      const [Peer,response] = await Promise.all([loadSDK(network.signal),ticket(s,undefined,network.signal)]);
      if (!activeAttempt()) return;
      if (response.status === 409 && s.failures === 0) return end('该座位已在另一窗口加入语音。');
      if ([403,404,410].includes(response.status)) return end('该座位的语音已不可用。');
      if (!response.ok) throw Error('ticket');
      const g = response.data;
      const secure = location.protocol === 'https:';
      const peer = new Peer(g.id, {host:location.hostname, port:Number(location.port || (secure ? 443 : 80)),
        secure,path:'/voice/',token:g.ticket, config:{iceServers:g.iceServers, iceTransportPolicy:'all'}, debug:0});
      s.peer = peer; s.pulse = Date.now(); s.renewAt = Date.now()+30*60_000;
      // PeerJS 1.5.5 is pinned. The room server delivers offers before its ICE
      // messages and only routes registered calls. Both caller construction and
      // callee answer are synchronous before another socket message is handled.
      // Unknown messages are therefore obsolete, never useful pending messages.
      // Do not allow the SDK's unbounded lost-message queue to retain them.
      if (typeof peer._storeMessage !== 'function' || !(peer._lostMessages instanceof Map) ||
          typeof peer._handleMessage !== 'function') throw Error('Unsupported voice SDK');
      peer._lostMessages.clear();
      peer._storeMessage = () => {};
      const handle = peer._handleMessage.bind(peer);
      peer._handleMessage = m => {
        if (!['ROOM','PULSE','CANCEL'].includes(m.type)) handle(m);
      };
      const active = () => activeAttempt() && s.peer === peer;
      const send = peer.socket.send.bind(peer.socket);
      // A negotiation callback may finish after local close. Never let it
      // re-register a retired call through a late offer, answer or candidate.
      peer.socket.send = m => {
        if (['OFFER','ANSWER','CANDIDATE'].includes(m.type)) {
          const link = s.links.get(m.dst);
          if (!active() || !link || link.call.connectionId !== m.payload?.connectionId) return;
        }
        send(m);
      };
      peer.on('open', () => {
        if (!active()) return;
        hint = ''; s.failures = 0; micState(s); paint();
      });
      peer.socket.on('message', m => {
        if (!active()) return;
        s.pulse = Date.now();
        if (m.type === 'ROOM' && Array.isArray(m.members)) { s.members = new Set(m.members); sync(s); }
        if (m.type === 'CANCEL') {
          const link = s.links.get(m.src);
          if (link && link.call.connectionId === m.payload?.connectionId) {
            s.nextDial.set(m.src,Date.now()+2500);
            unlink(s,m.src,false);
          }
        }
      });
      peer.on('call', call => {
        if (!active()) return call.close();
        if (!s.members.has(call.peer) || call.peer >= peer.id) return rejectCall(s,call);
        connectCall(s,call,true);
      });
      peer.on('disconnected', () => { if (active()) retry(s); });
      peer.on('error', e => { if (active() && !['peer-unavailable','webrtc'].includes(e.type)) retry(s); });
      s.watch = setInterval(() => {
        if (!active()) return;
        if (Date.now()-s.pulse > 27000) return retry(s);
        if (peer.open && !s.renewing && Date.now() >= s.renewAt) renew(s,peer);
        sync(s);
      },3000);
    } catch { if (activeAttempt()) retry(s); }
  }
  async function join() {
    if (!room || session) return;
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      hint='请用 HTTPS 在支持麦克风的浏览器打开房间。'; paint(); toast(hint); return;
    }
    const s = session = {room, stream:null, peer:null, members:new Set(), links:new Map(), nextDial:new Map(),
      network:null, renewing:null, output:null, outputReady:null, failures:0};
    unlockOutput(s);
    window.yuSound?.duckMusic(true);
    hint=''; paint();
    try {
      const stream = await navigator.mediaDevices.getUserMedia({audio:{channelCount:1, echoCancellation:true,
        noiseSuppression:true, autoGainControl:true}, video:false});
      if (s !== session) { stream.getTracks().forEach(t => t.stop()); return; }
      if (!stream.getAudioTracks().some(t => t.readyState === 'live')) {
        stream.getTracks().forEach(t => t.stop());
        return end('没有可用的麦克风，语音已关闭。你仍然可以打牌。');
      }
      s.stream=stream; micState(s);
      for (const t of stream.getTracks()) t.addEventListener('ended',() => {
        if (session === s) end('麦克风已断开，语音已关闭。请再次点击语音。');
      });
      paint(); await dial(s);
    } catch { if (s === session) end('没有可用的麦克风或未获许可。你仍然可以打牌。'); }
  }
  function toggle() {
    if (session) end();
    else return join();
  }
  window.addEventListener('pagehide', () => end());
  window.roomChat = {toggle, paint, get on(){return !!session;}, get available(){return !!room;}, bind(next) {
    if (room?.code === next?.code && room?.token === next?.token) return;
    end(); room = next; paint();
  }};
})();
