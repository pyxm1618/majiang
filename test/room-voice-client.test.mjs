import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const source = readFileSync(new URL('../public/room-voice.js', import.meta.url), 'utf8');
const deferred = () => {
  let resolve, reject;
  const promise = new Promise((ok, no) => { resolve = ok; reject = no; });
  return { promise, resolve, reject };
};
const flush = () => new Promise(resolve => setImmediate(resolve));

// No real microphone, browser, timers, network or room data in the unit suite.
function harness(options = {}) {
  const tracks = [], peers = [], outputs = [], audios = [], requests = [], messages = [], ducks = [], timers = new Map();
  const playback = [...(options.playPromises || [])];
  const events = {}, status = { textContent: '' };
  let timerId = 0, micRequests = 0;
  function button(tool = false) {
    const classes = new Set([tool ? 'tool' : 'glass']);
    const state = { textContent: '' }, attributes = new Map();
    return { state, attributes, title: '',
      setAttribute: (key, value) => attributes.set(key, value),
      querySelector: selector => selector === '.voice-state' ? state : null,
      classList: { contains: key => classes.has(key), toggle(key, on) { if (on) classes.add(key); else classes.delete(key); } },
    };
  }
  const buttons = [button(), button(true)];
  function stream() {
    const track = new EventEmitter();
    Object.assign(track, { kind: 'audio', readyState: 'live', enabled: true,
      stop() { this.readyState = 'ended'; }, addEventListener(key, listener) { this.on(key, listener); } });
    tracks.push(track);
    return { getTracks: () => [track], getAudioTracks: () => [track] };
  }
  class Call extends EventEmitter {
    constructor(peer) {
      super(); this.peer = peer; this.connectionId = 'mc_fixture';
      this.parameters = { encodings: [{}] };
      this.peerConnection = { getSenders: () => [{ track: { kind: 'audio' },
        getParameters: () => this.parameters, setParameters: async value => { this.parameters = value; } }] };
    }
    answer(value) { this.answered = value; }
    close() { if (!this.closed) { this.closed = true; this.emit('close'); } }
  }
  class Peer extends EventEmitter {
    constructor(id, options) {
      super(); this.id = id; this.options = options; this.open = false; this.calls = [];
      this._lostMessages = new Map(); this._storeMessage = () => {}; this._handleMessage = () => {};
      this.socket = new EventEmitter(); this.socket.send = () => {};
      peers.push(this);
      queueMicrotask(() => {
        if (this.destroyed) return;
        this.open = true; this.emit('open');
        this.socket.emit('message', { type: 'ROOM', members: [id, ...(options.members || [])] });
      });
    }
    call(id) {
      const call = new Call(id); this.calls.push(call);
      queueMicrotask(() => {
        if (call.closed || this.destroyed) return;
        call.emit('stream', { remote: true }); call.emit('iceStateChanged', 'connected');
      });
      return call;
    }
    destroy() { this.destroyed = true; this.open = false; for (const call of this.calls) call.close(); }
  }
  const RawPeer = Peer;
  class FixturePeer extends RawPeer {
    constructor(id, config) { super(id, { ...config, members: options.remote ? ['b'] : [] }); }
  }
  class Output {
    constructor() { this.state = 'suspended'; this.sources = []; this.destination = {}; outputs.push(this); }
    async resume() {
      if (options.outputBlocked) throw Error('Output permission denied');
      this.state = 'running';
    }
    async close() { this.state = 'closed'; }
    createMediaStreamSource(stream) {
      const node = { stream, connected: false, connect() { this.connected = true; }, disconnect() { this.connected = false; } };
      this.sources.push(node); return node;
    }
  }
  const scope = { Map, Set, AbortController, URL, queueMicrotask, isSecureContext: !options.insecure,
    location: new URL('https://game.invalid/'), AudioContext: Output,
    navigator: { mediaDevices: { getUserMedia(constraints) {
      micRequests++; scope.constraints = constraints;
      return options.getMicrophone ? options.getMicrophone(stream, micRequests) : Promise.resolve(stream());
    } } },
    yuSound: { duckMusic: value => ducks.push(value) }, toast: message => messages.push(message),
    addEventListener(key, listener) { events[key] = listener; },
    setTimeout(fn, ms) { const id = ++timerId; timers.set(id, { fn, ms }); return id; },
    clearTimeout(id) { timers.delete(id); },
    setInterval(fn, ms) { const id = ++timerId; timers.set(id, { fn, ms, interval: true }); return id; },
    clearInterval(id) { timers.delete(id); },
    async fetch(url, init) {
      requests.push({ url, init });
      if (url.startsWith('/voice-sdk')) {
        if (options.sdkFetch) return options.sdkFetch(init);
        return { ok: true, arrayBuffer: async () => new ArrayBuffer(0) };
      }
      return { ok: true, status: 200, json: async () => ({ id: 'a', ticket: 'one-use-ticket', iceServers: [] }) };
    },
    document: {
      querySelectorAll(selector) { return selector === '[data-k="roomVoice"]' ? buttons : selector === '[data-room-voice-state]' ? [status] : []; },
      head: { appendChild(tag) { queueMicrotask(() => { scope.Peer = FixturePeer; tag.onload?.(); }); } },
      body: { appendChild() {} },
      createElement(kind) {
        if (kind === 'script') return { remove() { this.removed = true; } };
        assert.equal(kind, 'audio');
        const audio = { paused: true, srcObject: null, setAttribute() {}, remove() { this.removed = true; },
          pause() { this.paused = true; },
          play() {
            if (playback.length) return playback.shift().then(() => { this.paused = false; });
            if (options.playPromise) return options.playPromise.then(() => { this.paused = false; });
            if (options.autoplayBlocked) return Promise.reject(Error('Autoplay blocked'));
            this.paused = false; return Promise.resolve();
          } };
        audios.push(audio); return audio;
      },
    },
  };
  scope.window = scope;
  runInNewContext(source, scope, { filename: 'room-voice.js' });
  const chat = scope.roomChat;
  chat.bind({ code: '123456', token: 'seat-token' });
  return { chat, scope, tracks, peers, outputs, audios, requests, messages, ducks, timers, events, buttons, button, status, stream,
    get micRequests() { return micRequests; }, dispose() { chat.bind(null); } };
}

test('同一次开启请求麦克风并准备人声；下一次点击同时释放采集、通话、输出和配乐压低', async () => {
  const h = harness({ remote: true });
  try {
    assert.equal(h.micRequests, 0);
    assert.equal(h.outputs.length, 0);
    assert.equal(h.chat.on, false);
    await h.chat.toggle(); await flush();
    assert.equal(h.micRequests, 1);
    assert.equal(h.scope.constraints.video, false);
    assert.equal(h.scope.constraints.audio.echoCancellation, true);
    assert.equal(h.chat.on, true);
    assert.equal(h.tracks[0].enabled, true);
    assert.equal(h.outputs[0].state, 'running');
    assert.equal(h.audios[0].paused, false);
    assert.equal(h.peers[0].calls[0].parameters.encodings[0].maxBitrate, 24000);
    assert.equal(h.ducks.at(-1), true);
    assert.equal(h.buttons[0].attributes.get('aria-pressed'), 'true');
    assert.equal(h.buttons[0].state.textContent, '已开启');
    assert.equal(h.buttons[1].state.textContent, '开');
    assert.equal(h.buttons[0].attributes.get('aria-busy'), 'false');
    assert.match(h.status.textContent, /2 人已连通/);
    h.chat.toggle();
    assert.equal(h.chat.on, false);
    assert.equal(h.tracks[0].readyState, 'ended');
    assert.equal(h.peers[0].destroyed, true);
    assert.equal(h.outputs[0].state, 'closed');
    assert(h.audios.every(audio => audio.paused && audio.muted && !audio.srcObject && audio.removed));
    assert.equal(h.ducks.at(-1), false);
    assert.equal(h.buttons[0].state.textContent, '已关闭');
    assert.equal(h.timers.size, 0);
  } finally { h.dispose(); }
});

test('等待麦克风授权时再次点击可取消；迟到的许可只停止旧音轨，不影响随后新开启', async () => {
  const pending = deferred();
  const h = harness({ getMicrophone: (stream, count) => count === 1 ? pending.promise : Promise.resolve(stream()) });
  try {
    const first = h.chat.toggle();
    assert.equal(h.chat.on, true);
    assert.equal(h.buttons[0].state.textContent, '授权中');
    assert.equal(h.buttons[0].attributes.get('aria-busy'), 'true');
    h.chat.toggle();
    assert.equal(h.outputs[0].state, 'closed');
    await h.chat.toggle(); await flush();
    const old = h.stream(); pending.resolve(old); await first;
    assert.equal(old.getTracks()[0].readyState, 'ended');
    assert.equal(h.tracks[0].readyState, 'live');
    assert.equal(h.tracks[0].enabled, true);
    assert.equal(h.peers.length, 1);
    assert.equal(h.chat.on, true);
    assert.equal(h.ducks.at(-1), true);
  } finally { h.dispose(); }
});

test('拒绝麦克风和不安全来源回到全关状态，并明确反馈，不影响房间操作', async () => {
  for (const options of [{ getMicrophone: () => Promise.reject(Error('Permission denied')) }, { insecure: true }]) {
    const h = harness(options);
    try {
      await h.chat.toggle(); await flush();
      assert.equal(h.chat.on, false);
      assert.equal(h.peers.length, 0);
      assert.equal(h.requests.length, 0);
      assert.equal(h.buttons[0].attributes.get('aria-pressed'), 'false');
      assert.equal(h.buttons[0].attributes.get('aria-busy'), 'false');
      assert.match(h.messages.at(-1), options.insecure ? /HTTPS/ : /未获许可/);
      assert(h.outputs.every(output => output.state === 'closed'));
      assert.equal(h.ducks.at(-1), false);
    } finally { h.dispose(); }
  }
});

test('媒体自动播放被拒绝时使用同次点击解锁的人声输出；关闭时两条路径都停止', async () => {
  const h = harness({ remote: true, autoplayBlocked: true });
  try {
    await h.chat.toggle(); await flush();
    assert.equal(h.chat.on, true);
    assert.equal(h.outputs[0].sources.length, 1);
    assert.equal(h.outputs[0].sources[0].connected, true);
    assert.equal(h.audios[0].paused, true);
    assert.equal(h.tracks[0].enabled, true);
    assert.deepEqual(h.messages, []);
    h.peers[0].calls[0].emit('stream', { remote: true }); await flush();
    assert.equal(h.outputs[0].sources.filter(source => source.connected).length, 1);
    h.chat.toggle();
    assert(h.outputs[0].sources.every(source => !source.connected));
    assert.equal(h.outputs[0].state, 'closed');
    assert.equal(h.tracks[0].readyState, 'ended');
  } finally { h.dispose(); }
});

test('人声的两条输出均未获许可时全部关闭，不能留下只开麦的状态', async () => {
  const h = harness({ remote: true, autoplayBlocked: true, outputBlocked: true });
  try {
    await h.chat.toggle(); await flush();
    assert.equal(h.chat.on, false);
    assert.equal(h.tracks[0].readyState, 'ended');
    assert.equal(h.peers[0].destroyed, true);
    assert.equal(h.ducks.at(-1), false);
    assert.match(h.messages.at(-1), /人声播放未获许可.*已关闭/);
    assert.equal(h.buttons[0].state.textContent, '已关闭');
  } finally { h.dispose(); }
});

test('关闭后的迟到播放结果不能重新打开扬声器', async () => {
  const playback = deferred();
  const h = harness({ remote: true, playPromise: playback.promise });
  try {
    await h.chat.toggle(); await flush();
    h.chat.toggle();
    playback.resolve(); await flush();
    assert.equal(h.chat.on, false);
    assert.equal(h.audios[0].paused, true);
    assert.equal(h.audios[0].srcObject, null);
    assert.equal(h.outputs[0].sources.length, 0);
    assert.equal(h.ducks.at(-1), false);
  } finally { h.dispose(); }
});

test('同一路新音流已播放后，旧播放请求迟到不能暂停当前人声', async () => {
  const first = deferred(), next = deferred();
  const h = harness({ remote: true, playPromises: [first.promise, next.promise] });
  try {
    await h.chat.toggle(); await flush();
    h.peers[0].calls[0].emit('stream', { remote: true });
    next.resolve(); await flush();
    assert.equal(h.audios[0].paused, false);
    first.resolve(); await flush();
    assert.equal(h.audios[0].paused, false);
    h.chat.toggle();
    assert.equal(h.audios[0].paused, true);
  } finally { h.dispose(); }
});

test('关闭时取消正在下载的 SDK；过期请求不创建通话或恢复配乐压低', async () => {
  let signal;
  const h = harness({ sdkFetch: init => {
    signal = init.signal;
    return new Promise((resolve, reject) => signal.addEventListener('abort', () => reject(Error('Aborted')), { once: true }));
  } });
  try {
    const joining = h.chat.toggle(); await flush();
    assert.equal(h.buttons[0].state.textContent, '连接中');
    h.chat.toggle(); await joining; await flush();
    assert.equal(signal.aborted, true);
    assert.equal(h.chat.on, false);
    assert.equal(h.peers.length, 0);
    assert.equal(h.tracks[0].readyState, 'ended');
    assert.equal(h.timers.size, 0);
    assert.equal(h.ducks.at(-1), false);
  } finally { h.dispose(); }
});

test('同一房间重新绘制或换局不重开麦；设备断开、换房和离开页面会全部关闭', async () => {
  const h = harness();
  try {
    await h.chat.toggle(); await flush();
    h.chat.bind({ code: '123456', token: 'seat-token' });
    h.buttons[0] = h.button(); h.chat.paint();
    assert.equal(h.micRequests, 1);
    assert.equal(h.chat.on, true);
    assert.equal(h.buttons[0].state.textContent, '已开启');
    h.tracks[0].emit('ended');
    assert.equal(h.chat.on, false);
    assert.match(h.messages.at(-1), /麦克风已断开/);
    await h.chat.toggle(); await flush();
    h.chat.bind({ code: '654321', token: 'another-seat' });
    assert.equal(h.chat.on, false);
    assert(h.tracks.every(track => track.readyState === 'ended'));
    await h.chat.toggle(); await flush();
    h.events.pagehide();
    assert.equal(h.chat.on, false);
    assert(h.tracks.every(track => track.readyState === 'ended'));
    assert(h.outputs.every(output => output.state === 'closed'));
    assert.equal(h.ducks.at(-1), false);
    assert.doesNotMatch(source, /data-voice=|const controls =|s\.mic\s*=|s\.speaker\s*=/);
  } finally { h.dispose(); }
});
