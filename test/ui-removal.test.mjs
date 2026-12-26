import {dealRound} from './deal-round.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {room,join,act,view} from '../engine.mjs';
const read=f=>fs.readFileSync(new URL('../'+f,import.meta.url),'utf8');
test('辅助牌河、动作文字记录和真人托管均无前端入口/弹层；计分表与实际桌面仍存在',()=>{
 const client=read('public/client.js'),table=read('public/table-v3.js'),css=read('public/atelier-v3.css')+read('public/actions-v4.css');
 assert.doesNotMatch(client,/(data-k="(?:river|log|trust)"|case'(?:river|log|trust)'|largeRivers|data-river-panel|各家出牌|对局记录|本局牌谱|查看牌谱|托管)/);
 assert.doesNotMatch(css,/\.(?:river-detail|visible-t|utility)\b/);
 assert.match(client,/data-k="scoresheet"/);assert.match(client,/await scores\(/);assert.doesNotMatch(client,/id="(?:preset|strict)"|只许边|其他房规/);assert.match(client,/data-k="rules"/);
 assert.match(client,/window\.JCTable\.mount/);assert.match(table.replace(/\s+/g,''),/for\(letrel=0;rel<4;rel\+\+\)/);
 assert.doesNotMatch(client,/data-k="bots"|电脑补齐/);
 assert.match(client,/单人试打/);
});
test('删辅助入口不影响原桌四人舍牌、副露和内部事件；本局仍由实际玩家动作推进',()=>{
 const r=room('987654','甲');for(let i=1;i<4;i++)join(r,'牌友'+i);
 r.seats.forEach(p=>p.ready=true);
 let seed=88;dealRound(r,1000,n=>(seed=(Math.imul(seed,1664525)+1013904223)>>>0)%n);
 const i=r.game.turn,t=r.game.turnActions.discards[0];
 act(r,i,{type:'discard',turn:r.turnSeq,tile:t},1001);
 for(let j=0;j<4;j++){
  const v=view(r,j);assert.equal(v.game.players[i].river[0].t,t);assert(v.log.some(e=>e.includes('打出')));
  assert.equal(v.game.players.filter(p=>p.tiles).length,1);assert(v.game.players.every(p=>Array.isArray(p.meld)));
 }
});
