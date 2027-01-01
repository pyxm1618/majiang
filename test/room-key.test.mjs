import test from 'node:test';
import assert from 'node:assert/strict';
import { handleApi } from '../app-api.mjs';

function server() {
  const rooms = new Map();
  const store = {
    cleanup() {},
    count: () => rooms.size,
    insert(r) {
      rooms.set(r.code, structuredClone(r));
      return true;
    },
    get(code) {
      return structuredClone(rooms.get(code));
    },
    cas(r, seq) {
      if (rooms.get(r.code).seq !== seq) return false;
      rooms.set(r.code, structuredClone(r));
      return true;
    },
  };
  async function request(op, body, token) {
    const res = await handleApi(
      new Request('https://game.invalid/api/' + op, {
        method: body ? 'POST' : 'GET',
        headers: { 'content-type': 'application/json', ...(token ? { authorization: 'Bearer ' + token } : {}) },
        body: body ? JSON.stringify(body) : undefined,
      }),
      store,
    );
    const result = await res.json();
    if ('state' in result) {
      assert(!('lock' in result.state));
      assert(!JSON.stringify(result.state).includes('"proof"'));
      assert(!JSON.stringify(result.state).includes('"salt"'));
    }
    return { status: res.status, ...result };
  }
  return { request, rooms };
}
test('房间密码只在服务端校验，不能通过缺失密码、错误密码或伪造座位占座', async () => {
  const { request, rooms } = server(),
    password = crypto.randomUUID().slice(0, 18);
  const host = await request('create', { name: '甲', password, avatar: 2 });
  assert.equal(host.status, 201);
  const code = host.state.code;
  assert.equal(host.state.locked, true);
  const before = structuredClone(rooms.get(code));
  assert(!JSON.stringify(before).includes(password));
  assert(!JSON.stringify(host).includes(password));
  for (const wrong of [{}, { password: '错误口令', avatar: 0 }, { password: '    ' }, { password: 42 }]) {
    const reply = await request('join', { name: '乙', code, ...wrong });
    assert([400, 403].includes(reply.status));
    assert.deepEqual(rooms.get(code), before);
  }
  assert.match((await request('join', { name: '乙', code })).error, /旧版加密房间.*重新建房/);
  const member = await request('join', { code, password, avatar: 3 });
  assert.equal(member.status, 201);
  assert.deepEqual(
    member.state.seats.slice(0, 2).map((s) => s.avatar),
    [2, 3],
  );
  assert.equal((await request('state?code=' + code, null, password)).status, 403);
  assert.equal((await request('state?code=' + code, null, member.token)).status, 200);
  const other = await request('create', { password });
  assert.notDeepEqual(rooms.get(other.state.code).lock, rooms.get(code).lock);
});
test('普通房只填昵称，前端旧选项不生效，人物变更由服务端按席位广播', async () => {
  const { request } = server();
  const host = await request('create', { cfg: { strict: true, preset: 'courtyard' } });
  assert.deepEqual(host.state.cfg, { preset: 'classic' });
  assert.equal(host.state.locked, false);
  const code = host.state.code;
  const other = await request('join', { name: '乙', code });
  assert.equal(other.status, 201);
  for (const avatar of [-1, 4, 1.2, '3'])
    assert.equal((await request('act', { code, type: 'avatar', avatar }, other.token)).status, 409);
  assert.equal((await request('act', { code, type: 'avatar', avatar: 3 }, other.token)).status, 200);
  const seen = await request('state?code=' + code, null, host.token);
  assert.equal(seen.state.seats[1].avatar, 3);
  assert.equal(seen.state.seats[0].avatar, host.state.seats[0].avatar);
  assert(Number.isInteger(host.state.seats[0].avatar) && host.state.seats[0].avatar >= 0 && host.state.seats[0].avatar <= 3);
});

test('访客 ID 只做标识，不能当座位口令，拒绝非法或同桌重复标识',async()=>{
  const {request}=server();
  const guestId='Q91F06439AA';
  const {state,token}=await request('create',{name:'甲',guestId,avatar:3});
  const code=state.code;
  assert.equal(state.seats[0].guestId,guestId);
  assert.equal((await request('state?code='+code,null,guestId)).status,403);
  assert.equal((await request('state?code='+code,null,token)).state.seats[0].guestId,guestId);
  assert.equal((await request('join',{code,guestId})).status,409);
  assert.equal((await request('join',{code,guestId:'<script>'})).status,400);
  const other=await request('join',{code,name:'甲',guestId:'Q1234567ABC'});
  assert.equal(other.state.seats[1].guestId,'Q1234567ABC');
  assert.equal((await request('practice',{guestId})).state.seats[0].guestId,guestId);
});
