// Audio comes from the game's own soundtrack and close-miked tile samples.
// The Mandarin pack contains only pre-recorded tile names and public actions.
(() => {
  'use strict';
  const defaults = { music: 36, fx: 79, voice: 90 };
  let enabled = localStorage.getItem('yuci.audio') !== 'off';
  let roomVoice = false;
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
    if (!context) return;
    const audible = enabled && !document.hidden;
    for (const [node, amount] of [
      [track, level('music') * (roomVoice ? 0.0014 : speaking ? 0.003 : 0.007)],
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
    speaking.stop();
    speaking = null;
    adjust();
  }
  function loadVoice() {
    if (recordings || loadingVoice || !level('voice')) return;
    loadingVoice = decode('mandarin-v2')
      .then(buffer => {
        if (Object.values(clips).some(([offset, length]) => offset + length > buffer.duration))
          throw Error('普通话报牌文件不完整');
        recordings = buffer;
      })
      .catch(() => {
        pending.length = 0;
        toast('普通话报牌未加载，下次操作时重试');
      })
      .finally(() => {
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
    if (!recordings || speaking || !pending.length || context.state !== 'running') return;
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
  async function decode(name) {
    const response = await fetch('/' + name + '.mp3');
    if (!response.ok) throw Error('无法读取音轨 ' + name);
    return context.decodeAudioData(await response.arrayBuffer());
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
    // Allow a device to recover without creating duplicate music sources.
    recoveryTimer = setTimeout(() => {
      recoveryTimer = null;
      if (enabled && !document.hidden && context.state === 'suspended') start();
    }, recoveryDelays[attempts++]);
  }
  function start() {
    if (!enabled || document.hidden) return;
    if (!context) {
      const Audio = window.AudioContext || window.webkitAudioContext;
      if (!Audio) {
        toast('当前浏览器不支持牌桌音效');
        return;
      }
      context = new Audio();
      context.addEventListener('error', recoverOutput);
      track = context.createGain();
      foley = context.createGain();
      voice = context.createGain();
      track.connect(context.destination);
      foley.connect(context.destination);
      voice.connect(context.destination);
      adjust();
      loading = decode('tiles').catch(() => {
        toast('牌声未加载，请刷新后重试');
        return null;
      });
      accents = decode('chimes').catch(() => {
        toast('动作声未加载，请刷新后重试');
        return null;
      });
      dice = decode('dice').catch(() => {
        toast('骰子声未加载，请刷新');
        return null;
      });
      decode('festival')
        .then((buffer) => {
          const music = context.createBufferSource();
          music.buffer = buffer;
          music.loop = true;
          music.connect(track);
          music.start();
        })
        .catch(() => toast('配乐未加载，请刷新后重试'));
    }
    loadVoice();
    if (context.state === 'running') readNext();
    else context.resume().then(readNext).catch(() => toast('请点击声音设置恢复播放'));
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
    const request = performance.now();
    if (['diceA', 'diceB', 'fetch', 'raise'].includes(type)) {
      dice.then((buffer) => {
        if (buffer && enabled && !document.hidden && performance.now() - request < 420)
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
        if (buffer && enabled && !document.hidden && performance.now() - request < 600)
          play(buffer, extra, type === 'win' ? 0.72 : type === 'deal' ? 0.65 : 0.05);
      });
    if (type === 'ready') return;
    loading.then((buffer) => {
      if (!buffer || !enabled || document.hidden || performance.now() - request > 350) return;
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
    else stopSpeech();
    adjust();
    return enabled;
  }
  function duckMusic(active) {
    roomVoice = !!active;
    adjust(); // Keep the user's saved music level; restore its latest value on exit.
  }
  window.yuSound = { start, click, level, stopSpeech, speak, event, duckMusic, on: () => enabled, toggle };
  document.addEventListener('pointerdown', start, { once: true });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      stopSpeech();
      if (context) context.suspend().catch(adjust);
    } else if (context && enabled) start();
    adjust();
  });
})();
