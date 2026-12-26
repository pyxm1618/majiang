'use strict';
const $ = (s) => document.querySelector(s),
  app = $('#app'),
  sheet = $('#sheet'),
  panel = $('#panel');
const E = (s) =>
  String(s ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
const nameKey = 'jinchun.nickname',
  storeKey = 'jinchun.seat.v1',
  roomCode = new URL(location.href).searchParams.get('room');
const ruleName = { courtyard: '自摸不翻', classic: '榆次麻将' };
let state,
  selected = null,
  selectedIndex = -1,
  busy = false,
  polling = false,
  timer,
  toastTimer,
  network = '已连接';
function storedSeat(code) {
  const raw = code ? localStorage.getItem(storeKey + '.' + code) : sessionStorage.getItem(storeKey);
  if (!raw) return null;
  try {
    const seat = JSON.parse(raw);
    if (/^\d{6}$/.test(seat?.code) && (!code || code === seat.code) && seat.token) return seat;
  } catch {
    toast('本机座位记录损坏，请重新入座');
  }
  return null;
}
const soloEntry = new URL(location.href).searchParams.has('solo');
let cred = soloEntry ? null : storedSeat(roomCode);
function toast(s) {
  const box = $('#toast');
  box.textContent = s;
  (sheet.open ? sheet : document.body).append(box);
  box.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => box.classList.remove('show'), 2600);
}
function modal(html) {
  panel.innerHTML = html;
  if (!sheet.open) sheet.showModal();
  panel.scrollTop = 0;
}
function closeSheet() {
  sheet.close();
}
$('.x').onclick = closeSheet;
sheet.onclick = (e) => {
  if (e.target === sheet) closeSheet();
};
const symbols = {
  rules:
    'M12 7C8 4 5 4 2 5v14c3-1 6-1 10 2 4-3 7-3 10-2V5c-3-1-6-1-10 2v14M6 9l2 .6M16 9.6l2-.6M6 13l2 .6M16 13.6l2-.6',
  audio: 'M3 9h4l5-5v16l-5-5H3zM16 8q4 4 0 8M19 5q7 7 0 14',
  mute: 'M3 9h4l5-5v16l-5-5H3zM16 9l6 6M16 15l6-6',
  back: 'M10 5l-8 7 8 7v-4c6-1 9-1 12 4-1-9-5-10-12-10z',
  tiles: 'M5 5L3 6v13l11 2 1-2M9 2h11v15H9zM14.5 7a2 2 0 1 0 .01 0',
  share: 'M9 9V4h12v12h-5M3 9h12v12H3z',
  expand: 'M9 3H3v6M15 3h6v6M21 15v6h-6M9 21H3v-6',
};
function icon(k) {
  return `<svg aria-hidden="true" viewBox="0 0 24 24"><path d="${symbols[k]}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"/></svg>`;
}
function tool(k, label, sign = k) {
  return `<button class="tool" data-k="${k}" title="${label}" aria-label="${label}">${icon(sign)}</button>`;
}
function toolsBar() {
  return `<nav>${tool('rules', '房规与计分') + tool('audio', '声音设置', yuSound.on() ? 'audio' : 'mute') + (document.fullscreenEnabled ? tool('expand', '切换全屏') : '')}</nav>`;
}
function portrait(i, cl = '') {
  return `<span class="portrait p${i} ${cl}" aria-hidden="true"></span>`;
}
const face = (t, cl = '') => `<span title="${E(tileNames[t] || '扣牌')}" class="tile ${cl}">${tileFace(t)}</span>`;
function ginkgo() {
  return (
    '<div class="ginkgo" aria-hidden="true">' +
    Array.from(
      { length: 17 },
      (_, i) =>
        `<i style="left:${(i * 37) % 104}%;animation-delay:-${i * 2.53}s;animation-duration:${8 + (i % 7)}s;--size:${6 + (i % 6) * 2}px"></i>`,
    ).join('') +
    '</div>'
  );
}
function lobby() {
  app.className = 'foyer';
  app.innerHTML = `<div class="panorama"></div>${ginkgo()}
 <header><div class="club"><img src="/mark.svg" alt="">晋椿雀馆</div>${toolsBar()}</header>
 <section class="modes">
  <h1>榆次麻将</h1>
  <div class="subtitle">四人好友场</div>
  <button class="plaque create" data-k="createDialog"><strong>创建房间</strong></button>
  <button class="plaque join" data-k="joinDialog"><strong>加入房间</strong></button>
  <button class="solo" data-k="solo">${icon('tiles')}单人试打</button>
 </section>
 <footer><small>仅供娱乐 · 积分不可兑换</small>
 <div><button data-k="catalog">${icon('tiles')}牌面图鉴</button><button data-k="rules">${icon('rules')}房规与计分</button></div></footer>`;
}
function solo() {
  modal(`<h2>单人试打</h2><form id="entry">
 <label class="field">你的昵称<input id="nick" maxlength="12" autocomplete="nickname" value="${E(localStorage.getItem(nameKey))}" placeholder="输入昵称"></label>
 <p>你坐一席，另外三席由电脑陪练。按默认榆次规则随机发牌，可随时离开。好友房仍只限四位真人。</p>
 <button class="gold" type="submit">开始试打</button></form>`);
  $('#entry').onsubmit = async (e) => {
    e.preventDefault();
    if (busy) return;
    const name = $('#nick').value.trim() || '牌友';
    localStorage.setItem(nameKey, name);
    await transact('practice', { name }, true);
  };
}
function form(mode) {
  const create = mode === 'create';
  modal(`<h2>${create ? '创建房间' : '加入房间'}</h2>
 <form id="entry">
 <label class="field">你的昵称<input id="nick" maxlength="12" autocomplete="nickname" value="${E(localStorage.getItem(nameKey))}" placeholder="输入昵称"></label>
 ${
   create
     ? `<label class="field">计分方式<select id="preset"><option value="classic">榆次麻将 · 默认</option><option value="courtyard">其他房规 · 自摸不翻</option></select></label>
 <p id="variant"></p>
 <label class="check"><input type="checkbox" id="strict">只许边、坎、单吊胡</label>
 <p>四位真人入座，每人 100 点。有人清零时，本场结束。</p>`
     : `<label class="field">六位房号<input id="code" required inputmode="numeric" pattern="[0-9]{6}" maxlength="6" placeholder="输入好友分享的房号" value="${/^\d{6}$/.test(roomCode) ? roomCode : ''}"></label>`
 }
 <button class="gold" type="submit">${create ? '创建房间' : '入座'}</button></form>`);
  if (create) {
    const preset = $('#preset');
    preset.onchange = () =>
      ($('#variant').textContent =
        preset.value === 'classic'
          ? '缺门报听，听后不碰不杠。自摸翻倍，庄闲按点数表计分。'
          : '听后可暗杠，听口不能变。自摸不翻，庄胡加两点，杠开翻倍。');
    preset.onchange();
  }
  $('#entry').onsubmit = async (e) => {
    e.preventDefault();
    if (busy) return;
    const name = $('#nick').value.trim() || '牌友';
    localStorage.setItem(nameKey, name);
    if (!create) {
      const code = $('#code').value,
        old = storedSeat(code);
      if (old) {
        cred = old;
        closeSheet();
        await poll();
        return;
      }
      await transact('join', { name, code }, true);
    } else await transact('create', { name, cfg: { preset: $('#preset').value, strict: $('#strict').checked } }, true);
  };
}
function catalog() {
  modal(`<h2>牌面图鉴</h2><p>点击任意一张，放大牌面并试听普通话报牌。</p>
 <div class="specimen">${face(9)}<strong>一筒</strong></div>
 <div class="catalog">${tileNames.map((n, i) => `<button data-k="sample" data-t="${i}" aria-label="${n}">${face(i)}</button>`).join('')}</div>`);
}
function ruleSheet() {
  const cfg = state?.cfg;
  modal(`<h2>房规与计分</h2>
 <p>${cfg ? `本桌采用${ruleName[cfg.preset]}，${cfg.strict ? '只许边、坎、单吊胡' : '边、坎、单吊加分，也可以两面胡'}。` : '默认采用榆次麻将点数表。建房时可另选计分方式和单口限制。'}</p>
 <button class="glass" data-k="scoresheet">查36行点数表</button>
 <h3>先缺门，再报听</h3>
 <p>136 张，无花。万、筒、条至少缺一门，包括碰和杠的牌。风牌和中发白不算一门。逆时针出牌，可以碰、杠，不能吃。</p>
 <p>选中要扣下的牌，点「报听」上架。扣下的第一张没人可以应牌。先报听才能胡，听后只能打出刚摸到的牌。</p>
 <div class="examples">${[
   ['边张', 0, 1, 2],
   ['坎张', 12, 14, 13],
   ['单吊', 31, null, 31],
 ]
   .map(
     ([label, x, y, t]) =>
       `<div><b>${label}</b>${face(x)}${y === null ? '' : face(y)}<small>仅等</small>${face(t)}</div>`,
   )
   .join('')}</div>
 <p>边、坎、吊只算其中一项。可胡多种牌就不计单口。勾选单口限制后，其他听口不能报听。</p>
 <h3>应牌和轮庄</h3>
 <p>胡优先于杠、碰。多人胡时，出牌人逆时针下家优先。只可抢补杠。过胡后本盘不能再胡。过碰后，摸牌前不能再碰同一张。应牌 15 秒、出牌 60 秒仅作提醒，超时仍等本人。断线后用原浏览器重进原房，12 小时没操作房间会过期。</p>
 <p>首庄随机，庄赢连庄，闲赢轮庄。无杠或一杠留七墩，之后每杠多留一墩，尾部单张另留。荒庄不计分，无杠连庄，有杠轮庄。</p>
 <h3>榆次麻将</h3>
 <p>听后不碰不杠，自摸翻倍。已听点炮由三家分付，未听点炮或抢补杠由一人包付。赢家明杠每家另加 1 点、暗杠 2 点。闭门自摸计门清，按本桌点数表取分高的一项。凑色系列暂只查表，不自动按凑色加分。</p>
 <h3>其他房规</h3>
 <p>听后只许不改变听口的暗杠。平胡 2，门清、断幺、单口各加 1。碰碰 5、七对 7、清一色或一条龙 10、字一色或龙套龙 20，大小牌取高。庄胡加 2，自摸不翻，杠上开花翻倍。</p>
 <p>每人初始 100 点，最多付出自己的余额。有人清零时全场结束，原桌四席同意可重开。</p>`);
}
async function scores() {
  const { SCOREBOOK } = await import('/scorebook.js');
  modal(
    `<h2>榆次点数表</h2><p>闲点、闲摸依次为两闲与庄家各付的点数。庄点、庄摸为每家应付。25 行自动计分，标「查表」的 9 行凑色暂不判定。2 行风吊与风碰重合时取高。</p><div class="chart-scroll"><table><thead><tr>${['牌型', '闲点', '庄点', '大包', '包庄', '闲摸', '庄摸'].map((x) => `<th>${x}</th>`).join('')}</tr></thead><tbody>${Object.entries(
      SCOREBOOK,
    )
      .map(
        ([id, [group, label, ...cells]]) =>
          `<tr><th>${E(label)}${id.startsWith('mix') ? ' · 查表' : ''}</th>${cells.map((x) => `<td>${Array.isArray(x) ? x.join('/') : x}</td>`).join('')}</tr>`,
      )
      .join('')}</tbody></table></div><button class="glass" data-k="rules">返回房规</button>`,
  );
}

function audioSheet() {
  modal(`<h2>声音设置</h2>
 ${Object.entries({ music: '庭院配乐', fx: '牌桌音效', voice: '普通话报牌' })
   .map(
     ([k, label]) =>
       `<label class="audiofield">${label}<input type="range" id="${k}-slider" min="0" max="100" value="${yuSound.level(k)}"><output>${yuSound.level(k)}</output></label>`,
   )
   .join('')}
 <label class="field">普通话音色<select id="speaker"></select></label>
 <p id="voice-note"></p>
 <div class="voice-samples">${['九筒', '碰', '杠', '胡了', '自摸', '荒庄'].map((n) => `<button data-k="listen" data-call="${n}">${n}</button>`).join('')}</div>
 <div class="doors">
 <button class="gold" id="music-toggle">${yuSound.on() ? '全部静音' : '开启声音'}</button></div>`);
  function populate() {
    const select = $('#speaker');
    if (!select) return;
    const voices = yuSound.voices();
    select.innerHTML = voices.map((v) => `<option value="${E(v.voiceURI)}">${E(v.name)}</option>`).join('');
    select.disabled = !voices.length;
    select.value = yuSound.speaker()?.voiceURI || '';
    $('#voice-note').textContent = voices.length
      ? '点击下方牌名或动作试听。暗扣牌和暗杠不报牌名。'
      : '未找到普通话语音，请在系统语音设置中安装普通话音色。';
  }
  populate();
  if (window.speechSynthesis) {
    speechSynthesis.addEventListener('voiceschanged', populate);
    sheet.addEventListener('close', () => speechSynthesis.removeEventListener('voiceschanged', populate), {
      once: true,
    });
  }
  $('#speaker').onchange = (e) => {
    yuSound.speaker(e.target.value);
    yuSound.speak('一万');
  };
  for (const k of ['music', 'fx', 'voice']) {
    const slider = $('#' + k + '-slider');
    slider.oninput = () => {
      yuSound.level(k, +slider.value);
      slider.nextElementSibling.value = slider.value;
    };
    if (k === 'fx') slider.onchange = () => yuSound.click('wood');
    if (k === 'voice') slider.onchange = () => yuSound.speak('五条');
  }
  $('#music-toggle').onclick = (e) => {
    const on = yuSound.toggle();
    e.target.textContent = on ? '全部静音' : '开启声音';
    const button = $('[data-k="audio"]');
    if (button) button.innerHTML = icon(on ? 'audio' : 'mute');
  };
}
function waiting() {
  const s = state,
    host = s.host === s.seat,
    filled = s.seats.filter(Boolean).length;
  const canStart = s.seats.every((p, i) => p && (i === s.host || p.ready));
  app.className = 'waiting';
  app.innerHTML = `<header><div class="roomtitle">${tool('leave', '退出房间', 'back')} 好友场</div>
 <button class="roomcode" data-k="share" title="邀请朋友">房号 <strong>${s.code}</strong>${icon('share')}</button>${toolsBar()}</header>
 <section class="room-grid">
 <div class="seatlist">${s.seats
   .map((p, i) =>
     p
       ? `<article class="guest">
 ${portrait(i)}
 ${i === s.host ? '<b class="host">房主</b>' : ''}
 ${p.ready || i === s.host ? '<span class="ready">已准备</span>' : '<span class="pending">等待准备</span>'}
 <div class="guestfoot">${i === s.seat ? '<em>我</em>' : ''}<b>${E(p.name)}</b></div></article>`
       : `<button class="guest empty" data-k="share"><span>＋</span>邀请入座</button>`,
   )
   .join('')}</div>
 <aside><h3>${ruleName[s.cfg.preset]}</h3>
 <dl><dt>人数</dt><dd>${filled} / 4</dd><dt>初始积分</dt><dd>100 点</dd><dt>报听</dt><dd>缺一门</dd><dt>胡牌</dt><dd>${s.cfg.strict ? '限单口' : '不限单口'}</dd><dt>本场结束</dt><dd>有人清零</dd></dl>
 <button class="glass" data-k="rules">详细房规</button></aside>
 </section>
 <div class="doors">${filled < 4 ? '<button class="glass" data-k="share">邀请好友</button>' : ''}
 ${host ? `<button class="gold" data-k="start" ${canStart ? '' : 'disabled'}>开始对局</button>` : `<button class="gold" data-k="ready">${s.seats[s.seat].ready ? '取消准备' : '准备'}</button>`}</div>`;
}
function badge(s, rel) {
  const i = (s.seat + rel) % 4,
    v = s.seats[i],
    g = s.game,
    p = g.players[i],
    active = !g.claims ? g.turn === i : !rel && g.claims.options.length;
  return `<div class="opbadge rel${rel}${active ? ' active' : ''}" aria-label="${E(v.name)}，${v.wind}家，手牌${p.n}张，积分${v.score}">
 ${portrait(i)}<i class="wind ${i === g.dealer ? 'banker' : ''}">${v.wind}</i>
 <b>${E(v.name)}${v.bot ? '<i class="cpu">电脑</i>' : ''}</b><small>${v.score}</small>${p.ting ? '<em>听</em>' : ''}</div>`;
}
function play() {
  const s = state,
    g = s.game,
    me = g.players[s.seat],
    acts = g.actions,
    claim = g.claims,
    own = !!acts,
    all = [...me.tiles].sort((a, b) => a - b);
  if (g.drawn != null && own) {
    const j = all.indexOf(g.drawn);
    if (j >= 0) {
      all.splice(j, 1);
      all.push(g.drawn);
    }
  }
  if (!acts?.discards.includes(selected)) selected = null;
  const options = claim?.options || [];
  const prompt = options.length
    ? `${claim.rob ? '可抢杠' : '应牌'} · ${tileNames[claim.t]}`
    : claim
      ? '等待应牌'
      : own
        ? acts.hu
          ? '可自摸'
          : me.ting
            ? '请打出摸牌'
            : selected === null
              ? '轮到你了'
              : tileNames[selected]
        : '等待' + E(s.seats[g.turn].name) + '出牌';
  const ws = me.ting ? me.ws : acts?.ting[selected];
  const waits = ws?.length
    ? `<div class="listening"><b>${me.dead ? '本局已过胡' : me.ting ? '已听' : '报听后'}</b>${!me.dead ? ws.map((t) => face(t)).join('') : ''}</div>`
    : '';
  if (!$('#world')) {
    app.className = 'tablepage';
    app.innerHTML = `<section class="stage3">
  <canvas id="world"></canvas>
  ${s.practice ? '<button class="table-info" data-k="quit"><b>单人试打</b><small>退出试打</small></button>' : `<button class="table-info" data-k="share"><b>榆次麻将</b><small>房号 ${s.code}</small></button>`}${toolsBar()}
  <div class="players"></div><div class="hand-hit"></div><div class="decisions"></div>
  <span class="signal" role="status">已连接</span></section>`;
  }
  const can = $('#world'),
    hand = $('.hand-hit');
  if (can.dataset.seq !== String(s.seq)) {
    can.dataset.seq = s.seq;
    can.setAttribute('aria-label', '四人牌桌，当前剩 ' + g.left + ' 张');
    $('.players').innerHTML = [0, 1, 2, 3].map((rel) => badge(s, rel)).join('');
    hand.innerHTML = all
      .map((t, j) => {
        const allowed = own && acts.discards.includes(t) && (!me.ting || j === all.length - 1);
        return `<button aria-label="${tileNames[t]}" data-k="tile" data-index="${j}" data-t="${t}" ${allowed ? '' : 'disabled'}></button>`;
      })
      .join('');
  }
  const choice = selected === null ? -1 : selectedIndex;
  for (const el of hand.children) el.setAttribute('aria-pressed', String(+el.dataset.index === choice));
  $('.decisions').innerHTML = waits + window.JCAction.markup(s, own, acts, claim, selected, prompt);
  window.JCTable.mount(can, s, choice, all);
}
function result() {
  const s = state,
    g = s.game,
    w = g.result,
    done = s.matchFinal,
    canRematch = s.seats.every(Boolean),
    host = s.host === s.seat;
  const winner = w.winner,
    type = winner === null ? '荒庄' : w.title.slice(w.players[winner].length + 3).replace('点和', '点胡');
  const tiles = winner === null ? [] : [...g.players[winner].tiles].sort((a, b) => a - b);
  if (winner !== null && w.source === null) tiles.splice(tiles.indexOf(w.tile), 1);
  const score = (v) => (v > 0 ? '+' + v : v);
  app.className = 'resultpage';
  const ready = s.seats.every((p, i) => p && (i === s.host || p.ready));
  const pending = s.seats.filter((p, i) => p && i !== s.host && !p.ready).length;
  const playerState = (i) => {
    if (!s.seats[i]) return '已离开';
    if (s.practice || !canRematch) return '';
    if (i === s.host) return '房主';
    return s.seats[i].ready ? (done ? '已同意' : '已准备') : done ? '待同意' : '待准备';
  };
  const buttons = done
    ? !canRematch
      ? '<button class="gold" data-k="leave">返回大厅</button>'
      : `<button class="glass" data-k="leave">离开</button>${host ? `<button class="gold" data-k="restart" ${ready ? '' : 'disabled'}>原桌重开</button>` : `<button class="gold" data-k="rematch">${s.seats[s.seat]?.ready ? '取消同意' : '同意重开'}</button>`}`
    : host
      ? `<button class="gold" data-k="start" ${ready ? '' : 'disabled'}>下一局</button>`
      : `<button class="gold" data-k="ready">${s.seats[s.seat]?.ready ? '取消准备' : '下一局准备'}</button>`;
  app.innerHTML = `<section class="results">
 <div class="winnerart">${winner === null ? '' : portrait(winner)}<h1>${E(type)}</h1>${winner === null ? '' : `<strong>${E(w.players[winner])}</strong>`}</div>
 <div class="receipt">
 <div class="result-title"><h2>${done ? '本场结算' : '第 ' + s.round + ' 局'}</h2><b>我的积分 <strong>${score(w.delta[s.seat])}</strong></b></div>
 ${
   winner !== null
     ? `<div class="winning">${g.players[winner].meld
         .map(
           (m) =>
             `<span>${Array(m.kind === 'peng' ? 3 : 4)
               .fill(face(m.t))
               .join('')}</span>`,
         )
         .join('')}${tiles.map((t) => face(t)).join('')}${face(w.tile, 'recent')}</div>`
     : ''
 }
 <div class="fan">${w.items.map(([k, v]) => `<span>${E(k)} <b>${E(v)}</b></span>`).join('')}</div>
 <p>${E(w.note)}${w.source != null ? ' · 来自 ' + E(w.players[w.source]) : ''}</p>
 ${done ? `<p>清零 · ${w.zeroSeats.map((i) => E(w.players[i])).join('、')}　合计 ${w.total} 点</p>` : ''}
 ${w.nominal?.some((v, i) => v !== w.delta[i]) ? `<p>余额封顶，赢家应收 ${w.nominal[winner]} 点，实收 ${w.delta[winner]} 点。</p>` : ''}
 <div class="scores">${w.after
   .map((v, i) => i)
   .sort((a, b) => (done ? w.ranks[a] - w.ranks[b] : a - b))
   .map(
     (i) =>
       `<div class="${winner === i ? 'won' : ''}">${portrait(i)}<b>${E((done ? '第' + w.ranks[i] + '名 · ' : '') + w.players[i])}</b>
 <small>${[i === s.seat ? '我' : '', winner === i ? '赢家' : '', i === g.dealer ? '庄家' : '', playerState(i)].filter(Boolean).join(' · ')}</small>
 <span>余额 ${w.after[i]}${w.nominal[i] !== w.delta[i] ? ' · 应' + (w.nominal[i] > 0 ? '收' : '付') + Math.abs(w.nominal[i]) : ''}</span>
 <strong>${score(w.delta[i])}</strong></div>`,
   )
   .join('')}</div>
 ${done && !canRematch ? '<p role="status">已有牌友离席，原桌不能重开。</p>' : ''}
 ${!s.practice && canRematch ? `<p class="prepare-note" role="status">${pending ? '等待 ' + pending + ' 位牌友' + (done ? '同意重开' : '准备') : host ? '牌友已就绪，可以开局' : '已准备，等待房主开局'}</p>` : ''}
 <div class="doors">${s.practice && !done ? '<button class="glass" data-k="leave">离开试打</button>' : ''}${buttons}</div></div></section>`;
}
function render() {
  if (!state) return lobby();
  if (state.phase === 'lobby') waiting();
  else if (state.phase === 'play') play();
  else if (state.phase === 'result') {
    window.JCTable.stop();
    result();
  } else reset();
  clock();
}

function clock() {
  const c = $('#clock');
  app.classList.toggle('offline', network === '重连中');
  const connection = $('.signal');
  if (connection && connection.textContent !== network) connection.textContent = network;
  if (!c || !state?.game) return;
  const sec = Math.max(0, Math.ceil((state.game.due - Date.now()) / 1000));
  c.textContent = sec || '等待';
  c.classList.toggle('urgent', sec > 0 && sec <= 10);
}
setInterval(clock, 400);
async function api(op, b) {
  if (op === 'act' && state) b = { matchId: state.matchId, round: state.round, ...b };
  const get = op === 'state';
  const url =
    '/api/' +
    op +
    (get
      ? '?code=' +
        encodeURIComponent(cred.code) +
        '&since=' +
        (state?.seq || 0) +
        (state && !state.practice && !document.hidden ? '&wait=1' : '')
      : '');
  const res = await fetch(url, {
    method: get ? 'GET' : 'POST',
    cache: 'no-store',
    headers: { 'content-type': 'application/json', ...(cred?.token ? { authorization: 'Bearer ' + cred.token } : {}) },
    ...(get ? {} : { body: JSON.stringify(b) }),
    signal: AbortSignal.timeout(9500),
  });
  if (res.status === 204) return null;
  let v;
  try {
    v = await res.json();
  } catch {
    throw Error('连接未建立');
  }
  if (!res.ok) {
    let e = Error(v.error || '请求失败');
    e.status = res.status;
    throw e;
  }
  return v;
}
function accept(v, fresh = false) {
  if (!v?.state) return;
  if (state && v.state.code === state.code && v.state.seq <= state.seq) return;
  const before = state;
  state = v.state;
  if (before?.turnSeq !== state.turnSeq) {
    selected = null;
    selectedIndex = -1;
    if ($('#confirm-pass')) closeSheet();
  }
  if (v.token) cred = { token: v.token, code: state.code };
  if (!before && cred) {
    sessionStorage.setItem(storeKey, JSON.stringify(cred));
    localStorage.setItem(storeKey + '.' + cred.code, JSON.stringify(cred));
    const u = new URL(location.href);
    u.searchParams.delete('solo');
    u.searchParams.set('room', state.code);
    history.replaceState(null, '', u);
  }
  if (fresh) closeSheet();
  render();
  if (fresh && state.practice) yuSound.event('deal', '开局');
  else window.JCAction.observe(before, state);
}
async function transact(op, b, fresh = false) {
  if (busy) return;
  busy = true;
  try {
    const v = await api(op, b);
    accept(v, fresh);
    if (op === 'act' && b?.type === 'pass' && v?.state) window.JCAction.passAcknowledged(state);
    network = '已连接';
    queue(220);
  } catch (e) {
    if(!e.status)network='重连中';
    toast(e.status ? e.message : '网络中断，正在核对桌面');
    queue(150);
  } finally {
    busy = false;
  }
}
function queue(delay) {
  clearTimeout(timer);
  if (cred) timer = setTimeout(poll, delay);
}
async function poll() {
  if (!cred || polling || busy) {
    queue(350);
    return;
  }
  polling = true;
  const seat = cred;
  try {
    const v = await api('state');
    if (cred !== seat) return;
    network = '已连接';
    if (v) {
      if (!state && v.state?.migrationNote) toast(v.state.migrationNote);
      accept(v);
    }
  } catch (e) {
    if (cred !== seat) return;
    if ([403, 404, 410].includes(e.status)) {
      reset();
      toast(e.status === 410 ? e.message : '原座位已失效，请重新入座');
    } else {
      if (network !== '重连中') toast('正在重连，保留原座位');
      network = '重连中';
    }
  } finally {
    polling = false;
    queue(document.hidden ? 4500 : network === '重连中' ? 1300 : state?.phase === 'play' ? 330 : 850);
  }
}
function reset() {
  window.JCTable.stop();
  clearTimeout(timer);
  if (cred) localStorage.removeItem(storeKey + '.' + cred.code);
  cred = null;
  state = null;
  selected = null;
  network = '已连接';
  sessionStorage.removeItem(storeKey);
  const u = new URL(location.href);
  u.searchParams.delete('room');
  history.replaceState(null, '', u);
  closeSheet();
  lobby();
}
async function share() {
  const u = new URL(location.href);
  u.search = '';
  u.searchParams.set('room', state.code);
  let local = ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname);
  if (local) {
    const current = state.code;
    try {
      const res = await fetch('/api/lan', { signal: AbortSignal.timeout(1400) });
      if (res.ok) {
        const { addresses } = await res.json();
        if (Array.isArray(addresses) && addresses.length) {
          u.hostname = addresses[0];
          local = false;
        }
      }
    } catch {
      toast('未能获取局域网地址，可复制房号');
    }
    if (state?.code !== current) return;
  }
  const text = '晋椿雀馆 · 榆次麻将，房号 ' + state.code + '\n' + u.href;
  modal(`<h2>房号 ${state.code}</h2>${local ? '<p>当前是本机地址，朋友无法直接打开。请让朋友使用启动窗口里的局域网地址，再输入上面的房号。</p>' : `<p>${u.protocol === 'http:' ? '请连接同一局域网。' : ''}朋友打开链接后，输入昵称即可入座。</p><input readonly class="shareurl" value="${E(u.href)}">`}
 <button class="gold" id="copy">${local ? '复制房号' : '复制邀请'}</button>`);
  $('#copy').onclick = async () => {
    try {
      await navigator.clipboard.writeText(local ? state.code : text);
      toast(local ? '房号已复制' : '邀请已复制');
    } catch {
      const input = $('.shareurl');
      if (input) input.select();
      toast(input ? '请长按复制链接' : '请记下上方六位房号');
    }
  };
}
function submitMove(type, tile) {
  const payload = { code: state.code, type, tile, turn: state.turnSeq };
  if (
    (type === 'pass' && state.game.claims?.options.includes('hu')) ||
    (type === 'discard' && state.game.actions?.hu)
  ) {
    modal(`<h2>放弃胡牌</h2><p>现在可以胡牌。${type === 'pass' ? '过牌' : '打出这张牌'}后，本盘不能再胡。</p>
  <div class="doors"><button class="glass" id="confirm-pass">确认放弃</button><button class="gold" data-k="back">再想想</button></div>`);
    $('#confirm-pass').onclick = () => {
      closeSheet();
      transact('act', payload);
    };
    return;
  }
  return transact('act', payload);
}
document.addEventListener('click', async (e) => {
  const el = e.target.closest('[data-k]');
  if (!el || el.disabled) return;
  const k = el.dataset.k;
  yuSound.start();
  switch (k) {
    case 'audio':
      audioSheet();
      return;
    case 'listen':
      if (!yuSound.on() || !yuSound.level('voice')) toast('请先开启报牌声音');
      else yuSound.speak(el.dataset.call);
      return;
    case 'expand':
      try {
        if (document.fullscreenElement) await document.exitFullscreen();
        else await document.documentElement.requestFullscreen();
      } catch {
        toast('当前浏览器无法切换全屏');
      }
      return;
    case 'scoresheet':
      try {
        await scores();
      } catch {
        toast('牌表未加载，请重试');
      }
      return;
    case 'rules':
      ruleSheet();
      return;
    case 'catalog':
      catalog();
      return;
    case 'sample': {
      const t = +el.dataset.t;
      $('.specimen').innerHTML = face(t) + '<strong>' + tileNames[t] + '</strong>';
      yuSound.click('tap');
      yuSound.speak(tileNames[t]);
      return;
    }
    case 'solo':
      solo();
      return;
    case 'quit':
      modal(
        '<h2>退出试打</h2><p>结束这次单人试打并返回大厅？</p><div class="doors"><button class="glass" data-k="back">继续打牌</button><button class="gold" data-k="leave">退出试打</button></div>',
      );
      return;
    case 'createDialog':
    case 'joinDialog':
      if (cred && !state) {
        toast('正在恢复座位');
        return;
      }
      form(k === 'createDialog' ? 'create' : 'join');
      return;
    case 'share':
      share();
      return;
    case 'back':
      closeSheet();
      return;
    case 'leave':
      if (busy) return;
      busy = true;
      try {
        await api('act', { code: state.code, type: 'leave' });
        reset();
      } catch (err) {
        toast(err.message);
      } finally {
        busy = false;
      }
      return;
    case 'tile': {
      if (busy) return;
      const t = +el.dataset.t,
        j = +el.dataset.index;
      if (t === selected && selectedIndex === j) await submitMove('discard', t);
      else {
        selected = t;
        selectedIndex = j;
        yuSound.click('tap');
        play();
        clock();
        if (e.detail === 0)
          document.querySelector('.hand-hit button[data-index="' + j + '"]')?.focus({ preventScroll: true });
      }
      return;
    }
    case 'action':
      await submitMove(el.dataset.act, el.dataset.t === undefined ? selected : +el.dataset.t);
      return;
    case 'start':
    case 'ready':
    case 'rematch':
    case 'restart':
      await transact('act', { code: state.code, type: k, on: !state.seats[state.seat].ready });
      return;
  }
});
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && cred) queue(0);
});
window.addEventListener('online', () => queue(0));
window.addEventListener('offline', () => {
  if (cred) {
    network = '重连中';
    clock();
  }
});
lobby();
if (soloEntry) solo();
else if (cred) poll();
else if (/^\d{6}$/.test(roomCode || '')) form('join');
