import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import os from 'node:os';
import path from 'node:path';

const read = name => readFileSync(new URL('../' + name, import.meta.url), 'utf8');
const client = read('public/client.js');
const toolbar = client.slice(client.indexOf('function tool('), client.indexOf('function portrait('));
const lobby = client.slice(client.indexOf('function lobby()'), client.indexOf('\nfunction solo()'));

function renderHome(last = null, saved = null) {
  const app = {};
  const context = {
    app, cred: null, lastRoomKey: 'last-room',
    localStorage: { getItem: () => last },
    storedSeat: () => saved,
    state: null, yuSound: { on: () => true },
    icon: () => '<svg></svg>',
  };
  runInNewContext(toolbar + lobby + '\nlobby();', context);
  return app;
}

test('白玉鸣雀首页使用独立插画与标题素材，三个真实按钮仍走原有入口', () => {
  const app = renderHome();
  assert.equal(app.className, 'foyer jade-foyer');
  assert.match(app.innerHTML, /src="\/jade-lobby\.webp"/);
  assert.match(app.innerHTML, /<div class="jade-title"><h1>雀神之神<\/h1>/);
  assert.match(app.innerHTML, /src="\/jade-title\.webp"/);
  for (const [action, label] of [['createDialog', '创建房间'], ['joinDialog', '加入房间'], ['solo', '单人试玩']])
    assert.match(app.innerHTML, new RegExp('<button[^>]+data-k="' + action + '"><span>' + label + '</span></button>'));
  assert.doesNotMatch(app.innerHTML, /class="panorama"|class="ginkgo"|jade-return/);
  assert.match(app.innerHTML, /data-k="audio"/);
  assert.doesNotMatch(app.innerHTML, /<footer|仅供娱乐|积分不可兑换|牌面图鉴|data-k="catalog"/);
  // The upper toolbar still has exactly one rules button; no duplicate below it.
  assert.equal((app.innerHTML.match(/data-k="rules"/g) || []).length, 1);
  assert.match(app.innerHTML, /<header[^>]*>[\s\S]*?data-k="rules"[\s\S]*?<\/header>/);
});

test('新首页保留最近牌桌回座入口，不把无凭证或非法房号显示为可恢复', () => {
  assert.match(renderHome('317276', { token: 'seat-token' }).innerHTML, /class="jade-return" href="\?room=317276">返回牌桌 · 317276/);
  assert.doesNotMatch(renderHome('317276').innerHTML, /jade-return/);
  assert.doesNotMatch(renderHome('not-a-room', { token: 'seat-token' }).innerHTML, /jade-return/);
});

test('首页新增资源可打包，样式仅作用于首页并提供手机布局和键盘焦点', () => {
  const index = read('public/index.html');
  assert.match(index, /rel="preload" as="image" href="\/jade-lobby\.webp"/);
  assert.match(index, /href="\/jade-home\.css"/);
  const css = read('public/jade-home.css');
  assert.match(css, /\.jade-foyer \.jade-entry:focus-visible/);
  assert.match(css, /@media \(orientation: portrait\)/);
  assert.match(css, /min-height: 44px/);
  assert.doesNotMatch(css, /\.(?:waiting|stage3|resultpage|opbadge)\b/);
  for (const file of ['jade-lobby.webp', 'jade-title.webp']) {
    const data = readFileSync(new URL('../public/' + file, import.meta.url));
    assert.equal(data.toString('ascii', 0, 4), 'RIFF');
    assert.equal(data.toString('ascii', 8, 12), 'WEBP');
  }
});

test('实际 HTTP 首页引用新版样式，插画与标题原样返回且类型正确', { timeout: 15000 }, async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'yuci-jade-home-'));
  const proc = spawn(process.execPath, [new URL('../server.mjs', import.meta.url).pathname], {
    env: { ...process.env, PORT: '0', HOST: '127.0.0.1', YUCI_DATA: dir },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  try {
    const url = await new Promise((resolve, reject) => {
      proc.stdout.on('data', data => {
        const match = data.toString().match(/localhost:(\d+)/);
        if (match) resolve('http://127.0.0.1:' + match[1]);
      });
      proc.once('error', reject);
      proc.once('exit', code => reject(Error('server exit ' + code)));
    });
    const homepage = await fetch(url + '/');
    assert.equal(homepage.status, 200);
    assert.match(await homepage.text(), /href="\/jade-home\.css"/);
    for (const [file, type] of [['jade-home.css', 'text/css'], ['jade-lobby.webp', 'image/webp'], ['jade-title.webp', 'image/webp']]) {
      const response = await fetch(url + '/' + file);
      assert.equal(response.status, 200);
      assert(response.headers.get('content-type').startsWith(type));
      assert.deepEqual(Buffer.from(await response.arrayBuffer()), readFileSync(new URL('../public/' + file, import.meta.url)));
    }
  } finally {
    if (proc.pid && proc.exitCode === null) {
      const stopped = once(proc, 'exit');
      proc.kill();
      await stopped;
    }
    await rm(dir, { recursive: true, force: true });
  }
});
