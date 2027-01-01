import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import * as rules from '../rules.mjs';
import { room, join, view, act } from '../engine.mjs';
import { dealRound } from './deal-round.mjs';

function resultTable() {
  const r = room('166555', '南席');
  for (const name of ['西席', '北席', '东席']) join(r, name);
  r.seats.forEach((s) => (s.ready = true));
  dealRound(r, 0, (n) => 3 % n, 3);
  const g = r.game;
  Object.assign(g.players[0], {
    hand: [19, 19, 22, 22, 26, 26, 26],
    meld: [24, 20].map((t) => ({ kind: 'peng', t })),
    ting: true, ws: [19, 22],
  });
  Object.assign(g.players[3], {
    hand: [10, 10, 21, 23],
    meld: [17, 18, 27].map((t) => ({ kind: 'peng', t })),
    ting: true, ws: [22],
  });
  g.players[1].hand = [];
  g.players[2].hand = [22];
  g.turn = 2;
  g.drawn = 22;
  g.turnActions = { discards: [22], ting: {}, hu: false, an: [], bu: [] };
  act(r, 2, { type: 'discard', tile: 22, turn: r.turnSeq });
  act(r, 3, { type: 'hu', turn: r.turnSeq });
  return r;
}

test('按实际和牌拆组，副露、坎五条、二筒将和唯一的胡牌标记均可核对', () => {
  const r = resultTable();
  const { groups } = view(r, 0).game.ruling;
  assert.deepEqual(groups.map((g) => g.kind), ['peng', 'peng', 'peng', 'sequence', 'pair']);
  assert.deepEqual(groups.map((g) => g.tiles), [[17,17,17],[18,18,18],[27,27,27],[21,22,23],[10,10]]);
  assert.deepEqual(groups.filter((g) => g.hit !== undefined).map((g) => g.hit), [1]);
  assert.equal(view(r, 0).game.result.after[0], 50);
});

test('一副牌有多种拆法时，展示与最终计分的七对、龙或碰相同，杠保留四张', () => {
  const pairs = [0,0,1,1,2,2,3,3,4,4,5,5,6];
  const seven = rules.winningGroups(pairs, 6, [], 'purePairs');
  assert.equal(seven.length, 7);
  assert(seven.every((g) => g.kind === 'pair' && g.tiles[0] === g.tiles[1]));
  const pungs = [0,0,0,1,1,1,2,2,2,3,3,3,4];
  const allPungs = rules.winningGroups(pungs, 4, [], 'pureClosedPung');
  assert.equal(allPungs.filter((g) => g.kind === 'triplet').length, 4);
  const dragon = rules.winningGroups([0,1,2,3,4,5,6,7,8,12], 12, [{kind:'an',t:13}], 'dragonTwo');
  assert.deepEqual(dragon.filter((g) => g.kind === 'sequence').map((g) => g.tiles), [[0,1,2],[3,4,5],[6,7,8]]);
  assert.equal(dragon[0].tiles.length, 4);
  assert.equal(dragon.at(-1).hit, 1);
});

const read = (name) => readFileSync(new URL('../public/' + name, import.meta.url), 'utf8');
function resultUI() {
  const scope = { tileNames: rules.NAMES };
  scope.window = scope;
  for (const script of ['tiles.js', 'actions-v4.js', 'results.js']) runInNewContext(read(script), scope);
  return scope.JCResult;
}

test('记分牌每人每场只列输赢，实时分在前，合计只累计已结束场次', () => {
  const r = resultTable();
  r.matchId = 3;
  r.history = [
    { matchId: 1, base: 50, scores: [60, 10, 0, 130] },
    { matchId: 2, base: 50, scores: [40, 90, 70, 0] },
  ];
  const board = view(r, 2).game.scoreboard;
  assert.deepEqual(board.rows[0].changes, [10, -40, -50, 80]);
  assert.deepEqual(board.rows[1].changes, [-10, 40, 20, -50]);
  assert.deepEqual(board.live.changes, r.game.result.after.map(v => v - 50));
  assert.deepEqual(board.totals, [0, 0, -30, 30]);
  const html = resultUI().scoreBoard(board);
  assert.doesNotMatch(html, /总分|净输赢|小字|<small|<p>|\+0</);
  assert.match(html, /第3场进行中[\s\S]*>实时<[\s\S]*>第1场</);
  assert.equal((html.match(/>合计</g) || []).length, 1);
  assert.equal((html.match(/>我</g) || []).length, 1);
  const cells = [...html.matchAll(/<td[^>]*>([^<]*)<\/td>/g)].map(m => m[1]);
  assert.deepEqual(cells.slice(4), ['+10', '-40', '-50', '+80', '-10', '+40', '+20', '-50', '0', '0', '-30', '+30']);
  assert.equal(cells.length, 16);
  assert.match(html, /class="won">\+10</);
  assert.match(html, /class="lost">-50</);
});

test('首场中没有空合计，旧场按原起分计算，结算后只列一次并保留离席玩家', () => {
  const ui = resultUI();
  const r = resultTable();
  const first = view(r, 0).game.scoreboard;
  assert.doesNotMatch(ui.scoreBoard(first), /合计|<tfoot/);
  r.openingChips = 100;
  r.game.matchFinal = true;
  r.game.result.after = [0, 120, 100, 180];
  r.seats[1] = null;
  const board = view(r, 0).game.scoreboard;
  assert.deepEqual(board.totals, [-100, 20, 0, 80]);
  assert.equal(board.live, null);
  assert.equal(board.names[1], r.game.result.players[1]);
  assert.equal(board.avatars[1], r.game.result.avatars[1]);
  assert.doesNotMatch(ui.scoreBoard(board), /进行中/);
  assert.equal(board.rows.length, 1);
});

test('主画面突出牌型和完整手牌，局内加减分只进明细，非终局不准备', () => {
  const ui = resultUI();
  const r = resultTable();
  const s = view(r, 0);
  const html = ui.summary(s);
  assert.match(html, /<h1[^>]*>好胡<\/h1>/);
  assert.match(html, /五条/);
  assert.match(html, /坎张/);
  assert.match(html, /清一色碰胡/);
  assert.doesNotMatch(html, /我的积分|余额|[+-]13|winnerart/);
  assert.equal((html.match(/data-face=/g) || []).length, 14);
  assert.equal((html.match(/data-hit=/g) || []).length, 1);
  assert.match(ui.details(s), /本局变动/);
  assert.match(ui.details(s), /当前积分/);
  assert.match(ui.details(s), /50/);
  assert.match(ui.details(s), /63/);
  assert.match(ui.details(s), /37/);
  assert.match(ui.details(s), /包庄/);
  assert.doesNotMatch(ui.controls(s), /准备下一局|准备下一圈|待准备|取消准备/);
  assert.doesNotMatch(read('client.js'), /切换全屏|requestFullscreen|exitFullscreen|我的积分/);
});

test('清零时需明确原桌重开，席位已离开就不能再准备；荒庄保留本人的手牌', () => {
  const ui = resultUI();
  const s = view(resultTable(), 0);
  s.matchFinal = true;
  s.game.result.zeroSeats = [2];
  s.game.result.after = [50, 50, 0, 100];
  s.game.ruling.nextDealer = null;
  assert.match(ui.controls(s), /准备新一场/);
  assert.match(ui.controls(s,true), /<footer class="final-actions">[\s\S]*data-k="roomVoice"[\s\S]*<\/footer>/);
  assert.doesNotMatch(ui.controls(s), /data-k="roomVoice"/);
  s.seats[1] = null;
  assert.match(ui.controls(s), /已离开/);
  assert.doesNotMatch(ui.controls(s), /data-k="rematch"/);
  const game = view(resultTable(), 0);
  Object.assign(game.game.result, { winner: null, source: null, tile: null, row: null, label: null });
  const draw = ui.summary(game);
  assert.match(draw, /荒庄/);
  assert.match(draw, /你的手牌/);
  assert.equal((draw.match(/data-face=/g) || []).length, 13);
  assert.doesNotMatch(draw, /data-hit=/);
});

test('每盘只在牌桌上短暂亮牌，末庄下庄同样不出圈结算，明细依旧可核对', () => {
  const ui = resultUI();
  const s = view(resultTable(), 0);
  assert.equal(s.game.circleEnd, false);
  const inline = ui.intermission(s);
  assert.match(inline, /好胡/);
  assert.match(inline, /坎张/);
  assert.match(inline, /五条/);
  assert.match(inline, /被截胡/);
  assert.match(inline, /连庄/);
  assert.doesNotMatch(inline, /准备下一局|准备下一圈|取消准备|我的积分|余额/);
  assert.equal((inline.match(/data-face=/g) || []).length, 14);
  s.game.circleEnd = true;
  s.game.continueAt = Date.now()+6000;
  s.game.circle.before = [41, 60, 49, 50];
  assert.doesNotMatch(ui.controls(s), /准备下一圈|取消准备|待准备/);
  assert.match(ui.intermission(s), /秒后开下一盘/);
  assert.match(ui.summary(s), /末盘/);
  assert.match(ui.details(s), /本圈变动/);
  assert.match(ui.details(s), /本局变动/);
  assert.match(ui.details(s), /\+9/);
  assert.match(ui.details(s), /\-10/);
});

test('清零总页四个大分数取当场实际净输赢，非末手、非跨场合计、非余额；旧百点场同样按真实开场值', () => {
  const ui=resultUI();
  for (const base of [50,100]) {
    const r=resultTable();
    r.openingChips=base; r.matchId=2; r.order=[2,3,0,1];
    r.game.result.after=[base+10,0,base,2*base-10];
    r.game.matchFinal=true;
    r.history=[{matchId:1,base,scores:[base+5,base-5,base,base]}];
    const s=view(r,0), html=ui.finalBoard(s);
    const values=[...html.matchAll(/<strong class="(?:gain|loss|even)">([+-]?\d+)<\/strong>/g)].map(m=>m[1]);
    assert.deepEqual(values,['0','+'+(base-10),'+10','-'+base.toString()]);
    assert.equal(values.reduce((a,b)=>a+Number(b),0),0);
    assert.equal((html.match(/<li>/g)||[]).length,4);
    assert.doesNotMatch(html+ui.controls(s),/余额|总分|积分明细|胡牌|每人 50/);
  }
});

test('暗杠视图所有四张中仅首张可见，明杠补杠碰保持全亮，回看胡牌组合亦相同',()=>{
  const scope={tileNames:rules.NAMES};scope.window=scope;
  for(const script of ['tiles.js','actions-v4.js','results.js'])runInNewContext(read(script),scope);
  for(let t=0;t<34;t++){
    assert.deepEqual(Array.from({length:4},(_,j)=>scope.JCMeldFace('an',t,j)),[t,-1,-1,-1]);
    for(const kind of ['ming','bu','peng'])
      assert.deepEqual(Array.from({length:kind==='peng'?3:4},(_,j)=>scope.JCMeldFace(kind,t,j)),Array(kind==='peng'?3:4).fill(t));
  }
  const s=view(resultTable(),0);
  s.game.ruling.groups[0]={kind:'an',tiles:[17,17,17,17]};
  const html=scope.JCResult.summary(s);
  const meld=html.match(/aria-label="暗杠">[\s\S]*?<\/div>/)[0];
  assert.deepEqual([...meld.matchAll(/data-face="(-?\d+)"/g)].map(m=>+m[1]),[17,-1,-1,-1]);
  assert.equal((meld.match(/aria-label="牌背"/g)||[]).length,3);
});
