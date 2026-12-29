import { protectRoom, acceptsKey } from './room-key.mjs';
import { createPractice, advancePractice } from './practice.mjs';
import { room, join, start, updateRoom, advanceIfReady, view, migrateRoom } from './engine.mjs';
import { randomBelow } from './rules.mjs';
export const TTL = 12 * 3600 * 1000;
export async function handleApi(req, store) {
  const json = (value, status = 200) =>
    new Response(JSON.stringify(value.state ? { ...value, serverTime: Date.now(), ...(store.grantVoice && !value.state.practice ? {roomVoice:true} : {}) } : value), {
      status,
      headers: {
        'content-type': 'application/json;charset=utf-8',
        'cache-control': 'no-store',
        'x-content-type-options': 'nosniff',
      },
    });
  try {
    const u = new URL(req.url),
      op = u.pathname.slice(5),
      now = Date.now(),
      get = req.method === 'GET';
    if ((get && op !== 'state') || (!get && req.method !== 'POST')) return json({ error: '不支持的方法' }, 405);
    if (!get) {
      let o = req.headers.get('origin');
      if (o && o !== u.origin) return json({ error: '拒绝跨站操作' }, 403);
      if (!req.headers.get('content-type')?.startsWith('application/json')) return json({ error: '需要JSON' }, 415);
    }
    let b = {};
    if (!get) {
      const body = await req.text();
      if (body.length > 2500) return json({ error: '请求太长' }, 413);
      try {
        b = JSON.parse(body);
      } catch {
        return json({ error: '请求无效' }, 400);
      }
      if (!b || typeof b !== 'object' || Array.isArray(b)) return json({ error: '请求无效' }, 400);
    }
    if (['create', 'practice', 'join'].includes(op)) {
      if (b.practice || b.bot || b.bots || b.auto) return json({ error: '仅支持四位真人入座' }, 409);
      if (b.avatar !== undefined && (!Number.isInteger(b.avatar) || b.avatar < 0 || b.avatar > 3))
        return json({ error: '人物不存在' }, 400);
      if (b.guestId !== undefined && (typeof b.guestId !== 'string' || !/^Q[0-9A-F]{10}$/.test(b.guestId)))
        return json({ error: '访客编号无效' }, 400);
      if (
        b.password !== undefined &&
        (typeof b.password !== 'string' ||
          b.password.length > 32 ||
          (b.password !== '' && (!b.password.trim() || b.password.length < 4)))
      )
        return json({ error: '房间密码需为四到三十二位' }, 400);
      if (b.name !== undefined && typeof b.name !== 'string') return json({ error: '昵称格式无效' }, 400);
      if (b.cfg !== undefined && (!b.cfg || typeof b.cfg !== 'object' || Array.isArray(b.cfg)))
        return json({ error: '房规格式无效' }, 400);
    }
    if (op === 'create' || op === 'practice') {
      await store.cleanup(now - TTL);
      if ((await store.count()) >= 256) return json({ error: '茶馆已满，请稍后再来' }, 503);
      const lock = op === 'create' && b.password ? await protectRoom(b.password) : null;
      for (let it = 0; it < 5; it++) {
        const code = String(100000 + randomBelow(900000)),
          r = op === 'practice' ? createPractice(code, b.name, now) : room(code, b.name, b.cfg || {}, now);
        if (lock) r.lock = lock;
        if (b.guestId) r.seats[0].guestId = b.guestId;
        if (b.avatar !== undefined) r.seats[0].avatar = b.avatar;
        if (await store.insert(r)) return json({ token: r.seats[0].token, state: view(r, 0) }, 201);
      }
      return json({ error: '房号繁忙' }, 503);
    }
    if (!['join', 'act', 'state', 'voice-ticket', 'voice-lease'].includes(op)) return json({ error: '未知入口' }, 404);
    const code = get ? u.searchParams.get('code') : b.code;
    if (typeof code !== 'string' || !/^\d{6}$/.test(code)) return json({ error: '请输入六位房号' }, 400);
    for (let retry = 0; retry < 8; retry++) {
      const r = await store.get(code);
      if (!r || r.phase === 'closed' || now - r.updated > TTL) return json({ error: '房间不存在或已结束' }, 404);
      const old = r.seq;
      // Legacy mixed tables cannot convert a computer seat to a new player mid-hand.
      if (!r.practice && r.seats.some((s) => s?.bot)) return json({ error: '旧版练习桌已停用，请另开四人房' }, 410);
      if (op === 'join') {
        if (!(await acceptsKey(r.lock, b.password)))
          return json({ error: b.password ? '房间密码不正确' : '此房间已加密，请输入密码' }, 403);
        migrateRoom(r, now);
        if (b.guestId && r.seats.some(p => p?.guestId === b.guestId))
          return json({ error: '该访客已入座，请返回原牌桌' }, 409);
        const i = join(r, b.name);
        if (b.guestId) r.seats[i].guestId = b.guestId;
        if (b.avatar !== undefined) r.seats[i].avatar = b.avatar;
        r.seq++;
        r.updated = now;
        if (await store.cas(r, old)) return json({ token: r.seats[i].token, state: view(r, i) }, 201);
        continue;
      }
      const t = req.headers.get('authorization')?.replace(/^Bearer /, '');
      const i = t && r.seats.findIndex((p) => p && !p.bot && p.token === t);
      if (!Number.isInteger(i) || i < 0) return json({ error: '本机没有这个座位的凭证' }, 403);
      if (op === 'voice-ticket' || op === 'voice-lease') {
        if (!store.grantVoice || r.practice) return json({error:'此房间未启用语音'}, 404);
        if (op === 'voice-lease' && typeof b.peer !== 'string') return json({error:'缺少语音连接编号'},400);
        const grant = store.grantVoice(code, t, op === 'voice-lease' ? b.peer : undefined);
        return json(grant, grant.status || 200);
      }
      let changed = migrateRoom(r, now);
      const between = r.phase === 'result' && r.game.continueAt != null;
      if (get && between && now >= r.game.continueAt) {
        start(r, now);
        changed = true;
      }
      if (get && r.practice && advancePractice(r, now)) changed = true;
      if (op === 'act') {
        if (between && ['start', 'ready', 'rematch', 'restart'].includes(b.type))
          return json({ error: '本圈自动接续，请等下一盘掷骰' }, 409);
        if(r.phase==='play'&&r.game.playAt>now&&!['leave','avatar'].includes(b.type)){
         return json({error:'请等起牌结束'},409);
        }
        if (b.type === 'start') r.seats[i].ready = true;
        updateRoom(r, i, b, now);
        if (b.type === 'ready' || b.type === 'rematch') advanceIfReady(r, now);
        changed = true;
      }
      if (changed) {
        r.seq++;
        r.updated = now;
        if (!(await store.cas(r, old))) continue;
      }
      if (get && !changed && String(r.seq) === u.searchParams.get('since')) {
        if (
          !r.practice && !between &&
          retry === 0 &&
          u.searchParams.get('wait') === '1' &&
          store.waitForChange &&
          (await store.waitForChange(code, old, req.signal))
        )
          continue;
        return new Response(null, { status: 204, headers: { 'cache-control': 'no-store' } });
      }
      // Once the seat is released its former token must never receive a seat view.
      if (op === 'act' && b.type === 'leave') return json({ left: true });
      // The final rematch vote may have moved this player to another seat.
      const seat = op === 'act' && ['rematch', 'restart'].includes(b.type)
        ? r.seats.findIndex(p => p?.token === t) : i;
      return json({ state: view(r, seat) });
    }
    return json({ error: '桌面刚有变化，请重试' }, 409);
  } catch (e) {
    const message = String(e?.message || '操作失败');
    const known = /^[\u3400-\u9fff，。\d\s]+$/.test(message);
    return json({ error: known ? message : '服务暂不可用，请重试' }, known ? 409 : 500);
  }
}
