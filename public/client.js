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
  lastRoomKey = storeKey + '.lastRoom',
  roomCode = new URL(location.href).searchParams.get('room');

let serverOffset = 0;
// A dialog request owns a version until a newer dialog or page transition supersedes it.
let sheetEpoch = 0;
let state,
  selected = null,
  selectedIndex = -1,
  busy = false,
  polling = false,
  timer,
  toastTimer,
  reconnecting = false;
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
// This public display ID never authorizes access to a seat.
const visitorKey = 'yu.visitor.v1';
let guestId = localStorage.getItem(visitorKey);
if (!/^Q[0-9A-F]{10}$/.test(guestId)) {
  const bytes = crypto.getRandomValues(new Uint8Array(5));
  guestId = 'Q' + Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('').toUpperCase();
  localStorage.setItem(visitorKey, guestId);
}
function visitorCard() {
  const avatar = state?.seats[state.seat]?.avatar ?? chosenAvatar();
  return `<div class="visitor-id"><button class="visitor-avatar" data-k="avatars" type="button" title="更换头像" aria-label="更换头像"><span class="portrait p${avatar}" aria-hidden="true"></span><span class="avatar-edit" aria-hidden="true">换</span></button><span>访客 ID　${guestId}</span></div>`;
}
function toast(s) {
  const box = $('#toast');
  box.textContent = s;
  (sheet.open ? sheet : document.body).append(box);
  box.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => box.classList.remove('show'), 2600);
}
function currentSheet(epoch) {
  return epoch === sheetEpoch && !state?.matchFinal;
}
function modal(html) {
  sheetEpoch++;
  panel.innerHTML = html;
  if (!sheet.open) sheet.showModal();
  panel.scrollTop = 0;
}
function closeSheet() {
  sheetEpoch++;
  sheet.close();
}
sheet.oncancel = e => { e.preventDefault(); closeSheet(); };
$('.x').onclick = closeSheet;
sheet.onclick = (e) => {
  if (e.target === sheet) closeSheet();
};
const symbols = {
  settings:
    'M3 6h4m5 0h9M3 12h10m5 0h3M3 18h3m5 0h10 M12 6a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0 M18 12a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0 M11 18a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0',
  roomVoice: 'M9 5a3 3 0 1 1 6 0v6a3 3 0 0 1-6 0zM5 10v1a7 7 0 0 0 14 0v-1M12 18v4m-4 0h8',
  rules:
    'M12 7C8 4 5 4 2 5v14c3-1 6-1 10 2 4-3 7-3 10-2V5c-3-1-6-1-10 2v14M6 9l2 .6M16 9.6l2-.6M6 13l2 .6M16 13.6l2-.6',
  audio: 'M3 9h4l5-5v16l-5-5H3zM16 8q4 4 0 8M19 5q7 7 0 14',
  mute: 'M3 9h4l5-5v16l-5-5H3zM16 9l6 6M16 15l6-6',
  back: 'M10 5l-8 7 8 7v-4c6-1 9-1 12 4-1-9-5-10-12-10z',
  tiles: 'M5 5L3 6v13l11 2 1-2M9 2h11v15H9zM14.5 7a2 2 0 1 0 .01 0',
  share: 'M9 9V4h12v12h-5M3 9h12v12H3z',
  ledger: 'M5 3h14v18l-3-2-4 2-4-2-3 2V3zM9 8h6M9 12h6M9 16h3',
};
function icon(k) {
  return `<svg aria-hidden="true" viewBox="0 0 24 24"><path d="${symbols[k]}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"/></svg>`;
}
function tool(k, label, sign = k) {
  if (k === 'roomVoice') return voiceButton('tool');
  return `<button class="tool" data-k="${k}" title="${label}" aria-label="${label}">${icon(sign)}</button>`;
}
function voiceButton(cl = 'glass') {
  return `<button class="${cl}" data-k="roomVoice" type="button" title="语音：已关闭，点击开启" aria-label="语音，已关闭，点击开启" aria-pressed="false">${icon('roomVoice')}<span class="voice-label">语音</span><small class="voice-state" aria-hidden="true">已关闭</small></button>`;
}
function toolsBar() {
  const board = state?.game?.scoreboard ? '<button class="tool board-link" data-k="board">记分牌</button>' : '';
  return `<nav>${board + (state && state.phase !== 'lobby' && window.roomChat?.available ? voiceButton('tool') : '') + tool('rules', '点数表') + tool('settings', '牌桌设置') + tool('audio', '声音设置', yuSound.on() ? 'audio' : 'mute')}</nav>`;
}

function portrait(i, cl = '', editable = false) {
  i = (editable ? state?.seats[i]?.avatar : null) ?? state?.game?.result?.avatars?.[i] ?? state?.seats[i]?.avatar ?? i;
  if (editable) return `<button class="portrait p${i} ${cl} avatar-button" data-k="avatars" type="button" title="更换头像" aria-label="更换头像"></button>`;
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
  const last = localStorage.getItem(lastRoomKey);
  const resume = !cred && /^\d{6}$/.test(last) && storedSeat(last);
  app.className = 'foyer jade-foyer';
  app.innerHTML = `<img class="jade-backdrop" src="/jade-lobby.webp" alt="" width="1672" height="941" fetchpriority="high">
 <header class="jade-tools" aria-label="首页工具">${toolsBar()}</header>
 <section class="jade-home" aria-label="游戏大厅">
  <div class="jade-title"><h1>雀神之神</h1><img src="/jade-title.webp" alt="" width="754" height="285"></div>
  <div class="jade-modes" aria-label="选择游戏方式">
   <button class="jade-entry primary" data-k="createDialog"><span>创建房间</span></button>
   <button class="jade-entry" data-k="joinDialog"><span>加入房间</span></button>
   <button class="jade-entry" data-k="solo"><span>单人试玩</span></button>
   ${resume ? `<a class="jade-return" href="?room=${last}">返回牌桌 · ${last}</a>` : ''}
  </div>
  </section>`;
}
function solo() {
  modal(`<h2>单人试打</h2>${visitorCard()}<form id="entry" class="room-entry">
  ${nicknameField()}
 <p>你坐一席，另外三席由电脑陪练。按榆次规则随机发牌，可随时离开。好友房仍只限四位真人。</p>
 <button class="gold" type="submit">开始试打</button></form>`);
  $('#entry').onsubmit = async (e) => {
    e.preventDefault();
    if (busy) return;
    const name = $('#nick').value.trim() || '牌友';
    localStorage.setItem(nameKey, name);
    await transact('practice', { name, avatar: chosenAvatar() }, true);
  };
}
function nicknameField() {
  return `<label class="field entry-field"><span>你的昵称</span><span class="entry-input"><span class="entry-mark" aria-hidden="true">名</span><input id="nick" maxlength="12" autocomplete="nickname" value="${E(localStorage.getItem(nameKey))}" placeholder="给自己起个好听的名字"></span></label>`;
}
function form(mode) {
  const create = mode === 'create';
  modal(`<h2>${create ? '创建房间' : '加入房间'}</h2>${visitorCard()}
  <form id="entry" class="room-entry">
  ${nicknameField()}
  ${create ? '' : `<label class="field entry-field"><span>六位房号</span><span class="entry-input"><span class="entry-mark" aria-hidden="true">房</span><input id="code" required inputmode="numeric" pattern="[0-9]{6}" maxlength="6" autocomplete="off" placeholder="输入好友分享的房号" value="${/^\d{6}$/.test(roomCode) ? roomCode : ''}"></span></label>`}
 <button class="gold" type="submit">${create ? '创建房间' : '入座'}</button></form>`);
  $('#entry').onsubmit = async (e) => {
    e.preventDefault();
    if (busy) return;
    const name = $('#nick').value.trim() || '牌友';
    localStorage.setItem(nameKey, name);
    const avatar = chosenAvatar();
    if (!create) {
      const code = $('#code').value,
        old = storedSeat(code);
      if (old) {
        cred = old;
        closeSheet();
        await poll();
        return;
      }
      await transact('join', { name, code, avatar }, true);
    } else await transact('create', { name, avatar }, true);
  };
}
function catalog() {
  modal(`<h2>牌面图鉴</h2><p>点击任意一张，放大牌面并试听普通话报牌。</p>
 <div class="specimen">${face(9)}<strong>一筒</strong></div>
 <div class="catalog">${tileNames.map((n, i) => `<button data-k="sample" data-t="${i}" aria-label="${n}">${face(i)}</button>`).join('')}</div>`);
}
async function scores(highlight = false) {
  const epoch = ++sheetEpoch;
  let scoreSheet;
  try {
    ({ scoreSheet } = await import('/score-sheet.js'));
  } catch (error) {
    if (currentSheet(epoch)) throw error;
    return;
  }
  if (!currentSheet(epoch)) return;
  modal(scoreSheet());
  const result = highlight && (state?.game?.result || state?.game?.previous?.result);
  const controls = document.createElement('div');
  controls.className = 'sheet-tools';
  const prior = state?.game?.previous ? '<button data-k="previous">上一盘</button>' : '';
  controls.innerHTML = prior + '<button data-k="help">开门与玩法</button><button data-k="back">合上</button>';
  $('.score-paper').append(controls);
  if (result?.row) {
    const row = $('[data-score="' + result.row + '"]');
    row.classList.add('picked');
    const headers = [...document.querySelectorAll('.point-table thead th')].slice(2);
    const column = headers.findIndex((el) => el.textContent === result.column);
    const target = row.querySelectorAll('td')[column];
    target?.classList.add('paying');
    const pane = $('.score-scroll');
    pane.scrollTop = row.offsetTop - pane.clientHeight / 2;
    if (target) {
      const labelWidth = row.querySelector('[scope=row]').offsetWidth;
      pane.scrollLeft = target.offsetLeft - labelWidth - (pane.clientWidth - labelWidth - target.offsetWidth) / 2;
    }
  }
}
function rulesInfo() {
  modal(`<h2>开门与玩法</h2>
 <h3>定庄和开门</h3><p>新房第一场从房主起逆时针各掷两骰，点大坐庄，同点先掷者优先，12 点立即定庄。原桌新一场随机打散座次，人人换风、换对家，新东家直接坐庄，不重复上场首庄。续盘、续圈不换座。定庄后另掷两次开门。庄家坐东，拿 14 张先打，其余各拿 13 张。出牌逆时针依次为东、南、西、北。庄家胡就连庄，任一闲家胡都由本局南家接庄。荒庄无杠连庄，有杠由南家接庄。</p>
 <p>四家依次坐庄，第四家下庄才算一圈。连庄不推进庄位。圈内每盘记分，在原桌亮牌 6 秒后接着掷骰。点数表里能回看上一盘。圈末四人准备后带分进入下一圈。有人清零则本场结束，新场每人 50 点。</p>
 <p>好友场点左上角房号即可确认退出。掉线可以回座；主动退出则不能恢复原局。若有人中途退出，本场不结算，其他人可在原房间重新组桌。</p>
 <p>每家 17 墩，每墩两张。先由庄家点「掷骰子」，从庄家算一，逆时针数到谁，谁点第二次。掷出 5 或 9 时仍由庄家点第二次。首掷 5、9 回到东，2、6、10 对应南，3、7、11 对应西，4、8、12 对应北。</p>
 <p>两掷合计，从第二掷那家右手边向左数过相应墩数，沿牌墙顺时针取牌。庄从下一墩起牌。四人轮流各取两墩，共三轮。庄跳拿两张上层，闲家依次各取一张。</p>
 <h3>上架、胡牌和留墩</h3>
 <p>万、筒、条至少缺一门。能碰、杠，不能吃。选好要暗扣的牌，点「听」。上架首张不应牌，之后不碰、不杠，摸什么打什么。先听才可胡，两面也能胡。</p>
 <p>同一张牌只胡一家。先胡再杠碰，从出牌人的下家起逆时针依次询问，前一家过了才轮到后面的人。截胡看顺位，牌大、庄家或先点都不优先。只能抢补杠。</p>
 <p>过胡后本盘不能再胡。唯一例外是过了非龙，原来另有一条龙听口，此后只能胡龙。例如一二三、五六、七八九万，过七万后只胡四万。过碰后再摸牌前不能碰同一张。无杠或一杠留七墩，之后每杠多留一墩，尾部单张另留。</p>
 <h3>按点数表结算</h3>
 <p>缺一色的小项是门清、断幺、单口边坎吊。零项烂胡，一项好胡，两项或三项按表。过牌等龙不会多算单口。凑一色为一种数字花色加字牌。风一色单钓将按风吊，对倒按风碰。多种成牌取应收高的一行。</p>
 <p>已上架点炮三家分付。未上架点炮或被抢补杠，由一人包付，闲家胡用大包，庄家胡用包庄。自摸直接查自摸栏。每人 50 点，支付以余额为限，有人清零本场结束。</p>
 <p>杠随胡走。只有胡家的杠计分，明杠和补成的杠每家加 1 点，暗杠每家加 2 点。包付者承担三份。自摸不翻杠分，荒庄不算杠分。上架后不能杠，没有杠上开花。</p>
 <p>真人出牌、应牌不限时。点手牌只选中，再点「出牌」或「听」确认。原浏览器打开原链接可回座，房间 12 小时无操作过期。</p>
 <button class="glass" data-k="scoresheet">返回点数表</button>`);
}
function chosenAvatar() {
  const id = localStorage.getItem('yu.avatar');
  if (id !== null && /^[0-3]$/.test(id)) return +id;
  const avatar = crypto.getRandomValues(new Uint8Array(1))[0] % 4;
  localStorage.setItem('yu.avatar', String(avatar));
  return avatar;
}
function avatarOptions() {
  const avatar = state?.seats[state.seat]?.avatar ?? chosenAvatar();
  return `<div class="avatars" role="group" aria-label="选择头像">${['锦娘', '云舟', '映月', '松风'].map((name, i) => `<button data-k="character" data-value="${i}" type="button" aria-label="${name}" aria-pressed="${i === avatar}"><span class="portrait p${i}" aria-hidden="true"></span><small>${name}</small></button>`).join('')}</div>`;
}
function avatars() {
  const existing = panel.querySelector('.avatars');
  if (sheet.open && existing) {
    existing.querySelector('[aria-pressed="true"]')?.focus();
    return;
  }
  if (sheet.open && panel.querySelector('#entry')) {
    // The picker expands beside the entry form, so unfinished input is never lost.
    panel.querySelector('.visitor-id').insertAdjacentHTML('afterend', `<section class="entry-avatars" aria-label="更换头像">${avatarOptions()}</section>`);
  } else modal(`<h2>更换头像</h2>${visitorCard()}${avatarOptions()}<button class="glass" data-k="back">选好了</button>`);
  panel.querySelector('.avatars [aria-pressed="true"]')?.focus();
}
function settings() {
  const large = localStorage.getItem('yu.tiles') === 'large',
    night = localStorage.getItem('yu.skin') === 'night';
  modal(`<h2>牌桌设置</h2>${visitorCard()}
 <div class="setting-row"><b>手牌大小</b><div class="toggle-pair" aria-label="手牌大小">
 <button data-k="scale" data-value="standard" aria-pressed="${!large}">标准</button><button data-k="scale" data-value="large" aria-pressed="${large}">大号</button></div></div>
  <div class="setting-block"><b>选择人物</b>${avatarOptions()}</div>
 <div class="setting-block"><b>桌面皮肤</b><div class="skins"><button data-k="skin" data-value="crane" aria-pressed="${!night}"><img alt="" src="/crane.webp"><small>云鹤青绒</small></button>
 <button data-k="skin" data-value="night" aria-pressed="${night}"><img alt="" src="/wall-night.webp"><small>晋城月色</small></button></div></div>
 <button class="glass settings-audio" data-k="audio">${icon('audio')}音乐与普通话</button>`);
}
async function preference(k, el) {
  if (busy) return;
  const value = el.dataset.value;
  if (k === 'character') {
    if (state) {
      await transact('act', { code: state.code, type: 'avatar', avatar: +value });
      if (state?.seats[state.seat]?.avatar !== +value) return;
    }
    localStorage.setItem('yu.avatar', value);
    const face = panel.querySelector('.visitor-id .portrait');
    if (face) face.className = 'portrait p' + value;
  } else {
    localStorage.setItem(k === 'skin' ? 'yu.skin' : 'yu.tiles', value);
    window.JCTable.refresh();
  }
  const options = k === 'character' ? panel.querySelectorAll('[data-k="character"]') : el.parentElement.children;
  for (const option of options) option.setAttribute('aria-pressed', String(k === 'character' ? option.dataset.value === value : option === el));
  yuSound.click('tap');
}
function audioSheet() {
  modal(`<h2>声音设置</h2>
 ${Object.entries({ music: '欢聚配乐', fx: '牌桌音效', voice: '普通话报牌' })
   .map(
     ([k, label]) =>
       `<label class="audiofield">${label}<input type="range" id="${k}-slider" min="0" max="100" value="${yuSound.level(k)}"><output>${yuSound.level(k)}</output></label>`,
   )
   .join('')}
  ${window.roomChat?.available ? '<p>这里只调整游戏声音；同桌人声由「语音」一键开关，开启时配乐自动降低。</p>' : ''}<div class="doors">
 <button class="gold" id="music-toggle">${yuSound.on() ? '全部静音' : '开启声音'}</button></div>`);
  for (const k of ['music', 'fx', 'voice']) {
    const slider = $('#' + k + '-slider');
    slider.oninput = () => {
      yuSound.level(k, +slider.value);
      slider.nextElementSibling.value = slider.value;
    };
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
  ${portrait(i, '', i === s.seat)}${i === s.seat ? '<span class="avatar-hint" aria-hidden="true">换头像</span>' : ''}
 ${i === s.host ? '<b class="host">房主</b>' : ''}
 ${p.ready || i === s.host ? '<span class="ready">已准备</span>' : '<span class="pending">等待准备</span>'}
 <div class="guestfoot">${i === s.seat ? '<em>我</em>' : ''}<b>${E(p.name)}</b></div></article>`
       : `<button class="guest empty" data-k="share"><span>＋</span>邀请入座</button>`,
   )
   .join('')}</div>
 <aside><h3>雀神之神</h3>
 ${s.roomNotice ? '<p role="status">' + E(s.roomNotice) + '</p>' : ''}
  <dl><dt>人数</dt><dd>${filled} / 4</dd><dt>初始积分</dt><dd>50 点</dd><dt>报听</dt><dd>缺一门</dd><dt>入座</dt><dd>凭房号</dd><dt>本场结束</dt><dd>有人清零</dd></dl>
  ${window.roomChat?.available ? `<div class="room-voice-control">${voiceButton()}<p data-room-voice-state role="status" aria-live="polite"></p></div>` : ''}</aside>
 </section>
  <div class="doors">
 ${host ? `<button class="gold" data-k="start" ${canStart ? '' : 'disabled'}>开始对局</button>` : `<button class="gold" data-k="ready">${s.seats[s.seat].ready ? '取消准备' : '准备'}</button>`}</div>`;
}
function badge(s, rel) {
  const i = (s.seat + rel) % 4,
    v = s.seats[i],
    g = s.game,
    p = g.players[i],
    active = window.JCAction.isActive(s, i),
    prompt = window.JCAction.turnLabel(s, i);
  const turn = prompt
    ? `<span class="seat-turn" data-seat="${i}" role="status" aria-label="${E(prompt)}"><span class="turn-action">${E(prompt)}</span></span>`
    : '';
  return `<div class="opbadge rel${rel}${active ? ' active' : ''}${i === g.dealer ? ' dealer' : ''}" aria-label="${E(v.name)}，${v.wind ? v.wind + '家' : '定庄中'}，手牌${p.n}张，积分${v.score}">
  ${portrait(i, '', i === s.seat)}${i === g.dealer ? '<strong class="dealer-seal" aria-label="庄家">庄</strong>' : ''}<i class="wind ${i === g.dealer ? 'banker' : ''}">${v.wind || g.dealerRolls?.find(x => x.seat === i)?.total || '待'}</i>
 <b>${E(v.name)}${v.bot ? '<i class="cpu">电脑</i>' : ''}</b><small>${v.score}</small>${p.ting ? '<em>听</em>' : ''}${turn}</div>`;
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
  const ws = me.ting ? me.ws : acts?.ting[selected];
  const waits = ws?.length
    ? `<div class="listening"><b>${me.dead ? '本局已过胡' : me.dragonOnly ? '只等龙' : me.ting ? '已听' : '报听后'}</b>${!me.dead ? ws.map((t) => face(t)).join('') : ''}</div>`
    : '';
  if (!$('#world')) {
    app.className = 'tablepage';
    app.innerHTML = `<section class="stage3">
  <canvas id="world"></canvas>
  ${s.practice ? '<button class="table-info" data-k="quit"><b>单人试打</b><small>退出试打</small></button>' : `<button class="table-info" data-k="table-menu"><b>房号 ${s.code}</b><small>邀请 · 退出</small></button>`}${toolsBar()}
  <div class="players"></div><div class="hand-hit"></div><div class="decisions"></div>
  </section>`;
  }
  const can = $('#world'),
    hand = $('.hand-hit');
  if (can.dataset.seq !== String(s.seq)) {
    can.dataset.seq = s.seq;
    can.setAttribute(
      'aria-label',
      s.phase === 'roll' ? '等待' + s.seats[g.turn].name + '掷骰' : '四人牌桌，当前剩 ' + g.left + ' 张',
    );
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
  $('.decisions').innerHTML = g.continueAt != null
    ? window.JCResult.intermission(s)
    : waits + window.JCAction.markup(acts, claim, selected);
  clock();
  window.JCTable.mount(can, s, choice, all, Date.now() + serverOffset);
}
function result() {
  const s = state;
  const key = [s.code, s.matchId, s.round, s.matchFinal, !!s.game.agreement].join('-');
  if (app.querySelector('.results')?.dataset.round !== key) {
    const skin = localStorage.getItem('yu.skin') === 'night' ? ' night' : '';
    const cycle = s.game.circle;
    const heading = cycle
      ? (s.matchFinal ? '本场结束 · ' + s.round : '第 ' + cycle.number + ' 圈结算 · ' + (s.round - cycle.firstRound + 1)) + ' 盘'
      : '第 ' + s.round + ' 盘';
    app.className = 'resultpage' + skin;
    app.innerHTML = s.matchFinal ? `<article class="results final-match" data-round="${key}">
      ${window.JCResult.finalBoard(s)}
      <section class="next-panel" aria-label="结算后选择"></section>
    </article>` : `<article class="results" data-round="${key}">
      <div class="result-top">
        <div><img src="/mark.svg" alt=""><span>雀神之神</span><b>${heading}</b></div>
        <nav aria-label="结算核对">
          ${s.game.scoreboard ? '<button data-k="board">记分牌</button>' : ''}
          <button data-k="ledger">${icon('ledger')}积分明细</button>
          <button data-k="scoresheet" data-result>${icon('rules')}点数表</button>
        </nav>
      </div>
      ${window.JCResult.summary(s)}
      <section class="next-panel" aria-label="下一局"></section>
    </article>`;
  }
  const panel = $('.next-panel');
  const active = panel.contains(document.activeElement) && document.activeElement.dataset.k;
  const roomVoice = !!window.roomChat?.available;
  panel.innerHTML = window.JCResult.controls(s,roomVoice) + (roomVoice && !s.matchFinal ? voiceButton() : '');
  if (active) panel.querySelector('[data-k="' + active + '"]')?.focus({ preventScroll: true });
}
function render() {
  if (!state) return lobby();
  if (state.phase === 'lobby') waiting();
  else if (state.phase === 'play' || state.phase === 'roll' || state.game?.continueAt != null) play();
  else if (state.phase === 'result') {
    window.JCTable.stop();
    result();
  } else reset();
  clock();
  window.roomChat?.paint();
}

function clock() {
  const countdown = $('[data-countdown]');
  if (countdown && state?.game?.continueAt != null)
    countdown.textContent = Math.max(0, Math.ceil((state.game.continueAt - Date.now() - serverOffset) / 1000));
  app.classList.toggle('offline', reconnecting);
}
setInterval(clock, 400);
async function api(op, b) {
  if (op === 'act' && state) b = { matchId: state.matchId, round: state.round, ...b };
  if (['create', 'join', 'practice'].includes(op)) b = { ...b, guestId };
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
  if (Number.isFinite(v.serverTime)) serverOffset = v.serverTime - Date.now();
  const before = state;
  state = v.state;
  if (before?.turnSeq !== state.turnSeq) {
    selected = null;
    selectedIndex = -1;
    if ($('#confirm-pass')) closeSheet();
  }
  if (v.token) cred = { token: v.token, code: state.code };
  window.roomChat?.bind(v.roomVoice && !state.practice ? cred : null);
  if (!before && cred) {
    sessionStorage.setItem(storeKey, JSON.stringify(cred));
    localStorage.setItem(storeKey + '.' + cred.code, JSON.stringify(cred));
    localStorage.setItem(lastRoomKey, cred.code);
    const u = new URL(location.href);
    u.searchParams.delete('solo');
    u.searchParams.set('room', state.code);
    history.replaceState(null, '', u);
  }
  const enteredFinal = state.matchFinal && (!before?.matchFinal ||
    before.code !== state.code || before.matchId !== state.matchId);
  const returnedLobby = before?.phase !== 'lobby' && state.phase === 'lobby';
  const changedMatch = before && (before.code !== state.code || before.matchId !== state.matchId);
  if (enteredFinal || returnedLobby || changedMatch || fresh ||
      (before?.phase === 'result' && state.phase !== 'result')) {
    closeSheet();
    panel.replaceChildren();
    if (enteredFinal || returnedLobby) $('#toast').classList.remove('show');
  }
  if (returnedLobby) window.JCTable.stop();
  render();
  const board = sheet.open && panel.querySelector('.board-scroll');
  if (board && state.game?.scoreboard && JSON.stringify(before?.game?.scoreboard) !== JSON.stringify(state.game.scoreboard)) {
    const top = board.scrollTop;
    panel.innerHTML = window.JCResult.scoreBoard(state.game.scoreboard);
    panel.querySelector('.board-scroll').scrollTop = top;
  }
  if (fresh && state.practice) yuSound.speak('开局');
  else if (!state.game?.agreement) window.JCAction.observe(before, state);
}
async function transact(op, b, fresh = false) {
  if (busy) return;
  busy = true;
  try {
    const v = await api(op, b);
    accept(v, fresh);
    if (op === 'act' && b?.type === 'pass' && v?.state) window.JCAction.passAcknowledged(state);
    reconnecting = false;
    queue(220);
  } catch (e) {
    if (!e.status && cred) reconnecting = true;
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
    reconnecting = false;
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
      if (!reconnecting) toast('正在重连，保留原座位');
      reconnecting = true;
    }
  } finally {
    polling = false;
    const pause = state?.game?.continueAt;
    const delay = pause != null ? Math.max(100, Math.min(950, pause - Date.now() - serverOffset)) : 850;
    queue(document.hidden ? 4500 : reconnecting ? 1300 : ['play', 'roll'].includes(state?.phase) ? 330 : delay);
  }
}
function reset() {
  window.roomChat?.bind(null);
  yuSound.stopSpeech();
  window.JCTable.stop();
  clearTimeout(timer);
  if (cred) localStorage.removeItem(storeKey + '.' + cred.code);
  if (cred && localStorage.getItem(lastRoomKey) === cred.code) localStorage.removeItem(lastRoomKey);
  cred = null;
  state = null;
  selected = null;
  reconnecting = false;
  sessionStorage.removeItem(storeKey);
  const u = new URL(location.href);
  u.searchParams.delete('room');
  history.replaceState(null, '', u);
  closeSheet();
  lobby();
}
function tableMenu() {
  const people = state.seats.map((p, i) => `<li>${portrait(i)}<b>${E(p.name)}</b><span>${p.guestId ? 'ID ' + E(p.guestId) : ''}</span></li>`).join('');
  modal(`<h2>房号 ${state.code}</h2><ul class="room-people">${people}</ul>
    <div class="doors"><button class="glass" data-k="share">邀请好友</button>
    <button class="gold" data-k="leave">退出房间</button></div>`);
}
function confirmLeave() {
  const active = !state.practice && state.phase !== 'lobby' && !state.matchFinal;
  const message = active ? '你退出后，本场中止，不结算。其他牌友可留在原房间重新组桌。'
    : state.practice ? '结束这次试打并返回大厅？' : '退出后可重新找房间。';
  modal(`<h2>退出${state.practice ? '试打' : '房间'}？</h2><p>${message}</p><div class="doors">
    <button class="glass" data-k="back">留下</button><button class="gold" data-k="confirm-leave">确认退出</button></div>`);
}
async function share() {
  const epoch = ++sheetEpoch;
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
      if (currentSheet(epoch)) toast('未能获取局域网地址，可复制房号');
    }
    if (state?.code !== current) return;
  }
  if (!currentSheet(epoch)) return;
  const text = '雀神之神 · 榆次麻将，房号 ' + state.code + '\n' + u.href;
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
    modal(`<h2>放弃胡牌</h2><p>现在可以胡牌。${type === 'pass' ? '过牌' : '打出这张牌'}后，${E(window.JCAction.passWarning(state.game.dragonWaits))}</p>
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
  if (!el || el.disabled || el.closest('[inert]')) return;
  const k = el.dataset.k;
  yuSound.start();
  switch (k) {
    case 'roomVoice':
      window.roomChat?.toggle();
      return;
    case 'audio':
      audioSheet();
      return;
    case 'board':
      if (state?.game?.scoreboard) modal(window.JCResult.scoreBoard(state.game.scoreboard));
      return;
    case 'ledger':
      if (state?.phase === 'result') modal(window.JCResult.details(state));
      return;
    case 'previous':
      if (state?.game?.previous)
        modal(window.JCResult.details({ seat: state.seat, game: state.game.previous }, true));
      return;
    case 'character':
    case 'scale':
    case 'skin':
      await preference(k, el);
      return;
    case 'avatars':
      avatars();
      return;
    case 'settings':
      settings();
      return;
    case 'help':
      rulesInfo();
      return;
    case 'rules':
    case 'scoresheet':
      try {
        await scores(el.hasAttribute('data-result'));
      } catch {
        toast('牌表未加载，请重试');
      }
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
    case 'leave':
      confirmLeave();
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
    case 'table-menu':
      tableMenu();
      return;
    case 'back':
      closeSheet();
      return;
    case 'confirm-leave':
      if (busy) return;
      busy = true;
      try {
        await api('act', { code: state.code, type: 'leave', confirmed: true });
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
      if (t === selected && selectedIndex === j) return;
      selected = t;
      selectedIndex = j;
      yuSound.click('tap');
      play();
      if (e.detail === 0)
        document.querySelector('.hand-hit button[data-index="' + j + '"]')?.focus({ preventScroll: true });
      return;
    }
    case 'roll':
      if (busy || state?.phase !== 'roll' || state.game.turn !== state.seat || +el.dataset.turn !== state.turnSeq)
        return;
      el.disabled = true;
      try {
        await transact('act', { type: 'roll', code: state.code, turn: state.turnSeq });
      } finally {
        if (el.isConnected) el.disabled = false;
      }
      return;
    case 'action':
      await submitMove(el.dataset.act, el.dataset.t === undefined ? selected : +el.dataset.t);
      return;
    case 'start':
    case 'ready':
    case 'rematch':
    case 'restart':
      if (el.dataset.on && (state.phase !== 'result' || el.dataset.on === String(state.seats[state.seat].ready))) return;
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
    reconnecting = true;
    clock();
  }
});
lobby();
if (soloEntry) solo();
else if (cred) poll();
else if (/^\d{6}$/.test(roomCode || '')) form('join');
