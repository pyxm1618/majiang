import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { room, join, view, act } from '../engine.mjs';
import { dealRound } from './deal-round.mjs';
import { NAMES } from '../rules.mjs';

const source = (name) => readFileSync(new URL('../public/' + name, import.meta.url), 'utf8');
const actions = { tileNames: NAMES };
actions.window = actions;
runInNewContext(source('actions-v4.js'), actions);
const ui = actions.JCAction;
function makeTable(dealer) {
  const r = room('345678', '晋商');
  for (const name of ['青岩', '云鹤', '明月']) join(r, name);
  r.seats.forEach((s) => (s.ready = true));
  dealRound(r, 0, (n) => dealer % n, dealer);
  return r;
}

test('四个庄位、四个视角均只在当前头像提示。自己明确出牌，别人可见座风', () => {
  for (let dealer = 0; dealer < 4; dealer++) {
    const r = makeTable(dealer);
    for (let viewer = 0; viewer < 4; viewer++) {
      const s = view(r, viewer);
      for (let i = 0; i < 4; i++) {
        assert.equal(ui.isActive(s, i), i === dealer);
        const prompt = ui.turnLabel(s, i);
        if (i === dealer) assert.equal(prompt, viewer === dealer ? '轮到你出牌' : '等待东家出牌');
        else assert.equal(prompt, '');
      }
      s.phase = 'roll';
      assert.equal(ui.turnLabel(s, dealer), '');
      s.phase = 'result';
      s.game.result = { winner: (dealer + 1) % 4 };
      assert.equal(ui.turnLabel(s, dealer), '');
      assert(!ui.isActive(s, dealer));
    }
  }
});

test('北出五条时四端只标东家应牌，东过后提示随顺位转到南家，旁家看不到可胡动作和下一顺位', () => {
  const r = makeTable(3), g = r.game;
  g.players.forEach((p) => (p.hand = []));
  for (const [i, hand, pungs] of [
    [3, [10, 10, 21, 23], [17, 18, 27]],
    [0, [19, 19, 22, 22, 26, 26, 26], [24, 20]],
  ]) {
    Object.assign(g.players[i], { hand, meld: pungs.map((t) => ({kind:'peng',t})), ting: true, ws: [22] });
  }
  g.turn = 2;
  g.drawn = 22;
  g.players[2].hand = [22];
  g.turnActions = { discards: [22], hu: false, ting: {}, an: [], bu: [] };
  act(r, 2, { type: 'discard', tile: 22, turn: r.turnSeq });
  for (const acting of [3, 0]) {
    for (const viewer of [0, 1, 2, 3]) {
      const s = view(r, viewer), q = s.game.claims;
      assert.deepEqual(q.waitingFor, [acting]);
      assert.deepEqual([0, 1, 2, 3].filter((i) => ui.isActive(s, i)), [acting]);
      assert.equal(ui.turnLabel(s, 2), '');
      if (viewer === acting) {
        assert.match(ui.turnLabel(s, acting), /你.*应牌/);
        assert.deepEqual(q.options, ['hu']);
      } else {
        assert.equal(ui.turnLabel(s, acting), acting === 3 ? '等待东家应牌' : '等待南家应牌');
        assert.deepEqual(q.options, []);
        assert(!('pending' in q || 'opts' in q || 'replies' in q));
        assert.equal(s.game.players[acting].ws, undefined);
      }
    }
    act(r, acting, { type: acting === 3 ? 'pass' : 'hu', turn: r.turnSeq });
  }
  const result = view(r, 0);
  assert.equal(result.game.result.winner, 0);
  assert.equal(ui.turnLabel(result, 0), '');
});

test('静音保留三档音量，旧音色偏好不影响设备的默认普通话，普通话缺失不切换外语', () => {
  const prefs = new Map([['yu.mandarin','old']]);
  const calls = [], messages = [];
  const voices = [
    { name:'旧声线', voiceURI:'old', lang:'zh-CN' },
    { name:'默认声线', voiceURI:'default', default:true, lang:'zh-CN' },
    { name:'Japanese', voiceURI:'ja', lang:'ja-JP' },
  ];
  const audio = {
    tileNames: NAMES, document: { hidden:false, addEventListener() {} },
    localStorage: { getItem:(k)=>prefs.get(k), setItem:(k,v)=>prefs.set(k,v) },
    speechSynthesis: { getVoices:()=>voices, speak:(m)=>calls.push(m), cancel() {} },
    SpeechSynthesisUtterance: class { constructor(text) { this.text = text; } },
    toast:(msg)=>messages.push(msg),
  };
  audio.window = audio;
  runInNewContext(source('sound.js'),audio);
  const sound=audio.yuSound;
  sound.speak('九筒');
  assert.equal(calls[0].voice.voiceURI,'default');
  calls[0].onend();
  for(const [key,volume] of [['music',10],['fx',39],['voice',68]]) sound.level(key,volume);
  assert.equal(sound.toggle(), false);
  sound.speak('五条');
  assert.equal(calls.length,1);
  assert.deepEqual(['music','fx','voice'].map((k)=>sound.level(k)),[10,39,68]);
  voices.splice(0,2);
  audio.document.hidden=true;
  sound.toggle();
  audio.document.hidden=false;
  sound.speak('三万');
  assert.equal(calls.length,1);
  assert.match(messages[0],/普通话/);
  assert.doesNotMatch(source('sound.js'),/yu\.mandarin|切换音色/);
});

test('设置只保留三轨和静音；常态连接字样与固定位置等待提示不再渲染', () => {
  const client = source('client.js');
  const menu = client.slice(client.indexOf('function audioSheet('),client.indexOf('function waiting('));
  assert.doesNotMatch(menu,/select\b|speaker|listen|试听|音色|voiceschanged|yuSound\.speak|yuSound\.click/);
  assert.match(menu,/type="range"/);
  assert.match(menu,/全部静音/);
  assert.doesNotMatch(client,/class="signal"|已连接|textContent = sec \|\| '等待'|case 'listen'/);
  assert.doesNotMatch(source('actions-v4.js'),/id="clock"/);
});

test('设备连续中断时分次恢复，避免重复定时或无限循环，静音和后台均不自动播放', () => {
  for (const mode of ['audible', 'muted', 'hidden']) {
    let state = 'running', tries = 0;
    const listeners = {}, pending = [], messages = [];
    const scope = {
      tileNames: NAMES, document: { hidden:false, addEventListener() {} },
      localStorage: { getItem: () => null, setItem() {} },
      performance: { now: () => 50 },
      setTimeout: (fn, delay) => pending.push({ fn, delay }),
      fetch: () => new Promise(() => {}),
      toast: (msg) => messages.push(msg),
      AudioContext: class {
        get state() { return state; }
        addEventListener(type, fn) { listeners[type] = fn; }
        createGain() { return { connect() {}, gain: { setTargetAtTime() {} } }; }
        async resume() { tries++; state = 'running'; }
      },
    };
    scope.window = scope;
    runInNewContext(source('sound.js'), scope);
    scope.yuSound.start();
    assert.equal(typeof listeners.error, 'function');
    listeners.error();
    state = 'suspended';
    if (mode === 'muted') scope.yuSound.toggle();
    if (mode === 'hidden') scope.document.hidden = true;
    assert.equal(pending.length, 1);
    assert.equal(pending[0].delay, 250);
    pending.shift().fn();
    assert.equal(tries, mode === 'audible' ? 1 : 0);
    if (mode === 'audible') {
      for (const delay of [900, 1800]) {
        listeners.error();
        listeners.error();
        state = 'suspended';
        assert.equal(pending.length, 1);
        assert.equal(pending[0].delay, delay);
        pending.shift().fn();
      }
      assert.equal(tries, 3);
      listeners.error();
      assert.equal(pending.length, 0);
      assert.match(messages.at(-1), /重试/);
    }
  }
});
