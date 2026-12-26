import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.dirname(fileURLToPath(import.meta.url));
process.chdir(root);
for (const d of ['dist/server', 'dist/.openai']) fs.mkdirSync(d, { recursive: true });
let src = '';
for (const name of ['public/scorebook.js','public/wall.js', 'ledger.mjs', 'rules.mjs', 'engine.mjs', 'practice.mjs', 'room-key.mjs','app-api.mjs'])
  src +=
    fs
      .readFileSync(name, 'utf8')
      .replace(/^import\s+\{[^}]*\}\s+from\s+['"][^'"]+['"];$/gm, '')
      .replace(/\bexport (?=(function|const|async function))/g, '') + '\n';
const assets = {};
for (const n of fs.readdirSync('public'))
  assets[n] = fs.readFileSync('public/' + n, /\.(webp|woff|mp3)$/.test(n) ? 'base64' : 'utf8');
src += 'const assets=' + JSON.stringify(assets) + ';\n' + fs.readFileSync('worker-template.mjs', 'utf8');
const tmp = 'dist/server/index.' + process.pid + '.tmp';
fs.writeFileSync(tmp, src);
fs.renameSync(tmp, 'dist/server/index.js');
fs.cpSync('drizzle', 'dist/drizzle', { recursive: true });
fs.copyFileSync('.openai/hosting.json', 'dist/.openai/hosting.json');
const w = await import('data:text/javascript;base64,' + Buffer.from(src).toString('base64'));
if (typeof w.default.fetch !== 'function') throw Error('Worker export missing');
const response = await w.default.fetch(new Request('https://test.invalid/'), {});
if (!response.ok || !(await response.text()).includes('雀神之神')) throw Error('Missing lobby');
console.log('Worker verified:', Buffer.byteLength(src), 'bytes');
