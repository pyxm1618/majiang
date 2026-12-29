import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { handleApi } from './app-api.mjs';
const here = path.dirname(fileURLToPath(import.meta.url)),
  roomDir = process.env.YUCI_DATA || path.join(here, '.rooms');
fs.mkdirSync(roomDir, { recursive: true, mode: 0o700 });
const f = (k) => path.join(roomDir, k + '.json');
const cache = new Map();
for (const n of fs.readdirSync(roomDir)) {
  if (!/^\d{6}\.json$/.test(n)) continue;
  try {
    const s = JSON.parse(fs.readFileSync(path.join(roomDir, n), 'utf8'));
    if (s.code === n.slice(0, 6)) cache.set(s.code, s);
  } catch {
    console.error('无法加载本地房间文件', n);
  }
}
// Installed Node servers offer voice; each seat still explicitly opts in to its microphone.
// Unknown flag values fail closed. Bare/offline installations continue as game-only.
let voice;
if (process.env.VOICE_ENABLED === undefined || process.env.VOICE_ENABLED === '1') {
  try {
    fs.accessSync(path.join(here,'node_modules/peerjs/dist/peerjs.min.js'),fs.constants.R_OK);
    const { createVoice } = await import('./voice-server.mjs');
    voice = createVoice({lookup: code => cache.get(code)});
  } catch { console.warn('房间语音未启用：请检查 npm ci 和 ICE 配置。游戏仍可使用。'); }
}
// Only the single-process Node server can wake pending reads on a commit.
// A wait is authenticated and versioned by handleApi before it gets here.
const watchers = new Map();
function waitForChange(code, version, signal) {
  if (cache.get(code)?.seq !== version) return true;
  const readers = watchers.get(code) || new Set();
  if (readers.size >= 8 || signal.aborted) return false;
  watchers.set(code, readers);
  return new Promise((resolve) => {
    const cancel = () => finish(false);
    const timer = setTimeout(cancel, 6000);
    function finish(changed) {
      clearTimeout(timer);
      signal.removeEventListener('abort', cancel);
      readers.delete(finish);
      if (!readers.size) watchers.delete(code);
      resolve(changed);
    }
    readers.add(finish);
    signal.addEventListener('abort', cancel, { once: true });
  });
}
function notifyPlayers(code) {
  for (const finish of watchers.get(code) || []) finish(true);
}
function privateAddresses() {
  return Object.values(os.networkInterfaces())
    .flat()
    .filter(
      (x) => x && !x.internal && x.family === 'IPv4' && /^(10\.|172\.(1[6-9]|2\d|3[01])\.|192\.168\.)/.test(x.address),
    )
    .map((x) => x.address);
}

const save = (r) => {
  const p = f(r.code);
  fs.writeFileSync(p + '.new', JSON.stringify(r), { mode: 0o600 });
  fs.renameSync(p + '.new', p);
  cache.set(r.code, structuredClone(r));
  voice?.reconcile(r.code);
  notifyPlayers(r.code);
  return true;
};
const store = {
  grantVoice: voice?.grant,
  waitForChange,
  get: (k) => (cache.has(k) ? structuredClone(cache.get(k)) : null),
  insert: (r) => (cache.has(r.code) ? false : save(r)),
  count: () => cache.size,
  cleanup: (d) => {
    for (const [k, s] of cache)
      if (s.updated < d) {
        cache.delete(k);
        voice?.reconcile(k);
        fs.rmSync(f(k), { force: true });
      }
  },
  cas: (r, v) => cache.get(r.code)?.seq === v && save(r),
};
const map = {
  '.mp3': 'audio/mpeg',
  '.woff': 'font/woff',
  '.html': 'text/html;charset=utf-8',
  '.css': 'text/css;charset=utf-8',
  '.js': 'text/javascript;charset=utf-8',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
};
const server = http.createServer(async (req, res) => {
  try {
    const host = req.headers.host || 'localhost';
    const direct = new URL('http://' + host),
      u = new URL(req.url, direct);
    if (
      u.pathname === '/api/lan' &&
      req.method === 'GET' &&
      ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress) &&
      ['localhost', '127.0.0.1', '[::1]'].includes(direct.hostname)
    ) {
      const host = server.address().address;
      const addresses = host === '0.0.0.0' || host === '::' ? privateAddresses() : [];
      res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
      res.end(JSON.stringify({ addresses }));
      return;
    }
    if (u.pathname.startsWith('/api/')) {
      const chunks = [];
      let len = 0;
      for await (const chunk of req) {
        len += chunk.length;
        if (len > 4096) {
          res.writeHead(413);
          res.end();
          return;
        }
        chunks.push(chunk);
      }
      const body = Buffer.concat(chunks).toString('utf8');
      let h = new Headers();
      for (const k of ['authorization', 'content-type', 'origin']) if (req.headers[k]) h.set(k, req.headers[k]);
      const o = h.get('origin');
      if (o && o === 'https://' + host) u.protocol = 'https:';
      const disconnect = new AbortController();
      res.once('close', () => disconnect.abort());
      const v = await handleApi(
        new Request(u, {
          method: req.method,
          headers: h,
          signal: disconnect.signal,
          ...(req.method === 'GET' || req.method === 'HEAD' ? {} : { body }),
        }),
        store,
      );
      if (res.destroyed) return;
      res.writeHead(v.status, Object.fromEntries(v.headers));
      res.end(Buffer.from(await v.arrayBuffer()));
      return;
    }
    if (voice && u.pathname === '/voice-sdk.js' && req.method === 'GET') {
      // Only the pinned, version-addressed SDK is immutable. An unversioned
      // caller keeps the existing revalidation behavior.
      const cacheControl = u.searchParams.get('v') === '1.5.5' ? 'public,max-age=31536000,immutable' : 'no-cache';
      res.writeHead(200, {'Content-Type':'text/javascript;charset=utf-8', 'cache-control':cacheControl,
        'x-content-type-options':'nosniff'});
      fs.createReadStream(path.join(here,'node_modules/peerjs/dist/peerjs.min.js')).on('error', () => res.destroy()).pipe(res);
      return;
    }
    const n = u.pathname === '/' ? 'index.html' : u.pathname.slice(1);
    if (!/^[a-zA-Z0-9_.-]+$/.test(n) || n.startsWith('.') || !Object.hasOwn(map, path.extname(n))) {
      res.writeHead(404);
      return res.end();
    }
    const p = path.join(here, 'public', n);
    if (!fs.existsSync(p)) {
      res.writeHead(404);
      return res.end();
    }
    res.writeHead(200, {
      'Content-Type': map[path.extname(n)],
      'cache-control': 'no-cache',
      'x-content-type-options': 'nosniff',
      'referrer-policy': 'no-referrer',
    });
    fs.createReadStream(p).pipe(res);
  } catch {
    if (!res.headersSent) res.writeHead(500);
    res.end('服务器暂不可用');
  }
});
voice?.attach(server);
const arg = (k) => {
  const i = process.argv.indexOf(k);
  return i < 0 ? null : process.argv[i + 1];
};
const port = Number(arg('--port') || process.env.PORT || 8787);
server.listen(port, arg('--host') || process.env.HOST || '0.0.0.0', () => {
  const a = server.address();
  console.log('雀神之神已开桌。主机：http://localhost:' + a.port);
  if (a.address === '127.0.0.1' || a.address === '::1') return;
  for (const address of privateAddresses())
    if (a.address === '0.0.0.0' || a.address === '::' || a.address === address)
      console.log('同一局域网好友打开：http://' + address + ':' + a.port);
  console.log('保留此窗口；Ctrl+C 关闭。');
});
