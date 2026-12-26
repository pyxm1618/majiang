import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { NAMES } from '../rules.mjs';

// Check the speech request boundary separately from listening tests on a real device.
function audioHarness() {
  const calls = [],
    messages = [];
  const voices = [
    { name: '日本語', voiceURI: 'ja', lang: 'ja-JP' },
    { name: '广东话', voiceURI: 'yue', lang: 'zh-HK' },
    { name: '婷婷', voiceURI: 'cn', lang: 'zh-CN', localService: true },
  ];
  const prefs = new Map();
  const scope = {
    document: { addEventListener() {}, hidden: false },
    localStorage: { getItem: (k) => prefs.get(k), setItem: (k, v) => prefs.set(k, v) },
    speechSynthesis: {
      getVoices: () => voices,
      speak: (line) => calls.push(line),
      cancel: () => assert.fail('不应中断关键动作'),
    },
    SpeechSynthesisUtterance: class {
      constructor(text) {
        this.text = text;
      }
    },
    toast: (message) => messages.push(message),
  };
  scope.window = scope;
  for (const source of ['tiles.js', 'actions-v4.js', 'sound.js']) {
    runInNewContext(readFileSync(new URL('../public/' + source, import.meta.url), 'utf8'), scope, { filename: source });
  }
  return { scope, voices, calls, messages };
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

test('逐个牌名送往普通话声线，快速碰杠胡保持顺序，找不到普通话不改用日语', () => {
  const {
    scope: { yuSound },
    voices,
    calls,
    messages,
  } = audioHarness();
  assert.equal(yuSound.speaker('ja').voiceURI, 'cn');
  for (const name of NAMES) {
    yuSound.speak(name);
    assert.equal(calls.at(-1).text, name);
    assert.equal(calls.at(-1).lang, 'zh-CN');
    calls.at(-1).onend();
  }
  const start = calls.length;
  for (const call of ['碰', '杠', '胡了']) yuSound.speak(call);
  assert.equal(calls.length, start + 1);
  for (const expected of ['碰！', '杠！', '胡了！']) {
    assert.equal(calls.at(-1).text, expected);
    calls.at(-1).onend();
  }
  assert(calls.at(-1).pitch > calls.at(-2).pitch);
  voices.pop();
  yuSound.speak('九筒');
  assert.match(messages[0], /普通话/);
  assert.equal(calls.length, start + 3);
});

test('声音来自服务端公开状态，暗扣和暗杠不播牌名，昵称和日志不会触发胡牌', () => {
  const {
    scope: { JCAction, yuSound }, calls,
  } = audioHarness();
  const before = {
    phase: 'play',
    seq: 1,
    code: '112234',
    game: { players: [{ meld: [], river: [], ting: false }], kongs: 0 },
  };
  const next = structuredClone(before);
  next.seq++;
  next.log = ['某人 胡了'];
  assert.equal(JCAction.derive(before, next), undefined);
  const me = next.game.players[0];
  me.river.push({ hidden: true, t: -1 });
  next.game.last = { seat: 0, t: -1 };
  me.ting = true;
  const action = JCAction.derive(before, next);
  assert.equal(action.call, '听');
  const buttons = JCAction.markup({ an: [], bu: [], ting: { 17: [1] } }, null, 17);
  assert.match(buttons, /data-act="ting"[^>]*><b>听<\/b>/);
  yuSound.speak(action.call);
  assert.equal(calls[0].text, '听！');
  me.ting = false;
  assert.equal(JCAction.derive(before, next).call, null);
  next.game.last.t = 17;
  assert.equal(JCAction.derive(before, next).call, '九筒');
  me.meld.push({ kind: 'an', t: -1 });
  next.game.kongs++;
  assert.equal(JCAction.derive(before, next).call, '暗杠');
});

test('首次点击时普通话音色列表尚未就绪，延迟发布后只播一次原来排队的开局', () => {
  const { scope, calls, messages, voices } = audioHarness();
  const original = voices.splice(0);
  let timeout;
  scope.setTimeout = (fn) => {
    timeout = fn;
    return 1;
  };
  scope.clearTimeout = () => {
    timeout = null;
  };
  scope.yuSound.speak('开局');
  assert.equal(calls.length, 0);
  assert.equal(messages.length, 0);
  assert.equal(typeof timeout, 'function');
  voices.push(...original);
  timeout();
  assert.equal(calls.length, 1);
  assert.equal(calls[0].lang, 'zh-CN');
  assert.equal(calls[0].text, '开局。');
  assert.equal(messages.length, 0);
});
