import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { act, room, join, view } from '../engine.mjs';
import { advancePractice, createPractice } from '../practice.mjs';
import { completeThrows, dealRound } from './deal-round.mjs';

const read = (name) => readFileSync(new URL('../public/' + name, import.meta.url), 'utf8');
test('雀神之神显示在标题、大厅与分享文案，保留旧座位凭证', () => {
  const client = read('client.js');
  assert.match(read('index.html'), /<title>雀神之神 · 榆次麻将<\/title>/);
  assert.match(client, /<h1>雀神之神<\/h1>/);
  assert.match(client, /雀神之神 · 榆次麻将，房号/);
  assert.match(client, /jinchun\.seat\.v1/);
  assert.doesNotMatch(client, /晋椿雀馆/);
});
test('点牌只负责选中，出牌和报听由相应按钮确认，桌面不再显示行动秒数', () => {
  const client = read('client.js');
  const pick = client.slice(client.indexOf("case 'tile':"), client.indexOf("case 'roll':"));
  assert.match(pick, /selectedIndex = j/);
  assert.doesNotMatch(pick, /submitMove|transact\(|discard/);
  assert.doesNotMatch(client + read('atelier-v3.css') + read('table-v3.js'), /turn-time|game\.due|真人超时/);
  assert.match(read('actions-v4.js'), /button\('discard', selected\)/);
  assert.match(read('actions-v4.js'), /button\('ting'\)/);
});
test('真人出牌和应牌没有期限，过了两小时仍由本人确认', () => {
  const r = room('782631', '甲', {}, 0);
  for (const name of ['乙','丙','丁']) join(r,name);
  r.seats.forEach(s => s.ready = true);
  dealRound(r, 0, () => 0, 0);
  const g = r.game;
  assert(!('due' in g));
  assert(!g.botMoveAt);
  const t = g.drawn;
  const spare = (t + 1) % 34;
  g.players[1].hand = [t,t,spare];
  g.players[2].hand = [];
  g.players[3].hand = [];
  act(r,0,{turn:r.turnSeq,type:'discard',tile:t},7200000);
  assert.deepEqual(g.claims.opts[1],['peng']);
  assert(!('due' in g));
  for(let i=0;i<4;i++) {
    const state=view(r,i);
    assert(!('due' in state.game) && !('botMoveAt' in state.game));
    assert(!('waitingFor' in state.game.claims));
    assert.deepEqual(state.game.claims.options,i===1?['peng']:[]);
  }
  act(r,1,{turn:r.turnSeq,type:'peng'},14400000);
  assert.equal(g.turn,1);
  assert.deepEqual(g.players[1].hand,[spare]);
  assert(!('due' in g) && !g.botMoveAt);
});
test('试打桌只延迟电脑动作，真人思考再久也不会代打', () => {
  const r = createPractice('287635','本人',0);
  completeThrows(r, undefined, 1);
  const g=r.game;
  assert.equal(g.botMoveAt,g.playAt+760);
  assert.equal(advancePractice(r,g.playAt+750),false);
  assert(advancePractice(r,g.playAt+760));
  const human = createPractice('287649','本人',0);
  completeThrows(human, undefined, 0);
  assert(!human.game.botMoveAt);
  const before=structuredClone(human);
  assert.equal(advancePractice(human,36000000),false);
  assert.deepEqual(human,before);
});
