// Audio comes from the game's own soundtrack and close-miked tile samples.
// The Mandarin pack contains only pre-recorded tile names and public actions.
(() => {
  'use strict';
  const defaults = { music: 36, fx: 79, voice: 90 };
  let enabled = localStorage.getItem('yuci.audio') !== 'off';
  let musicBuffer = null, musicSource = null, musicRequest = null, musicOffset = 0, musicStartedAt = 0;
  let resumeFailed = false, resumeRequestedAt = null;
  let context,
    track,
    foley,
    loading,
    dice,
    accents,
    speaking,
    voice,
    recordings,
    loadingVoice,
    lastKnock = 0,
    packNumber = 0;
  const segments = {
    diceA: [0.205, 1.33, 0.96],
    diceB: [3.112, 1.57, 0.96],
    fetch: [9.056, 0.145, 0.61],
    fetch2: [9.362, 0.155, 0.58],
    fetch3: [10.8, 0.156, 0.56],
    raise: [6.52, 0.74, 0.98],
    tap: [5.788, 0.27, 0.53],
    pass: [4.08, 0.24, 0.4],
    draw: [5.79, 0.37, 0.65],
    wood: [0.259, 0.32, 1],
    drop: [2.03, 0.31, 1.15],
    crack: [4.08, 0.32, 0.87],
    pair: [7.53, 0.58, 0.78],
    deal: [9.53, 1.56, 0.9],
    ready: [0.21, 2.65, 1.05],
    listen: [4.04, 2.55, 0.51],
    sweep: [7.36, 0.83, 0.49],
    knock: [8.38, 0.84, 0.36],
    victory: [11.05, 3.78, 0.53],
  };
  // Start and length in seconds, with silent guards between MP3 clips.
  const clips = {
    '一万': [0.135, 0.755],
    '二万': [1.025, 0.75],
    '三万': [1.91, 0.904],
    '四万': [2.949, 0.63],
    '五万': [3.714, 0.735],
    '六万': [4.584, 0.795],
    '七万': [5.514, 0.725],
    '八万': [6.374, 0.679],
    '九万': [7.188, 0.79],
    '一筒': [8.113, 0.875],
    '二筒': [9.123, 0.83],
    '三筒': [10.088, 0.73],
    '四筒': [10.953, 0.895],
    '五筒': [11.983, 0.77],
    '六筒': [12.888, 0.64],
    '七筒': [13.663, 0.815],
    '八筒': [14.613, 0.805],
    '九筒': [15.553, 0.735],
    '一条': [16.423, 0.765],
    '二条': [17.323, 0.769],
    '三条': [18.227, 0.695],
    '四条': [19.057, 0.975],
    '五条': [20.167, 0.574],
    '六条': [20.876, 0.955],
    '七条': [21.966, 0.7],
    '八条': [22.801, 0.665],
    '九条': [23.601, 0.769],
    '东风': [24.505, 0.63],
    '南风': [25.27, 0.63],
    '西风': [26.035, 0.78],
    '北风': [26.95, 0.67],
    '红中': [27.755, 0.714],
    '发财': [28.604, 0.695],
    '白板': [29.434, 0.725],
    '碰': [30.294, 0.655],
    '杠': [31.084, 0.485],
    '补杠': [31.704, 0.765],
    '暗杠': [32.604, 0.725],
    '听': [33.464, 0.535],
    '胡了': [34.134, 1.489],
    '自摸': [35.758, 1.06],
    '抢杠胡': [36.953, 1.01],
    '荒庄': [38.098, 1.124],
    '杠上开花': [39.357, 1.02],
    '开局': [40.512, 0.885],
  };
  function level(k, value) {
    if (!Object.hasOwn(defaults, k)) throw Error('音轨不存在');
    const raw = value ?? localStorage.getItem('yuGain.' + k) ?? defaults[k];
    const volume = Number.isFinite(+raw) ? Math.max(0, Math.min(100, +raw)) : defaults[k];
    if (value !== undefined) {
      localStorage.setItem('yuGain.' + k, String(volume));
      if (k === 'voice' && !volume) stopSpeech();
      adjust();
    }
    return volume;
  }
  function adjust() {
    if (!context || context.state === 'closed') return;
    const audible = enabled && !document.hidden;
    for (const [node, amount] of [
      [track, level('music') * (speaking ? 0.003 : 0.007)],
      [foley, level('fx') * 0.011],
      [voice, level('voice') / 100],
    ]) {
      node.gain.setTargetAtTime(audible ? amount : 0, context.currentTime, 0.04);
    }
  }
  // Do not coalesce repeated tiles or interrupt one announcement with another.
  const pending = [];
  function stopSpeech() {
    pending.length = 0;
    if (!speaking) return;
    speaking.onended = null;
    try { speaking.stop(); } catch {}
    speaking.disconnect?.();
    speaking = null;
    adjust();
  }
  function loadVoice() {
    if (recordings || loadingVoice || !level('voice')) return;
    const owner = context;
    loadingVoice = decode('mandarin-v2', owner)
      .then(buffer => {
        if (context !== owner) return;
        if (Object.values(clips).some(([offset, length]) => offset + length > buffer.duration))
          throw Error('普通话报牌文件不完整');
        recordings = buffer;
      })
      .catch(() => {
        if (context !== owner) return;
        pending.length = 0;
        toast('普通话报牌未加载，下次操作时重试');
      })
      .finally(() => {
        if (context !== owner) return;
        loadingVoice = null;
        readNext();
      });
  }
  function speak(call, fx) {
    if (!enabled || !context || document.hidden || !Object.hasOwn(clips, call)) return;
    // Keep table sounds available even while speech loads or if its download fails.
    const audible = level('voice') > 0;
    if (fx && (!recordings || !audible)) click(fx);
    if (!audible) return;
    pending.push({ call, fx: recordings ? fx : null });
    loadVoice();
    readNext();
  }
  function readNext() {
    if (!recordings || speaking || !pending.length || context?.state !== 'running') return;
    if (!enabled || document.hidden || !level('voice')) return;
    const { call, fx } = pending.shift();
    const [offset, length] = clips[call];
    const src = context.createBufferSource();
    src.buffer = recordings;
    src.connect(voice);
    src.onended = () => {
      if (speaking !== src) return;
      speaking = null;
      readNext();
      if (!speaking) adjust();
    };
    speaking = src;
    adjust();
    src.start(context.currentTime, offset, length);
    if (fx) click(fx);
  }
  async function decode(name, owner = context, signal) {
    const response = await fetch('/' + name + '.mp3', signal ? {signal} : undefined);
    if (!response.ok) throw Error('无法读取音轨 ' + name);
    return owner.decodeAudioData(await response.arrayBuffer());
  }
  function cancelMusicRequest() {
    const current = musicRequest;
    musicRequest = null;
    current?.controller.abort();
  }
  function stopMusic() {
    if (!musicSource) return;
    const source = musicSource;
    if (musicBuffer && context)
      musicOffset = (musicOffset + Math.max(0, context.currentTime - musicStartedAt)) % musicBuffer.duration;
    musicSource = null;
    source.onended = null;
    try { source.stop(); } catch {}
    source.disconnect?.();
  }
  function installMusic(owner) {
    if (musicSource || context !== owner || owner.state === 'closed' || !enabled || document.hidden || !musicBuffer) return;
    let source;
    try {
      source = owner.createBufferSource();
      source.buffer = musicBuffer;
      source.loop = true;
      source.connect(track);
      musicSource = source;
      musicStartedAt = owner.currentTime;
      source.onended = () => {
        if (musicSource !== source || context !== owner) return;
        musicSource = null;
        source.disconnect?.();
        if (owner.state === 'closed') return;
        // A looping source should not end on its own. Keep the soundtrack
        // cached so the next actual tap can restore it.
        if (enabled && !document.hidden) toast('配乐已暂停，请点击牌桌重试');
      };
      source.start(musicStartedAt, musicOffset);
    } catch {
      musicSource = null;
      if (source) {
        source.onended = null;
        source.disconnect?.();
      }
      toast('配乐已暂停，请点击牌桌重试');
    }
  }
  function ensureMusic() {
    if (!context || context.state === 'closed' || !enabled || document.hidden || musicSource || musicRequest) return;
    const owner = context;
    if (musicBuffer) { installMusic(owner); return; }
    const controller = new AbortController();
    const signal = controller.signal;
    const request = { controller, owner };
    musicRequest = request;
    const deadline = typeof AbortSignal.timeout === 'function' ? AbortSignal.timeout(12000) : null;
    const expire = () => controller.abort();
    const timer = deadline ? null : setTimeout(expire, 12000);
    deadline?.addEventListener('abort', expire, { once: true });
    // Bound the entire fetch/read/decode path. Audio decoding itself cannot
    // be aborted, but a late completion must not occupy the next tap's slot.
    let cancel;
    const aborted = new Promise((_, reject) => {
      cancel = () => reject(Error('配乐加载超时或取消'));
      signal.addEventListener('abort', cancel, { once: true });
    });
    Promise.race([decode('festival', owner, signal), aborted]).then(buffer => {
      if (musicRequest !== request || context !== owner) return;
      musicRequest = null;
      musicBuffer = buffer;
      installMusic(owner);
    }).catch(() => {
      if (musicRequest !== request) return;
      musicRequest = null;
      if (enabled && !document.hidden) toast('配乐未加载，请点击牌桌重试');
    }).finally(() => {
      signal.removeEventListener('abort', cancel);
      deadline?.removeEventListener('abort', expire);
      if (timer !== null) clearTimeout(timer);
    });
  }
  const recoveryDelays = [250, 900, 1800];
  let lastError = -Infinity, attempts = 0, recoveryTimer = null;
  function recoverOutput() {
    if (!enabled || document.hidden || recoveryTimer !== null) return;
    const now = performance.now();
    if (now - lastError > 10000) attempts = 0;
    lastError = now;
    if (attempts >= recoveryDelays.length) {
      toast('设备音频已暂停，请点击牌桌重试');
      return;
    }
    // Chrome dispatches the output error before suspending the context.
    recoveryTimer = setTimeout(() => {
      recoveryTimer = null;
      if (enabled && !document.hidden && context?.state !== 'running') start();
    }, recoveryDelays[attempts++]);
  }
  function replaceOutput() {
    const old = context;
    stopSpeech();
    stopMusic();
    cancelMusicRequest();
    if (recoveryTimer !== null) { clearTimeout(recoveryTimer); recoveryTimer = null; }
    attempts = 0;
    lastError = -Infinity;
    loadingVoice = null;
    context = null;
    resumeFailed = false;
    resumeRequestedAt = null;
    if (old && old.state !== 'closed') old.close().catch(() => {});
  }
  function start(event) {
    if (!enabled || document.hidden) return;
    const resumeStalled = resumeRequestedAt !== null && performance.now() - resumeRequestedAt >= 2200;
    if (context?.state === 'closed' ||
        (event?.isTrusted && (resumeFailed || resumeStalled) && context?.state !== 'running'))
      replaceOutput();
    if (!context) {
      const Audio = window.AudioContext || window.webkitAudioContext;
      if (!Audio) {
        toast('当前浏览器不支持牌桌音效');
        return;
      }
      try { context = new Audio(); }
      catch { toast('设备音频已暂停，请点击牌桌重试'); return; }
      const owner = context;
      context.addEventListener('error', () => { if (context === owner) recoverOutput(); });
      track = context.createGain();
      foley = context.createGain();
      voice = context.createGain();
      track.connect(context.destination);
      foley.connect(context.destination);
      voice.connect(context.destination);
      adjust();
      loading = decode('tiles', owner).catch(() => {
        if (context === owner) toast('牌声未加载，请刷新后重试');
        return null;
      });
      accents = decode('chimes', owner).catch(() => {
        if (context === owner) toast('动作声未加载，请刷新后重试');
        return null;
      });
      dice = decode('dice', owner).catch(() => {
        if (context === owner) toast('骰子声未加载，请刷新');
        return null;
      });
    }
    const owner = context;
    ensureMusic();
    loadVoice();
    if (owner.state === 'running') {
      resumeFailed = false;
      resumeRequestedAt = null;
      readNext();
    } else {
      resumeRequestedAt ??= performance.now();
      owner.resume().then(() => {
        if (context !== owner) return;
        resumeFailed = false;
        resumeRequestedAt = null;
        readNext();
      }).catch(() => {
        if (context !== owner) return;
        resumeFailed = true;
        if (enabled && !document.hidden) toast('请点击牌桌或声音设置恢复播放');
      });
    }
  }
  function play(buffer, name, delay = 0, rate = 1) {
    const [offset, duration, gain] = segments[name],
      src = context.createBufferSource(),
      amp = context.createGain();
    src.buffer = buffer;
    src.playbackRate.value = rate;
    const t = context.currentTime + delay;
    amp.gain.setValueAtTime(0, t);
    amp.gain.linearRampToValueAtTime(gain, t + 0.005);
    amp.gain.setTargetAtTime(0, t + duration / rate - 0.05, 0.01);
    src.connect(amp).connect(foley);
    src.start(t, offset, duration);
  }
  function click(type) {
    if (!enabled || !context || document.hidden || !level('fx')) return;
    const request = performance.now(), owner = context;
    if (['diceA', 'diceB', 'fetch', 'raise'].includes(type)) {
      dice.then((buffer) => {
        if (buffer && context === owner && enabled && !document.hidden && performance.now() - request < 420)
          play(
            buffer,
            type === 'fetch' ? ['fetch', 'fetch2', 'fetch3', 'fetch'][packNumber++ % 4] : type,
            0,
            type === 'fetch' ? 0.975 + Math.random() * 0.11 : type.startsWith('dice') ? 0.83 : 1,
          );
      });
      return;
    }
    const extra = { deal: 'ready', ting: 'listen', gang: 'sweep', win: 'victory', peng: 'knock', ready: 'ready' }[type];
    if (extra)
      accents.then((buffer) => {
        if (buffer && context === owner && enabled && !document.hidden && performance.now() - request < 600)
          play(buffer, extra, type === 'win' ? 0.72 : type === 'deal' ? 0.65 : 0.05);
      });
    if (type === 'ready') return;
    loading.then((buffer) => {
      if (!buffer || context !== owner || !enabled || document.hidden || performance.now() - request > 350) return;
      if (type === 'wood') type = ['wood', 'drop', 'crack'][lastKnock++ % 3];
      if (type === 'win') {
        // Let the first syllable land before the hand goes down.
        play(buffer, 'wood', 0.3, 0.84);
        play(buffer, 'deal', 0.48, 1.05);
        play(buffer, 'pair', 0.53, 0.93);
      } else if (type === 'peng' || type === 'gang') {
        play(buffer, 'crack', 0, 1.07);
        play(buffer, 'wood', 0.092, 0.96);
        if (type === 'gang') play(buffer, 'drop', 0.165, 0.88);
      } else if (type === 'ting') {
        play(buffer, 'draw');
        play(buffer, 'drop', 0.13);
      } else if (segments[type]) play(buffer, type, 0, type === 'tap' ? 1.18 : 1);
    });
  }
  function event(fx, call) {
    if (call) speak(call, fx);
    else click(fx);
  }
  function toggle() {
    enabled = !enabled;
    localStorage.setItem('yuci.audio', enabled ? 'on' : 'off');
    if (enabled) start();
    else { stopSpeech(); stopMusic(); cancelMusicRequest(); }
    adjust();
    return enabled;
  }
  window.yuSound = { start, click, level, stopSpeech, speak, event, on: () => enabled, toggle };
  // Every actual tap can recover output; the single-flight loader and
  // source ownership prevent duplicate tracks on repeated taps.
  document.addEventListener('pointerdown', start);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      stopSpeech();
      if (context && context.state!=='closed') {
        const owner = context;
        owner.suspend().then(() => {
          // On a rapid return, a previously queued suspend may finish
          // after the visible handler. Reconcile the latest visibility.
          if (context === owner && !document.hidden && enabled)start();
        }).catch(adjust);
      }
    } else if (context && enabled) start();
    adjust();
  });
  window.addEventListener?.('pageshow',()=>{if (context && enabled && !document.hidden)start()});
})();
