import {dealRound,completeThrows} from './deal-round.mjs';
import {chooseMove as sampleMove} from '../practice.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {SCOREBOOK} from '../public/scorebook.js';
import {classicPayment,win,settle} from '../rules.mjs';
import {OPENING_CHIPS,settleLedger} from '../ledger.mjs';
import {room,join,act,start,updateRoom,view,migrateRoom} from '../engine.mjs';
const sum=x=>x.reduce((a,b)=>a+b,0);
const fromFile=readFileSync(new URL('./score-table.tsv',import.meta.url),'utf8').trim().split(/\r?\n/).slice(1).map(s=>s.split('\t'));
test('原表36行×6项逐项检验：闲/庄赢家、三家付、大包/包庄、自摸；保留所有5格例外',()=>{
 assert.equal(Object.keys(SCOREBOOK).length,36);assert.equal(fromFile.length,36);const exceptional=[];
 for(const [i,[row,data]] of Object.entries(SCOREBOOK).entries()){
  const [group,name,...columns]=fromFile[i],cells=columns.map(x=>x.includes('/')?x.split('/').map(Number):Number(x));assert.deepEqual(data,[group,name,...cells]);
  const calc=(winner,dealer,from,fromTing)=>classicPayment(row,{winner,dealer,from,fromTing,melds:[]}).delta;
  const [a,b,c,d,e,f]=cells;assert.deepEqual(calc(3,2,0,true),[-a[0],-a[1],-a[2],sum(a)]);assert.deepEqual(calc(2,2,0,true),[-b,-b,3*b,-b]);assert.deepEqual(calc(3,2,0,false),[-c,0,0,c]);assert.deepEqual(calc(2,2,0,false),[-d,0,d,0]);assert.deepEqual(calc(3,2,null,false),[-e[0],-e[1],-e[2],sum(e)]);assert.deepEqual(calc(2,2,null,false),[-f,-f,3*f,-f]);
  const base=a[0];if(c!==3*base+2)exceptional.push(c);if(d!==3*base+4)exceptional.push(d);
 }
 assert.deepEqual(exceptional,[94,96,70,73,76]);
});
test('真实牌型/默认计分：风七对、大包/包庄；清碰、清门碰、清门断碰的例外能从牌走到支付',()=>{
 const wind=[27,27,28,28,29,29,30,30,31,31,32,32,33],p=(h,t,m,dealer)=>settle({winner:0,dealer,value:win(h,t,m),melds:m,from:3,fromTing:false});
 assert.equal(p(wind,33,[],1).delta[0],94);assert.equal(p(wind,33,[],0).delta[0],96);
 const old=(t)=>({kind:'peng',t});assert.equal(p([8,8,8,1],1,[old(0),old(3),old(5)],0).delta[0],70);
 assert.equal(p([0,0,0,2,2,2,4,4,4,6,6,6,8],8,[],0).delta[0],73);
 assert.equal(p([1,1,1,3,3,3,5,5,5,7,7,7,2],2,[],0).delta[0],76);
});
function newRoom(rand){const r=room('123123','甲',{rounds:1});for(const n of ['乙','丙','丁'])join(r,n);r.seats.forEach(p=>p.ready=true);dealRound(r,1000,rand);return r}
function fixture(r,before){const g=r.game;r.seats.forEach((s,i)=>s.score=before[i]);g.dealer=g.turn=0;Object.assign(g.players[0],{hand:[12,12,12,13,13],meld:[1,3,10].map(t=>({kind:'peng',t})),ting:true,dead:false,ws:[13],afterKong:false});g.drawn=13;g.claims=null;g.turnActions={discards:[13],hu:true,an:[],bu:[],ting:{}};return r}
const go=(r,i,type,o={})=>updateRoom(r,i,{type,round:r.round,matchId:r.matchId,turn:r.turnSeq,...o},1002);
test('5欠18，不负分、不补差，一人清零、他三席200；普通重连和双击不重扣',()=>{
 const r=fixture(newRoom(),[65,5,80,50]);const cmd={type:'hu',turn:r.turnSeq};
 act(r,0,cmd);const table=r.game.result;assert.deepEqual(table.nominal,[54,-18,-18,-18]);assert.deepEqual(table.delta,[41,-5,-18,-18]);assert.deepEqual(table.after,[106,0,62,32]);assert.deepEqual(table.zeroSeats,[1]);assert.deepEqual(table.ranks,[1,4,2,3]);assert.equal(table.total,200);
 const stored=JSON.parse(JSON.stringify(r));assert.throws(()=>act(stored,0,cmd));assert.throws(()=>go(stored,0,'start'));assert.throws(()=>go(stored,2,'ready'));assert.deepEqual(stored,r);
 for(let i=0;i<4;i++){const v=view(stored,i);assert(v.matchFinal);assert.deepEqual(v.game.result,table);assert.deepEqual(v.seats.map(p=>p.score),table.after)}
});
test('同盘可两人甚至三人清零，排名并列；四席原房准备，再开全部50，旧代操作不得生效',()=>{
 const r=fixture(newRoom(),[85,5,11,99]);const tokens=r.seats.map(s=>s.token);go(r,0,'hu');assert.deepEqual(r.game.result.after,[119,0,0,81]);assert.deepEqual(r.game.result.zeroSeats,[1,2]);assert.deepEqual(r.game.result.ranks,[1,3,3,2]);
 const old={matchId:r.matchId,round:r.round,turn:r.turnSeq};go(r,1,'rematch');assert.throws(()=>go(r,0,'restart'));go(r,1,'rematch',{on:false});go(r,2,'rematch');go(r,3,'rematch');assert.throws(()=>go(r,0,'restart'));go(r,1,'rematch');assert.throws(()=>go(r,3,'restart'));go(r,0,'restart');assert.equal(r.phase,'roll');completeThrows(r);assert.equal(r.round,1);assert.equal(r.matchId,2);assert.equal(r.phase,'play');assert.deepEqual(r.seats.map(s=>s.token),r.order.map(i=>tokens[i]));assert.deepEqual(r.seats.map(s=>s.score),Array(4).fill(50));for(const t of ['ready','start','trust','rematch','restart','leave','hu'])assert.throws(()=>go(r,0,t,old));
 assert.deepEqual(settleLedger([170,10,10,10],[54,-18,-18,-18],0).after,[200,0,0,0]);
});
test('不再设1、4、8局上限，普通和/荒庄后不重置；新旧准备不能串盘；传统积分可持续多盘守恒',()=>{
 const r=newRoom();let old,balances=[50,50,50,50];assert.deepEqual(r.seats.map(s=>s.score),balances);
 for(let i=0;i<10;i++){if(r.phase==='result'){old={round:r.round,matchId:r.matchId};assert.throws(()=>go(r,0,'ready'));assert.throws(()=>go(r,0,'start'));start(r,r.game.continueAt);completeThrows(r);assert.throws(()=>go(r,0,'start',old))}fixture(r,balances);if(i%5===0)go(r,0,'hu');else {const g=r.game;g.wall.length=0;g.players.forEach(p=>{p.ting=false;p.hand=[26]});g.drawn=26;g.turnActions={discards:[26],hu:false,an:[],bu:[],ting:{}};go(r,0,'discard',{tile:26})}
 balances=r.seats.map(s=>s.score);assert.equal(sum(balances),200);assert(balances.every(x=>x>0));assert.equal(r.phase,'result');assert(!r.game.matchFinal);assert.equal(r.round,i+1)}
});
test('抢杠包付承担胡家三份杠分，余额不足不转给旁家，自摸不翻杠分',()=>{
 const v=classicPayment('purePung',{winner:0,dealer:0,from:1,fromTing:true,rob:true,melds:[{kind:'an',t:3}]});assert.deepEqual(v.delta,[76,-76,0,0]);assert.deepEqual(settleLedger([65,5,80,50],v.delta,0).after,[70,0,80,50]);
 assert.deepEqual(classicPayment('plain',{winner:1,dealer:0,from:null,melds:[{kind:'an',t:3}]}).delta,[-8,20,-6,-6]);
});
test('最小筹码/随机多场守恒，拒绝无效总额、赢家或理论增发',()=>{
 assert.equal(OPENING_CHIPS,50);for(const d of [[1,-1,1,0],[1,-2,0,1],[2,1,-2,-1]])assert.throws(()=>settleLedger([50,50,50,50],d,0));assert.throws(()=>settleLedger([51,50,50,50],[3,-1,-1,-1],0));assert.throws(()=>settleLedger([50,50,50,50],[3,-1,-1,-1],4));
 let s=123;const rnd=n=>((s=Math.imul(s,1664525)+1013904223>>>0)%n);for(let i=0;i<500;i++){let before=[50,50,50,50],count=0;while(++count<=500){let w=rnd(4),dealer=rnd(4),from=(w+1+rnd(3))%4;const row=Object.keys(SCOREBOOK)[rnd(36)];const bill=classicPayment(row,{winner:w,dealer,from:rnd(2)?from:null,fromTing:!!rnd(2),melds:[]}),a=settleLedger(before,bill.delta,w);assert.equal(sum(a.delta),0);assert.equal(sum(a.after),200);assert(a.after.every(x=>Number.isInteger(x)&&x>=0));assert.equal(a.delta[w],-a.delta.filter((_,i)=>i!==w).reduce((x,y)=>x+y,0));if(a.zeroSeats.length)break;before=a.after}assert(count<=500)}
});
test('旧本地房升级：进行中保留手牌、身份；老结算不重复记账；旧席位未坐满可正常入座',()=>{
 const r=newRoom(),hand=structuredClone(r.game.players),tokens=r.seats.map(s=>s.token);delete r.matchId;r.cfg.rounds=1;r.seats.forEach(s=>s.score=0);assert(migrateRoom(r));assert(!migrateRoom(r));assert.deepEqual(r.game.players,hand);assert.deepEqual(r.seats.map(s=>s.token),tokens);assert.deepEqual(r.seats.map(s=>s.score),[50,50,50,50]);r.phase='result';delete r.matchId;assert(migrateRoom(r));assert.equal(r.phase,'lobby');assert.equal(r.round,0);assert.equal(r.game,null);
});
test('真实发牌 / 随机打法连续多场：实际胡牌触发最终清算、积分从头至尾守恒',()=>{
 for(let match=0;match<8;match++){let seed=match+293;const rand=n=>((seed=Math.imul(seed,1664525)+1013904223>>>0)%n);const r=newRoom(rand);let n=0;while(!r.game.matchFinal&&n++<1000){while(r.phase==='play'){const q=r.game.claims,i=q?+Object.keys(q.opts).find(k=>!q.replies[k]):r.game.turn;act(r,i,sampleMove(r,i),1000)}assert.equal(sum(r.seats.map(s=>s.score)),200);if(!r.game.matchFinal){dealRound(r,r.game.continueAt,rand)}}assert(r.game.matchFinal);assert(r.game.result.zeroSeats.length);assert.equal(r.game.result.total,200)}
});
test('终局赢家离席：冻结局内身份与账本不能随房间变；其他席不能假同意重开或重启',()=>{
 const r=fixture(newRoom(),[65,5,80,50]);r.seats[0].name='原赢家';
 go(r,0,'hu');const receipt=structuredClone(r.game.result);
 go(r,1,'rematch');go(r,0,'leave',{confirmed:true});
 assert.equal(r.host,1);assert.equal(r.seats[0],null);
 for(const i of [1,2,3]){assert.deepEqual(view(r,i).game.result,receipt);assert.equal(view(r,i).game.result.players[0],'原赢家');assert.throws(()=>go(r,i,'rematch'),/已有牌友离席/);assert.throws(()=>go(r,i,'restart'))}
 assert.equal(receipt.after.reduce((a,b)=>a+b,0),200);
 go(r,2,'leave',{confirmed:true});assert.deepEqual(view(r,3).game.result,receipt);
});

test('未开局的旧房统一改为 50 点，已开局的旧场保留原余额到本场结束', () => {
 const lobby=room('761111','甲');
 delete lobby.openingChips;
 lobby.seats[0].score=100;
 migrateRoom(lobby);
 join(lobby,'乙');
 assert.deepEqual(lobby.seats.slice(0,2).map(s=>s.score),[50,50]);
 const old=fixture(newRoom(),[145,5,150,100]);
 delete old.openingChips;
 migrateRoom(old);
 go(old,0,'hu');
 assert.deepEqual(old.game.result.after,[186,0,132,82]);
 assert(old.game.matchFinal);
 for (const i of [1,2,3]) go(old,i,'rematch');
 go(old,0,'restart');
 assert.deepEqual(old.seats.map(s=>s.score),[50,50,50,50]);
 assert.equal(old.openingChips,50);
});
