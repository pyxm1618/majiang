const mime = {
  mp3: 'audio/mpeg',
  woff: 'font/woff',
  html: 'text/html;charset=utf-8',
  css: 'text/css;charset=utf-8',
  js: 'text/javascript;charset=utf-8',
  svg: 'image/svg+xml',
  webp: 'image/webp',
};
function d1store(db) {
  return {
    async count() {
      const m = await db.prepare('SELECT COUNT(*) AS n FROM yuci_rooms').first();
      return m.n;
    },
    async cleanup(t) {
      await db.prepare('DELETE FROM yuci_rooms WHERE touched < ?').bind(t).run();
    },
    async get(code) {
      let row = await db.prepare('SELECT data FROM yuci_rooms WHERE code = ?').bind(code).first();
      return row ? JSON.parse(row.data) : null;
    },
    async insert(r) {
      const a = await db
        .prepare('INSERT OR IGNORE INTO yuci_rooms (code,ver,touched,data) VALUES (?,?,?,?)')
        .bind(r.code, r.seq, r.updated, JSON.stringify(r))
        .run();
      return a.meta.changes === 1;
    },
    async cas(r, v) {
      let a = await db
        .prepare('UPDATE yuci_rooms SET ver=?, touched=?, data=? WHERE code=? AND ver=?')
        .bind(r.seq, r.updated, JSON.stringify(r), r.code, v)
        .run();
      return a.meta.changes === 1;
    },
  };
}
export default {
  async fetch(req, env) {
    const u = new URL(req.url);
    if (u.pathname.startsWith('/api/')) return handleApi(req, d1store(env.DB));
    const key = u.pathname === '/' ? 'index.html' : u.pathname.slice(1);
    if (!Object.hasOwn(assets, key)) return new Response('Not found', { status: 404 });
    const type = key.split('.').pop(),
      data = assets[key];
    const binary = ['webp', 'mp3', 'woff'].includes(type);
    const payload = binary ? Uint8Array.from(atob(data), (x) => x.charCodeAt(0)) : data;
    return new Response(payload, {
      headers: {
        'content-type': mime[type],
        'cache-control': binary ? 'public,max-age=86400' : 'no-cache',
        'x-content-type-options': 'nosniff',
        'referrer-policy': 'no-referrer',
      },
    });
  },
};
