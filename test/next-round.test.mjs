import test from 'node:test';
import assert from 'node:assert/strict';
import { room, join, act } from '../engine.mjs';
import { dealRound } from './deal-round.mjs';
import { handleApi } from '../app-api.mjs';

function finished({ final = false, practice = false } = {}) {
  const r = room('177234', '房主');
  for (const name of ['乙', '丙', '丁']) join(r, name);
  for (const s of r.seats) s.ready = true;
  if (practice) {
    r.practice = true;
    for (const p of r.seats.slice(1)) Object.assign(p, { bot: true, token: null });
  }
  dealRound(r, 0, () => 0, 0);
  const g = r.game;
  // The fourth dealer loses; only a depleted balance requires rematch readiness.
  g.circle.position = 4;
  if (final) [1, 99, 50, 50].forEach((score, i) => (r.seats[i].score = score));
  g.turn = 2;
  Object.assign(g.players[2], {
    hand: [0, 1, 2, 31, 31], ws: [2], ting: true,
    meld: [27, 28, 29].map((t) => ({ kind: 'peng', t })),
  });
  g.drawn = 2;
  g.turnActions = { hu: true, ting: {}, discards: [2], an: [], bu: [] };
  act(r, 2, { type: 'hu', turn: r.turnSeq }, Date.now() - 7000);
  assert.equal(r.phase, 'result');
  assert.equal(g.matchFinal, final);
  let current = structuredClone(r);
  const store = {
    get: () => structuredClone(current),
    cas(next, old) {
      if (current.seq !== old) return false;
      current = structuredClone(next);
      return true;
    },
  };
  async function send(i, on = true, type = final ? 'rematch' : 'ready') {
    const response = await handleApi(new Request('https://table.test/api/act', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: 'Bearer ' + r.seats[i].token },
      body: JSON.stringify({ code: r.code, type, matchId: r.matchId, round: r.round, on, ...(type === 'leave' ? { confirmed:true } : {}) }),
    }), store);
    return { status: response.status, ...(await response.json()) };
  }
  async function get(i) {
    const response=await handleApi(new Request('https://table.test/api/state?code='+r.code,{
      headers:{authorization:'Bearer '+r.seats[i].token}
    }),store);
    return {status:response.status,...await response.json()};
  }
  return { send, get, snapshot: store.get };
}

test('末庄已下，四人无需准备，首次到期读自动开下一圈，重复并发读取只开一次', async () => {
  for (const first of [0, 1, 2, 3]) {
    const { send, get, snapshot } = finished();
    const before = snapshot();
    assert(before.seats.every((s) => !s.ready));
    assert(before.game.circleEnd);
    assert(before.game.continueAt != null);
    for(const type of ['ready','start','rematch','restart'])
      assert.equal((await send(first,true,type)).status,409);
    const replies=await Promise.all([first,...[0,1,2,3].filter(i=>i!==first)].map(i=>get(i)));
    assert(replies.every(a=>a.status===200 && a.state.round===2 && a.state.phase==='roll'));
    const next = snapshot();
    assert.equal(next.seq, before.seq+1);
    assert.equal(next.round, 2);
    assert.equal(next.phase, 'roll');
    assert.equal(next.game.dealer, 1);
    assert.equal(next.game.turn, 1);
    assert.equal(next.game.wall.length, 136);
    assert.equal(next.game.opening, null);
    assert.deepEqual(next.seats.map((s) => s.score), before.game.result.after);
    assert.deepEqual(next.game.previous.result,before.game.result);
    assert.equal((await send(0, false)).status, 409);
    assert.deepEqual(snapshot(), next);
  }
});

test('有人清零须四人同意再开一场。退出一席后禁止重开，旧的分数仍可查看', async () => {
  const { send, snapshot } = finished({ final: true });
  const before = snapshot();
  assert.equal((await send(0, true, 'ready')).status, 409);
  await Promise.all([send(0), send(1), send(2)]);
  assert.equal(snapshot().phase, 'result');
  await send(0, false);
  await send(3);
  assert.equal(snapshot().phase, 'result');
  const board = (await send(0)).state.game.scoreboard;
  assert.deepEqual(board.totals, before.game.result.after.map(v => v - 50));
  assert.deepEqual(board.rows[0].changes, board.totals);
  assert.deepEqual(board.live.changes, [0, 0, 0, 0]);
  assert.equal(board.rows.length, 1);
  const next = snapshot();
  assert.equal(next.matchId, before.matchId + 1);
  assert.equal(next.round, 1);
  assert.equal(next.phase, 'roll');
  assert.deepEqual(next.seats.map((p) => p.score), [50, 50, 50, 50]);
  const other = finished({ final: true });
  const receipt = other.snapshot().game.result;
  await other.send(1, true, 'leave');
  assert.equal((await other.send(2)).status, 409);
  assert.deepEqual(other.snapshot().game.result, receipt);
});

test('单人试打普通盘自动接续，清零仅由本人确认重开', async () => {
  for (const final of [false, true]) {
    const { send, get, snapshot } = finished({ practice: true, final });
    assert.deepEqual(snapshot().seats.map((p) => p.ready), [false, true, true, true]);
    assert.equal((await (final ? send(0) : get(0))).state.phase, 'roll');
    assert.equal(snapshot().matchId, final ? 2 : 1);
    assert.equal(snapshot().round, final ? 1 : 2);
    assert.equal((await send(0)).status, 409);
  }
});

test('错误的准备标志不能当作同意开局', async () => {
  const { send, snapshot } = finished({final:true});
  const before = snapshot();
  assert.equal((await send(0, 'false')).status, 409);
  assert.deepEqual(snapshot(), before);
});

test('最后一个点准备的人换位后立刻看到自己的视角', async () => {
  for(let last=0;last<4;last++){
    const {send,snapshot}=finished({final:true});
    const before=snapshot();
    for(let i=0;i<4;i++) if(i!==last) await send(i);
    const {state}=await send(last);
    assert.equal(state.seats[state.seat].name,before.seats[last].name);
    assert.equal(state.game.scoreboard.me,last);
    assert.equal(state.game.scoreboard.rows.length,1);
    assert.equal(state.game.scoreboard.live.matchId,2);
  }
});
