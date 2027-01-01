import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const client = readFileSync(new URL('../public/client.js', import.meta.url), 'utf8');
const section = (from, to) => client.slice(client.indexOf(from), client.indexOf(to));

function entry(mode, old = null) {
  const nodes = { '#entry': {}, '#nick': { value: '  迷路上帝  ' }, '#code': { value: '123456' } };
  const requests = [], preferences = new Map();
  const scope = { busy: false, roomCode: '123456', nameKey: 'nickname', cred: null,
    $: key => nodes[key], E: value => value || '',
    localStorage: { getItem: key => preferences.get(key), setItem: (key, value) => preferences.set(key, value) },
    visitorCard: () => '<div class="visitor-id"></div>', chosenAvatar: () => 2,
    storedSeat: () => old, closeSheet() {}, poll() { requests.push('poll'); },
    modal(html) { scope.html = html; },
    async transact(op, body, fresh) { requests.push({ op, body: { ...body }, fresh }); },
  };
  runInNewContext(section('function nicknameField()', 'function catalog()') + `\nform('${mode}');`, scope);
  return { scope, nodes, requests, preferences };
}

test('创建房间仅昵称一项，加入仅昵称和六位房号；请求不再包含密码或房规', async () => {
  for (const mode of ['create', 'join']) {
    const { scope, nodes, requests, preferences } = entry(mode);
    assert.equal((scope.html.match(/<input /g) || []).length, mode === 'create' ? 1 : 2);
    assert.doesNotMatch(scope.html, /password|passcode|密码|<select|checkbox/);
    assert.match(scope.html, /class="room-entry"/);
    assert.match(scope.html, /autocomplete="nickname"/);
    if (mode === 'join') assert.match(scope.html, /pattern="\[0-9\]\{6\}"/);
    await nodes['#entry'].onsubmit({ preventDefault() {} });
    assert.deepEqual(requests, [{ op: mode, body: { name: '迷路上帝', avatar: 2,
      ...(mode === 'join' ? { code: '123456' } : {}) }, fresh: true }]);
    assert.equal(preferences.get('nickname'), '迷路上帝');
  }
});

test('入房仍优先使用原座位凭证恢复，不重复占座；忙碌时不重复提交', async () => {
  const old = { code: '123456', token: 'existing-seat' };
  const { scope, nodes, requests } = entry('join', old);
  await nodes['#entry'].onsubmit({ preventDefault() {} });
  assert.equal(scope.cred, old);
  assert.deepEqual(requests, ['poll']);
  scope.busy = true;
  await nodes['#entry'].onsubmit({ preventDefault() {} });
  assert.deepEqual(requests, ['poll']);
});

test('未选择头像时随机选定并保存；后续读取不重新随机，非法旧值会修复', () => {
  for (const random of [0, 1, 2, 3]) {
    const preferences = new Map([['yu.avatar', 'invalid']]);
    let count = 0;
    const scope = { Uint8Array,
      localStorage: { getItem: key => preferences.get(key) ?? null, setItem: (key, value) => preferences.set(key, value) },
      crypto: { getRandomValues(bytes) { count++; bytes[0] = 252 + random; return bytes; } },
    };
    runInNewContext(section('function chosenAvatar()', 'function avatarOptions()') + '\nfirst = chosenAvatar(); next = chosenAvatar();', scope);
    assert.equal(scope.first, random);
    assert.equal(scope.next, random);
    assert.equal(preferences.get('yu.avatar'), String(random));
    assert.equal(count, 1);
  }
});

test('访客头像、自己的候场头像和牌桌头像为可键盘操作的换头像按钮', () => {
  const scope = { state: { seat: 0, seats: [{ avatar: 3 }] }, chosenAvatar: () => 1, guestId: 'Q1234567ABC' };
  runInNewContext(section('function visitorCard()', 'function toast(') + '\ncard = visitorCard();', scope);
  assert.match(scope.card, /<button[^>]+data-k="avatars"[^>]+type="button"[^>]+aria-label="更换头像"/);
  assert.match(scope.card, /portrait p3/);
  runInNewContext(section('function portrait(', 'const face =') + '\nown = portrait(0, "", true); other = portrait(0);', scope);
  assert.match(scope.own, /<button[^>]+portrait p3[^>]+data-k="avatars"/);
  assert.match(scope.other, /<span[^>]+aria-hidden="true"/);
  scope.state.game = { result: { avatars: [1] } };
  runInNewContext('own = portrait(0, "", true); other = portrait(0);', scope);
  assert.match(scope.own, /portrait p3/);
  assert.match(scope.other, /portrait p1/);
  assert.match(client, /if \(sheet.open && panel.querySelector\('#entry'\)\)[\s\S]*insertAdjacentHTML\('afterend'/);
});

test('好友场移除底部邀请和右侧点表，仍保留房号和空座邀请及顶栏点数表', () => {
  const scope = { state: { host: 0, seat: 0, code: '123456', seats: [{ name: '甲', ready: false }, null, null, null] },
    app: {}, window: { roomChat: { available: true } }, E: value => value,
    tool: () => '<button data-k="leave"></button>', icon: () => '<svg></svg>',
    toolsBar: () => '<nav><button data-k="rules"></button></nav>',
    portrait: () => '<button data-k="avatars"></button>', voiceButton: () => '<button data-k="roomVoice">语音</button>',
  };
  runInNewContext(section('function waiting()', 'function badge(') + '\nwaiting();', scope);
  const html = scope.app.innerHTML;
  assert.doesNotMatch(html, /邀请好友|查看点数表|凭密码/);
  assert.match(html, /邀请入座/);
  assert.match(html, /data-k="share" title="邀请朋友"/);
  assert.match(html, /<nav><button data-k="rules"/);
  assert.match(html, /data-room-voice-state/);
  assert.match(client, /case 'roomVoice':\s*window.roomChat\?\.toggle\(\);\s*return;/);
  assert.doesNotMatch(client, /roomChat.controls/);
});
