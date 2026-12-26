/* Original lacquer-and-jade action controls and authoritative state feedback. This module never writes game state. */
(()=>{'use strict';
const names={peng:'碰',gang:'杠',hu:'胡',pass:'过',an:'暗杠',bu:'补杠',ting:'报听',discard:'出牌'},kinds={peng:'jade',gang:'amber',hu:'vermilion',pass:'skip',an:'amber',bu:'amber',ting:'indigo',discard:'lacquer'};
const esc=v=>String(v??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#39;');
let previousOffer='',lastFeedback=null,lastObserved=null,resetTimer;
const activeKey=s=>[s.code,s.round,s.turnSeq,s.seat].join(':');
const button=(k,label,subtitle,t=null,enabled=true)=>'<button type="button" class="jca jca-'+k+' tone-'+kinds[k]+(enabled?'':' jca-inactive')+'" data-k="action" data-act="'+k+'"'+(t===null?'':' data-t="'+t+'"')+(enabled?'':' disabled')+' aria-label="'+esc(names[k]+' '+subtitle)+'"><span class="jca-glint" aria-hidden="true"></span><span class="jca-name">'+label+'</span>'+(subtitle?'<span class="jca-detail">'+esc(subtitle)+'</span>':'')+'</button>';
function markup(s,own,acts,claim,selected,prompt){
 const sh=claim?.options||[];let buttons=[];
 if(sh.length){for(const k of sh)if(Object.hasOwn(names,k)&&['peng','gang','hu'].includes(k))buttons.push(button(k,names[k],k==='hu'?'立即胡牌':k==='gang'?tileNames[claim.t]:''));buttons.push(button('pass','过','放弃应牌'))}
 if(own&&acts){if(acts.hu)buttons.push(button('hu','胡','自摸'));for(const k of ['an','bu'])for(const t of acts[k])buttons.push(button(k,'杠',(k==='an'?'暗杠 · ':'补杠 · ')+tileNames[t],t));
  if(selected!==null&&Object.hasOwn(acts.ting,selected))buttons.push(button('ting','报听',tileNames[selected]));
  buttons.push(button('discard','出牌',selected===null?'先点选手牌':tileNames[selected],null,selected!==null));}
 const key=activeKey(s)+':'+buttons.map(b=>b.match(/data-act="([^"]+)/)?.[1]).join(',')+':'+String(selected);
 const fresh=key!==previousOffer;previousOffer=key;const mode=sh.length?'claim':own?'own':'wait';
 return '<div class="current-actions action-dock '+mode+' '+(buttons.length?'has-options':'idle')+'"><div class="jca-status"><span class="turnline" data-prompt="'+esc(prompt)+'"><i></i>'+prompt+'</span><div class="timemark"><div id="clock" class="clock"></div><small>秒</small></div></div><div class="jca-buttons '+(fresh&&buttons.length?'fresh':'')+'" aria-label="本回合操作">'+buttons.join('')+'</div></div>';
}
const changed=(a,b,pred)=>a?.findIndex((v,i)=>pred(v,b?.[i],i))??-1;
function derive(before,next){
 if(!before||!next||!before.game||!next.game||before.code!==next.code||before.round!==next.round||before.phase==='result'||before.seq===next.seq)return null;
 const a=before.game,b=next.game,p=b.players||[],old=a.players||[];
 if(next.phase==='result'&&b.result&&b.result.winner!==null)return {kind:'hu',seat:b.result.winner};
 if(next.phase!=='play'||before.phase!=='play')return null;
 if((b.kongs||0)>(a.kongs||0)){let seat=changed(p,old,(x,y)=>x.meld?.length>y?.meld?.length||x.meld?.some((m,j)=>m.kind!==y?.meld?.[j]?.kind));return {kind:'gang',seat:seat<0?b.turn:seat}}
 let seat=changed(p,old,(x,y)=>x.meld?.length>y?.meld?.length);if(seat>=0)return {kind:'peng',seat};
 seat=changed(p,old,(x,y)=>x.ting&&!y?.ting);if(seat>=0)return {kind:'ting',seat};
 if(p.reduce((s,v)=>s+v.river.length,0)>old.reduce((s,v)=>s+v.river.length,0))return {kind:'discard',seat:b.last?.seat};
 return null;
}
const sceneFx={hu:['胡','#f5d592','win'],gang:['杠','#f4ce88','gang'],peng:['碰','#d0efd1','peng'],ting:['报听','#d7ddf7','ting'],discard:['打出','#c9bb93','wood'],pass:['已过','#d3d0bf','pass']};
function decorate(s,ev){
 const box=document.querySelector('.jca-status');
 if(!box)return;
 const saved=box.querySelector('.jca-flash');if(saved)saved.remove();
 const [label,_,fx]=sceneFx[ev.kind],name=s.seats?.[ev.seat]?.name||'';
 if(ev.kind==='discard')return;
 const badge=document.createElement('span');badge.className='jca-flash flash-'+ev.kind;badge.setAttribute('role','status');badge.innerHTML='<strong>'+label+'</strong><small>'+esc(ev.seat===s.seat?'自己':name)+'</small>';
 box.prepend(badge);clearTimeout(resetTimer);resetTimer=setTimeout(()=>badge.remove(),800)
}
function observe(before,next){const ev=derive(before,next);if(!ev)return null;const key=activeKey(next)+':'+next.seq+':'+ev.kind;if(lastFeedback===key)return null;lastFeedback=key;lastObserved={seq:next.seq,code:next.code,kind:ev.kind};const info=sceneFx[ev.kind];if(ev.kind==='hu'){
 const art=document.querySelector('.winnerart');if(art){const node=document.createElement('span');node.className='jca-win-stamp';node.setAttribute('aria-label','胡牌');node.textContent='胡';art.append(node);setTimeout(()=>node.remove(),1300)}
 }else decorate(next,ev);
 // No feedback from player names/log strings, no optimistic win/meld cue.
 yuSound.click(info[2]);return ev.kind
}
function passAcknowledged(s){if(s?.phase==='play'&&!(lastObserved?.code===s.code&&lastObserved.seq===s.seq&&['peng','gang','ting','hu'].includes(lastObserved.kind))){decorate(s,{kind:'pass',seat:s.seat});yuSound.click('pass')}}
window.JCAction={markup,observe,derive,passAcknowledged};
})();
