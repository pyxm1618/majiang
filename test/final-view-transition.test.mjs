import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const text = readFileSync(new URL('../public/client.js', import.meta.url), 'utf8');
const take = (from, to) => text.slice(text.indexOf(from), text.indexOf(to, text.indexOf(from)));
function harness() {
  let closed = 0, cleared = 0, opened = 0, html;
  let resolveLan;
  const lan = new Promise(resolve => { resolveLan = resolve; });
  const panel = {
    replaceChildren() { cleared++; html = ''; },
    set innerHTML(value) { opened++; html = value; },
    get innerHTML() { return html; },
    querySelector() { if (!sheet.open) throw new Error('Closed dialog must not be refreshed'); return null; },
  };
  const copy = {};
  const sheet = { open:true, close() { closed++; this.open = false; }, showModal() { this.open = true; } };
  const frame = { code:'654321', matchId:1, round:3, turnSeq:3, seq:1, phase:'play', game:{} };
  const ctx = {
    state:frame, panel, sheet, sheetEpoch:0, cred:null,
    $:selector=>selector==='#toast'?{classList:{remove(){}}}:selector==='#copy'?copy:null,
    render(){}, window:{JCAction:{observe(){}},JCTable:{stop(){}}},
    URL, location:{href:'http://127.0.0.1:48247/?room=654321'},
    fetch:()=>lan, toast(){}, AbortSignal, E:v=>String(v),
    navigator:{},
  };
  runInNewContext([
    take('function currentSheet(', "$('.x')"),
    take('function accept(', 'async function transact('),
    take('async function share()', 'function submitMove('),
  ].join('\n'), ctx);
  return {ctx, frame, resolveLan, stats:()=>({closed,cleared,opened})};
}

test('清零状态首次抵达关闭并清空旧记分牌，之后同场状态更新不关闭退出确认', () => {
  const { ctx, frame, stats } = harness();
  const final = {...frame, seq:2, turnSeq:3, matchFinal:true, phase:'result'};
  ctx.accept({state:final});
  assert.deepEqual(stats(),{closed:1,cleared:1,opened:0});
  assert.equal(ctx.sheetEpoch,1);
  assert.equal(ctx.currentSheet(0),false);
  ctx.sheet.open=true; // A new, intentional exit confirmation.
  ctx.accept({state:{...final,seq:3}});
  assert.equal(ctx.sheet.open,true);
  assert.equal(ctx.sheetEpoch,1);
  assert.equal(stats().closed,1);
});

test('老邀请请求在清零前启动，清零和开始新场后才返回也不得重新打开',async()=>{
  const {ctx,frame,resolveLan,stats}=harness();
  const pending=ctx.share();
  ctx.accept({state:{...frame,seq:2,matchFinal:true,phase:'result'}});
  ctx.accept({state:{...frame,seq:3,matchId:2,phase:'roll'}});
  assert.equal(ctx.currentSheet(0),false);
  resolveLan({ok:true,json:async()=>({addresses:['127.0.0.1']})});
  await pending;
  assert.equal(stats().opened,0);
  assert.equal(ctx.sheet.open,false);
});

test('他人退出后回到原房，旧异步邀请不能覆盖自己新打开的退出二次确认',async()=>{
  const {ctx,frame,resolveLan,stats}=harness();
  const pending=ctx.share();
  const oldEpoch=ctx.sheetEpoch;
  ctx.accept({state:{...frame,seq:2,round:0,matchId:2,phase:'lobby',game:undefined}});
  assert.equal(ctx.currentSheet(oldEpoch),false);
  ctx.modal('<h2>退出房间？</h2><button>确认退出</button>');
  ctx.accept({state:{...ctx.state,seq:3}}); // Normal lobby poll doesn't dismiss the new confirmation.
  resolveLan({ok:true,json:async()=>({addresses:['127.0.0.1']})});
  await pending;
  assert.equal(stats().opened,1);
  assert.equal(ctx.sheet.open,true);
  assert.match(ctx.panel.innerHTML,/确认退出/);
});

test('同一页面中较新的主动确认覆盖此前的等待请求；不阻止当前的正常邀请',async()=>{
  const {ctx,resolveLan,stats}=harness();
  const pending=ctx.share();
  ctx.modal('<h2>退出房间？</h2>');
  resolveLan({ok:true,json:async()=>({addresses:['127.0.0.1']})});
  await pending;
  assert.equal(stats().opened,1);
  assert.match(ctx.panel.innerHTML,/退出房间/);
  await ctx.share();
  assert.equal(stats().opened,2);
  assert.match(ctx.panel.innerHTML,/房号 654321/);
});
