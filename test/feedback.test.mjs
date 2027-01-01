import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { NAMES } from '../rules.mjs';
import { act, join, room, view } from '../engine.mjs';
import { dealRound } from './deal-round.mjs';

// Exercise the same Web Audio queue used by browsers, including late downloads.
function audioHarness({ delayed = false, failFirst = false } = {}) {
  const calls = [], messages = [], requests = [], gains = [], listeners = {}, prefs = new Map();
  let finish;
  const pending = new Promise(resolve => { finish = resolve; });
  const scope = {
    document: { hidden: false, addEventListener(key, fn) { listeners[key] = fn; } },
    localStorage: { getItem: k => prefs.get(k), setItem: (k, v) => prefs.set(k, v) },
    performance: { now: () => 0 },
    toast: message => messages.push(message),
    async fetch(url) {
      requests.push(url);
      if (url === '/mandarin-v2.mp3') {
        if (delayed) await pending;
        if (failFirst) { failFirst = false; return { ok: false }; }
      }
      return { ok: true, arrayBuffer: async () => url };
    },
    AudioContext: class {
      state = 'running';
      currentTime = 0;
      addEventListener() {}
      async suspend() { this.state = 'suspended'; }
      async resume() { this.state = 'running'; }
      async decodeAudioData(url) { return { url, duration: 90 }; }
      createGain() {
        const node = { connect() {}, gain: { setTargetAtTime(v) { this.value = v; }, setValueAtTime() {}, linearRampToValueAtTime() {} } };
        gains.push(node);
        return node;
      }
      createBufferSource() {
        return {
          playbackRate: { value: 1 },
          connect(node) { this.node = node; return node; },
          start(time, offset, duration) {
            if (this.buffer.url === '/mandarin-v2.mp3') calls.push({ offset, duration, source: this });
          },
          stop() { this.stopped = true; },
        };
      }
    },
  };
  scope.window = scope;
  for (const source of ['tiles.js', 'actions-v4.js', 'sound.js']) {
    runInNewContext(readFileSync(new URL('../public/' + source, import.meta.url), 'utf8'), scope, { filename: source });
  }
  const flush = () => new Promise(resolve => setImmediate(resolve));
  return { scope, calls, messages, requests, gains, listeners, flush, finish };
}

test('34 张原始牌面与规则牌名对齐，筒数、竹节数和一条鸟纹逐种核对', () => {
  const { scope } = audioHarness();
  assert.deepEqual([...scope.tileNames], NAMES);
  const faces = NAMES.map((_, i) => scope.JCTileArt(i));
  assert.equal(new Set(faces).size, 34);
  assert(faces.every((f) => f.length && !/undefined|NaN/.test(f)));
  for (let n = 1; n <= 9; n++) {
    assert.equal(faces[n + 8].match(/data-unit="dot"/g)?.length, n);
    if (n === 1) assert.match(faces[18], /data-unit="bird"/);
    else assert.equal(faces[n + 17].match(/data-unit="bamboo"/g)?.length, n);
  }
});

test('争胡结算明确给出牌、先后顺位、被截牌型、支付原因和接庄人，不能把过胡误写成截胡', () => {
  const { scope: { JCAction } } = audioHarness();
  const s = {
    seat: 0,
    game: {
      dealer: 3, kongs: 0, players: [{}, {}, { ting: false }, {}],
      result: { source: 2, tile: 22, winner: 3, title: '甲 · 点和', column: '包庄', pack: true, nominal: [0, 0, -13, 13] },
      ruling: { nextDealer: 3, intercepted: [{ seat: 0, label: '清一色碰胡' }] },
    },
  };
  const note = JCAction.receiptNote(s);
  assert.match(note, /北家.*五条.*逆时针.*东家.*你.*清一色碰胡.*截胡/);
  assert.match(note, /未上架.*包庄.*13.*连庄/);
  s.seat = 1;
  assert.match(JCAction.receiptNote(s), /南家.*清一色碰胡/);
  s.game.ruling = { nextDealer: 0, intercepted: [] };
  Object.assign(s.game.result, { winner: 0, column: '大包', nominal: [53, 0, -53, 0] });
  assert.doesNotMatch(JCAction.receiptNote(s), /截胡/);
  assert.match(JCAction.receiptNote(s), /大包.*53.*南家.*接庄/);
  s.game.players[2].ting = true;
  Object.assign(s.game.result, { pack: false, column: '闲家点胡', nominal: [52, -17, -17, -18] });
  assert.match(JCAction.receiptNote(s), /已上架.*三家.*52/);
  s.game.ruling.nextDealer = null;
  assert.doesNotMatch(JCAction.receiptNote(s), /接庄|连庄/);
  s.game.result = { winner: null, source: null };
  s.game.ruling.nextDealer = 3;
  assert.match(JCAction.receiptNote(s), /荒庄.*无杠.*连庄/);
  s.game.kongs = 1;
  s.game.ruling.nextDealer = 0;
  assert.match(JCAction.receiptNote(s), /荒庄.*有杠.*接庄/);
});

test('过胡确认文字使用服务端给出的余下龙口，无龙口时明确整盘不能胡', () => {
  const { scope: { JCAction } } = audioHarness();
  assert.match(JCAction.passWarning([3]), /只.*一条龙.*四万/);
  assert.match(JCAction.passWarning([]), /本盘不能再胡/);
});

test('34 张牌和 11 个动作共用一份预录音频，快速连打和重复牌也按序完整播完', async () => {
  const { scope: { yuSound }, calls, messages, requests, finish, flush } = audioHarness({ delayed: true });
  const lines = [...NAMES, '碰', '杠', '补杠', '暗杠', '听', '胡了', '自摸', '抢杠胡', '荒庄', '杠上开花', '开局'];
  yuSound.start();
  for (const name of [...lines, '一万', '一万', '九筒', '胡了']) yuSound.speak(name);
  yuSound.speak('随便一个昵称');
  yuSound.speak('__proto__');
  assert.equal(calls.length, 0);
  finish();
  await flush();
  for (let i = 0; i < lines.length + 4; i++) {
    assert.equal(calls.length, i + 1);
    assert(calls[i].duration > .12);
    if (i > 0 && i < lines.length) assert(calls[i].offset >= calls[i-1].offset + calls[i-1].duration);
    calls[i].source.onended();
  }
  assert.deepEqual(calls.slice(-4).map(x => x.offset), [0, 0, 17, 39].map(i => calls[i].offset));
  assert.equal(requests.filter(x => x === '/mandarin-v2.mp3').length, 1);
  assert.deepEqual(messages, []);
});

test('按钮和暗扣牌只报听的单字，暗杠只报动作，姓名和日志不能触发配音', () => {
  const { scope: { JCAction } } = audioHarness();
  const before = {
    phase: 'play', seq: 1, code: '112234',
    game: { players: [{ meld: [], river: [], ting: false }] },
  };
  const next = structuredClone(before);
  next.seq++;
  next.log = ['某人 胡了'];
  const heard = () => Array.from(JCAction.announcements(before, next), e => e.call);
  assert.deepEqual(heard(), []);
  const me = next.game.players[0];
  me.river.push({ hidden: true, t: -1, turn: 1 });
  me.ting = true;
  assert.deepEqual(heard(), ['听']);
  assert.match(JCAction.markup({ an: [], bu: [], ting: { 17: [1] } }, null, 17), /data-act="ting"[^>]*><b>听<\/b>/);
  me.ting = false;
  me.river[0].t = 17;
  assert.deepEqual(heard(), []);
  me.meld.push({ kind: 'an', t: 19, turn: 2 });
  assert.deepEqual(heard(), ['暗杠']);
});

test('音量改变即时生效，静音或进入后台清空队列，回到前台不重放', async () => {
  const { scope, calls, listeners, flush } = audioHarness();
  const sound = scope.yuSound;
  sound.start();
  await flush();
  sound.speak('一万');
  sound.speak('九筒');
  for (const [k, v] of [['music', 10], ['fx', 39], ['voice', 68]]) sound.level(k, v);
  assert.equal(calls[0].source.node.gain.value, .68);
  const late = calls[0].source.onended;
  assert.equal(sound.toggle(), false);
  assert(calls[0].source.stopped);
  sound.speak('五条');
  sound.toggle();
  assert.deepEqual(['music','fx','voice'].map(k => sound.level(k)), [10,39,68]);
  sound.speak('听');
  late();
  assert.equal(calls.length, 2);
  scope.document.hidden = true;
  listeners.visibilitychange();
  assert(calls[1].source.stopped);
  sound.speak('胡了');
  scope.document.hidden = false;
  listeners.visibilitychange();
  await flush();
  assert.equal(calls.length, 2);
  sound.speak('碰');
  sound.level('voice', 0);
  assert(calls[2].source.stopped);
  sound.speak('杠');
  assert.equal(calls.length, 3);
});

test('房间语音自动压低配乐，不改保存音量；关语音按最新音量和报牌状态恢复', async () => {
  const { scope: { yuSound }, gains, calls, flush } = audioHarness();
  yuSound.start();
  await flush();
  const music = () => gains[0].gain.value;
  assert.equal(music(), 36 * .007);
  yuSound.duckMusic(true);
  assert.equal(music(), 36 * .0014);
  assert.equal(yuSound.level('music'), 36);
  yuSound.speak('一万');
  assert.equal(music(), 36 * .0014);
  yuSound.duckMusic(false);
  assert.equal(music(), 36 * .003);
  calls[0].source.onended();
  assert.equal(music(), 36 * .007);
  yuSound.duckMusic(true);
  yuSound.level('music', 80);
  assert.equal(music(), 80 * .0014);
  yuSound.duckMusic(false);
  assert.equal(music(), 80 * .007);
  assert.equal(yuSound.level('music'), 80);
  assert.equal(gains[1].gain.value, 79 * .011);
  assert.equal(gains[2].gain.value, .9);
});

test('语音压低可早于音轨初始化，静音和后台期间关闭语音也不会误开配乐', () => {
  const { scope, gains, listeners } = audioHarness();
  const sound = scope.yuSound;
  sound.duckMusic(true);
  sound.start();
  assert.equal(gains[0].gain.value, 36 * .0014);
  sound.toggle();
  sound.duckMusic(false);
  assert.equal(gains[0].gain.value, 0);
  assert.equal(sound.on(), false);
  sound.toggle();
  assert.equal(gains[0].gain.value, 36 * .007);
  scope.document.hidden = true;
  listeners.visibilitychange();
  sound.duckMusic(true);
  sound.duckMusic(false);
  assert.equal(gains[0].gain.value, 0);
  scope.document.hidden = false;
  listeners.visibilitychange();
  assert.equal(gains[0].gain.value, 36 * .007);
  sound.level('music', 0);
  sound.duckMusic(true);
  sound.duckMusic(false);
  assert.equal(gains[0].gain.value, 0);
});

test('加载失败有提示，下次操作能恢复且不补播积压的旧牌', async () => {
  const { scope: { yuSound }, calls, messages, flush } = audioHarness({ failFirst: true });
  yuSound.start();
  yuSound.speak('一万');
  await flush();
  assert.equal(calls.length, 0);
  assert.match(messages[0], /报牌/);
  yuSound.start();
  yuSound.speak('西风');
  await flush();
  assert.equal(calls.length, 1);
  calls[0].source.onended();
  assert.equal(calls.length, 1);
});

test('四家收到合并更新仍按实际顺序报牌、碰、再出牌和荒庄，不在重连或新一局重播', () => {
  const { scope: { JCAction } } = audioHarness();
  const r = room('521010', '甲');
  for (const n of ['乙', '丙', '丁']) join(r, n);
  r.seats.forEach(s => s.ready = true);
  dealRound(r, 0, () => 0, 3);
  const g = r.game;
  g.players.forEach(p => { p.hand = []; });
  g.players[3].hand = [17];
  g.drawn = 17;
  g.turnActions = { discards: [17], ting: {}, hu: false, an: [], bu: [] };
  g.players[0].hand = [17, 17, 21];
  g.wall = g.wall.slice(0, 14);
  const views = () => [0,1,2,3].map(i => structuredClone(view(r, i)));
  const before = views();
  function move(seat, type, tile) {
    act(r, seat, { type, tile, turn: r.turnSeq });
    r.seq++;
  }
  move(3, 'discard', 17);
  const mid = views();
  move(0, 'peng');
  move(0, 'discard', 21);
  const after = views();
  const lines = (a,b) => Array.from(JCAction.announcements(a,b), e => e.call);
  for (const i of [0,1,2,3]) {
    assert.deepEqual(lines(before[i], after[i]), ['九筒', '碰', '四条', '荒庄']);
    assert.deepEqual(lines(mid[i], after[i]), ['碰', '四条', '荒庄']);
    assert.deepEqual(lines(null, after[i]), []);
    assert.deepEqual(lines(after[i], after[i]), []);
    assert.deepEqual(lines(before[i], {...after[i], round:2}), []);
  }
});
