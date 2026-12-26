import {OPENING_CHIPS,settleLedger} from './ledger.mjs';

import {NAMES,randomBelow,tileWall,counts,win,waits,tingOptions,settle,PRESETS,reserve} from './rules.mjs';
export const WIND=['东','南','西','北'];const BN=['云禾','青岚','映月','松风'];export const stamp=()=>Date.now();
export const ticket=()=>Array.from(crypto.getRandomValues(new Uint8Array(20)),x=>x.toString(16).padStart(2,'0')).join('');
export const nameOf=n=>[...String(n||'牌友').normalize().replace(/[\u0000-\u001f\u007f<>]/g,'').trim()].slice(0,12).join('')||'牌友';
const remove=(a,t,k=1)=>{for(let i=0;i<k;i++){const j=a.indexOf(t);if(j<0)throw Error('手中没有这张牌');a.splice(j,1)}};
export const fail=(s)=>{throw Error(s)};
function member(name,bot=false){return {name:nameOf(name),bot,token:bot?'':ticket(),ready:bot,score:OPENING_CHIPS}}
export function room(code,name,cfg={},now=stamp()){return {code,host:0,seq:1,turnSeq:0,created:now,updated:now,matchId:1,manualPlayVersion:1,round:0,phase:'lobby',seats:[member(name),null,null,null],cfg:{preset:cfg.preset==='courtyard'?'courtyard':'classic',strict:cfg.strict===true},log:[],game:null}}
export function log(r,text){r.log.push(text);if(r.log.length>20)r.log.shift()}
export function join(r,name){if(r.phase!=='lobby')fail('这桌已经开局');const p=r.seats.indexOf(null);if(p<0)fail('这桌已经坐满');r.seats[p]=member(name);log(r,r.seats[p].name+'入座');return p}
export function addBot(r){if(r.phase!=='lobby')fail('开局后不能补座');const p=r.seats.indexOf(null);if(p<0)fail('没有空座');r.seats[p]=member(BN[p],true);return p}
const blank=()=>({hand:[],meld:[],river:[],ting:false,dead:false,missPeng:[],ws:[],afterKong:false});
function orderNext(r,d){return(d+1)%4}
function st(r){r.turnSeq++}
function legal(r){let g=r.game,p=g.players[g.turn],hand=p.hand,m=p.meld,c=counts(hand),last=g.drawn;const active=last!==null;
g.turnActions={discards:p.ting?(active?[last]:[]):[...new Set(hand)],ting:p.ting?{}:tingOptions(hand,m,r.cfg.strict),hu:false,an:[],bu:[]};
const a=g.turnActions;if(active&&p.ting&&!p.dead&&p.ws.includes(last)){const prev=hand.slice();remove(prev,last);a.hu=!!win(prev,last,m,r.cfg.strict)}
if(!active||g.wall.length<=reserve(g.kongs+1))return;
for(let t=0;t<34;t++){if(c[t]===4){if(!p.ting)a.an.push(t);else if(PRESETS[r.cfg.preset].tingKong&&last===t){const h=hand.filter(x=>x!==t),neww=waits(h,[...m,{kind:'an',t}],r.cfg.strict);if(p.ws.join()===neww.join())a.an.push(t)}}if(!p.ting&&c[t]&&m.some(x=>x.t===t&&x.kind==='peng'))a.bu.push(t)}
}
function newDeadline(r,now){r.game.due=now+((r.seats[r.game.turn].bot)?650:60000)}
export function start(r,now=stamp(),rand=randomBelow){if(r.phase!=='lobby'&&r.phase!=='result')fail('牌桌状态已变化');if(r.seats.some(x=>!x||!x.ready))fail('四个座位都准备后才能开局');if(r.game?.matchFinal)fail('本场已清算');const prev=r.game,deck=tileWall(rand),dice=[rand(6)+1,rand(6)+1],dealer=!prev?rand(4):prev.nextDealer;
const cut=((dealer+((dice[0]+dice[1]-1)%4))*34+(dice[0]+dice[1])*2)%136;const wall=deck.slice(cut).concat(deck.slice(0,cut));
const pp=Array.from({length:4},blank);for(let batch=0;batch<3;batch++)for(let seat=0;seat<4;seat++)pp[(dealer+seat)%4].hand.push(...wall.splice(0,4));
for(let i=0;i<4;i++)pp[(dealer+i)%4].hand.push(wall.shift());const d=wall.shift();pp[dealer].hand.push(d);
r.round++;r.phase='play';r.game={players:pp,dealer,wall,dice,turn:dealer,drawn:d,kongs:0,claims:null,last:null,due:0,result:null,nextDealer:dealer};r.log=[];log(r,'开局 · '+r.seats[dealer].name+'坐庄');st(r);legal(r);newDeadline(r,now)}
function end(r,info){const g=r.game;if(r.phase!=='play'||g.result)fail('本盘已结算');const ledger=settleLedger(r.seats.map(s=>s.score),info.delta,info.winner);
 r.phase='result';g.result={...info,...ledger,players:r.seats.map(s=>s.name)};g.matchFinal=ledger.zeroSeats.length>0;g.claims=null;g.turnActions=null;
g.nextDealer=info.winner===g.dealer||(info.winner===null&&!g.kongs)?g.dealer:orderNext(r,g.dealer);for(let i=0;i<4;i++){r.seats[i].score=ledger.after[i];r.seats[i].ready=r.seats[i].bot}
st(r);log(r,info.title)}
function draw(r,who,tail,now){const g=r.game;if(g.wall.length<=reserve(g.kongs)){end(r,{title:'荒庄',winner:null,source:null,tile:null,delta:[0,0,0,0],items:[],note:'牌墙留墩，本局不计分'});return}const t=tail?g.wall.pop():g.wall.shift(),p=g.players[who];p.hand.push(t);p.missPeng=[];p.afterKong=tail;g.turn=who;g.drawn=t;g.claims=null;st(r);legal(r);newDeadline(r,now)}
function finishWin(r,who,from,t,rob=false){const g=r.game,p=g.players[who],h=p.hand.slice();if(from===null)remove(h,t);const v=win(h,t,p.meld,r.cfg.strict);if(!v||p.dead||!p.ting)fail('和牌条件不满足');
const v2=settle({value:v,preset:r.cfg.preset,winner:who,dealer:g.dealer,from,melds:p.meld,afterKong:p.afterKong,fromTing:from!==null&&g.players[from].ting,rob});
end(r,{title:r.seats[who].name+' · '+(rob?'抢杠胡':from===null?(p.afterKong?'杠上开花':'自摸'):'点和'),winner:who,source:from,tile:t,...v2,note:v2.pack?'未分摊：一人包三家':'其余三家各付一份'})}
function ask(r,from,t,rob,now){const g=r.game,opts={};for(let k=1;k<=3;k++){let i=(from+k)%4,p=g.players[i],c=p.hand.filter(x=>x===t).length,actions=[];
if(p.ting&&!p.dead&&p.ws.includes(t)&&win(p.hand,t,p.meld,r.cfg.strict))actions.push('hu');
if(!rob&&!p.ting){if(c===3&&g.wall.length>reserve(g.kongs+1))actions.push('gang');if(c>=2&&!p.missPeng.includes(t))actions.push('peng')}
if(actions.length)opts[i]=actions}
if(!Object.keys(opts).length){if(rob)finishBu(r,from,t,now);else draw(r,(from+1)%4,false,now);return}
g.claims={from,t,rob,opts,replies:{},id:r.turnSeq+1,since:now};g.turnActions=null;g.due=now+15000;st(r)}
function finishBu(r,who,t,now){const g=r.game,p=g.players[who];remove(p.hand,t);p.meld.find(z=>z.kind==='peng'&&z.t===t).kind='bu';g.kongs++;log(r,r.seats[who].name+' 补杠');draw(r,who,true,now)}
function resolve(r,now){const g=r.game,q=g.claims;const ready=Object.keys(q.opts).every(i=>q.replies[i]);if(!ready)return;
for(const pr of ['hu','gang','peng'])for(let k=1;k<4;k++){const i=(q.from+k)%4;if(q.replies[i]!==pr)continue;if(pr==='hu'){finishWin(r,i,q.from,q.t,q.rob);return}
const p=g.players[i],kng=pr==='gang';remove(p.hand,q.t,kng?3:2);p.meld.push({kind:kng?'ming':'peng',t:q.t,from:q.from});g.players[q.from].river.at(-1).taken=true;log(r,r.seats[i].name+' '+(kng?'明杠':'碰')+NAMES[q.t]);g.claims=null;
if(kng){g.kongs++;draw(r,i,true,now)}else{g.turn=i;g.drawn=null;p.afterKong=false;st(r);legal(r);newDeadline(r,now)}return}
if(q.rob)finishBu(r,q.from,q.t,now);else draw(r,(q.from+1)%4,false,now)}
export function act(r,i,b,now=stamp()){
if(!r.seats[i])fail('未入座');if(r.phase!=='play')fail('对局尚未开始');const g=r.game,q=g.claims,p=g.players[i],k=b.type,t=b.tile;
if(b.turn!==r.turnSeq)fail('牌局已更新，旧操作未执行');
if(q){if(!q.opts[i]||q.replies[i]||(!q.opts[i].includes(k)&&k!=='pass'))fail('当前不能这样应牌');
if(k!=='hu'&&q.opts[i].includes('hu'))p.dead=true;if(k==='pass'&&q.opts[i].includes('peng'))p.missPeng.push(q.t);q.replies[i]=k;resolve(r,now);return}
if(g.turn!==i)fail('还没轮到你');const a=g.turnActions;if(k==='hu'&&a.hu){finishWin(r,i,null,g.drawn);return}
if(k==='an'&&a.an.includes(t)){remove(p.hand,t,4);p.meld.push({kind:'an',t});g.kongs++;log(r,r.seats[i].name+' 暗杠');draw(r,i,true,now);return}
if(k==='bu'&&a.bu.includes(t)){ask(r,i,t,true,now);return}
if(k!=='discard'&&k!=='ting')fail('不可用动作');
if(!a.discards.includes(t)||(k==='ting'&&!Object.hasOwn(a.ting,t)))fail('这张牌不能这样打');
if(a.hu)p.dead=true;remove(p.hand,t);const hidden=k==='ting';if(hidden){p.ting=true;p.ws=a.ting[t];log(r,r.seats[i].name+' 上架报听')}
else log(r,r.seats[i].name+' 打出'+NAMES[t]);p.river.push({t,hidden,taken:false});g.last={seat:i,t:hidden?-1:t};g.drawn=null;p.afterKong=false;
if(hidden)draw(r,(i+1)%4,false,now);else ask(r,i,t,false,now)
}
export function autoMove(r,i){const g=r.game,q=g.claims,p=g.players[i];let b={turn:r.turnSeq};if(q){const o=q.opts[i];if(!o||q.replies[i])return null;return {...b,type:o.includes('hu')?'hu':o.includes('gang')?'gang':o.includes('peng')?'peng':'pass'}}if(g.turn!==i)return null;
const a=g.turnActions;if(a.hu)return {...b,type:'hu'};if(a.an.length)return {...b,type:'an',tile:a.an[0]};if(a.bu.length)return {...b,type:'bu',tile:a.bu[0]};const ts=Object.keys(a.ting);if(ts.length){let t=ts.sort((x,y)=>a.ting[y].length-a.ting[x].length)[0];return {...b,type:'ting',tile:+t}}
const c=counts(p.hand),suits=[0,0,0],visible=new Set(p.meld.map(x=>Math.floor(x.t/9)));for(let t of p.hand)if(t<27)suits[t/9|0]++;
let target=-1;if(suits.every(Boolean)){const idx=[0,1,2].filter(x=>!visible.has(x)).sort((a,b)=>suits[a]-suits[b]);target=idx[0]}
const value=t=>{let n=c[t]*3+(c[t]>=3?3:0);if(t<27){const v=t%9;if(v>0)n+=1.55*+(c[t-1]>0);if(v<8)n+=1.55*+(c[t+1]>0);if(v>1)n+=0.8*+(c[t-2]>0);if(v<7)n+=0.8*+(c[t+2]>0);if((t/9|0)===target)n-=9}else n-=1;return n};return {...b,type:'discard',tile:[...a.discards].sort((x,y)=>value(x)-value(y))[0]}}
// Time is only a reminder for human players. Only an explicitly-created computer seat
// is allowed to choose a move without a human authenticated action. Never auto-pass/hu a human.
export function tick(r,now=stamp()){if(r.phase!=='play')return false;const g=r.game,q=g.claims;
if(q){let changed=false;for(const str of Object.keys(q.opts)){let i=+str;if(q.replies[i])continue;if(r.seats[i]?.bot===true&&now>=q.since+430){const b=autoMove(r,i);act(r,i,b,now);changed=true;if(g.claims!==q)break}}return changed}
if(r.seats[g.turn]?.bot!==true||now<g.due)return false;act(r,g.turn,autoMove(r,g.turn),now);return true}
export function updateRoom(r,i,b,now=stamp()){const s=r.seats[i];if(!s)fail('身份无效');
 const scoped=['start','ready','rematch','restart','leave','bots'];
 if(scoped.includes(b.type)&&(b.matchId!==r.matchId||b.round!==r.round))fail('房间已更新，请刷新后重试');
 switch(b.type){case 'trust':fail('请由本人手动出牌');case 'ready':if((r.phase!=='lobby'&&r.phase!=='result')||r.game?.matchFinal)fail('不能准备');s.ready=b.on!==false;break;
case 'bots':if(i!==r.host)fail('只有房主能补座');if(!r.seats.includes(null))fail('座位已满');while(r.seats.includes(null))addBot(r);break;
case 'start':if(i!==r.host)fail('仅房主可开局');start(r,now);break;
case 'rematch':if(r.phase!=='result'||!r.game?.matchFinal)fail('本场尚未结束');if(r.seats.some(p=>!p))fail('已有牌友离席，原桌不能重开');s.ready=b.on!==false;break;
case 'restart':if(i!==r.host)fail('仅房主可重开');if(r.phase!=='result'||!r.game?.matchFinal)fail('本场尚未结束');
 if(!r.seats.every((p,j)=>p&&(j===r.host||p.ready)))fail('等待四位玩家同意重开');
 r.matchId++;r.round=0;r.game=null;r.phase='lobby';r.seats.forEach(p=>{p.score=OPENING_CHIPS;p.ready=true});start(r,now);break;
case 'leave':if(r.phase==='result'&&!r.game?.matchFinal)fail('本桌尚有后续对局');if(r.phase==='play')fail('本局请留座，返回原房间可继续');r.seats[i]=null;if(i===r.host){r.host=r.seats.findIndex(x=>x&&!x.bot);if(r.host<0)r.phase='closed'}break;
default:act(r,i,b,now)}}
export function view(r,i){const g=r.game,seats=r.seats.map((s,z)=>s&&{name:s.name,bot:s.bot,score:s.score,ready:s.ready,wind:WIND[(z-(g?.dealer||0)+4)%4]});
const base={migrationNote:r.migrationNote||'',matchId:r.matchId,matchFinal:!!g?.matchFinal,code:r.code,seat:i,host:r.host,seq:r.seq,turnSeq:r.turnSeq,phase:r.phase,round:r.round,cfg:r.cfg,seats,log:r.log};
if(!g)return base;const q=g.claims,end=r.phase==='result';return {...base,game:{dealer:g.dealer,turn:g.turn,dice:g.dice,left:Math.max(0,g.wall.length-reserve(g.kongs)),kongs:g.kongs,last:g.last,drawn:g.turn===i&&!q?g.drawn:null,due:g.due,result:g.result,claims:q?{from:q.from,t:q.t,rob:q.rob,responded:!!q.replies[i],options:q.replies[i]?[]:(q.opts[i]||[])}:null,actions:!q&&g.turn===i?g.turnActions:null,
players:g.players.map((p,z)=>({n:p.hand.length,tiles:z===i||end?p.hand:undefined,ws:z===i&&p.ting?p.ws:undefined,dead:z===i?p.dead:undefined,ting:p.ting,meld:p.meld.map(m=>({...m,t:m.kind==='an'&&z!==i&&!end?-1:m.t})),river:p.river.map(d=>({t:d.hidden&&z!==i&&!end?-1:d.t,taken:d.taken,hidden:d.hidden}))}))}}}


// Live pre-ledger rooms retain identities and any in-flight hand. Old zero-based standings are never booked as chips.
export function migrateRoom(r,now=stamp()){
 let changed=false;
 if(r.matchId===undefined){
  r.matchId=1;delete r.cfg.rounds;for(const seat of r.seats)if(seat)seat.score=OPENING_CHIPS;
  r.migrationNote='本桌已启用每人100点；旧赛制的分数不带入新积分。';
  if(r.phase==='result'){r.round=0;r.game=null;r.phase='lobby';r.log=[];r.seats.forEach(s=>{if(s){s.ready=s.bot}})}
  st(r);log(r,r.migrationNote);changed=true;
 }
 // Existing V5 rooms may have a stored auto flag or a short timer from the old mode.
 // Clear those flags even on already-upgraded rooms; do not change any moves, seats or points.
 const legacy=r.manualPlayVersion!==1||r.seats.some(s=>s&&Object.hasOwn(s,'auto'));
 if(legacy){
  for(const s of r.seats)if(s)delete s.auto;
  r.manualPlayVersion=1;
  if(r.phase==='play'){
   if(r.game.claims)r.game.due=now+15000;
   else newDeadline(r,now);
  }
  changed=true;
 }
 return changed;
}
