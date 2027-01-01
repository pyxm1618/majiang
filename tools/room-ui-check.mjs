// Optional, loopback-only UI QA. Uses private temporary rooms, never a live server.
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_CORE_PATH || 'playwright-core');
const baseline = process.argv.includes('--baseline');
const data = await mkdtemp(join(tmpdir(), 'yuci-room-ui-'));
const output = process.env.YUCI_QA_OUTPUT;
if (output) await mkdir(output, { recursive: true });
const server = spawn(process.execPath, [new URL('../server.mjs', import.meta.url).pathname], {
  env: { ...process.env, PORT: '0', HOST: '127.0.0.1', YUCI_DATA: data, VOICE_ENABLED: '1',
    VOICE_TURN_URLS: '', VOICE_TURN_SECRET: '', VOICE_STUN_URLS: '' },
  stdio: ['ignore', 'pipe', 'pipe'],
});
let browser;
const errors = [], captures = [];
try {
  const url = await new Promise((resolve, reject) => {
    server.stdout.on('data', data => {
      const match = String(data).match(/localhost:(\d+)/);
      if (match) resolve('http://127.0.0.1:' + match[1]);
    });
    server.once('error', reject);
    server.once('exit', () => reject(Error('UI test server exited')));
  });
  assert.match(await (await fetch(url)).text(), /雀神之神/);
  browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined,
    args: ['--no-proxy-server', '--disable-background-networking', '--mute-audio'] });

  async function capture(page, name) {
    await page.evaluate(async () => {
      await document.fonts.ready;
      await Promise.all([...document.images].map(image => image.decode().catch(() => {})));
    });
    const metadata = await page.evaluate(() => {
      const selectors = ['.jade-home', '.jade-title', '.jade-modes', '#sheet[open]', '#nick', '#code',
        '.seatlist', '.guest:first-child', '.room-grid aside', '.waiting > .doors', '[data-k="roomVoice"]'];
      const regions = Object.fromEntries(selectors.map(selector => {
        const element = document.querySelector(selector);
        if (!element) return [selector, null];
        const box = element.getBoundingClientRect(), css = getComputedStyle(element);
        return [selector, { x: box.x, y: box.y, width: box.width, height: box.height,
          font: css.font, color: css.color, background: css.backgroundColor }];
      }));
      return { url: location.href, title: document.title, viewport: { width: innerWidth, height: innerHeight },
        dpr: devicePixelRatio, fonts_ready: document.fonts.status === 'loaded',
        images_ready: [...document.images].every(image => image.complete && image.naturalWidth > 0),
        document_height: document.documentElement.scrollHeight, regions };
    });
    assert.equal(metadata.title, '雀神之神 · 榆次麻将');
    assert(metadata.url.startsWith(url));
    assert(metadata.fonts_ready && metadata.images_ready);
    const screenshot = { fullPage: false, scale: 'device', animations: 'disabled' };
    const record = { ...metadata, full_page: screenshot.fullPage, screenshot_scale: screenshot.scale, name };
    captures.push(record);
    if (output) {
      await page.screenshot({ ...screenshot, path: join(output, name + '.png') });
      await writeFile(join(output, name + '.json'), JSON.stringify(record, null, 2));
    }
  }

  async function hitTest(page, selector, minimum = 0) {
    const result = await page.locator(selector).evaluate(element => {
      const box = element.getBoundingClientRect();
      const hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
      return { hit: !!hit && element.contains(hit), x: box.x, y: box.y,
        width: box.width, height: box.height, inViewport: box.top >= 0 && box.left >= 0 &&
          box.bottom <= innerHeight && box.right <= innerWidth };
    });
    assert(result.hit && result.inViewport && result.height >= minimum, JSON.stringify({ selector, result }));
  }

  for (const [width, height, dpr] of [[1736, 802, 2], [844, 390, 2], [390, 844, 2], [320, 568, 2], [568, 280, 1]]) {
    const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: dpr, reducedMotion: 'reduce' });
    const page = await ctx.newPage();
    page.on('pageerror', error => errors.push(error.message));
    await page.addInitScript(() => {
      localStorage.setItem('yu.avatar', '0'); // Stable imagery only; random defaults are tested separately.
      localStorage.setItem('jinchun.nickname', '迷路上帝');
    });
    await page.goto(url);
    const prefix = width + 'x' + height;
    await capture(page, prefix + '-home');
    if (!baseline) {
      assert.equal(await page.locator('.jade-footer').count(), 0);
      for (const action of ['createDialog', 'joinDialog', 'solo']) await hitTest(page, '[data-k=' + action + ']', 44);
      await page.locator('.jade-tools [data-k=rules]').click();
      await page.locator('.score-paper').waitFor();
      await page.locator('#sheet .x').click();
    }
    await page.locator('[data-k=joinDialog]').click();
    await capture(page, prefix + '-join');
    if (!baseline) {
      assert.equal(await page.locator('#entry input').count(), 2);
      assert.equal(await page.locator('#entry input[type=password]').count(), 0);
      await hitTest(page, '#entry [type=submit]', 43);
    }
    await page.locator('#sheet .x').click();
    await page.locator('[data-k=createDialog]').click();
    await capture(page, prefix + '-create');
    if (!baseline) {
      assert.equal(await page.locator('#entry input').count(), 1);
      await hitTest(page, '#nick', 48);
      await hitTest(page, '#entry [type=submit]', 43);
    }
    const request = page.waitForRequest(request => new URL(request.url()).pathname === '/api/create');
    await page.locator('#entry [type=submit]').click();
    const payload = (await request).postDataJSON();
    if (!baseline) {
      assert.equal(payload.name, '迷路上帝');
      assert.equal(payload.avatar, 0);
      assert(!Object.hasOwn(payload, 'password') && !Object.hasOwn(payload, 'cfg'));
    }
    await page.locator('.room-grid').waitFor();
    await capture(page, prefix + '-waiting');
    if (!baseline) {
      assert.equal(await page.locator('.waiting > .doors [data-k=share]').count(), 0);
      assert.equal(await page.locator('.room-grid aside [data-k=rules]').count(), 0);
      await hitTest(page, '.room-grid [data-k=avatars]');
      await hitTest(page, '[data-k=roomVoice]');
      assert.equal(await page.locator('[data-k=roomVoice] .voice-label').textContent(), '语音');
      assert.equal(await page.locator('[data-k=roomVoice]').getAttribute('aria-pressed'), 'false');
      await page.locator('.room-grid [data-k=avatars]').focus();
      await page.keyboard.press('Enter');
      await page.locator('.avatars').waitFor();
      await page.locator('[data-k=character][data-value="2"]').click();
      await page.waitForFunction(() => document.querySelector('.room-grid [data-k=avatars]')?.classList.contains('p2'));
      assert.equal(await page.evaluate(() => localStorage.getItem('yu.avatar')), '2');
      await page.locator('#sheet .x').click();
    }
    await ctx.close();
    console.log((baseline ? 'BASELINE' : 'PASS') + ': 首页 / 建房 / 入房 / 好友场 ' + prefix + ' DPR ' + dpr);
  }

  if (!baseline) {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' });
    const page = await ctx.newPage();
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(url);
    await page.locator('[data-k=createDialog]').click();
    const random = await page.evaluate(() => localStorage.getItem('yu.avatar'));
    assert.match(random, /^[0-3]$/);
    await page.locator('#nick').fill('昵称不能丢');
    await page.locator('.visitor-id [data-k=avatars]').click();
    await page.locator('[data-k=character][data-value="3"]').click();
    assert.equal(await page.locator('#nick').inputValue(), '昵称不能丢');
    assert.equal(await page.evaluate(() => localStorage.getItem('yu.avatar')), '3');
    await page.locator('#entry [type=submit]').click();
    await page.locator('.room-grid').waitFor();
    const code = await page.evaluate(() => localStorage.getItem('jinchun.seat.v1.lastRoom'));
    const otherContext = await browser.newContext();
    const other = await otherContext.newPage();
    other.on('pageerror', error => errors.push(error.message));
    await other.goto(url + '/?room=' + code);
    await other.locator('#nick').fill('另一位牌友');
    const joining = other.waitForRequest(request => new URL(request.url()).pathname === '/api/join');
    await other.locator('#entry [type=submit]').click();
    const body = (await joining).postDataJSON();
    assert.equal(body.code, code);
    assert(!Object.hasOwn(body, 'password'));
    await other.locator('.room-grid').waitFor();
    await page.locator('.room-grid [data-k=avatars]').click();
    await page.locator('[data-k=character][data-value="1"]').click();
    await other.waitForFunction(() => document.querySelector('.guest:first-child .portrait')?.classList.contains('p1'));
    await page.locator('#sheet .x').click();
    await page.reload();
    await page.locator('.room-grid').waitFor();
    assert.equal(await page.evaluate(() => localStorage.getItem('yu.avatar')), '1');
    await otherContext.close();
    await ctx.close();
    console.log('PASS: 随机默认头像 / 表单换头像保留昵称 / 入房无密码 / 同桌同步 / 刷新保留');
  }
  assert.deepEqual(errors, []);
  if (output) await writeFile(join(output, 'summary.json'), JSON.stringify({ baseline, captures, errors }, null, 2));
} finally {
  await browser?.close();
  if (server.exitCode === null) { const stopped = once(server, 'exit'); server.kill(); await stopped; }
  await rm(data, { recursive: true, force: true });
}
