import {SCOREBOOK} from './public/scorebook.js';

export const NAMES=['一万','二万','三万','四万','五万','六万','七万','八万','九万','一筒','二筒','三筒','四筒','五筒','六筒','七筒','八筒','九筒','一条','二条','三条','四条','五条','六条','七条','八条','九条','东风','南风','西风','北风','红中','发财','白板'];
export function randomBelow(n){const limit=Math.floor(4294967296/n)*n;const u=new Uint32Array(1);do{crypto.getRandomValues(u)}while(u[0]>=limit);return u[0]%n}
export function tileWall(rand=randomBelow){const a=Array.from({length:136},(_,i)=>i>>2);for(let i=a.length-1;i>0;i--){let j=rand(i+1);[a[i],a[j]]=[a[j],a[i]]}return a}
export const validTile=t=>Number.isInteger(t)&&t>=0&&t<34;
export function counts(hand){const a=Array(34).fill(0);for(const t of hand){if(!validTile(t))return [];a[t]++}return a}
const tileTypes=(h,m)=>[...h,...m.flatMap(z=>Array(z.kind==='peng'?3:4).fill(z.t))];
export function missing(h,m=[]){return new Set(tileTypes(h,m).filter(x=>x<27).map(t=>Math.floor(t/9))).size<=2}
function arrangements(c,sets,out,rem){let a=c.findIndex(x=>x>0);if(a===-1){if(rem===0)out.push([...sets]);return}if(rem<1)return;
if(c[a]>=3){c[a]-=3;sets.push(['p',a]);arrangements(c,sets,out,rem-1);sets.pop();c[a]+=3}
if(a<27&&a%9<=6&&c[a+1]&&c[a+2]){c[a]--;c[a+1]--;c[a+2]--;sets.push(['s',a]);arrangements(c,sets,out,rem-1);sets.pop();c[a]++;c[a+1]++;c[a+2]++}}
function decomps(h,m){if(h.length!==14-3*m.length||!missing(h,m))return [];const all=counts(tileTypes(h,m));if(!all.length||all.some(x=>x>4))return [];let c=counts(h),out=[];
if(!m.length&&c.every(x=>x%2===0))out.push({seven:true,sets:[],pair:-1});
for(let i=0;i<34;i++){if(c[i]<2)continue;c[i]-=2;const ds=[];arrangements(c,[],ds,4-m.length);for(const sets of ds)out.push({seven:false,sets,pair:i});c[i]+=2}return out}
export function rawWaits(h,m=[]){if(h.length!==13-3*m.length||!missing(h,m))return [];const c=counts(tileTypes(h,m)),v=[];for(let i=0;i<34;i++)if(c[i]<4&&decomps([...h,i],m).length)v.push(i);return v}
function classify(ds,t,unique){if(!unique)return '';for(const d of ds)if(!d.seven&&d.sets.some(([k,n])=>k==='s'&&((n%9===0&&t===n+2)||(n%9===6&&t===n))))return '边张';
for(const d of ds)if(!d.seven&&d.sets.some(([k,n])=>k==='s'&&t===n+1))return '坎张';if(ds.some(d=>d.pair===t||d.seven))return '单钓';return ''}
export function waits(h,m=[],strict=false){const w=rawWaits(h,m);return !strict?w:w.filter(t=>classify(decomps([...h,t],m),t,w.length===1))}
export function win(h,t,m=[],strict=false){if(!validTile(t))return null;const full=[...h,t],ds=decomps(full,m);if(!ds.length)return null;const w=rawWaits(h,m),shape=classify(ds,t,w.length===1);if(strict&&!shape)return null;
const tiles=tileTypes(full,m),pure=tiles.every(x=>x<27&&Math.floor(x/9)===Math.floor(tiles[0]/9)),hon=tiles.every(x=>x>=27);
const dragon=ds.some(d=>[0,9,18].some(b=>[b,b+3,b+6].every(s=>d.sets.some(([k,n])=>k==='s'&&n===s))));
const big=[['龙套龙',pure&&dragon?20:0],['字一色',hon?20:0],['清一色',pure?10:0],['一条龙',dragon?10:0],['七对',ds.some(d=>d.seven)?7:0],['碰碰胡',ds.some(d=>!d.seven&&d.sets.every(([k])=>k==='p'))?5:0]].sort((a,b)=>b[1]-a[1])[0];
const small=[['平胡',2]];if(m.every(z=>z.kind==='an'))small.push(['门前清',1]);if(tiles.every(i=>i<27&&i%9!==0&&i%9!==8))small.push(['断幺',1]);if(shape)small.push([shape,1]);
const smallSum=small.reduce((s,x)=>s+x[1],0),items=big[1]>=smallSum?[big]:small;const closed=m.every(z=>z.kind==='an'),simple=tiles.every(i=>i<27&&i%9!==0&&i%9!==8),pung=ds.some(d=>!d.seven&&d.sets.every(([k])=>k==='p')),seven=ds.some(d=>d.seven);
const tags=Number(closed)+Number(simple)+Number(!!shape),rows=[['plain','good','double','triple'][tags]];
if(pung)rows.push(simple?(closed?'pungClosedSimple':'pungSimple'):'pung');
if(pure){
 rows.push(closed&&(shape||simple)?'pureTwo':(closed||shape||simple)?'pureOne':'pure');
 if(pung)rows.push(closed?(simple?'pureClosedSimplePung':'pureClosedPung'):'purePung');
}
if(dragon){const base=pure?'pureDragon':'dragon';rows.push(base+(closed&&shape?'Two':(closed||shape)?'One':''))}
if(seven)rows.push(hon?'honorPairs':pure?'purePairs':simple?'simplePairs':'pairs');
if(hon){if(shape==='单钓')rows.push(closed?'honorClosedWait':'honorWait');if(pung)rows.push(closed?'honorClosedPung':'honorPung')}
return {rows,shape,items,base:items.reduce((s,x)=>s+x[1],0),waits:w}}
export function tingOptions(full,m=[],strict=false){const out={};for(const t of [...new Set(full)]){let h=[...full];h.splice(h.indexOf(t),1);const ws=waits(h,m,strict);if(ws.length)out[t]=ws}return out}
export const PRESETS={
courtyard:{name:'晋院常规',tsumo:1,dealer:2,tingKong:true,pao:0},classic:{name:'榆次麻将',tsumo:2,dealer:1,tingKong:false,pao:1}};
export function classicPayment(row,{winner,dealer,from,fromTing,melds=[],rob=false}){
 const data=SCOREBOOK[row];if(!data)throw Error('未知计分牌型');
 const [,name,open,banker,packOpen,packBanker,draw,drawBanker]=data;
 const isDealer=winner===dealer,tsumo=from===null,pack=!tsumo&&(rob||!fromTing);
 const kong=melds.reduce((n,m)=>n+(m.kind==='an'?2:(m.kind==='bu'||m.kind==='ming')?1:0),0);
 const delta=[0,0,0,0];
 if(pack)delta[from]=-((isDealer?packBanker:packOpen)+3*kong);
 else for(let i=0;i<4;i++){if(i===winner)continue;const amt=isDealer?(tsumo?drawBanker:banker):(tsumo?draw:open)[i===dealer?2:0];delta[i]=-(amt+kong)}
 delta[winner]=-delta.reduce((a,b)=>a+b,0);
 const col=pack?(isDealer?'包庄':'大包'):tsumo?(isDealer?'庄家自摸':'闲家自摸'):(isDealer?'庄家点胡':'闲家点胡');
 const items=[[name,open[0]], [col,pack?(isDealer?packBanker:packOpen):isDealer?(tsumo?drawBanker:banker)+'／家':(tsumo?draw:open).join('/')]];
 if(kong)items.push(['赢家杠分',kong+'／家']);
 return {row,label:name,column:col,items,delta,pack};
}
export function settle({value,preset='classic',winner,dealer,from,melds,afterKong,fromTing,rob=false}){if(preset==='classic'){const rows=value.rows||(value.base===2?['plain']:null);if(!rows?.length)throw Error('缺少计分牌型');return rows.map(row=>classicPayment(row,{winner,dealer,from,fromTing,melds,rob})).sort((a,b)=>b.delta[winner]-a.delta[winner])[0]}
const r=PRESETS[preset],items=[...value.items],tsumo=from===null;let n=value.base;
if(winner===dealer){n+=r.dealer;items.push(['庄家',r.dealer])}
if(!tsumo&&!fromTing&&r.pao&&!rob){n+=r.pao;items.push(['未听点炮',r.pao])}
if(tsumo&&r.tsumo>1){n*=r.tsumo;items.push(['自摸','×'+r.tsumo])}
if(tsumo&&afterKong&&preset==='courtyard'){n*=2;items.push(['杠上开花','×2'])}
for(const m of melds.filter(x=>x.kind!=='peng')){let v=m.kind==='an'?2:1;n+=v;items.push([m.kind==='an'?'暗杠':'明杠',v])}
const pack=!tsumo&&(!fromTing||(rob&&preset==='classic')),delta=[0,0,0,0];delta[winner]=3*n;if(pack)delta[from]=-3*n;else for(let j=0;j<4;j++)if(j!==winner)delta[j]=-n;return {items,n,delta,pack}}
export function reserve(k){return 14+Math.max(0,k-1)*2+(k%2)}


