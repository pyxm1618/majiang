/* Jin-chun tabletop. All pieces share a single perspective projection and scene light.
   The underlying game state is read-only. Opponent tiles are represented by their counts only. */
(()=>{'use strict';const TAU=Math.PI*2,L=[-.57,.27,.85],sprite=[],textures={},BG=new Map();let live=null,frame=0,rev=0,lastEvent='',lastEntry=null,fly=null,obs,priorCanvas=null,priorKey='';
const reduced=()=>window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const schedule=()=>{if(!frame)frame=requestAnimationFrame(()=>{frame=0;if(live&&live.can.isConnected)draw(live)})};
let initialized=false;function loadMaterials(){if(initialized)return;initialized=true;for(let t=-1;t<34;t++){const im=new Image();const xml='<svg xmlns="http://www.w3.org/2000/svg" width="160" height="210" viewBox="0 0 64 84">'+JCTileArt(t)+'</svg>';im.onload=()=>{rev++;schedule()};im.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(xml);sprite[t+1]=im}
for(const key of ['felt','walnut','studio']){const im=new Image();im.onload=()=>{rev++;BG.clear();schedule()};im.src='/'+key+'-v3.webp';textures[key]=im}}
const wind=['东','南','西','北'];
const rgb=(r,g,b)=>'rgb('+[r,g,b].map(a=>Math.round(Math.max(0,Math.min(255,a)))).join(',')+')';
const as=(col,k)=>rgb(col[0]*k,col[1]*k,col[2]*k);const ivo=[242,232,206],jade=[45,108,84];
function poly(c,p,fill,line,w=1){c.beginPath();p.forEach((v,i)=>i?c.lineTo(...v):c.moveTo(...v));c.closePath();if(fill){c.fillStyle=fill;c.fill()}if(line){c.strokeStyle=line;c.lineWidth=w;c.stroke()}}
function line(c,xy,co,width=1){c.beginPath();xy.forEach((v,i)=>i?c.lineTo(...v):c.moveTo(...v));c.strokeStyle=co;c.lineWidth=width;c.stroke()}
function affine(c,im,p0,p1,p3){if(!im?.complete||!im.naturalWidth)return;c.save();c.transform((p1[0]-p0[0])/im.naturalWidth,(p1[1]-p0[1])/im.naturalWidth,(p3[0]-p0[0])/im.naturalHeight,(p3[1]-p0[1])/im.naturalHeight,p0[0],p0[1]);c.drawImage(im,0,0);c.restore()}
function tex(c,key){const im=textures[key];return im?.complete&&im.naturalWidth?c.createPattern(im,'repeat'):key==='felt'?'#31594c':'#523a2a'}
const orient=[[[1,0],[0,1]],[[0,-1],[1,0]],[[-1,0],[0,-1]],[[0,1],[-1,0]]];
function draw({can,s,sel,values}){const W=can.clientWidth,H=can.clientHeight;if(W<40||H<80)return;const dpr=Math.min(devicePixelRatio||1,2),key=[W,H,dpr,rev,can.hasAttribute('data-check-layout'),s.code,s.round,s.seq,sel,values.join('.'),s.game.players.map(p=>p.river.length+'-'+p.meld.length).join(',')].join('|');
if(can===priorCanvas&&key===priorKey&&(!fly||performance.now()-fly.time>235))return;priorCanvas=can;priorKey=key;if(can.width!==Math.round(W*dpr)||can.height!==Math.round(H*dpr)){can.width=Math.round(W*dpr);can.height=Math.round(H*dpr)}
const c=can.getContext('2d',{alpha:false});c.setTransform(dpr,0,0,dpr,0,0);const sm=W<600&&H>W,flat=H<W*.56,F=Math.max(W,H)*2.35,cy=H*(sm?.434:.475),co=sm?.81:.735,si=Math.sqrt(1-co*co);
const P=(x,y,z)=>{let k=F/(F-y*si-z*co);return [W*.5+x*k,cy+(y*co-z*si)*k]},WY=p=>(p-cy)/(co+si*(p-cy)/F),WX=(p,y)=>(p-W*.5)*(F-y*si)/F,relP=(a)=>P(...a);
const yfar=WY(H*.078),ynear=WY(H*.948),rz=Math.max(3.6,Math.min(W,H)*.0105),nearRailScale=F/(F-(ynear+rz*3)*si-5*co),lx=(W*.487)/nearRailScale-rz*3.8;
const backgroundKey=W+'|'+H+'|'+dpr;
if(!BG.has(backgroundKey)){const b=document.createElement('canvas');b.width=can.width;b.height=can.height;const q=b.getContext('2d');q.scale(dpr,dpr);q.fillStyle='#10221e';q.fillRect(0,0,W,H);
const bgpic=textures.studio;if(bgpic?.complete&&bgpic.naturalWidth){const sc=Math.max(W/bgpic.naturalWidth,H/bgpic.naturalHeight);q.drawImage(bgpic,(W-bgpic.naturalWidth*sc)*.5,(H-bgpic.naturalHeight*sc)*.5,bgpic.naturalWidth*sc,bgpic.naturalHeight*sc);q.fillStyle='rgba(5,15,14,.15)';q.fillRect(0,0,W,H)}
const corners=(x,fy,ny,z=0)=>[P(-x,fy,z),P(x,fy,z),P(x,ny,z),P(-x,ny,z)];
const woodOuter=corners(lx+rz*4,yfar-rz*4,ynear+rz*3,5),woodInner=corners(lx+.2,yfar-.2,ynear+.2,.3);q.save();q.shadowColor='#08140f';q.shadowBlur=rz*1.9;poly(q,woodOuter,'#2c2119','#1a1813',1.1);q.restore();
const mP=textures.walnut?.complete&&textures.walnut.naturalWidth?q.createPattern(textures.walnut,'repeat'):null;
for(let k=0;k<4;k++){const f=[woodOuter[k],woodOuter[(k+1)%4],woodInner[(k+1)%4],woodInner[k]];if(mP)mP.setTransform(new DOMMatrix().rotate(k%2?90:0));poly(q,f,mP||'#594130');
const g=q.createLinearGradient(f[0][0],f[0][1],f[3][0]+.01,f[3][1]+.01);g.addColorStop(0,'rgba(34,24,18,.64)');g.addColorStop(.19,'rgba(218,173,98,.12)');g.addColorStop(.5,'rgba(120,94,60,0)');g.addColorStop(.85,'rgba(34,22,17,.47)');g.addColorStop(1,'rgba(18,18,15,.74)');poly(q,f,g)}
poly(q,corners(lx+rz*2,yfar-rz*2,ynear+rz*1.6,4),null,'#c49a65',1.3);poly(q,corners(lx+rz*1.6,yfar-rz*1.7,ynear+rz*1.2,4),null,'#372820',2.5);
const felt=corners(lx,yfar,ynear,0);poly(q,felt,tex(q,'felt'),'#0f2821',3);q.save();q.clip();let light=q.createRadialGradient(W*.34,H*.25,H*.04,W*.50,H*.47,Math.max(W,H)*.65);light.addColorStop(0,'rgba(223,202,129,.22)');light.addColorStop(.48,'rgba(29,55,44,0)');light.addColorStop(1,'rgba(2,15,15,.64)');q.fillStyle=light;q.fillRect(0,0,W,H);
const fr=corners(lx-rz*1.6,yfar+rz*1.6,ynear-rz*1.6);poly(q,fr,null,'rgba(181,192,154,.21)',.8);
for(const sx of [-1,1])for(const sy of [-1,1]){let x=sx*(lx-rz*2.6),y=sy<0?yfar+rz*2.4:ynear-rz*2.4;const unit=rz*.52;for(let j=0;j<2;j++)line(q,[[0,7],[0,0],[7,0],[7,2],[3,2],[3,4],[5,4]].map(([a,b])=>P(x-sx*unit*(j?b:a),y-sy*unit*(j?a:b),.1)),'rgba(215,200,152,.37)',1)}
const leaf=(x,y,ang,big)=>{q.save();q.translate(x,y);q.rotate(ang);q.scale(big,big);q.beginPath();q.moveTo(0,0);q.bezierCurveTo(5,-15,15,-18,23,-21);q.bezierCurveTo(20,-10,11,-2,0,0);q.stroke();q.beginPath();q.moveTo(1,-1);q.lineTo(20,-17);q.stroke();q.restore()};
for(const side of [-1,1]){q.save();const root=P(side*lx*.93,ynear-(ynear-yfar)*.04,0);q.translate(...root);q.scale(side<0?1:-1,.79);const g=Math.max(.36,Math.min(W/1100,H/690));q.scale(g,g);q.strokeStyle='rgba(192,184,130,.22)';q.lineWidth=.94;q.lineCap='round';for(let t=0;t<3;t++){q.save();q.rotate(-t*.19);q.beginPath();q.moveTo(0,0);q.bezierCurveTo(28,-41,62,-73,130-t*14,-100-t*16);q.stroke();for(let j=1;j<7;j++){const x=j*(18-t*2),y=-Math.sin(j*.155)*(92+t*12);leaf(x,y,-.27+j*.12,.69);leaf(x,y,2.85+j*.10,.52)}q.restore()}q.restore()}
q.restore();BG.clear();BG.set(backgroundKey,b)}
c.drawImage(BG.get(backgroundKey),0,0,W,H);const items=[],hits=[];
function tile(x,y,z,w,d,h,rel,t,kind,attr={}){items.push({x,y,z,w,d,h,rel,t,kind,...attr})}
// Body is a rounded rectangular cross section, revolved into a true bevel with successive tangent rings.
// For the two side players, tilt physically outward around the base so the jade rear broadens in the camera.
function world(i,u,v,z){const [R,O]=orient[i.rel],rot=i.kind==='standing'?(i.rel===0?(sm?-.36:-.30):i.rel===2?.16:.52):0,cs=Math.cos(rot),sn=Math.sin(rot);
const y=v*cs+z*sn,high=z*cs-v*sn+Math.abs(sn)*i.d*.48;
return [i.x+R[0]*u+O[0]*y,i.y+R[1]*u+O[1]*y,i.z+high]}
function cornersOf(i,w,d,z,rad){const a=w/2,b=d/2,r=Math.min(rad,a*.7,b*.8),nc=i.w>=28?4:3,pts=[];
for(const [cx,cy,ang] of [[a-r,-b+r,-Math.PI/2],[a-r,b-r,0],[-a+r,b-r,Math.PI/2],[-a+r,-b+r,Math.PI]])for(let k=0;k<=nc;k++){const t=ang+k*Math.PI*.5/nc;pts.push(world(i,cx+r*Math.cos(t),cy+r*Math.sin(t),z))}return pts}
function softFill(i,major,minor,alpha,dx,dy){const p=P(i.x+dx,i.y+dy,0),tar=P(i.x+dx+major,i.y+dy,0),r=Math.abs(tar[0]-p[0]);if(!r)return;c.save();c.translate(...p);c.scale(1,minor/major);const grad=c.createRadialGradient(0,0,0,0,0,r);grad.addColorStop(0,'rgba(6,18,14,'+alpha+')');grad.addColorStop(.65,'rgba(7,19,15,'+(alpha*.55)+')');grad.addColorStop(1,'rgba(6,18,14,0)');c.fillStyle=grad;c.fillRect(-r,-r,r*2,r*2);c.restore()}
function shadow(i){const [R,O]=orient[i.rel],shift=(i.h+i.z)*.27,side=i.rel%2===1;const nx=side?i.d*.9:i.w*.77,ny=(side?i.w*.66:i.d*.92)*.72;softFill(i,Math.max(nx+shift*.6,ny),Math.max(2,ny+shift*.1),.27,shift*.7,-shift*.22);
if(!i.z){softFill(i,Math.max(3,nx),Math.max(2,ny),.52,0,1);const bb=cornersOf(i,i.w*.90,i.d*.87,0,i.w*.09);poly(c,bb.map(([x,y])=>P(x,y,0)),'rgba(5,16,10,.15)')}}
function solid(i){const {w,d,h,rel,t,kind}=i,standing=kind==='standing',back=kind==='back',zB=Math.min(d*.21,w*.062),rad=Math.min(d*.23,w*.09),baseRad=rad*.75;
const rows=(w>=28?[[rad*.66,0],[rad*.22,zB*.36],[0,zB],[0,h-zB],[rad*.22,h-zB*.34],[rad*.66,h]]:[[rad*.50,0],[0,zB],[0,h-zB],[rad*.50,h]]);
if(standing&&h*.17>zB){rows.splice(w>=28?3:2,0,[0,h*.17])}
const rings=rows.map(([inset,z])=>cornersOf(i,w-inset*2,d-inset*2,z,Math.max(baseRad,rad-inset*.45)));const N=rings[0].length;
const hullPoints=rings[0].concat(rings.at(-1)).map(relP),by0=hullPoints.sort((a,b)=>a[0]-b[0]||a[1]-b[1]),cross=(a,b,p)=>(b[0]-a[0])*(p[1]-a[1])-(b[1]-a[1])*(p[0]-a[0]),hl=a=>{const h=[];for(const p of a){while(h.length>1&&cross(h.at(-2),h.at(-1),p)<=0)h.pop();h.push(p)}h.pop();return h};const hull0=[...hl(by0),...hl([...by0].reverse())];poly(c,hull0,'#b6ab92');
for(let q=0;q<rings.length-1;q++){const down=rings[q],up=rings[q+1];for(let k=0;k<N;k++){const a=down[k],b=down[(k+1)%N],cc=up[(k+1)%N],dd=up[k],f=[a,b,cc,dd].map(relP);if(cross(f[0],f[1],f[2])<-.05)continue;
const e1=b.map((v,j)=>v-a[j]),e2=dd.map((v,j)=>v-a[j]),normal=[e1[1]*e2[2]-e1[2]*e2[1],e1[2]*e2[0]-e1[0]*e2[2],e1[0]*e2[1]-e1[1]*e2[0]],length=Math.hypot(...normal)||1;const nx=normal[0]/length,ny=normal[1]/length,nz=normal[2]/length;const normalLamp=nx*L[0]+ny*L[1]+nz*L[2];
const O=orient[rel][1],rear=nx*O[0]+ny*O[1]<-.38;const bottom=rows[q+1][1]<=h*.18;let material=(back||standing&&(rear||bottom))?jade:ivo;
const aim=material===jade?.86:.92,mid=(aim+.15*Math.max(-.48,normalLamp))*(q===0?.92:1),spec=Math.max(0,normalLamp-.34)*.10;
let fill;if(w<25||q!==2&&q!==3){fill=as(material,mid+spec)}else{fill=c.createLinearGradient(f[3][0],f[3][1],f[0][0]+.1,f[0][1]+.1);fill.addColorStop(0,as(material,mid+spec+.032));fill.addColorStop(.62,as(material,mid+spec));fill.addColorStop(1,as(material,(mid+spec)*.952))}
poly(c,f,fill,fill,.29);
}}
const top=rings.at(-1).map(relP);const start=top[0],end=top[Math.floor(N*.5)],grad=c.createLinearGradient(...start,end[0]+.01,end[1]+.01);const tc=back?jade:ivo;grad.addColorStop(0,as(tc,1.07));grad.addColorStop(.48,as(tc,1.008));grad.addColorStop(1,as(tc,.957));poly(c,top,grad);if(w>26){c.save();c.globalAlpha=.11;line(c,top.slice(0,Math.floor(N*.25)+1),'#fff5de',.5);c.restore()}
if(standing){if(rel===0){const f=d/2+.03;const pts=[[-.43*w,f,.90*h],[.43*w,f,.90*h],[-.43*w,f,.18*h]].map(p=>relP(world(i,...p)));affine(c,sprite[t+1],...pts);}
else {const v=-d/2-.02;const pp=[[-.37*w,v,.87*h],[.37*w,v,.87*h],[-.37*w,v,.19*h]].map(p=>relP(world(i,...p)));if(Math.abs(cross(pp[0],pp[1],pp[2]))>w*.32)affine(c,sprite[0],...pp)}
const cap=[[-w*.40,-d*.36],[w*.40,-d*.36],[w*.40,-d*.14],[-w*.40,-d*.14]].map(([u,v])=>relP(world(i,u,v,h+.014)));if(rel!==0)poly(c,cap,'#598675');
}else if(kind==='die'){
const dots={1:[[0,0]],2:[[-1,-1],[1,1]],3:[[-1,-1],[0,0],[1,1]],4:[[-1,-1],[1,-1],[-1,1],[1,1]],5:[[-1,-1],[1,-1],[0,0],[-1,1],[1,1]],6:[[-1,-1],[1,-1],[-1,0],[1,0],[-1,1],[1,1]]}[t]||[];
for(const [x,y] of dots){const pt=relP(world(i,x*w*.23,y*d*.23,h+.1));c.beginPath();c.ellipse(...pt,w*(t===1?.119:.075),w*(t===1?.087:.054),0,0,TAU);c.fillStyle=t===1||t===4?'#9d3932':'#2a3833';c.fill()}
}else if(kind!=='wall'){const a=w*.405,b=d*.412;const pts=[[-a,-b],[a,-b],[-a,b]].map(([u,v])=>relP(world(i,u,v,h+.08)));affine(c,sprite[(kind==='back'?-1:t)+1],...pts)}
if(i.last){let p=P(i.x,i.y,i.z+h+Math.max(4,w*.34));poly(c,[[p[0],p[1]+w*.02],[p[0]-w*.14,p[1]-w*.21],[p[0]+w*.14,p[1]-w*.21]],'#edaf60','#684320',.55)}
if(i.hit!==undefined){if(i.hit===sel){c.save();c.lineJoin='round';line(c,[...hull0,hull0[0]],'rgba(250,212,130,.82)',1.35);c.restore()}const all=rings.flatMap(rr=>rr.map(relP));const by=all.sort((a,b)=>a[0]-b[0]||a[1]-b[1]);const cross=(a,b,p)=>(b[0]-a[0])*(p[1]-a[1])-(b[1]-a[1])*(p[0]-a[0]);const hl=a=>{const h=[];for(const p of a){while(h.length>1&&cross(h.at(-2),h.at(-1),p)<=0)h.pop();h.push(p)}h.pop();return h};const hull=[...hl(by),...hl([...by].reverse())];hits[i.hit]=[Math.min(...all.map(p=>p[0])),Math.min(...all.map(p=>p[1])),Math.max(...all.map(p=>p[0])),Math.max(...all.map(p=>p[1])),hull]}
}
const g=s.game;
// Whole table layout adapts the camera and distributions, never a rotated photograph of a flat hand.
const maxN=Math.max(...g.players.map(p=>p.river.filter(r=>!r.taken).length)),cols=maxN>32?10:maxN>18?8:6,rows=Math.max(1,Math.ceil(maxN/cols));
const nearY=WY(H*.925),farY=WY(H*(sm?.139:.208)),oppW=Math.min(W*(sm?.046:.044),H*.061),sideX=lx-oppW*.88,ownW=Math.min(W/(sm?11.1:18),H*(flat?.128:.111),lx*2/(sm?8.35:14.95),76);
const halfFactor=1.72,riverReach=(cols*.5+1.23)+Math.max(0,rows-1)*1.27+.68,sideReach=2.34+Math.max(0,rows-1)*1.27+.74;
const upperScreen=Math.max(H*.72,H*.925-ownW*1.49*1.11-8),upperY=WY(upperScreen);
// The larger action dock shortens the scene at compact viewports. Preserve the entire near player rack:
// project the uppermost real card corner (including selection lift), then bound the nearest river row.
const mine=g.players[s.seat],rackUnits=values.length*1.033+mine.meld.reduce((sum,m)=>sum+(m.kind==='peng'?3:4)*.71+.17,0)+(g.drawn!==null&&g.drawn!==undefined ? .20 : 0),rackBase=sm&&rackUnits>8.4?upperY:nearY,tilt=sm?-.36:-.30;
const depth=ownW*.315,rackH=ownW*1.48,rackV=-depth*.5,rackTop=P(0,rackBase+rackV*Math.cos(tilt)+rackH*Math.sin(tilt),rackH*Math.cos(tilt)-rackV*Math.sin(tilt)+Math.abs(Math.sin(tilt))*depth*.48+ownW*.17)[1];
const myCount=mine.river.filter(x=>!x.taken).length,myRows=Math.max(1,Math.ceil(myCount/cols)),nearReach=(cols*.5+1.24)+Math.max(0,myRows-1)*1.27+.72,nearLimit=myCount?Math.max(8,WY(rackTop-4))/nearReach:Infinity;
const d=Math.min(W*(sm?.066:.050),H*.071,(sideX-oppW*.66)/sideReach,(Math.abs(farY)-oppW*.47)/riverReach,nearLimit),rw=d*.946,rd=d*1.24,rh=d*.32,half=halfFactor*d;
const mapSeat=(rel,lateral,out)=>{const [R,O]=orient[rel];return[R[0]*lateral+O[0]*out,R[1]*lateral+O[1]*out]};
if(maxN===0&&g.players.every(p=>p.meld.length===0)&&Array.isArray(g.dice)){const dsize=Math.max(7,Math.min(d*.55,22));g.dice.forEach((v,j)=>tile(-W*.299+j*dsize*1.25,farY+dsize*(j*.3+1.15),0,dsize,dsize,dsize*.89,0,v,'die'))}
for(let rel=0;rel<4;rel++){const who=(s.seat+rel)%4,p=g.players[who],river=p.river.filter(z=>!z.taken);const n=river.length;
// Clockwise pinwheel: each lane can grow outward without moving the other three.
const rr=1,step=d,span=Math.min(cols,Math.max(1,n)),outStart=rel%2?half+step*.66:Math.max(half+step*.83,(cols*.5+1.24)*step);for(let j=0;j<n;j++){let [x,y]=mapSeat(rel,(j%cols-(span-1)/2)*step,outStart+Math.floor(j/cols)*step*1.27);const latest=j===n-1&&g.last?.seat===who&&g.last.t===river[j].t;let z=0;if(latest&&fly&&fly.who===who&&performance.now()-fly.time<190&&!reduced()){const u=Math.max(0,1-(performance.now()-fly.time)/190);let [a,b]=mapSeat(rel,0,step*2.5*u*u);x+=a;y+=b;z=step*.65*Math.sin(u*Math.PI);schedule()}tile(x,y,z,rw*rr,rd*rr,rh*rr,rel,river[j].t,river[j].t<0?'back':'river',{last:latest,zone:'river'})}
if(rel){const n=p.n,groups=p.meld,mc=groups.reduce((a,m)=>a+(m.kind==='peng'?3:4),0),total=n*1.034+mc*.74+groups.length*.18;
const lane=rel===2?lx*1.65:Math.min(-farY-oppW*.78,upperY-oppW*.78)*2;
const wo=Math.min(rel===2?oppW:Math.min(oppW,H*.054),lane/(total+.35)),ho=wo*1.34,do_=wo*.40;let cur=-total*wo/2;
const out=rel===2?-farY:sideX;
for(let j=0;j<n;j++){let [x,y]=mapSeat(rel,cur+wo*.5,out);tile(x,y,0,wo,do_,ho,rel,-1,'standing');cur+=wo*1.034}
for(const m of groups){cur+=wo*.15;const ms=wo*.71;for(let a=0;a<(m.kind==='peng'?3:4);a++){let [x,y]=mapSeat(rel,cur+ms*.5,out);tile(x,y,0,ms,ms*1.29,ms*.33,rel,m.t,m.t<0?'back':'meld',{zone:'meld'});cur+=wo*.74}cur+=wo*.03}
}
}
const drawn=g.drawn!==null&&g.drawn!==undefined&&g.turn===s.seat&&!g.claims,gap=drawn?.20:0;
const blocks=values.map((t,i)=>({w:1.033+(drawn&&i===values.length-1?gap:0),t,j:i}));
for(const m of g.players[s.seat].meld){const n=m.kind==='peng'?3:4;blocks.push({w:.71*n+.17,m,n})}
const width=arr=>arr.reduce((a,b)=>a+b.w,0);
let lines=[blocks],tot=width(blocks);
if(sm&&tot>8.4){let best=1,loss=Infinity;for(let q=1;q<blocks.length;q++){let a=width(blocks.slice(0,q)),b=tot-a,dif=Math.abs(a-b);if(dif<loss){loss=dif;best=q}}lines=[blocks.slice(0,best),blocks.slice(best)]}
for(let lineNo=0;lineNo<lines.length;lineNo++){const row=lines[lineNo],yy=lines.length===2&&lineNo===0?upperY:nearY;
const unit=Math.min(ownW,lx*1.93/(width(row)+.22));let cur=-unit*width(row)*.5;
for(const block of row){if(block.m){cur+=unit*.10;const ms=unit*.68;for(let a=0;a<block.n;a++){tile(cur+ms*.5,yy,0,ms,ms*1.28,ms*.34,0,block.m.t,block.m.t<0?'back':'meld',{zone:'meld'});cur+=unit*.71}cur+=unit*.07}
else{const gp=block.w-1.033;tile(cur+unit*(gp+.50),yy,sel===block.j?unit*.17:0,unit,unit*.315,unit*1.48,0,block.t,'standing',{hit:block.j});cur+=unit*block.w}}}
for(const i of items)shadow(i);
// Raised, inset brass-and-black enamel counter; wind orientation matches the seat, points are actual.
const ctr=(v,z=0,r=.13)=>cornersOf({x:0,y:0,z:0,w:v*2,d:v*2,kind:'counter',rel:0},v*2,v*2,z,Math.max(2,v*r)).map(relP);
const dz=Math.max(4,d*.15),body=ctr(half,0),rim=ctr(half,dz),near=ctr(half*.965,dz+1);
softFill({x:0,y:0},half*1.28,half*.92,.46,d*.105,-d*.09);poly(c,body,'#172921');
const nM=rim.length;for(let k=0;k<nM;k++){const f=[body[k],body[(k+1)%nM],rim[(k+1)%nM],rim[k]];if((f[1][0]-f[0][0])*(f[2][1]-f[0][1])-(f[1][1]-f[0][1])*(f[2][0]-f[0][0])<0)continue;poly(c,f,k<nM/2?'#554737':'#88734c')}
const q0=P(-half,-half,dz),q1=P(half,half,dz),cg=c.createLinearGradient(...q0,...q1);cg.addColorStop(0,'#c5af79');cg.addColorStop(.29,'#948257');cg.addColorStop(.49,'#f0d4a0');cg.addColorStop(.70,'#827046');cg.addColorStop(1,'#64553b');poly(c,rim,cg);poly(c,near,'#453d30');poly(c,ctr(half*.923,dz+.8),'#aa925d');poly(c,ctr(half*.884,dz-.4),'#122923');poly(c,ctr(half*.81,dz-1),'#334439');poly(c,ctr(half*.755,dz-1.8),'#77694a');poly(c,ctr(half*.73,dz-2),'#1d3530');
const cp=P(0,0,dz-2);const hw=half*.61,rx=hw,ry=hw*(sm?.81:.73);
const well=c.createRadialGradient(cp[0]-rx*.6,cp[1]-ry*.45,0,cp[0],cp[1],rx*1.1);well.addColorStop(0,'#4c6251');well.addColorStop(.66,'#233e33');well.addColorStop(1,'#112b22');c.beginPath();c.ellipse(...cp,rx,ry,-.01,0,TAU);c.fillStyle=well;c.fill();c.lineWidth=.8;c.strokeStyle='#a08f61';c.stroke();
for(let n=0;n<40;n++){const a=TAU*n/40,th=n%5?0.042:.091;line(c,[[cp[0]+Math.cos(a)*rx*.94,cp[1]+Math.sin(a)*ry*.94],[cp[0]+Math.cos(a)*rx*(.94-th),cp[1]+Math.sin(a)*ry*(.94-th)]],n%5?'#69765c':'#b7a474',n%5?.65:1)}
c.textAlign='center';c.textBaseline='middle';const font=(px,f='sans-serif',bold=600)=>bold+' '+Math.max(6,px).toFixed(1)+'px '+f;
c.fillStyle='#c3bda5';c.font=font(d*.23);c.fillText('余 牌',cp[0],cp[1]-d*.30);c.fillStyle='#f5dda4';c.font=font(d*.79,'Georgia,serif',700);c.fillText(String(g.left),cp[0],cp[1]+d*.16);
for(const sx of [-1,1])for(const sy of [-1,1]){const bolt=P(sx*half*.83,sy*half*.83,dz+.1);c.beginPath();c.arc(...bolt,Math.max(1,d*.049),0,TAU);c.fillStyle='#b19a6a';c.fill();line(c,[[bolt[0]-d*.026,bolt[1]+d*.02],[bolt[0]+d*.026,bolt[1]-d*.02]],'#62583a',.55)}
for(let rel=0;rel<4;rel++){const id=(s.seat+rel)%4,v=s.seats[id];const xy=mapSeat(rel,0,half*.87),pt=P(xy[0],xy[1],dz+.6);c.fillStyle=g.turn===id?'#f4b968':'#96aba0';c.save();c.translate(...pt);c.rotate(rel===1?-Math.PI/2:rel===3?Math.PI/2:0);c.font=font(d*.32);c.fillText(v.wind+' '+String(v.score),0,0);c.restore()}
items.sort((a,b)=>(a.y+a.h*.35+a.z*.15)-(b.y+b.h*.35+b.z*.15));for(const i of items)solid(i);
if(can.hasAttribute('data-check-layout')){
 const outline=i=>{const p=[...cornersOf(i,i.w,i.d,0,i.w*.06),...cornersOf(i,i.w,i.d,i.h,i.w*.06)].map(relP).sort((a,b)=>a[0]-b[0]||a[1]-b[1]);const cross=(a,b,q)=>(b[0]-a[0])*(q[1]-a[1])-(b[1]-a[1])*(q[0]-a[0]);const hull=a=>{let h=[];for(let x of a){while(h.length>1&&cross(h.at(-2),h.at(-1),x)<=0)h.pop();h.push(x)}h.pop();return h};return hull(p).concat(hull([...p].reverse()))};
 const separated=(a,b)=>{for(let list of [a,b])for(let k=0;k<list.length;k++){let v=list[k],q=list[(k+1)%list.length],nx=q[1]-v[1],ny=v[0]-q[0],l=Math.hypot(nx,ny)||1;let proj=p=>(p[0]*nx+p[1]*ny)/l,aa=a.map(proj),bb=b.map(proj);if(Math.max(...aa)<=Math.min(...bb)+1||Math.max(...bb)<=Math.min(...aa)+1)return true}return false};
 const models=items.filter(i=>i.kind!=='die').map(i=>({i,p:outline(i)})),collisions=[];for(let j=0;j<models.length;j++){let a=models[j];if(a.i.zone!=='river')continue;for(let k=0;k<models.length;k++){if(k===j)continue;const b=models[k];if(b.i.zone==='river'&&(k<j||a.i.rel===b.i.rel))continue;if(!separated(a.p,b.p))collisions.push([a.i.rel,b.i.rel,b.i.zone||b.i.kind,j,k]);}}
 const pointInside=(p,path)=>{let u=null;for(let j=0;j<path.length;j++){const a=path[j],b=path[(j+1)%path.length],v=(b[0]-a[0])*(p[1]-a[1])-(b[1]-a[1])*(p[0]-a[0]);if(Math.abs(v)<.05)continue;if(u===null)u=v>0;else if(u!==(v>0))return false}return true};let sampleCount=0,coveredCount=0,centersCovered=0,centerHits=0;
for(let j=0;j<models.length;j++){const a=models[j];if(a.i.zone!=='river')continue;if(!separated(a.p,body))centerHits++;for(const u of [-.23,0,.23])for(const v of [-.24,0,.24]){const p=relP(world(a.i,a.i.w*u,a.i.d*v,a.i.h+.08)),cover=models.slice(j+1).some(b=>pointInside(p,b.p));sampleCount++;if(cover){coveredCount++;if(u===0&&v===0)centersCovered++}}}
can.dataset.layout=JSON.stringify({river:models.filter(x=>x.i.zone==='river').length,collisions,tile:d,normal:ownW,center:half,centerHits,faceSamples:sampleCount,coveredCount,centersCovered});
}
const hb=document.querySelectorAll('.hand-hit button');hits.forEach((r,j)=>{let el=hb[j];if(el){el.style.left=r[0]+'px';el.style.top=r[1]+'px';el.style.width=Math.max(1,r[2]-r[0])+'px';el.style.height=Math.max(1,r[3]-r[1])+'px';el.style.clipPath='polygon('+r[4].map(p=>((p[0]-r[0])/(r[2]-r[0])*100).toFixed(2)+'% '+((p[1]-r[1])/(r[3]-r[1])*100).toFixed(2)+'%').join(',')+')'}});can.dataset.ready='1'
}
window.JCTable={mount(can,s,sel,values){loadMaterials();if(obs)obs.disconnect();const l=s.game.last;const n=s.game.players.reduce((a,b)=>a+b.river.length,0),k=s.code+'-'+s.round;if(lastEvent===k&&lastEntry!==null&&n>lastEntry&&l)fly={who:l.seat,time:performance.now()};else if(lastEvent!==k)fly=null;lastEvent=k;lastEntry=n;live={can,s,sel,values};obs=new ResizeObserver(schedule);obs.observe(can);draw(live);schedule()}};
})();
