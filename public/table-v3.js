import { OPENING_MS, DRAW_MS, wallGeometry, choreography, wallLayer, openingOverlay, movingDraw } from './ceremony.js';
import { bounds, positionTurns } from './turn-marker.js';
/* Jin-chun tabletop. All pieces share a single perspective projection and scene light.
   The underlying game state is read-only. Opponent tiles are represented by their counts only. */
(() => {
  'use strict';
  const L = [-0.57, 0.27, 0.85],
    sprite = [],
    textures = {},
    BG = new Map();
  let live = null,
    frame = 0,
    rev = 0,
    lastEvent = '',
    lastEntry = null,
    fly = null,
    arrival = null,
    opening = null,
    obs,
    priorCanvas = null,
    priorKey = '';
  const reduced = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const schedule = () => {
    if (!frame)
      frame = requestAnimationFrame(() => {
        frame = 0;
        if (live && live.can.isConnected) draw(live);
      });
  };
  let initialized = false;
  function loadMaterials() {
    if (initialized) return;
    initialized = true;
    for (let t = -1; t < 34; t++) {
      const im = new Image();
      const xml =
        '<svg xmlns="http://www.w3.org/2000/svg" width="160" height="210" viewBox="0 0 64 84">' +
        JCTileArt(t) +
        '</svg>';
      im.onload = () => {
        rev++;
        schedule();
      };
      im.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(xml);
      sprite[t + 1] = im;
    }
    for (const key of ['crane', 'walnut', 'night', 'hand', 'scholar']) {
      const im = new Image();
      im.onload = () => {
        rev++;
        BG.clear();
        schedule();
      };
      im.src = {
        crane: '/crane.webp',
        walnut: '/walnut-v3.webp',
        night: '/wall-night.webp',
        hand: '/draw-hand.webp',
        scholar: '/draw-scholar.webp',
      }[key];
      textures[key] = im;
    }
  }
  const rgb = (r, g, b) => 'rgb(' + [r, g, b].map((a) => Math.round(Math.max(0, Math.min(255, a)))).join(',') + ')';
  const as = (col, k) => rgb(col[0] * k, col[1] * k, col[2] * k);
  const ivo = [242, 239, 226],
    redBack = [178, 42, 30],
    tealBack = [30, 121, 112];
  const { poly, line, orient, drawCloth, instrument } = window.JCSurface;
  function affine(c, im, p0, p1, p3) {
    if (!im?.complete || !im.naturalWidth) return;
    c.save();
    c.transform(
      (p1[0] - p0[0]) / im.naturalWidth,
      (p1[1] - p0[1]) / im.naturalWidth,
      (p3[0] - p0[0]) / im.naturalHeight,
      (p3[1] - p0[1]) / im.naturalHeight,
      p0[0],
      p0[1],
    );
    c.drawImage(im, 0, 0);
    c.restore();
  }
  function draw({ can, s, sel, values }) {
    const marker = can.parentElement.querySelector('.seat-turn');
    const large = localStorage.getItem('yu.tiles') === 'large',
      night = localStorage.getItem('yu.skin') === 'night';
    const W = can.clientWidth,
      H = can.clientHeight;
    if (W < 40 || H < 80) return;
    const dpr = Math.min(2, Math.max(1.5, devicePixelRatio || 1), Math.sqrt(5400000 / (W * H))),
      key = [
        W,
        H,
        dpr,
        rev,
        night,
        large,
        can.hasAttribute('data-check-layout'),
        s.code,
        s.round,
        s.seq,
        sel,
        values.join('.'),
        s.game.players.map((p) => p.river.length + '-' + p.meld.length).join(','),
      ].join('|');
    if (can === priorCanvas && key === priorKey && !fly && !arrival && !opening) return;
    priorCanvas = can;
    priorKey = key;
    if (can.width !== Math.round(W * dpr) || can.height !== Math.round(H * dpr)) {
      can.width = Math.round(W * dpr);
      can.height = Math.round(H * dpr);
    }

    const lacquerRed = night ? tealBack : redBack;
    const c = can.getContext('2d', { alpha: false });
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    const sm = H * 8 > W * 9,
      tablet = sm && H < W * 1.66,
      F = Math.max(W * 1.85, H * 1.95),
      cy = H * (sm ? 0.431 : 0.424),
      co = sm ? 0.858 : 0.753,
      si = Math.sqrt(1 - co * co);
    const P = (x, y, z) => {
        let k = F / (F - y * si - z * co);
        return [W * 0.5 + x * k, cy + (y * co - z * si) * k];
      },
      WY = (p) => (p - cy) / (co + (si * (p - cy)) / F),
      relP = (a) => P(...a);

    const bgKey = W + '-' + H + '-' + dpr + '-' + night;
    if (!BG.has(bgKey)) {
      const b = document.createElement('canvas');
      b.width = can.width;
      b.height = can.height;
      const q = b.getContext('2d');
      q.scale(dpr, dpr);
      drawCloth(q, W, H, sm, cy, textures, night);
      BG.clear();
      BG.set(bgKey, b);
    }
    c.drawImage(BG.get(bgKey), 0, 0, W, H);
    function tile(x, y, z, w, d, h, rel, t, kind, attr = {}) {
      items.push({ x, y, z, w, d, h, rel, t, kind, ...attr });
    }
    // Body is a rounded rectangular cross section, revolved into a true bevel with successive tangent rings.
    // For the two side players, tilt physically outward around the base so the lacquerRed rear broadens in the camera.
    function world(i, u, v, z) {
      const [R, O] = orient[i.rel],
        rot = i.tilt ?? (i.kind === 'standing' ? (i.rel === 0 ? (sm ? -0.87 : -0.56) : i.rel === 2 ? 0.18 : 0.52) : 0),
        cs = Math.cos(rot),
        sn = Math.sin(rot);
      if (i.tilt != null) z -= i.h / 2;
      const y = v * cs + z * sn,
        high = z * cs - v * sn + (i.tilt == null ? Math.abs(sn) * i.d * 0.48 : 0);
      return [i.x + R[0] * u + O[0] * y, i.y + R[1] * u + O[1] * y, i.z + high];
    }
    function cornersOf(i, w, d, z, rad) {
      const a = w / 2,
        b = d / 2,
        r = Math.min(rad, a * 0.7, b * 0.8),
        nc = i.w >= 28 ? 4 : 3,
        pts = [];
      for (const [cx, cy, ang] of [
        [a - r, -b + r, -Math.PI / 2],
        [a - r, b - r, 0],
        [-a + r, b - r, Math.PI / 2],
        [-a + r, -b + r, Math.PI],
      ])
        for (let k = 0; k <= nc; k++) {
          const t = ang + (k * Math.PI * 0.5) / nc;
          pts.push(world(i, cx + r * Math.cos(t), cy + r * Math.sin(t), z));
        }
      return pts;
    }
    function softFill(i, major, minor, alpha, dx, dy) {
      const p = P(i.x + dx, i.y + dy, 0),
        tar = P(i.x + dx + major, i.y + dy, 0),
        r = Math.abs(tar[0] - p[0]);
      if (!r) return;
      c.save();
      c.translate(...p);
      c.scale(1, minor / major);
      const grad = c.createRadialGradient(0, 0, 0, 0, 0, r);
      grad.addColorStop(0, 'rgba(6,18,14,' + alpha + ')');
      grad.addColorStop(0.65, 'rgba(7,19,15,' + alpha * 0.55 + ')');
      grad.addColorStop(1, 'rgba(6,18,14,0)');
      c.fillStyle = grad;
      c.fillRect(-r, -r, r * 2, r * 2);
      c.restore();
    }
    function shadow(i) {
      const shift = (i.h + i.z) * 0.27,
        side = i.rel % 2 === 1;
      const nx = side ? i.d * 0.9 : i.w * 0.77,
        ny = (side ? i.w * 0.66 : i.d * 0.92) * 0.72;
      softFill(i, Math.max(nx + shift * 0.6, ny), Math.max(2, ny + shift * 0.1), 0.27, shift * 0.7, -shift * 0.22);
      if (!i.z) {
        softFill(i, Math.max(3, nx), Math.max(2, ny), 0.52, 0, 1);
        const bb = cornersOf(i, i.w * 0.9, i.d * 0.87, 0, i.w * 0.09);
        poly(
          c,
          bb.map(([x, y]) => P(x, y, 0)),
          'rgba(5,16,10,.15)',
        );
      }
    }
    function solid(i) {
      const { w, d, h, rel, t, kind } = i,
        standing = kind === 'standing',
        back = kind === 'back',
        zB = Math.min(d * 0.21, w * 0.062),
        rad = Math.min(d * 0.23, w * 0.09),
        baseRad = rad * 0.75;
      const rows =
        w >= 28
          ? [
              [rad * 0.66, 0],
              [rad * 0.22, zB * 0.36],
              [0, zB],
              [0, h - zB],
              [rad * 0.22, h - zB * 0.34],
              [rad * 0.66, h],
            ]
          : [
              [rad * 0.5, 0],
              [0, zB],
              [0, h - zB],
              [rad * 0.5, h],
            ];
      if (h * (standing ? 0.055 : 0.26) > zB) {
        rows.splice(w >= 28 ? 3 : 2, 0, [0, h * (standing ? 0.055 : 0.26)]);
      }
      const rings = rows.map(([inset, z]) =>
        cornersOf(i, w - inset * 2, d - inset * 2, z, Math.max(baseRad, rad - inset * 0.45)),
      );
      const N = rings[0].length;
      const hullPoints = rings[0].concat(rings.at(-1)).map(relP),
        by0 = hullPoints.sort((a, b) => a[0] - b[0] || a[1] - b[1]),
        cross = (a, b, p) => (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]),
        hl = (a) => {
          const h = [];
          for (const p of a) {
            while (h.length > 1 && cross(h.at(-2), h.at(-1), p) <= 0) h.pop();
            h.push(p);
          }
          h.pop();
          return h;
        };
      const hull0 = [...hl(by0), ...hl([...by0].reverse())];
      stage.blocked?.push(bounds(hull0));
      poly(c, hull0, '#b6ab92');
      for (let q = 0; q < rings.length - 1; q++) {
        const down = rings[q],
          up = rings[q + 1];
        for (let k = 0; k < N; k++) {
          const a = down[k],
            b = down[(k + 1) % N],
            cc = up[(k + 1) % N],
            dd = up[k],
            f = [a, b, cc, dd].map(relP);
          if (cross(f[0], f[1], f[2]) < -0.05) continue;
          const e1 = b.map((v, j) => v - a[j]),
            e2 = dd.map((v, j) => v - a[j]),
            normal = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]],
            length = Math.hypot(...normal) || 1;
          const nx = normal[0] / length,
            ny = normal[1] / length,
            nz = normal[2] / length;
          const normalLamp = nx * L[0] + ny * L[1] + nz * L[2];
          const O = orient[rel][1],
            rear =
              i.tilt != null
                ? (nx * O[0] + ny * O[1]) * Math.cos(i.tilt) - nz * Math.sin(i.tilt) < -0.38
                : nx * O[0] + ny * O[1] < -0.38;
          const bottom = rows[q + 1][1] <= h * (standing ? 0.07 : 0.28);
          let material = (back ? !bottom : standing ? rear || bottom : bottom) ? lacquerRed : ivo;
          if (standing && rel === 0 && i.tilt == null && !bottom) material = ivo;
          const aim = material === lacquerRed ? 0.98 : 0.855;
          const mid = (aim + 0.13 * Math.max(-0.75, normalLamp)) * (q === 0 ? 0.86 : 1);
          const spec = Math.max(0, normalLamp - 0.45) * 0.07;
          let fill;
          if (w < 20 || (q !== 2 && q !== 3)) {
            fill = as(material, mid + spec);
          } else {
            fill = c.createLinearGradient(f[3][0], f[3][1], f[0][0] + 0.1, f[0][1] + 0.1);
            fill.addColorStop(0, as(material, mid + spec + 0.032));
            fill.addColorStop(0.62, as(material, mid + spec));
            fill.addColorStop(1, as(material, (mid + spec) * 0.952));
          }
          poly(c, f, fill, fill, 0.29);
        }
      }
      const top = rings.at(-1).map(relP);
      const start = top[0],
        end = top[Math.floor(N * 0.5)],
        grad = c.createLinearGradient(...start, end[0] + 0.01, end[1] + 0.01);
      const tc = back ? lacquerRed : ivo;
      grad.addColorStop(0, as(tc, 1.04));
      grad.addColorStop(0.56, as(tc, 1.01));
      grad.addColorStop(1, as(tc, 0.93));
      poly(c, top, grad);
      if (w > 26) {
        c.save();
        c.globalAlpha = 0.11;
        line(c, top.slice(0, Math.floor(N * 0.25) + 1), '#fff5de', 0.5);
        c.restore();
      }
      if (standing) {
        if (rel === 0 && (i.tilt == null || i.tilt < Math.atan2(si, co)) && t >= 0) {
          const f = d / 2 + 0.03;
          const outline = [
            [-0.436, 0.995],
            [0.436, 0.995],
            [0.485, 0.968],
            [0.49, 0.12],
            [0.457, 0.057],
            [-0.457, 0.057],
            [-0.49, 0.12],
            [-0.485, 0.968],
          ].map(([u, v]) => relP(world(i, u * w, f, v * h)));
          const resin = c.createLinearGradient(...outline[0], ...outline[5]);
          resin.addColorStop(0, '#e9daca');
          resin.addColorStop(0.05, '#fffdf1');
          resin.addColorStop(0.36, '#fffefa');
          resin.addColorStop(0.76, '#f9f6ee');
          resin.addColorStop(0.97, '#eee5d7');
          resin.addColorStop(1, '#cdc1ad');
          poly(c, outline, resin, '#d3c9b7', 0.45);
          line(c, outline.slice(0, 3), '#fffef6', Math.max(0.7, w * 0.015));
          line(c, outline.slice(3, 6), '#9e8d777c', Math.max(0.55, w * 0.008));
          const pts = [
            [-0.46 * w, f, 0.945 * h],
            [0.46 * w, f, 0.945 * h],
            [-0.46 * w, f, 0.105 * h],
          ].map((p) => relP(world(i, ...p)));
          affine(c, sprite[t + 1], ...pts);
        } else {
          const v = -d / 2 - 0.02;
          const pp = [
            [-0.37 * w, v, 0.87 * h],
            [0.37 * w, v, 0.87 * h],
            [-0.37 * w, v, 0.19 * h],
          ].map((p) => relP(world(i, ...p)));
          if (Math.abs(cross(pp[0], pp[1], pp[2])) > w * 0.32) affine(c, sprite[0], ...pp);
        }
        const cap = [
          [-w * 0.4, -d * 0.36],
          [w * 0.4, -d * 0.36],
          [w * 0.4, -d * 0.14],
          [-w * 0.4, -d * 0.14],
        ].map(([u, v]) => relP(world(i, u, v, h + 0.014)));
        if (rel !== 0) poly(c, cap, night ? '#459e8b' : '#db6339');
      } else {
        const a = w * 0.46,
          b = d * 0.46;
        const pts = [
          [-a, -b],
          [a, -b],
          [-a, b],
        ].map(([u, v]) => relP(world(i, u, v, h + 0.08)));
        affine(c, sprite[(kind === 'back' ? -1 : t) + 1], ...pts);
      }

      if (i.zone === 'river' && sel >= 0 && values[sel] === i.t) {
        c.save();
        poly(c, top, '#ffbd4350', '#f5c958', 1);
        c.restore();
      }
      if (i.last) {
        c.save();
        c.lineJoin = 'round';
        c.shadowColor = '#ff9c24';
        c.shadowBlur = w * 0.24;
        line(c, [...top, top[0]], '#ffd15b', Math.max(1.5, w * 0.06));
        const [x, y] = P(i.x, i.y, i.z + h);
        const v = Math.max(4, w * 0.19);
        poly(
          c,
          [
            [x - v * 0.84, y - v * 3.3],
            [x, y - v * 2.32],
            [x + v * 0.84, y - v * 3.3],
          ],
          '#ffda65',
          '#9a4216',
          1,
        );
        c.restore();
      }
      if (i.hit !== undefined) {
        if (mine.ting && drawn && i.hit === values.length - 1 && i.hit !== sel) {
          c.save();
          c.lineJoin = 'round';
          c.shadowBlur = 10;
          c.shadowColor = '#93fff1';
          line(c, [...hull0, hull0[0]], '#5decdc', Math.max(2, w * 0.047));
          c.restore();
        }
        if (i.hit === sel) {
          c.save();
          c.shadowBlur = 12;
          c.shadowColor = '#ffbc33';
          c.lineJoin = 'round';
          line(c, [...hull0, hull0[0]], '#ffdc67', Math.max(2, w * 0.04));
          c.restore();
        }
        const all = rings.flatMap((rr) => rr.map(relP));
        const by = all.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
        const hull = [...hl(by), ...hl([...by].reverse())];
        hits[i.hit] = [
          Math.min(...all.map((p) => p[0])),
          Math.min(...all.map((p) => p[1])),
          Math.max(...all.map((p) => p[0])),
          Math.max(...all.map((p) => p[1])),
          hull,
        ];
      }
    }
    const g = s.game,
      items = [],
      hits = [];
    const mine = g.players[s.seat],
      drawn = g.drawn != null && g.turn === s.seat && !g.claims;
    const mapSeat = (rel, lateral, out) => {
      const [R, O] = orient[rel];
      return [R[0] * lateral + O[0] * out, R[1] * lateral + O[1] * out];
    };
    const oppW = Math.min(W * (sm ? 0.043 : 0.026), H * 0.056);
    const portraitFar = Math.max(H * (tablet ? 0.178 : 0.158), Math.min(W * 0.12, H * 0.067) + 2 * H * 0.012 + 52);
    const now = performance.now();
    if (fly && (reduced() || now - fly.time >= 230)) fly = null;
    if (opening && now - opening.time >= opening.duration) opening = null;
    if (arrival && now - arrival.time >= arrival.duration) arrival = null;
    if (fly || arrival || opening) schedule();
    const farY = WY(sm ? portraitFar : H * 0.082),
      nearY = WY(H * 0.973),
      sideX = W * (sm ? 0.416 : 0.341);
    const ownW = Math.min(
      W / (sm ? (large ? 8.1 : 9.85) : large ? 17.4 : 21.7),
      H * (sm ? (large ? 0.064 : 0.053) : large ? 0.11 : 0.09),
    );
    const blocks = values.map((t, j) => ({ w: 1.018 + (drawn && j === values.length - 1 ? 0.28 : 0), t, j }));
    for (const m of mine.meld) {
      const n = m.kind === 'peng' ? 3 : 4;
      blocks.push({ w: 0.71 * n + 0.22, m, n });
    }
    const width = (arr) => arr.reduce((a, b) => a + b.w, 0);
    let lines = [blocks];
    if (sm && width(blocks) > 8.4) {
      let cut = 1,
        diff = Infinity;
      for (let j = 1; j < blocks.length; j++) {
        const gap = Math.abs(width(blocks.slice(0, j)) - width(blocks.slice(j)));
        if (gap < diff) {
          cut = j;
          diff = gap;
        }
      }
      lines = [blocks.slice(0, cut), blocks.slice(cut)];
    }
    const frontScale = F / (F - nearY * si);
    const unit = Math.min(
      ownW,
      (W * (sm ? (large ? 0.975 : 0.868) : large ? 0.934 : 0.792)) / (frontScale * Math.max(...lines.map(width))),
    );
    const upperY = lines.length === 1 ? nearY : WY(H * 0.973 - unit * frontScale * 1.92);
    const rackTop = P(0, upperY - unit * 1.19, unit * 1.36)[1];
    can.parentElement.style.setProperty('--rack', Math.ceil(H - rackTop) + 'px');
    can.parentElement.classList.toggle('large-hand', large);
    const riverCount = Math.max(...g.players.map((p) => p.river.filter((r) => !r.taken).length));
    const cols = sm ? 5 : 6,
      rows = Math.max(3, Math.ceil(riverCount / cols));
    const spread = sm ? 2.61 : 3.04;
    const reach = spread + rows * 1.32 + 0.82;

    const layout = wallGeometry({ W, H, sm, rackTop, WY, sideX });
    const d = Math.min(
      H * 0.058,
      W * (sm ? 0.069 : 0.034),
      (layout.x - layout.pitch * 0.95) / reach,
      (layout.far - layout.pitch * 0.93) / reach,
      (layout.near - layout.pitch * 1.68) / reach,
    );
    const half = d * spread;
    const stage = { c, can, P, sm, night, layout, cy, W, H, half, s, now, mapSeat, textures };
    const step = choreography(stage, opening, arrival);
    if (marker && !step.dealing && !step.moving && !fly) stage.blocked = [];
    const targets = [[], [], [], []];
    function standingPiece(piece) {
      const who = (s.seat + piece.rel) % 4;
      const index = targets[who].length;
      targets[who].push(piece);
      if (index >= step.shown[who]) return;
      if (step.dealing) {
        if (!piece.rel) {
          const a = step.standing;
          const tilt = ((1 - a) * Math.PI) / 2 + a * (sm ? -0.87 : -0.56);
          const h = piece.h * (0.7 + 0.3 * a);
          items.push({
            ...piece,
            h,
            tilt,
            hit: undefined,
            y: piece.y - piece.w * (1.32 - a * 0.91),
            z:
              Math.cos(tilt) * h * 0.5 +
              Math.abs(Math.sin(tilt)) * piece.d * 0.49 +
              piece.w * 0.27 * Math.sin(Math.PI * a),
          });
        } else {
          const target = piece.rel === 2 ? 0.18 : 0.52;
          const tilt = target + (1 - step.standing) * 0.64;
          items.push({ ...piece, tilt, z: Math.cos(tilt) * piece.h * 0.5 + Math.sin(tilt) * piece.d * 0.5 });
        }
      } else items.push(piece);
    }
    function rack(rel, p) {
      const n = p.n,
        groups = p.meld;
      const total = n * 1.022 + groups.reduce((a, m) => a + (m.kind === 'peng' ? 3 : 4) * 0.81 + 0.2, 0);
      const lane = rel === 2 ? W * (sm ? 0.7 : 0.39) : Math.min(-farY * 1.64, WY(rackTop) * (sm ? 1.59 : 1.34));
      const w = Math.min(
        rel === 2 ? oppW : sm ? Math.min(W * 0.043, H * 0.026) : Math.min(W * 0.028, H * 0.05),
        (sm && rel !== 2 ? Math.min(lane, H * 0.352) : lane) / (total + (rel === 1 ? groups.length * 0.45 : 0) + 0.4),
      );
      const out = rel === 2 ? -farY : sideX;
      let cur =
        -(total + (rel === 1 ? groups.length * 0.45 : 0)) * w * 0.5 -
        (rel === 3 && !sm ? H * 0.048 : 0) +
        (rel === 1 && !sm ? H * 0.048 : 0);
      for (let j = 0; j < n; j++) {
        const [x, y] = mapSeat(rel, cur + w * 0.5, out);
        standingPiece({ x, y, z: 0, w, d: w * 0.4, h: w * 1.36, rel, t: -1, kind: 'standing' });
        cur += w * 1.022;
      }
      for (const m of groups) {
        cur += w * 0.2;
        if (rel === 1) cur += w * 0.45;
        for (let k = 0; k < (m.kind === 'peng' ? 3 : 4); k++) {
          const [x, y] = mapSeat(rel, cur + w * 0.39, out);
          const t = window.JCMeldFace(m.kind, m.t, k);
          tile(x, y, 0, w * 0.79, w * 1.06, w * 0.35, rel, t, t < 0 ? 'back' : 'meld', { zone: 'meld' });
          cur += w * 0.81;
        }
      }
    }
    for (let rel = 0; rel < 4; rel++) {
      const who = (s.seat + rel) % 4,
        p = g.players[who],
        river = p.river.filter((v) => !v.taken);
      if (rel) rack(rel, p);
      for (let j = 0; j < river.length; j++) {
        const entry = river[j],
          lateral = ((j % cols) - (cols - 1) / 2) * d;
        const out = half + (1.09 + Math.floor(j / cols) * 1.32) * d;
        const latest = !p.river.at(-1)?.taken && j === river.length - 1 && g.last?.seat === who && g.last.t === entry.t;
        let slide = 0,
          arc = 0;
        if (latest && fly && fly.who === who && !reduced()) {
          const u = Math.max(0, 1 - (now - fly.time) / 230);
          if (u) {
            slide = d * 3.6 * u * u;
            arc = d * 1.2 * Math.sin(u * Math.PI);
          }
        }
        const [x, y] = mapSeat(rel, lateral, out + slide);
        tile(x, y, arc, d * 0.98, d * 1.3, d * 0.4, rel, entry.hidden ? -1 : entry.t, entry.hidden ? 'back' : 'river', {
          last: latest,
          zone: 'river',
        });
      }
    }
    for (let lineNo = 0; lineNo < lines.length; lineNo++) {
      const row = lines[lineNo],
        yy = lineNo === 0 ? upperY : nearY;
      let cur = -unit * width(row) * 0.5;
      for (const block of row) {
        if (block.m) {
          cur += unit * 0.12;
          for (let a = 0; a < block.n; a++) {
            const t = window.JCMeldFace(block.m.kind, block.m.t, a);
            tile(cur + unit * 0.345, yy - unit * 0.47, 0, unit * 0.69, unit * 0.94, unit * 0.35, 0, t, t < 0 ? 'back' : 'meld', {
              zone: 'meld',
            });
            cur += unit * 0.71;
          }
          cur += unit * 0.1;
        } else {
          const gap = block.w - 1.018;
          const lift = sel === block.j ? unit * 0.28 : 0;
          standingPiece({
            x: cur + unit * (gap + 0.5),
            y: yy - lift * 0.75,
            z: lift,
            w: unit,
            d: unit * 0.38,
            h: unit * 1.46,
            rel: 0,
            t: block.t,
            kind: 'standing',
            hit: block.j,
          });
          cur += unit * block.w;
        }
      }
    }
    wallLayer(stage, step);
    for (const i of items) shadow(i);
    const body = instrument(c, P, half, s);
    stage.blocked?.push(bounds(body));
    can.dataset.winds = Array.from({ length: 4 }, (_, rel) => {
      const seat = (s.seat + rel) % 4;
      return s.seats[seat].wind + (g.dealer === seat ? '庄' : '');
    }).join(' ');
    items.sort((a, b) => a.y + a.h * 0.35 + a.z * 0.15 - (b.y + b.h * 0.35 + b.z * 0.15));
    for (const i of items) solid(i);
    if (step.dealing) openingOverlay(stage, step, targets);
    if (step.moving) movingDraw(stage, step, targets, solid);
    if (can.hasAttribute('data-check-layout')) {
      const outline = (i) => {
        const p = [...cornersOf(i, i.w, i.d, 0, i.w * 0.06), ...cornersOf(i, i.w, i.d, i.h, i.w * 0.06)]
          .map(relP)
          .sort((a, b) => a[0] - b[0] || a[1] - b[1]);
        const cross = (a, b, q) => (b[0] - a[0]) * (q[1] - a[1]) - (b[1] - a[1]) * (q[0] - a[0]);
        const hull = (a) => {
          let h = [];
          for (let x of a) {
            while (h.length > 1 && cross(h.at(-2), h.at(-1), x) <= 0) h.pop();
            h.push(x);
          }
          h.pop();
          return h;
        };
        return hull(p).concat(hull([...p].reverse()));
      };
      const separated = (a, b) => {
        for (let list of [a, b])
          for (let k = 0; k < list.length; k++) {
            let v = list[k],
              q = list[(k + 1) % list.length],
              nx = q[1] - v[1],
              ny = v[0] - q[0],
              l = Math.hypot(nx, ny) || 1;
            let proj = (p) => (p[0] * nx + p[1] * ny) / l,
              aa = a.map(proj),
              bb = b.map(proj);
            if (Math.max(...aa) <= Math.min(...bb) + 1 || Math.max(...bb) <= Math.min(...aa) + 1) return true;
          }
        return false;
      };
      const models = items.filter((i) => i.kind !== 'die').map((i) => ({ i, p: outline(i) })),
        collisions = [];
      for (let j = 0; j < models.length; j++) {
        let a = models[j];
        if (a.i.zone !== 'river') continue;
        for (let k = 0; k < models.length; k++) {
          if (k === j) continue;
          const b = models[k];
          if (b.i.zone === 'river' && (k < j || a.i.rel === b.i.rel)) continue;
          if (!separated(a.p, b.p)) collisions.push([a.i.rel, b.i.rel, b.i.zone || b.i.kind, j, k]);
        }
      }
      const pointInside = (p, path) => {
        let u = null;
        for (let j = 0; j < path.length; j++) {
          const a = path[j],
            b = path[(j + 1) % path.length],
            v = (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
          if (Math.abs(v) < 0.05) continue;
          if (u === null) u = v > 0;
          else if (u !== v > 0) return false;
        }
        return true;
      };
      let sampleCount = 0,
        coveredCount = 0,
        centersCovered = 0,
        centerHits = 0;
      for (let j = 0; j < models.length; j++) {
        const a = models[j];
        if (a.i.zone !== 'river') continue;
        if (!separated(a.p, body)) centerHits++;
        for (const u of [-0.23, 0, 0.23])
          for (const v of [-0.24, 0, 0.24]) {
            const p = relP(world(a.i, a.i.w * u, a.i.d * v, a.i.h + 0.08)),
              cover = models.slice(j + 1).some((b) => pointInside(p, b.p));
            sampleCount++;
            if (cover) {
              coveredCount++;
              if (u === 0 && v === 0) centersCovered++;
            }
          }
      }
      can.dataset.layout = JSON.stringify({
        river: models.filter((x) => x.i.zone === 'river').length,
        melds: Array.from({length:4}, (_,rel) => items.filter(i=>i.zone==='meld' && i.rel===rel).map(i=>({face:i.t,kind:i.kind}))),
        collisions,
        tile: d,
        normal: ownW,
        center: half,
        centerHits,
        faceSamples: sampleCount,
        coveredCount,
        centersCovered,
      });
    }
    const hb = document.querySelectorAll('.hand-hit button');
    hits.forEach((r, j) => {
      let el = hb[j];
      if (el) {
        el.style.left = r[0] + 'px';
        el.style.top = r[1] + 'px';
        el.style.width = Math.max(1, r[2] - r[0]) + 'px';
        el.style.height = Math.max(1, r[3] - r[1]) + 'px';
        el.style.clipPath =
          'polygon(' +
          r[4]
            .map(
              (p) =>
                (((p[0] - r[0]) / (r[2] - r[0])) * 100).toFixed(2) +
                '% ' +
                (((p[1] - r[1]) / (r[3] - r[1])) * 100).toFixed(2) +
                '%',
            )
            .join(',') +
          ')';
      }
    });
    if (stage.blocked) positionTurns(can, stage.blocked);
    can.dataset.ready = '1';
  }

  function stop() {
    obs?.disconnect();
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
    live = null;
    priorCanvas = null;
    fly = null;
    arrival = null;
    opening = null;
    lastEntry = null;
    lastEvent = '';
  }
  function mount(can, s, sel, values, clockNow = Date.now()) {
    loadMaterials();
    const last = s.game.last,
      count = s.game.players.reduce((n, p) => n + p.river.length, 0);
    const round = [s.code, s.matchId, s.round].join('-');
    if (round !== lastEvent || live?.s.turnSeq !== s.turnSeq) {
      const { game: g } = s;
      const time = performance.now();
      const elapsed = Math.max(0, clockNow - g.openedAt);
      const duration = s.phase === 'roll' ? g.rollReadyAt - g.openedAt : g.playAt ? OPENING_MS : 0;
      opening = elapsed < duration && !count && !g.drawEvent ? { duration, time: time - elapsed } : null;
      const sameRound = round === lastEvent;
      fly = sameRound && count > lastEntry && last ? { who: last.seat, time } : null;
      const event = g.drawEvent;
      arrival =
        sameRound && event?.turn === s.turnSeq ? { time, event, duration: DRAW_MS + (g.actions?.hu ? 560 : 0) } : null;
    }
    if (can !== live?.can) {
      obs?.disconnect();
      obs = new ResizeObserver(schedule);
      obs.observe(can);
    }
    lastEvent = round;
    lastEntry = count;
    live = { can, s, sel, values };
    draw(live);
  }
  window.JCTable = { mount, stop, refresh: schedule };
})();
