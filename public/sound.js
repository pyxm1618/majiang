// Audio comes from the game's own soundtrack and close-miked tile samples.
// The browser speaks only fixed public calls, using the default available Mandarin voice.
(() => {
  'use strict';
  const defaults = { music: 36, fx: 79, voice: 90 };
  let enabled = localStorage.getItem('yuci.audio') !== 'off';
  let context,
    track,
    foley,
    loading,
    dice,
    accents,
    speaking,
    serial = 0,
    lastKnock = 0,
    packNumber = 0;
  const synth = window.speechSynthesis;
  let warned = false;
  // Some browsers publish voices asynchronously, especially after the first tap.
  let loadingVoices = false,
    voiceDeadline;
  function resumeSpeech() {
    if (!loadingVoices || !speaker()) return;
    clearTimeout(voiceDeadline);
    loadingVoices = false;
    readNext();
  }
  synth?.addEventListener?.('voiceschanged', resumeSpeech);
  synth?.getVoices();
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
    victory: [11.05, 3.78, 0.68],
  };
  const calls = new Set([
    ...window.tileNames,
    '碰',
    '杠',
    '补杠',
    '暗杠',
    '报听',
    '胡了',
    '自摸',
    '抢杠胡',
    '荒庄',
    '杠上开花',
    '开局',
  ]);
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
  function voices() {
    const priority = (v) => {
      const locale = v.lang.toLowerCase().replaceAll('_', '-');
      return (
        (locale === 'zh-cn' || locale.startsWith('zh-hans') ? 40 : 0) +
        (/xiaoxiao|晓晓|晓艺|xiaoyi|tingting|婷婷|普通话|mei-jia|美佳|lili|丽丽|hanhan|xiaohan/i.test(v.name)
          ? 16
          : 0) +
        (/premium|natural|enhanced|高质量|优质|自然/i.test(v.name) ? 24 : 0) +
        (v.localService ? 1 : 0)
      );
    };
    return (synth?.getVoices() || [])
      .filter(
        (v) =>
          /^(?:zh[-_](?:CN|Hans|TW|Hant)|cmn)(?:[-_]|$)/i.test(v.lang) &&
          !/yue|cantonese|广东话|粤语|香港|粤語|方言|四川话|东北话|陝西話|taiwanese hokkien/i.test(
            v.name + ' ' + v.lang,
          ),
      )
      .sort((a, b) => priority(b) - priority(a));
  }
  function speaker() {
    const list = voices();
    return list.find((v) => v.default) || list[0];
  }
  function adjust() {
    if (!context) return;
    const audible = enabled && !document.hidden;
    for (const [node, amount] of [
      [track, level('music') * (speaking ? 0.003 : 0.007)],
      [foley, level('fx') * 0.011],
    ]) {
      node.gain.setTargetAtTime(audible ? amount : 0, context.currentTime, 0.04);
    }
  }
  // Keep calls ordered. During a burst, discard only superseded tile names,
  // never cut the syllable in progress or interrupt a meld or win.
  const pending = [];
  const prosody = {
    开局: [1.0, 1.04, '。'],
    碰: [1.13, 1.08, '！'],
    杠: [1.1, 0.98, '！'],
    暗杠: [1.05, 0.96, '。'],
    补杠: [1.06, 1.04, '。'],
    报听: [0.98, 1.08, '！'],
    胡了: [0.96, 1.15, '！'],
    自摸: [0.95, 1.12, '！'],
    杠上开花: [1.01, 1.14, '！'],
    抢杠胡: [1.01, 1.12, '！'],
    荒庄: [0.88, 0.92, '。'],
  };
  function stopSpeech() {
    serial++;
    if (loadingVoices) {
      clearTimeout(voiceDeadline);
      loadingVoices = false;
    }
    pending.length = 0;
    if (!speaking) return;
    speaking = null;
    synth.cancel();
    adjust();
  }
  function speak(call) {
    if (!enabled || document.hidden || !level('voice') || !calls.has(call)) return;
    if (!Object.hasOwn(prosody, call) && pending.length && window.tileNames.includes(pending.at(-1))) pending.pop();
    pending.push(call);
    readNext();
  }
  function readNext() {
    if (speaking || !pending.length) return;
    const voice = speaker();
    if (!voice) {
      if (synth && !warned && !synth.getVoices().length) {
        if (!loadingVoices) {
          loadingVoices = true;
          voiceDeadline = setTimeout(() => {
            loadingVoices = false;
            if (speaker()) readNext();
            else if (pending.length) {
              pending.length = 0;
              warned = true;
              toast('未找到普通话音色，请在系统中启用普通话语音');
            }
          }, 3200);
        }
        return;
      }
      pending.length = 0;
      if (!warned) {
        warned = true;
        toast('未找到普通话音色，请在系统中启用普通话语音');
      }
      return;
    }
    const call = pending.shift(),
      [rate, pitch, punctuation] = prosody[call] || [1.03, 1.0, ''];
    const line = new SpeechSynthesisUtterance(call + punctuation);
    line.voice = voice;
    line.lang = voice.lang;
    line.volume = level('voice') / 100;
    line.rate = rate;
    line.pitch = pitch;
    speaking = line;
    adjust();
    const settle = () => {
      if (speaking !== line) return;
      speaking = null;
      adjust();
      readNext();
    };
    line.onend = settle;
    line.onerror = (e) => {
      if (!['interrupted', 'canceled'].includes(e.error)) {
        pending.length = 0;
        toast('普通话报牌暂不可用，请检查设备语音设置');
      }
      settle();
    };
    synth.speak(line);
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
      track.connect(context.destination);
      foley.connect(context.destination);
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
    if (context.state !== 'running') context.resume().catch(() => toast('请点击声音设置恢复播放'));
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
          play(buffer, extra, type === 'win' ? 0.58 : type === 'deal' ? 0.65 : 0.05);
      });
    if (type === 'ready') return;
    loading.then((buffer) => {
      if (!buffer || !enabled || document.hidden || performance.now() - request > 350) return;
      if (type === 'wood') type = ['wood', 'drop', 'crack'][lastKnock++ % 3];
      if (type === 'peng' || type === 'gang' || type === 'win') {
        play(buffer, 'crack', 0, 1.07);
        play(buffer, 'wood', 0.092, 0.96);
        if (type !== 'peng') play(buffer, 'drop', 0.165, 0.88);
        if (type === 'win') play(buffer, 'pair', 0.3, 1.2);
      } else if (type === 'ting') {
        play(buffer, 'draw');
        play(buffer, 'drop', 0.13);
      } else if (segments[type]) play(buffer, type, 0, type === 'tap' ? 1.18 : 1);
    });
  }
  function event(fx, call) {
    if (!enabled || !context || document.hidden) return;
    const n = serial;
    click(fx);
    if (call)
      setTimeout(() => {
        if (n === serial && context) speak(call);
      }, 82);
  }
  function toggle() {
    enabled = !enabled;
    localStorage.setItem('yuci.audio', enabled ? 'on' : 'off');
    if (enabled) start();
    else {
      stopSpeech();
    }
    adjust();
    return enabled;
  }
  window.yuSound = { start, click, level, speaker, speak, event, on: () => enabled, toggle };
  document.addEventListener('pointerdown', start, { once: true });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      stopSpeech();
      if (context) context.suspend().catch(adjust);
    } else if (context && enabled) start();
    adjust();
  });
})();
