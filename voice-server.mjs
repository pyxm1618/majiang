// Only loaded in an explicitly enabled single-process Node deployment.
// All media flows over WebRTC, never this socket. No game token in a socket URL.
import { WebSocketServer, WebSocket } from 'ws';
import { createHmac, randomBytes } from 'node:crypto';
import { TTL } from './app-api.mjs';

const fresh = () => randomBytes(18).toString('hex');
const lifetime = 45 * 60_000;
export function voiceIce(env, quotaIdentity, now) {
  const parse = (value, prefix) => {
    const urls = (value || '').split(',').map(s => s.trim()).filter(Boolean);
    if (urls.some(url => !prefix.test(url) || /[\s@\/]/.test(url))) throw Error('Invalid voice ICE URL');
    return urls;
  };
  const stun = parse(env.VOICE_STUN_URLS, /^stuns?:/);
  const turn = parse(env.VOICE_TURN_URLS, /^turns?:/);
  const result = stun.length ? [{urls: stun}] : [];
  if (turn.length) {
    if (!env.VOICE_TURN_SECRET || env.VOICE_TURN_SECRET.length < 32) throw Error('Missing voice TURN secret (32+ chars)');
    // Coturn accounts REST credentials by the persistent part after the timestamp.
    // Use fixed 15-minute issuance windows: identical requests cannot mint fresh
    // credentials or slide expiration; every issued credential has 45-60 min left.
    const username = (Math.floor(now / 900000) + 4) * 900 + ':' + quotaIdentity;
    result.push({urls: turn, username, credential: createHmac('sha1', env.VOICE_TURN_SECRET).update(username).digest('base64')});
  }
  return result;
}

export function createVoice({lookup, env = process.env, now = Date.now}) {
  voiceIce(env, 'config-check', now());
  const wss = new WebSocketServer({noServer: true, maxPayload: 32768, perMessageDeflate: false});
  const pending = new Map(), live = new Map();
  function seatIce(code, seat) {
    // Use the stable, authenticated occupancy identity, not PeerJS connection IDs
    // or the displayed East/South/West/North index (which changes on rematch).
    // Domain-separated HMAC prevents disclosing either the room code or bearer.
    const subject = env.VOICE_TURN_SECRET
      ? createHmac('sha256', env.VOICE_TURN_SECRET)
        .update(JSON.stringify(['yuci-room-voice-quota-v1', code, seat])).digest('hex')
      : '';
    return voiceIce(env, subject, now());
  }
  function authorized(v) {
    const room = lookup(v.code);
    return room && !room.practice && room.phase !== 'closed' && now() - room.updated <= TTL &&
      room.seats.some(p => p && !p.bot && p.token === v.seat);
  }
  function grant(code, seat, renewId) {
    const v = {code, seat, id: fresh(), ticket: fresh(), expires: now() + 30000};
    if (!authorized(v)) return {status: 403, error: '此座位不能加入语音'};
    reconcile(code);
    if (renewId !== undefined) {
      const current = live.get(renewId);
      if (!current || current.code !== code || current.seat !== seat)
        return {status:403,error:'语音连接已失效'};
      current.expires = now() + lifetime;
      return {iceServers:seatIce(current.code,current.seat)};
    }
    if (members(code).some(p => p.seat === seat))
      return {status: 409, error: '该座位的语音已在另一窗口连接'};
    // At most one unused ticket per actual seat; no global public discovery.
    for (const [id,p] of pending) if (p.expires <= now() || (p.code === code && p.seat === seat)) pending.delete(id);
    pending.set(v.id, v);
    return {id: v.id, ticket: v.ticket, iceServers: seatIce(v.code,v.seat)};
  }
  function send(v, message) {
    if (v.ws.readyState === WebSocket.OPEN && v.ws.bufferedAmount < 128 * 1024) v.ws.send(JSON.stringify(message));
    else v.ws.terminate();
  }
  function members(code) { return [...live.values()].filter(v => v.code === code); }
  function roster(code) {
    const group = members(code), ids = group.map(p => p.id);
    for (const v of group) send(v, {type:'ROOM', members:ids});
  }
  function drop(v) {
    if (!live.delete(v.id)) return;
    v.ws.terminate();
    for (const other of members(v.code)) { other.calls.delete(v.id); send(other, {type:'LEAVE', src:v.id}); }
    roster(v.code);
  }
  function valid(v) { return now() < v.expires && authorized(v); }
  function reconcile(code) {
    for (const p of members(code)) if (!valid(p)) drop(p);
  }
  function message(v, raw, binary) {
    if (!valid(v)) return drop(v);
    if (now() - v.window >= 10000) { v.window = now(); v.count = 0; }
    if (binary || ++v.count > 180) return drop(v);
    let m;
    try { m = JSON.parse(raw); } catch { return drop(v); }
    if (!m || m.type === 'HEARTBEAT') return;
    const other = live.get(m.dst), p = m.payload;
    if (!other || other === v || other.code !== v.code || !valid(other)) return;
    if (!p || p.type !== 'media' || typeof p.connectionId !== 'string' || !/^mc_[\w-]{1,80}$/.test(p.connectionId)) return;
    // Signaling is bounded to one audio call per pair. Ignore packets for stale calls.
    const caller = v.id < other.id ? v : other;
    const callee = caller === v ? other : v;
    const active = caller.calls.get(callee.id);
    const payload = {type:'media', connectionId:p.connectionId};
    if (m.type === 'OFFER') {
      if (caller !== v) return;
      // Do not replace an existing pair behind the other player's back.
      // Reject a second call without disturbing the accepted one.
      if (active) {
        if (active !== p.connectionId) send(v, {type:'CANCEL', src:other.id, payload});
        return;
      }
    } else {
      if (active !== p.connectionId) return;
      if (m.type === 'CANCEL') {
        caller.calls.delete(callee.id);
        send(other, {type:'CANCEL', src:v.id, payload});
        return;
      }
      if (m.type === 'ANSWER' && v !== callee) return;
    }
    if (m.type === 'CANDIDATE') {
      if (typeof p.candidate?.candidate !== 'string' || p.candidate.candidate.length > 2048) return;
      const {candidate, sdpMid, sdpMLineIndex, usernameFragment} = p.candidate;
      if ((sdpMid != null && (typeof sdpMid !== 'string' || sdpMid.length > 32)) ||
          (sdpMLineIndex != null && ![0,1].includes(sdpMLineIndex)) ||
          (usernameFragment != null && (typeof usernameFragment !== 'string' || usernameFragment.length > 256))) return;
      payload.candidate = {candidate, sdpMid, sdpMLineIndex, usernameFragment};
    } else if (m.type === 'OFFER' || m.type === 'ANSWER') {
      if (typeof p.sdp?.sdp !== 'string' || p.sdp.type !== m.type.toLowerCase()) return;
      const media = p.sdp.sdp.match(/^m=\S+/gm) || [];
      // PeerJS also negotiates its internal call-lifecycle data channel. No video / app data offers.
      if (media.filter(m => m === 'm=audio').length !== 1 || media.filter(m => m === 'm=application').length > 1 ||
          media.some(m => !['m=audio','m=application'].includes(m))) return;
      if (m.type === 'OFFER') caller.calls.set(callee.id,p.connectionId);
      payload.sdp = {type:p.sdp.type, sdp:p.sdp.sdp};
    } else return;
    send(other, {type:m.type, src:v.id, payload}); // never trust a supplied sender
  }
  function attach(server) {
    server.on('upgrade', (req, socket, head) => {
      // HTTP has handed ownership of this raw socket to the upgrade listener.
      // Handle its errors and bound the handshake lifetime before reading input.
      const onError = () => socket.destroy();
      socket.on('error',onError);
      const deadline = setTimeout(() => socket.destroy(),1000);
      deadline.unref();
      const clearDeadline = () => clearTimeout(deadline);
      socket.once('close',clearDeadline);
      const deny = () => {
        if (!socket.destroyed) socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n', () => socket.destroy());
      };
      let u;
      try { u = new URL(req.url, 'http://voice.invalid'); } catch { return deny(); }
      const origin = req.headers.origin, host = req.headers.host;
      if (u.pathname !== '/voice/peerjs' || !host || ![('https://' + host), ('http://' + host)].includes(origin)) return deny();
      const v = pending.get(u.searchParams.get('id'));
      if (!v || u.searchParams.get('token') !== v.ticket || !valid(v)) return deny();
      pending.delete(v.id);
      wss.handleUpgrade(req, socket, head, ws => {
        // ws owns transport errors after a successful handshake.
        clearDeadline();
        socket.off('close',clearDeadline);
        socket.off('error',onError);
        Object.assign(v, {ws, expires:now()+lifetime, window:now(), count:0, alive:true, calls:new Map()});
        delete v.ticket;
        live.set(v.id,v);
        ws.on('error', () => drop(v));
        ws.on('close', () => drop(v));
        ws.on('pong', () => { v.alive = true; });
        ws.on('message', (raw, binary) => message(v,raw,binary));
        send(v, {type:'OPEN'}); roster(v.code);
      });
    });
    const timer = setInterval(() => {
      for (const [id,p] of pending) if (p.expires <= now() || !authorized(p)) pending.delete(id);
      for (const v of live.values()) {
        if (!v.alive || !valid(v)) { drop(v); continue; }
        v.alive = false; v.ws.ping(); send(v, {type:"PULSE"});
      }
    },10000);
    timer.unref();
    server.on('close', () => { clearInterval(timer); for (const v of live.values()) drop(v); wss.close(); });
  }
  return {grant, reconcile, attach};
}
