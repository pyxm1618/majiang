(() => {
  'use strict';
  const groupNames = {
    peng: '碰', ming: '明杠', bu: '补杠', an: '暗杠',
    sequence: '顺子', triplet: '刻子', pair: '将牌', loose: '',
  };
  const seatWind = (g, i) => '东南西北'[(i - g.dealer + 4) % 4];
  const seatName = (g, i) => i === g.dealer ? '东庄' : seatWind(g, i) + '家';
  const signed = (n) => (n > 0 ? '+' : '') + n;
  const escapeName = name => String(name)
    .replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
  const playerName = (g, i) => escapeName(g.result.players[i]);

  // Some printed rows list several alternatives. Name only the one that was made.
  function handTitle(w, factors) {
    if (w.winner === null) return '荒庄';
    if (w.row === 'pureDragon') return '龙套龙';
    if (!w.label.includes('/')) return w.label;
    const prefix = w.label.startsWith('龙清') ? '龙清' : w.label.startsWith('凑龙') ? '凑龙' : w.label[0];
    const terms = { 门清: '门', 断幺: '断', 坎张: '坎', 边张: '边', 单钓: '吊' };
    const item = factors.find((f) => ['坎张', '边张', '单钓'].includes(f)) || factors.find((f) => f !== '门清');
    return prefix + (factors.includes('门清') ? '门' : '') + (terms[item] || '') + '胡';
  }

  function unsplitHand(player, winningTile) {
    const groups = player.meld.map(({ kind, t }) => ({ kind, tiles: Array(kind === 'peng' ? 3 : 4).fill(t) }));
    const tiles = player.tiles.slice().sort((a, b) => a - b);
    if (winningTile !== null) {
      groups.push({ kind: 'loose', tiles: [...tiles, winningTile], hit: tiles.length });
    } else {
      for (let j = 0; j < tiles.length; j += 3) groups.push({ kind: 'loose', tiles: tiles.slice(j, j + 3) });
    }
    return groups;
  }

  function handDisplay(s) {
    const g = s.game, w = g.result, draw = w.winner === null;
    let groups = g.ruling?.groups;
    if (draw || !groups?.length) {
      const p = g.players[draw ? s.seat : w.winner];
      const tiles = p.tiles.slice();
      if (!draw && w.source === null) tiles.splice(tiles.indexOf(w.tile), 1);
      groups = unsplitHand({ ...p, tiles }, draw ? null : w.tile);
    }
    const count = groups.reduce((n, group) => n + group.tiles.length, 0);
    let index = 0;
    const runs = groups.map(({ kind, tiles, hit }) => {
      const name = groups.length === 7 ? '' : groupNames[kind];
      const cards = tiles.map((t, j) => {
        const isWin = j === hit, text = (isWin ? '胡牌 ' : '') + tileNames[t];
        return `<span class="tile" role="img" data-face="${t}" ${isWin ? 'data-hit="true"' : ''} aria-label="${text}" title="${text}" style="--order:${index++}">${tileFace(t)}</span>`;
      }).join('');
      return `<div class="tile-run" role="group" aria-label="${name || '手牌'}">
        <div class="run-faces">${cards}</div>${!draw && name ? `<span class="run-label">${name}</span>` : ''}
      </div>`;
    });
    // Two balanced rows in portrait. Never split a meld, a run, or the pair.
    const split = Math.ceil(groups.length / 2);
    return `<div class="winning" style="--count:${count};--runs:${groups.length}" aria-label="${draw ? '你的手牌' : '胡牌组合'}">
      <div>${runs.slice(0, split).join('')}</div><div>${runs.slice(split).join('')}</div>
    </div>`;
  }

  function summary(s) {
    const g = s.game, w = g.result, ruling = g.ruling;
    const draw = w.winner === null;
    const factors = ruling?.factors || [];
    const title = handTitle(w, factors);
    const rob = !draw && (w.rob ?? w.title.endsWith('抢杠胡'));
    const method = draw ? '' : w.source === null ? '自摸' : rob ? '抢杠胡' : '点胡';
    const winner = draw ? '你的手牌' : seatName(g, w.winner) + '　' + playerName(g, w.winner);
    const tags = ['good', 'double', 'triple'].includes(w.row) ? factors.join(' · ') : '';
    const kong = w.kong ? '杠分 +' + w.kong.perSeat * 3 : '';
    const detail = draw ? '本局不计分' : [tags, '胡' + tileNames[w.tile], w.pack ? w.column : '三家分付', kong].filter(Boolean).join('　·　');
    let note = '';
    if (ruling?.intercepted.length) {
      const also = ruling.intercepted.map((p) => (p.seat === s.seat ? '你' : seatName(g, p.seat)) + '的' + p.label);
      note = `${seatWind(g, w.source)}家${rob ? '补杠' : '打出'}${tileNames[w.tile]}，${seatWind(g, w.winner)}家先胡。<strong>${also.join('、')}被截胡。</strong>`;
    } else if (draw) note = g.kongs ? '有杠荒庄' : '无杠荒庄';
    else if (w.source !== null) note = seatWind(g, w.source) + '家' + (rob ? '补杠被抢胡' : w.pack ? '未上架，独自包付' : '上架后点炮');
    else note = '自摸' + tileNames[w.tile];
    const ended = s.matchFinal ? `<span>${w.zeroSeats.map((i) => playerName(g, i)).join('、')}积分清零，本场结束</span>` : '';
    return `<section class="result-show" aria-labelledby="hand-title">
      <div class="hand-winner"><span>${g.circleEnd || s.matchFinal ? '末盘 · ' : ''}${winner}</span></div>
      <div class="hand-title" data-size="${title.length >= 6 ? 'long' : 'normal'}">
        <h1 id="hand-title">${title}</h1>${method ? `<span class="hu-seal">${method}</span>` : ''}
      </div>
      <div class="hand-tags">${detail}</div>
      ${handDisplay(s)}
      <div class="ruling-note">${note}${ended}</div>
    </section>`;
  }

  function intermission(s) {
    const g = s.game;
    const next = g.ruling.nextDealer === g.dealer ? '东家连庄' : '南家接庄';
    return `<section class="hand-break" aria-label="本局亮牌">
      ${summary(s)}
      <div class="break-next">${next}　<span data-countdown></span> 秒后开下一盘</div>
    </section>`;
  }

  function finalBoard(s) {
    const { names, me, rows } = s.game.scoreboard;
    // Both the archived row and names use original-player order, even after
    // a seat shuffle. Never show the last hand, all-time totals, or balances.
    const { changes } = rows.find(row => row.matchId === s.matchId);
    return `<section class="final-board" aria-labelledby="final-title">
      <h1 id="final-title">本场净输赢</h1>
      <ul>${names.map((name, i) => `<li><span>${escapeName(name)}${i === me ? '<small>我</small>' : ''}</span>
        <strong class="${changes[i] > 0 ? 'gain' : changes[i] < 0 ? 'loss' : 'even'}">${signed(changes[i])}</strong></li>`).join('')}</ul>
    </section>`;
  }

  function controls(s, roomVoice = false) {
    const g = s.game, w = g.result;
    const done = s.matchFinal, complete = s.seats.every(Boolean);
    const ready = s.seats[s.seat]?.ready;
    const n = s.seats.filter((p) => p?.ready).length;
    if (done) {
      const status = complete ? `已准备 ${n} / 4` : '有牌友已离开';
      return `<footer class="final-actions">
        <small role="status">${status}</small>
        <button class="glass" data-k="leave">返回大厅</button>
        ${roomVoice ? '<button class="glass" data-k="roomVoice" type="button" aria-pressed="false"><span class="voice-label">语音</span><small class="voice-state" aria-hidden="true">已关闭</small></button>' : ''}
        ${complete ? `<button class="gold" data-k="rematch" data-on="${!ready}">${ready ? '取消准备' : '准备新一场'}</button>` : ''}
      </footer>`;
    }
    const names = [0, 1, 2, 3].map((offset) => {
      const i = ((g.dealer ?? 0) + offset) % 4, player = s.seats[i];
      const status = !player ? '已离开' : player.ready ? '已准备' : '待准备';
      const avatar = w.avatars?.[i] ?? player?.avatar ?? i;
      const you = s.seat === i ? '<em>我</em>' : '';
      const score = g.circleEnd ? `<span class="seat-total">总分 ${w.after[i]}</span>` : '';
      return `<li class="seat-state${player?.ready ? ' is-ready' : ''}${w.winner === i ? ' won' : ''}" data-seat="${i}">
        <span class="seat-photo"><i class="portrait p${avatar}" aria-hidden="true"></i>${g.dealer == null ? '' : '<b>' + seatWind(g, i) + '</b>'}</span>
        <div><strong><span title="${playerName(g, i)}">${playerName(g, i)}</span>${you}</strong>${score}<small>${status}</small></div>
      </li>`;
    }).join('');
    const label = ready ? '取消准备' : g.circleEnd ? '准备下一圈' : '准备下一局';
    const primary = complete
      ? `<button class="next-hand${ready ? ' cancel' : ''}" data-k="ready" data-on="${!ready}">${label}</button>`
      : `<button class="next-hand" data-k="leave">返回大厅</button>`;
    const exitLabel = s.practice ? '退出试打' : '离开房间';
    const leave = complete && (s.practice || g.circleEnd)
      ? `<button class="leave-match" data-k="leave">${exitLabel}</button>` : '';
    const next = !complete ? '已有牌友离开' : g.circleEnd ? '下圈南家接庄' : g.ruling?.nextDealer === g.dealer ? '东家连庄' : '南家接庄';
    return `<ul class="seat-states" aria-label="四家准备状态" aria-live="polite">${names}</ul>
      <div class="next-row">${leave}${primary}<span class="ready-count" role="status">${next}${complete ? `<b>已准备 ${n} / 4</b>` : ''}</span></div>`;
  }

  function details(s, previous = false) {
    const g = s.game, w = g.result, winner = w.winner;
    const circle = g.circle && (g.circleEnd || s.matchFinal);
    const order = [0, 1, 2, 3].sort((a, b) => s.matchFinal ? w.ranks[a] - w.ranks[b] : a - b);
    const rows = order.map((i) => `<tr class="${winner === i ? 'paid-win' : ''}">
      <th><small>${s.matchFinal ? '第' + w.ranks[i] + '名 · ' : ''}${seatName(g, i)}${s.seat === i ? ' · 我' : ''}</small><span title="${playerName(g, i)}">${playerName(g, i)}</span></th>
      <td>${w.before[i]}</td><td>${signed(w.delta[i])}</td>${circle ? `<td>${signed(w.after[i] - g.circle.before[i])}</td>` : ''}<td>${w.after[i]}</td></tr>`).join('');
    const difference = w.nominal.some((v, i) => v !== w.delta[i])
      ? `<p>按余额封顶，应收 ${w.nominal[winner]} 点，实收 ${w.delta[winner]} 点，其他人不补差。</p>` : '';
    const k = w.kong;
    const breakdown = k ? `<p class="kong-bill">${[k.exposed && '明杠 × ' + k.exposed, k.concealed && '暗杠 × ' + k.concealed].filter(Boolean).join(' · ')}　每家加 ${k.perSeat} 点
      <strong>牌型 ${k.baseTotal} ＋ 杠分 ${3 * k.perSeat} ＝ 应收 ${w.nominal[winner]} 点</strong></p>` : '';
    return `<section class="bill"><h2>${previous ? '上一盘 · 第 ' + g.round + ' 盘' : '积分明细'}</h2>
      ${previous && winner !== null && g.ruling.groups.length ? handDisplay(s) : ''}
      ${winner === null ? '' : `<div>${playerName(g, winner)} · ${w.label}　${w.column}${k ? '' : ' ' + w.items[1][1]}</div>`}
      <p>${window.JCAction.receiptNote(s)}</p>
      ${breakdown}
      <table><thead><tr><th>玩家</th><th>局前积分</th><th>本局变动</th>${circle ? '<th>本圈变动</th>' : ''}<th>当前积分</th></tr></thead><tbody>${rows}</tbody></table>
      ${difference}
      <button class="glass" data-k="scoresheet" data-result>${w.row ? '核对点数表' : '查看点数表'}</button>
    </section>`;
  }
  function scoreBoard({ names, avatars, me, rows, live, totals }, title = '记分牌') {
    const players = names.map((name, i) => {
      const label = escapeName(name);
      const tag = i === me ? '<em>我</em>' : '';
      return `<th scope="col"><span class="board-face"><span class="portrait p${avatars[i]}" aria-hidden="true"></span>${tag}</span>
        <span class="board-name" title="${label}">${label}</span></th>`;
    }).join('');
    const line = (label, changes) => {
      const cells = changes.map(n => `<td class="${n > 0 ? 'won' : n < 0 ? 'lost' : 'even'}">${signed(n)}</td>`);
      return `<tr><th scope="row">${label}</th>${cells.join('')}</tr>`;
    };
    const status = live ? `第${live.matchId}场进行中` : `第${rows.at(-1).matchId}场已结束`;
    return `<section class="match-board" aria-labelledby="board-title">
      <div class="board-heading"><h2 id="board-title">${title}</h2><i aria-hidden="true"></i>
        <span class="board-status${live ? ' active' : ''}">${status}</span></div>
      <div class="board-scroll"><table aria-labelledby="board-title">
        <thead><tr><th scope="col" aria-label="场次">${live ? '' : '场次'}</th>${players}</tr>
          ${live ? line('实时', live.changes) : ''}</thead>
        <tbody>${rows.map(row => line('第' + row.matchId + '场', row.changes)).join('')}</tbody>
        ${rows.length ? '<tfoot>' + line('合计', totals) + '</tfoot>' : ''}
      </table></div>
    </section>`;
  }

  window.JCResult = { summary, intermission, controls, details, scoreBoard, finalBoard };
})();
