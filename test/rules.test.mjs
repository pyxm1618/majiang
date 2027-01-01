import {dealRound} from './deal-round.mjs';
import {chooseMove as sampleMove} from '../practice.mjs';
import test from 'node:test';import assert from 'node:assert/strict';import {waits,win,tingOptions,counts,tileWall,missing,settle,reserve} from '../rules.mjs';
import {room,join,start,act,view,updateRoom} from '../engine.mjs';
const M=[{kind:'peng',t:27},{kind:'peng',t:28},{kind:'peng',t:29}];
test('牌池 136 张，全牌各4，无花',()=>{const d=tileWall();assert.equal(d.length,136);assert.deepEqual(counts(d),Array(34).fill(4))});
test('缺门按数字花色并包含副露；字牌不占门',()=>{assert(missing([0,9,27]));assert(!missing([0,9],[{kind:'peng',t:18}]));assert.deepEqual(waits([0,1,9,9],[{kind:'peng',t:18},...M.slice(1)]),[])});
for(const [title,h,t,kind] of [['12 单等3',[0,1,31,31],2,'边张'],['89 单等7',[7,8,31,31],6,'边张'],['46 单等5',[3,5,31,31],4,'坎张'],['单钓将',[3,4,5,31],31,'单钓']])test(title,()=>{assert.deepEqual(waits(h,M),[t]);assert.equal(win(h,t,M).shape,kind);assert.deepEqual(waits(h,M,true),[t])});
test('两面听不计边坎吊，旧客户端参数不能拒绝两面胡',()=>{let h=[1,2,31,31];assert.deepEqual(waits(h,M),[0,3]);assert.equal(win(h,0,M).shape,'');assert.deepEqual(win(h,0,M,true),win(h,0,M))});
test('七对/字一色/龙套龙识别；第五张拒绝',()=>{const h=[0,0,2,2,4,4,9,9,11,11,29,29,27];assert(win(h,27).rows.includes('pairs'));assert(win([27,27,27,28,28,28,29,29,29,30,30,30,31],31).rows.includes('honorClosedWait'));assert(win([0,1,2,3,4,5,6,7,8,0,0,0,1],1).rows.includes('pureDragonOne'));assert.equal(win([27,27,27,27],27,M),null)});
test('留墩、点表自摸、未听包付、已听分摊，胡家暗杠每家另付两点',()=>{
 assert.deepEqual([0,1,2,3,4].map(reserve),[14,15,16,19,20]);
 const x={value:{rows:['plain']},winner:1,dealer:0,from:null,melds:[{kind:'an',t:31}],afterKong:true,fromTing:false};
 assert.deepEqual(settle(x).delta,[-8,20,-6,-6]);
 assert.deepEqual(settle({...x,from:0}).delta,[-14,14,0,0]);
 assert.deepEqual(settle({...x,from:0,fromTing:true}).delta,[-5,13,-4,-4]);
});
const rand=seed=>n=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed%n};
const setup=(seed=1,strict=false)=>{const r=room('126789','首位',{rounds:4,strict});for(let i=1;i<4;i++)join(r,'座'+i);for(let s of r.seats)s.ready=true;dealRound(r,1000,rand(seed));return r};
test('不报听不可胡；不得吃、抢回合、重复打牌',()=>{const r=setup(),i=r.game.turn,b=sampleMove(r,i);assert.throws(()=>act(r,i,{type:'hu',turn:r.turnSeq}));assert.throws(()=>act(r,i,{type:'chi',turn:r.turnSeq}));assert.throws(()=>act(r,(i+1)%4,b));act(r,i,b,1000);assert.throws(()=>act(r,i,b,1000))});
test('实际暗杠完成后四席只公开该副露牌名，其他手牌、牌墙、凭证及报听扣牌仍保密',()=>{
 const r=setup(1), g=r.game, who=g.turn, t=22;
 // Deliberate isolated hand fixture; normal engine action removes four and draws its replacement.
 g.players[who].hand=[t,t,t,t,0,1,2,5,6,7,8,9,10,11];g.drawn=t;g.turnActions.an=[t];
 g.players[who].river.push({t:16,hidden:true,taken:false});
 for(let i=0;i<4;i++) assert.equal(view(r,i).game.players[who].meld.length,0);
 act(r,who,{type:'an',tile:t,turn:r.turnSeq},1000);
 assert.equal(g.players[who].hand.length,11);assert.equal(g.kongs,1);
 const saved=JSON.parse(JSON.stringify(r));
 for(let i=0;i<4;i++){
  const v=view(saved,i), player=v.game.players[who];
  assert.deepEqual(player.meld,[{kind:'an',t,turn:r.turnSeq-1}]);
  assert.equal(player.river[0].t,-1);
  for(let j=0;j<4;j++) {
   assert.equal(Boolean(v.game.players[j].tiles),j===i);
   assert(!JSON.stringify(v).includes(r.seats[j].token));
  }
  assert(!('wall'in v.game));assert(!('turnActions'in v.game));
 }
});
function manualClaim(rob=false){const r=setup();const g=r.game;g.turn=0;g.players[0].ting=false;g.players[0].river=[{t:2,hidden:false,taken:false}];g.claims={from:0,t:2,rob,opts:{1:['hu'],2:['hu'],3:['peng']},replies:{},since:1000};for(const i of [1,2])Object.assign(g.players[i],{ting:true,dead:false,ws:[2],hand:[0,1,31,31],meld:M});return r}
test('应牌优先、同时胡就近截胡，不取决于网络先后',()=>{const r=manualClaim();let turn=r.turnSeq;act(r,3,{type:'peng',turn},1000);act(r,2,{type:'hu',turn},1000);assert.equal(r.phase,'play');act(r,1,{type:'hu',turn},1000);assert.equal(r.game.result.winner,1)});
test('抢补杠成功不把原碰转为杠；漏胡后弃胡', () => {
  const r = manualClaim(true), g = r.game;
  // The fourth three-wan must still be in the declarer's hand until the claim resolves.
  Object.assign(g.players[0], { hand: [2, 4, 5, 6, 9, 10, 11, 13, 14, 15, 16], meld: [{kind:'peng',t:2}], river: [] });
  g.drawn = 2;
  g.claims.opts = {1:['hu'], 2:['hu']};
  const turn = r.turnSeq;
  act(r, 1, {turn, type:'pass'}, 1000);
  assert(g.players[1].dead);
  act(r, 2, {turn, type:'hu'}, 1000);
  assert.equal(g.result.winner, 2);
  assert.match(g.result.title, /抢杠胡/);
  assert.equal(g.players[0].meld[0].kind, 'peng');
  assert(!g.players[0].hand.includes(2));
});
test('真人迟到仍能自行操作；局中不能加入、开第二局或未经确认离席',()=>{const r=setup(),before=structuredClone(r),who=r.game.turn;assert.throws(()=>join(r,'五'));assert.throws(()=>start(r));assert.throws(()=>updateRoom(r,who,{type:'leave',matchId:1,round:1}));view(r,who);assert.deepEqual(r,before);act(r,who,sampleMove(r,who),r.game.playAt+7200001);assert(r.turnSeq>before.turnSeq)});
test('40 个可重复种子的完整对局：包括胡和荒庄；每次操作后牌守恒、合法座位、零和结算',()=>{let outcomes={win:0,draw:0};for(let seed=1;seed<=40;seed++){let r=setup(seed,seed%2===0),steps=0;while(r.phase==='play'&&steps++<360){const g=r.game;const i=g.claims?+Object.keys(g.claims.opts).find(k=>!g.claims.replies[k]):g.turn,b=sampleMove(r,i);assert(b);act(r,i,b,1000);if(r.phase==='play'){const all=[...g.wall,...g.players.flatMap(p=>[...p.hand,...p.river.filter(d=>!d.taken).map(d=>d.t),...p.meld.flatMap(m=>Array(m.kind==='peng'?3:4).fill(m.t))])];assert.deepEqual(counts(all),Array(34).fill(4))}}assert.equal(r.phase,'result');assert.equal(r.game.result.delta.reduce((s,x)=>s+x,0),0);outcomes[r.game.result.winner===null?'draw':'win']++}assert(outcomes.win&&outcomes.draw);console.log('40 局：',outcomes)});


test('七对单听成将按单钓准入；主番仍取七对，不重复加单钓',()=>{const h=[0,0,2,2,4,4,9,9,11,11,29,29,27];assert.deepEqual(waits(h,[],true),[27]);const x=win(h,27,[],true);assert.equal(x.shape,'单钓');assert(x.rows.includes('pairs'))});

test('业主确认默认旧版：两面能胡、庄家+1、自摸×2、报听后禁止任何杠和碰',()=>{
 const r=room('123456','甲');assert.equal(r.cfg.preset,'classic');assert(!Object.hasOwn(r.cfg,'strict'));
 assert.deepEqual(waits([1,2,31,31],M,r.cfg.strict),[0,3]);
 assert.deepEqual(settle({value:{rows:['plain']},winner:0,dealer:0,from:null,melds:[],afterKong:false,fromTing:false}).delta,[18,-6,-6,-6]);
 assert.deepEqual(settle({value:{rows:['plain']},winner:0,dealer:1,from:1,melds:[],afterKong:false,fromTing:false}).delta,[8,-8,0,0]);
 const x=setup(43);assert.equal(x.cfg.preset,'classic');
 const i=x.game.turn,p=x.game.players[i],t=31;
 p.ting=true;p.hand=[t,t,t,t,0,1,2,5,6,7,8,8,27,27];x.game.drawn=t;p.ws=[27];
 // Legal list is the server's gate. After discarding, the next normal draw must honor the same classic config.
 x.game.turnActions={discards:[t],ting:{},hu:false,an:[],bu:[]};
 assert.throws(()=>act(x,i,{turn:x.turnSeq,type:'an',tile:t}));
});

test('真正摸到第四张可暗杠牌时，默认榆次报听者仍无暗杠按钮；旧房规参数不能解锁',()=>{
 for(const preset of ['classic','courtyard']){
  const x=room('112233','甲',{preset});for(let i=1;i<4;i++)join(x,'家'+i);x.seats.forEach(a=>a.ready=true);dealRound(x,1000,rand(19));
  const g=x.game;g.turn=0;g.claims=null;g.drawn=26;g.players[0].hand=[26];g.turnActions={discards:[26],ting:{},an:[],bu:[],hu:false};
  const p=g.players[1];p.hand=[31,31,31,0,1,2,9,10,11,13,14,15,27];p.meld=[];p.ting=true;p.ws=waits(p.hand,[]);
  g.players[2].hand=[];g.players[3].hand=[];g.wall[0]=31;
  if(!p.ws.length)throw Error('fixture core not tenpai');
  act(x,0,{turn:x.turnSeq,type:'discard',tile:26},1001);
  assert.equal(g.turn,1);assert.equal(g.drawn,31);
  assert.equal(g.turnActions.an.includes(31),false);
 }
});
