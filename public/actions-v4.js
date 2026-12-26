(() => {
  'use strict';
  const labels = {
    peng: '碰',
    gang: '杠',
    hu: '胡',
    pass: '过',
    an: '暗杠',
    bu: '补杠',
    ting: '听',
    discard: '出牌',
  };
  function button(type, t = null, subtitle = '') {
    const help = subtitle || tileNames[t] || '';
    return `<button type="button" class="move ${type}" data-k="action" data-act="${type}" ${t === null ? '' : 'data-t="' + t + '"'} aria-label="${labels[type]} ${help}"><b>${labels[type]}</b>${help ? `<small>${help}</small>` : ''}</button>`;
  }
  function isActive(s, i) {
    const g = s.game;
    if (g.result) return g.result.winner === i;
    if (!g.claims) return g.turn === i;
    return g.claims.waitingFor?.includes(i) ?? (i === s.seat && !!g.claims.options.length);
  }
  function turnLabel(s, i) {
    if (s.phase !== 'play' || !isActive(s, i)) return '';
    const { claims, actions } = s.game;
    if (i !== s.seat) return '等待' + s.seats[i].wind + '家' + (claims ? '应牌' : '出牌');
    if (claims) return claims.rob ? '你可抢杠胡' : '轮到你应牌';
    if (actions?.hu) return '你可以自摸';
    return '轮到你出牌';
  }
  function markup(acts, claim, selected) {
    const opts = claim?.options || [],
      buttons = [];
    if (opts.length) {
      for (const k of opts) buttons.push(button(k, null, tileNames[claim.t]));
      buttons.push(button('pass'));
    }
    if (acts) {
      if (acts.hu) buttons.push(button('hu', null, '自摸'));
      for (const k of ['an', 'bu']) for (const t of acts[k]) buttons.push(button(k, t));
      if (selected !== null) {
        if (Object.hasOwn(acts.ting, selected)) buttons.push(button('ting'));
        buttons.push(button('discard', selected));
      }
    }
    return `<div class="moves" aria-label="本回合操作">${buttons.join('')}</div>`;
  }
  function derive(before, s) {
    if (!before || before.code !== s.code || s.seq <= before.seq) return;
    if (s.phase === 'lobby' && s.seats.some((p, i) => p && (!before.seats[i] || (p.ready && !before.seats[i].ready))))
      return { kind: 'ready' };
    if (!s.game) return;
    const a = before.game,
      b = s.game;
    if (s.phase === 'roll' && before.phase !== 'roll') return { kind: 'deal', seat: b.dealer, call: '开局' };
    if (before.phase !== 'play' || !a) return;
    if (s.phase === 'result') {
      const w = b.result;
      if (w.winner === null) return { kind: 'pass', call: '荒庄' };
      const call =
        w.source == null
          ? w.title.endsWith('杠上开花')
            ? '杠上开花'
            : '自摸'
          : w.title.endsWith('抢杠胡')
            ? '抢杠胡'
            : '胡了';
      return { kind: 'win', seat: w.winner, call };
    }
    if (s.phase !== 'play') return;
    const changed = (pred) => b.players.findIndex((p, i) => pred(p, a.players[i]));
    if (b.kongs > a.kongs) {
      const seat = changed((p, q) => p.meld.some((m, j) => m.kind !== q.meld[j]?.kind));
      const meld = b.players[seat]?.meld.find((m, j) => m.kind !== a.players[seat]?.meld[j]?.kind);
      return { kind: 'gang', seat, call: meld?.kind === 'an' ? '暗杠' : meld?.kind === 'bu' ? '补杠' : '杠' };
    }
    const seat = changed((p, q) => p.meld.length > q.meld.length);
    if (seat >= 0) return { kind: 'peng', seat, call: '碰' };
    const who = changed((p, q) => p.ting && !q.ting);
    if (who >= 0) return { kind: 'ting', seat: who, call: labels.ting };
    const last = b.last;
    if (last && b.players[last.seat].river.length > a.players[last.seat].river.length) {
      return { kind: 'wood', seat: last.seat, call: last.t >= 0 ? tileNames[last.t] : null };
    }
  }
  function observe(before, s) {
    const event = derive(before, s);
    if (
      before?.phase === 'play' &&
      s.phase === 'play' &&
      before.turnSeq !== s.turnSeq &&
      s.game.drawEvent?.turn === s.turnSeq
    ) {
      const seq = String(s.seq);
      setTimeout(() => {
        if (document.querySelector('#world')?.dataset.seq === seq) yuSound.click('draw');
      }, 410);
    }
    if (!event) return;
    if (event.kind === 'deal') {
      yuSound.speak(event.call);
      return;
    }
    yuSound.event(event.kind, event.call);
    if (s.phase !== 'play' || event.kind === 'wood') return;
    const flash = document.createElement('div');
    flash.className = 'callout ' + event.kind;
    flash.innerHTML = `<span>${event.kind === 'deal' ? '第 ' + s.round + ' 局' : event.call}</span>`;
    document.querySelector('.stage3')?.append(flash);
    setTimeout(() => flash.remove(), 1100);
  }
  function passAcknowledged(s) {
    if (s.phase === 'play' && s.game.claims?.responded) yuSound.click('pass');
  }
  function passWarning(waits) {
    return waits?.length
      ? '本盘只能胡一条龙，等' + waits.map((t) => tileNames[t]).join('、') + '。'
      : '本盘不能再胡。';
  }
  function receiptNote(s) {
    const { result: w, ruling, dealer, kongs, players } = s.game;
    if (!ruling) return w.note;
    const wind = (seat) => '东南西北'[(seat - dealer + 4) % 4] + '家';
    const next = ruling.nextDealer === null ? '' : s.game.circleEnd ? '下一圈由南家接庄。' : ruling.nextDealer === dealer ? '东家连庄。' : '南家接庄。';
    if (w.winner === null) return '荒庄，本局不计分。' + (kongs ? '有杠，' : '无杠，') + next;
    const rob = w.rob ?? w.title.endsWith('抢杠胡');
    const payer = w.source === null ? '' : wind(w.source);
    const play = payer ? payer + (rob ? '补杠' : '打出') : wind(w.winner) + '自摸';
    let note = play + tileNames[w.tile];
    if (ruling.intercepted.length) {
      const later = ruling.intercepted
        .map(({ seat, label }) => (seat === s.seat ? '你' : wind(seat)) + '的' + label)
        .join('、');
      note += '，按逆时针' + wind(w.winner) + '在前，' + later + '被截胡';
    }
    note += '。';
    if (w.pack) {
      note += payer + (rob ? '被抢杠' : '未上架') + '，' + w.column + '应付 ' + w.nominal[w.winner] + ' 点。';
    } else {
      if (payer && players[w.source].ting) note += payer + '已上架，';
      note += '三家分付，合计应收 ' + w.nominal[w.winner] + ' 点。';
    }
    return note + next;
  }
  window.JCAction = { isActive, turnLabel, markup, observe, derive, passAcknowledged, passWarning, receiptNote };
})();
