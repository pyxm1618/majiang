import {room,join,addBot,start,tick,updateRoom,view,migrateRoom} from './engine.mjs';
import {randomBelow} from './rules.mjs';
export const TTL=12*3600*1000;
export async function handleApi(req,store) {
const json=(value,status=200)=>new Response(JSON.stringify(value),{status,headers:{'content-type':'application/json;charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff'}});
try{
const u=new URL(req.url),op=u.pathname.slice(5),now=Date.now(),get=req.method==='GET';
if((get&&op!=='state')||(!get&&req.method!=='POST'))return json({error:'不支持的方法'},405);
if(!get){let o=req.headers.get('origin');if(o&&o!==u.origin)return json({error:'拒绝跨站操作'},403);if(!req.headers.get('content-type')?.startsWith('application/json'))return json({error:'需要JSON'},415)}
let b={};if(!get){const body=await req.text();if(body.length>2500)return json({error:'请求太长'},413);try{b=JSON.parse(body)}catch{return json({error:'请求无效'},400)}if(!b||typeof b!=='object'||Array.isArray(b))return json({error:'请求无效'},400)}
if(op==='create'){await store.cleanup(now-TTL);if(await store.count()>=256)return json({error:'茶馆已满，请稍后再来'},503);for(let it=0;it<5;it++){const code=String(100000+randomBelow(900000)),r=room(code,b.name,b.cfg||{},now);if(b.practice){while(r.seats.includes(null))addBot(r);r.seats[0].ready=true;start(r,now)}if(await store.insert(r))return json({token:r.seats[0].token,state:view(r,0)},201)}return json({error:'房号繁忙'},503)}
if(!['join','act','state'].includes(op))return json({error:'未知入口'},404);
const code=get?u.searchParams.get('code'):b.code;if(typeof code!=='string'||!/^\d{6}$/.test(code))return json({error:'请输入六位房号'},400);
for(let retry=0;retry<8;retry++){const r=await store.get(code);if(!r||r.phase==='closed'||now-r.updated>TTL)return json({error:'房间不存在或已结束'},404);const old=r.seq;
if(op==='join'){migrateRoom(r,now)}
if(op==='join'){const i=join(r,b.name);r.seq++;r.updated=now;if(await store.cas(r,old))return json({token:r.seats[i].token,state:view(r,i)},201);continue}
const t=req.headers.get('authorization')?.replace(/^Bearer /,'');const i=t&&r.seats.findIndex(p=>p&&!p.bot&&p.token===t);if(!Number.isInteger(i)||i<0)return json({error:'本机没有这个座位的凭证'},403);
const migrated=migrateRoom(r,now);let changed=tick(r,now)||migrated;
if(op==='act'){if(changed){r.seq++;r.updated=now;if(!await store.cas(r,old))continue;continue}
if(b.type==='start')r.seats[i].ready=true;updateRoom(r,i,b,now);changed=true}
if(changed){r.seq++;r.updated=now;if(!(await store.cas(r,old)))continue}
if(get&&!changed&&String(r.seq)===u.searchParams.get('since'))return new Response(null,{status:204,headers:{'cache-control':'no-store'}});
return json({state:view(r,i)})}
return json({error:'桌面刚有变化，请重试'},409)
}catch(e){const message=String(e?.message||'操作失败');const known=/^[\u3400-\u9fff，。\d\s]+$/.test(message);return json({error:known?message:'服务暂不可用，请重试'},known?409:500)}
}
