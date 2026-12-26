import { bounds } from './turn-marker.js';
import {
  ROLL_MS,
  TUMBLE_MS,
  OPENING_MS,
  DRAW_MS,
  WALL_SIZE,
  dealSteps,
  wallSeat,
  stackNumber,
  wallSlots,
  wrapSlot,
} from './wall.js';
import { castPair } from './casting.js';

const clamp = (u) => Math.max(0, Math.min(1, u));
const smooth = (u) => {
  const k = clamp(u);
  return k * k * (3 - 2 * k);
};
const mix = (a, b, t) => a + (b - a) * t;
const time = { cut: ROLL_MS, deal: ROLL_MS + 1240, step: 220, stand: ROLL_MS + 1240 + 16 * 220 };
const { poly, line } = window.JCSurface;
const full = Array.from({ length: WALL_SIZE }, (_, i) => i);
export { OPENING_MS, DRAW_MS };

export function wallGeometry({ W, H, sm, rackTop, WY, sideX }) {
  const far = -WY(H * (sm ? 0.245 : 0.161));
  const near = WY(sm ? rackTop - H * 0.117 : Math.min(rackTop - H * 0.044, H * 0.685 + (W / H > 1.45 ? H * 0.08 : 0)));
  const x = Math.min(sideX - W * (sm ? 0.082 : 0.072), H * (sm ? 0.22 : 0.408));
  const pitch = Math.min(x / 9.54, far / 9.65, near / 9.55, H * 0.038);
  const longitudinal = Math.min(x, pitch * 10.6);
  return { far, near, x: longitudinal, pitch };
}
function slotPosition(stage, id, assemble = 1) {
  const { layout, s, mapSeat, sm } = stage;
  const { pitch: w, x, near, far } = layout;
  const rel = (wallSeat(id) - s.seat + 4) % 4;
  const offset = rel === 0 ? near : rel === 2 ? far : x;
  const lateral = (9 - stackNumber(id)) * w;
  const [px, py] = mapSeat(rel, lateral, offset + (1 - assemble) * w * (sm ? 0.72 : 1.4));
  const height = w * 0.48;
  return {
    x: px,
    y: py,
    z: (id % 2 ? 0 : height) - (1 - assemble) * height * 1.85,
    rel,
    w: w * 0.977,
    d: w * 1.335,
    h: height,
    slot: id,
  };
}
function layoutDeal(s, t) {
  const slots = new Set(full),
    counts = [0, 0, 0, 0],
    groups = [];
  let count = 0;
  for (const step of dealSteps(s.game.dealer)) {
    const u = clamp((t - time.deal - count * time.step) / time.step);
    if (u === 0) break;
    const from = counts[step.seat];
    for (const offset of step.offsets) slots.delete(wrapSlot(s.game.opening.cut + offset));
    if (u === 1) counts[step.seat] += step.offsets.length;
    else groups.push({ ...step, from, u });
    count++;
  }
  return { slots: [...slots], counts, groups, count };
}
export function choreography(stage, opening, draw) {
  const { s, now } = stage,
    g = s.game,
    plan = g.opening;
  const t = opening ? now - opening.time : Infinity;
  const u = draw ? clamp((now - draw.time) / draw.duration) : 1;
  const rolling = s.phase === 'roll';
  const dealing = rolling || t < OPENING_MS;
  const moving = u < 1 && draw?.event;
  const deal = rolling
    ? { slots: full, counts: [0, 0, 0, 0], groups: [], count: 0 }
    : dealing
      ? layoutDeal(s, t)
      : null;
  const slots = deal ? deal.slots : wallSlots(plan?.cut ?? 0, g.wallCount, g.kongs);
  const shown = deal ? deal.counts : g.players.map((p) => p.n);
  if (moving) {
    if (u < 0.245) slots.push(draw.event.slot);
    if (u < 0.91) shown[draw.event.who]--;
  }
  const waiting = rolling && !opening;
  const phase = rolling
    ? waiting
      ? g.dealer === null ? 'await-dealer' : plan
        ? 'await-second'
        : 'await-first'
      : !plan && g.dealerRolls?.length ? 'dealer-dice' : plan
        ? 'first'
        : 'stack'
    : !dealing
      ? moving
        ? 'drawing'
        : 'play'
      : t < time.cut
        ? 'second'
        : t < time.deal
          ? 'cut'
          : t < time.stand
            ? 'deal'
            : 'lift';
  const step = { t, u, shown, deal, dealing, moving, slots, phase, standing: smooth((t - time.stand) / 610) };
  const can = stage.can;
  can.dataset.wallCount = slots.length;
  can.dataset.phase = phase;
  can.dataset.shown = shown.join(',');
  const parent = can.parentElement;
  parent.classList.toggle('in-deal', dealing);
  parent.classList.toggle('in-draw', !!moving);
  const active = moving || dealing;
  parent.querySelector('.hand-hit').inert = !!active;
  parent.querySelector('.decisions').inert = !!active;
  if (waiting) showRollPrompt(stage);
  else parent.querySelector('.roll-request')?.remove();
  if (dealing && !waiting) updateBanner(stage, step, opening);
  else parent.querySelector('.cast-note')?.remove();
  return step;
}
function updateBanner({ can, s, cy, H, half }, step, opening) {
  const { t, phase, deal } = step,
    g = s.game,
    { first, second, roller, cut, skip } = g.opening || {};
  const who = (i) => s.seats[i].wind + '家 · ' + s.seats[i].name;
  const after = t;
  let main = '',
    hint = '',
    active = -1;
  if (phase === 'stack') {
    main = g.dealer === null ? '掷骰定庄' : who(g.dealer) + ' 坐庄';
    hint = s.matchId > 1 && s.round === 1 ? '第 ' + s.matchId + ' 场 · 已换座' : '四方各码 17 墩';
  } else if (phase === 'dealer-dice') {
    const last = g.dealerRolls.at(-1);
    active = last.seat;
    main = '定庄　' + s.seats[active].name;
    hint = '点大坐庄 · 同点先掷优先';
    if (t >= TUMBLE_MS) {
      hint = last.pair.join(' + ') + ' = ' + last.total + ' 点';
      if (g.dealer !== null) {
        main = s.seats[g.dealer].name + ' 坐庄';
        hint = last.total === 12 ? '12 点，直接坐庄' : s.seats[active].name + ' 掷出 ' + last.total + ' 点';
      }
    }
  } else if (phase === 'first' || phase === 'second') {
    const one = phase === 'first',
      pair = one ? first : second;
    active = one ? g.dealer : roller;
    main = (one ? '庄家首掷' : '第二掷') + '　' + who(active);
    hint =
      after < TUMBLE_MS
        ? one
          ? '从庄家起逆时针数方位'
          : '两次点数相加定开门'
        : pair.join(' + ') +
          ' = ' +
          (pair[0] + pair[1]) +
          ' 点　' +
          (one ? s.seats[roller].wind + '家再掷' : '共数 ' + skip + ' 墩');
  } else if (phase === 'cut') {
    main = s.seats[wallSeat(cut)].wind + '家右起第 ' + stackNumber(cut) + ' 墩开门';
    hint = first.join(' + ') + ' ＋ ' + second.join(' + ') + ' ， 共 ' + skip + ' 点';
  } else if (phase === 'deal') {
    main = deal.count <= 12 ? '第 ' + Math.ceil(Math.max(1, deal.count) / 4) + ' 轮取牌' : '庄家跳牌';
    hint = deal.count <= 12 ? '每人两墩 · 四张' : '庄家十四张 · 闲家十三张';
  } else {
    main = '起牌';
    hint = who(g.dealer) + ' 先出';
  }
  let box = can.parentElement.querySelector('.cast-note');
  if (!box) {
    box = document.createElement('div');
    box.className = 'cast-note';
    box.innerHTML = '<b></b><span></span>';
    can.parentElement.append(box);
  }
  const signature = main + '|' + hint;
  if (box.dataset.label !== signature) {
    box.dataset.label = signature;
    box.firstElementChild.textContent = main;
    box.lastElementChild.textContent = hint;
    can.parentElement
      .querySelectorAll('.opbadge')
      .forEach((el, rel) => el.classList.toggle('rolling', active === (s.seat + rel) % 4));
  }
  box.classList.toggle('over-meter', phase === 'deal' || phase === 'lift');
  box.style.top = (phase === 'deal' || phase === 'lift' ? cy : cy + Math.max(half * 0.93, H * 0.106) + 6) + 'px';
  const soundKey = phase === 'deal' ? phase + deal.count : phase;
  if (opening.sound !== soundKey) {
    opening.sound = soundKey;
    const sound = { stack: 'deal', 'dealer-dice': 'diceA', first: 'diceA', second: 'diceB', cut: 'ready', deal: 'fetch', lift: 'raise' }[phase];
    if (sound) window.yuSound.click(sound);
  }
}
function faceCorners(P, x, y, z, w, d) {
  const a = w * 0.5,
    b = d * 0.5,
    r = Math.min(w, d) * 0.095;
  return [
    [-a + r, -b],
    [a - r, -b],
    [a, -b + r],
    [a, b - r],
    [a - r, b],
    [-a + r, b],
    [-a, b - r],
    [-a, -b + r],
  ].map(([u, v]) => P(x + u, y + v, z));
}
// Stacked pieces use the same perspective as upright hands. Each tier has
// ceramic, an inset lacquer back, a polished rim and a shadow on the tier below.
function block({ P, c, night, blocked }, piece, mark = false) {
  const { x, y, z, h, rel } = piece;
  const w = rel % 2 ? piece.d : piece.w,
    d = rel % 2 ? piece.w : piece.d;
  const a = faceCorners(P, x, y, z, w, d),
    b = faceCorners(P, x, y, z + h * 0.51, w, d),
    top = faceCorners(P, x, y, z + h, w, d);
  blocked?.push(bounds([...a, ...top]));
  for (let j = 0; j < 8; j++) {
    const k = (j + 1) % 8;
    const visible = (a[k][0] - a[j][0]) * (top[j][1] - a[j][1]) - (a[k][1] - a[j][1]) * (top[j][0] - a[j][0]);
    if (visible < 0) continue;
    const light = j === 4;
    poly(c, [a[j], a[k], b[k], b[j]], light ? '#e5d8c3' : '#bab5ac', '#48453480', 0.44);
    poly(c, [b[j], b[k], top[k], top[j]], night ? (light ? '#206c68' : '#164746') : light ? '#882d26' : '#682322');
  }
  const g = c.createLinearGradient(top[0][0], top[0][1], top[4][0], top[4][1]);
  g.addColorStop(0, night ? '#7fc6b7' : '#ffae72');
  g.addColorStop(0.1, night ? '#4ba794' : '#dd6942');
  g.addColorStop(0.3, night ? '#2d8c81' : '#bc4527');
  g.addColorStop(0.91, night ? '#176662' : '#a63425');
  g.addColorStop(1, night ? '#135451' : '#7d271c');
  poly(c, top, g, night ? '#043d428c' : '#470e14ad', 0.72);
  line(c, top.slice(0, 3), '#fff2d49c', 0.78);
  if (mark) {
    c.save();
    c.shadowColor = '#ffba25';
    c.shadowBlur = 12;
    poly(c, top, '#ffca4366', '#fff3a1', 2);
    c.restore();
  }
}
export function wallLayer(stage, step) {
  const { c, P, s, layout } = stage;
  const { phase, t, slots, moving, u } = step,
    plan = s.game.opening;
  const parts = slots.map((id) =>
    slotPosition(stage, id, phase === 'stack' ? smooth((t - 12 * (stackNumber(id) - 1)) / 425) : 1),
  );
  parts.sort((a, b) => a.z - b.z || a.y - b.y || Math.abs(b.x) - Math.abs(a.x));
  c.save();
  const w = layout.pitch;
  for (const bit of parts) {
    if (bit.slot % 2 === 1) {
      const [x, y] = P(bit.x, bit.y, 0);
      const shade = c.createRadialGradient(x + w * 0.11, y + w * 0.13, w * 0.17, x + w * 0.11, y + w * 0.17, w * 0.94);
      shade.addColorStop(0, 'rgba(0,10,25,.64)');
      shade.addColorStop(1, 'rgba(0,10,22,0)');
      c.fillStyle = shade;
      c.fillRect(x - w, y - w, 2.2 * w, 2.25 * w);
    }
  }
  for (const bit of parts) {
    const progress = phase === 'stack' ? smooth((t - 12 * (stackNumber(bit.slot) - 1)) / 425) : 1;
    if (!progress) continue;
    c.globalAlpha = progress;
    block(stage, bit, (phase === 'cut' && bit.slot === plan.cut) || (moving && u < 0.245 && moving.slot === bit.slot));
  }
  c.restore();
}
export function openingOverlay(stage, step, targets) {
  const { c, s, W, H, P } = stage,
    { phase, t } = step;
  const { first, second, roller, cut } = s.game.opening || {};
  const last = s.game.dealerRolls?.at(-1);
  if (last && ['dealer-dice', 'await-dealer', 'await-first'].includes(phase)) {
    castPair(c, stage, last.pair, (last.seat + 4 - s.seat) % 4, t / TUMBLE_MS);
  } else if (phase === 'first' || phase === 'second' || phase === 'await-second') {
    const one = phase !== 'second';
    castPair(c, stage, one ? first : second, ((one ? s.game.dealer : roller) + 4 - s.seat) % 4, t / TUMBLE_MS);
  }
  if (phase === 'cut') {
    const bit = slotPosition(stage, cut);
    const [x, y] = P(bit.x, bit.y, bit.z + bit.h);
    const size = Math.min(H * 0.025, W * 0.036);
    c.save();
    c.shadowColor = '#f9962a';
    c.shadowBlur = 8;
    poly(
      c,
      [
        [x - size * 0.52, y - size * 1.9],
        [x + size * 0.52, y - size * 1.9],
        [x, y - size * 0.65],
      ],
      '#ffe787',
      '#7c2f18',
      1,
    );
    c.restore();
  }
  for (const group of step.deal.groups) {
    for (let i = 0; i < group.offsets.length; i++) {
      const slot = wrapSlot(cut + group.offsets[i]);
      const start = slotPosition(stage, slot),
        end = targets[group.seat][group.from + i];
      if (!end) continue;
      const v = smooth(group.u);
      block(stage, {
        ...start,
        x: mix(start.x, end.x, v),
        y: mix(start.y, end.y, v),
        z: mix(start.z, 0, v) + Math.sin(v * Math.PI) * start.w * 1.7,
        rel: v < 0.5 ? start.rel : end.rel,
        w: mix(start.w, end.w, v),
        d: mix(start.d, end.w * 1.26, v),
      });
    }
  }
}

// Rotate a real beveled block about its centre; only the drawing seat ever
// receives the face. The fingertips lead into the pick and release it last.
const sleeves = new WeakMap();
function softSleeve(hand) {
  if (sleeves.has(hand)) return sleeves.get(hand);
  const canvas = document.createElement('canvas');
  const w = (canvas.width = hand.naturalWidth),
    h = (canvas.height = hand.naturalHeight);
  const c = canvas.getContext('2d');
  c.drawImage(hand, 0, 0);
  const fade = c.createLinearGradient(w * 0.61, 0, w, 0);
  fade.addColorStop(0, 'black');
  fade.addColorStop(0.42, 'rgba(0,0,0,.68)');
  fade.addColorStop(1, 'transparent');
  c.globalCompositeOperation = 'destination-in';
  c.fillStyle = fade;
  c.fillRect(0, 0, w, h);
  sleeves.set(hand, canvas);
  return canvas;
}
function drawGrip(stage, from, center, progress, width) {
  const { c, W, H, textures, s } = stage;
  const avatar = s.seats[(s.seat + from) % 4].avatar;
  const hand = (avatar === 1 || avatar === 3) && textures.scholar?.naturalWidth ? textures.scholar : textures.hand;
  if (!hand?.naturalWidth) return;
  const edge = [
    [W * 0.88, H * 1.18],
    [W * 1.16, H * 0.37],
    [W * 0.26, -H * 0.25],
    [-W * 0.13, H * 0.61],
  ][from];
  const reach = smooth(progress / 0.245) * (1 - smooth((progress - 0.755) / 0.245));
  const x = mix(edge[0], center[0], reach),
    y = mix(edge[1], center[1], reach);
  const angle = Math.atan2(edge[1] - center[1], edge[0] - center[0]);
  const size = width * (13.2 + 0.65 * Math.sin(progress * Math.PI));
  const depth = (size * hand.naturalHeight) / hand.naturalWidth;
  c.save();
  c.translate(x, y);
  c.rotate(angle);
  c.translate(-size * 0.055, -depth * 0.562);
  c.shadowColor = 'rgba(13,10,17,.45)';
  c.shadowBlur = width * 0.38;
  c.shadowOffsetY = width * 0.18;
  // The silk falls out of focus toward the forearm; don't repeat the embroidery.
  const cached = softSleeve(hand);
  c.drawImage(cached, 0, 0, size, depth);
  c.restore();
}
export function movingDraw(stage, step, targets, solid) {
  const { P, s, sm } = stage,
    { moving: m, u } = step;
  const rel = (m.who + 4 - s.seat) % 4;
  const source = slotPosition(stage, m.slot),
    end = targets[m.who].at(-1);
  if (!end) return;
  const own = rel === 0,
    angle = own ? (sm ? -0.87 : -0.56) : rel === 2 ? 0.18 : 0.52;
  const direction = [
    [0, 1],
    [1, 0],
    [0, -1],
    [-1, 0],
  ][rel];
  const v = smooth((u - 0.245) / 0.665);
  const height = Math.sin(Math.PI * v);
  const w = mix(source.w, end.w, v) * (1 + 0.15 * height);
  const h = mix(source.d, end.h, v) * (1 + 0.15 * height),
    d = mix(source.h, end.d, v);
  const tilt = mix(Math.PI / 2, angle, smooth((u - 0.448) / 0.41));
  const centerX = end.x + direction[0] * end.h * 0.5 * Math.sin(angle);
  const centerY = end.y + direction[1] * end.h * 0.5 * Math.sin(angle);
  const x = mix(source.x, centerX, v) + height * stage.layout.pitch * (own ? 0.37 : 0);
  const y = mix(source.y, centerY, v);
  const z =
    mix(source.z + source.h / 2, end.h * 0.5 * Math.cos(angle) + Math.abs(Math.sin(angle)) * end.d * 0.48, v) +
    height * stage.layout.pitch * 2.05;
  if (u >= 0.245 && u < 0.91) {
    solid({ kind: 'standing', x, y, z, w, h, d, rel, tilt, t: own ? s.game.drawn : -1 });
  }
  const iw = mix(source.w * 1.28, end.w * 0.95, smooth((u - 0.255) / 0.49));
  drawGrip(stage, rel, P(x, y, z), u, iw);
}
function showRollPrompt(stage) {
  const { can, s, H, cy, half } = stage;
  const g = s.game,
    first = g.opening?.first,
    own = g.turn === s.seat;
  const seat = s.seats[g.turn];
  let node = can.parentElement.querySelector('.roll-request');
  if (node?.dataset.turn !== String(s.turnSeq)) {
    node?.remove();
    node = document.createElement('section');
    node.className = 'roll-request';
    node.dataset.turn = s.turnSeq;
    node.setAttribute('role', 'status');
    const main = document.createElement('strong'),
      detail = document.createElement('span');
    main.textContent =
      (first ? '第二掷' : '庄家首掷') + '　' + (own ? '轮到你了' : '等' + seat.wind + '家 · ' + seat.name);
    if (first) main.dataset.brief = '首掷 ' + (first[0] + first[1]) + ' 点 · 轮到你';
    detail.textContent = first
      ? '首掷 ' + first.join(' + ') + ' = ' + (first[0] + first[1]) + ' 点，轮到' + seat.wind + '家'
      : '庄家坐东，逆时针数到谁，谁再掷';
    if (g.dealer === null) {
      main.textContent = '掷骰定庄　' + (own ? '轮到你了' : '等' + seat.name);
      detail.textContent = '点大坐庄 · 同点先掷优先 · 12 点即定庄';
    } else if (!first && g.dealerRolls?.length) {
      const best = g.dealerRolls.find(x => x.seat === g.dealer);
      const tie = g.dealerRolls.some(x => x !== best && x.total === best.total);
      detail.textContent = seat.name + ' ' + best.total + ' 点坐庄' + (tie ? ' · 同点先掷优先' : ' · 重新掷骰开门');
    }
    if (s.matchId > 1 && s.round === 1 && !first && g.dealer !== null)
      detail.textContent = '第 ' + s.matchId + ' 场已换座 · 你坐' + s.seats[s.seat].wind + '风';
    node.append(main, detail);
    if (own) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.dataset.k = 'roll';
      btn.dataset.turn = s.turnSeq;
      btn.className = 'roll-trigger';
      btn.setAttribute('aria-label', '掷骰子');
      btn.innerHTML = '<i aria-hidden="true"></i>掷骰子';
      node.append(btn);
    }
    can.parentElement.append(node);
  }
  node.style.top = cy + Math.max(half * 0.95, H * 0.112) + 6 + 'px';
}
