// Felt, rails and wind indicator share the tile camera and four seat orientations.
(() => {
  'use strict';
  function poly(c, p, fill, line, w = 1) {
    c.beginPath();
    p.forEach((v, i) => (i ? c.lineTo(...v) : c.moveTo(...v)));
    c.closePath();
    if (fill) {
      c.fillStyle = fill;
      c.fill();
    }
    if (line) {
      c.strokeStyle = line;
      c.lineWidth = w;
      c.stroke();
    }
  }
  function line(c, xy, co, width = 1) {
    c.beginPath();
    xy.forEach((v, i) => (i ? c.lineTo(...v) : c.moveTo(...v)));
    c.strokeStyle = co;
    c.lineWidth = width;
    c.stroke();
  }
  const orient = [
    [
      [1, 0],
      [0, 1],
    ],
    [
      [0, -1],
      [1, 0],
    ],
    [
      [-1, 0],
      [0, -1],
    ],
    [
      [0, 1],
      [-1, 0],
    ],
  ];
  function drawCloth(q, W, H, sm, cy, textures, night) {
    q.fillStyle = '#071b22';
    q.fillRect(0, 0, W, H);
    const cloth = night ? textures.night : textures.crane;
    if (cloth?.naturalWidth) {
      q.drawImage(cloth, sm ? -W * 0.12 : W * 0.03, 0, sm ? W * 1.24 : W * 0.94, H);
    }
    const light = q.createRadialGradient(W * 0.48, cy, W * 0.03, W * 0.51, cy, Math.max(W * 0.64, H * 0.7));
    light.addColorStop(0, 'rgba(16,173,168,.29)');
    light.addColorStop(0.53, 'rgba(8,67,94,.38)');
    light.addColorStop(1, 'rgba(3,6,23,.88)');
    q.fillStyle = light;
    q.fillRect(0, 0, W, H);
    const sun = q.createLinearGradient(0, H * 0.6, W * 0.75, 0);
    for (const [n, alpha] of [
      [0, 0],
      [0.29, 0],
      [0.42, 0.08],
      [0.44, 0.02],
      [0.49, 0.06],
      [0.57, 0.02],
      [0.64, 0],
      [1, 0],
    ]) {
      sun.addColorStop(n, 'rgba(241,229,164,' + alpha + ')');
    }
    q.fillStyle = sun;
    q.fillRect(0, 0, W, H);
    const rim = sm ? 0.037 : 0.1;
    for (const side of [-1, 1]) {
      q.save();
      if (side === 1) {
        q.translate(W, 0);
        q.scale(-1, 1);
      }
      const border = [
        [0, 0],
        [W * rim, 0],
        [-W * 0.02, H],
        [0, H],
      ];
      const g = q.createLinearGradient(0, 0, W * rim, (W * rim * (rim + 0.02) * W) / H);
      g.addColorStop(0, '#0a0c1e');
      g.addColorStop(0.34, '#2e1520');
      g.addColorStop(0.75, '#592c26');
      g.addColorStop(0.95, '#2c1720');
      g.addColorStop(1, '#100f19');
      q.shadowColor = '#06101e';
      q.shadowBlur = H * 0.05;
      poly(q, border, g);
      q.shadowBlur = 0;
      q.clip();
      if (textures.walnut?.naturalWidth) {
        q.globalAlpha = 0.27;
        q.fillStyle = q.createPattern(textures.walnut, 'repeat');
        q.fillRect(0, 0, W, H);
        q.globalAlpha = 1;
      }
      for (const [f, col, size] of [
        [1, '#180e16', 5],
        [0.97, '#c28849', 1.3],
        [0.94, '#ffdc996b', 0.8],
        [0.71, '#2b1220', 3],
        [0.69, '#ffc87647', 1],
      ]) {
        line(
          q,
          [
            [W * rim * f, 0],
            [W * (rim * f - rim - 0.02), H],
          ],
          col,
          size,
        );
      }
      q.restore();
    }
    if (!sm) {
      const corners = [
        [0.211, 0.122],
        [0.789, 0.122],
        [0.873, 0.786],
        [0.127, 0.786],
      ].map(([x, y]) => [W * x, H * y]);
      poly(q, corners, null, 'rgba(238,212,154,.24)', 1.1);
      for (let k = 0; k < 4; k++) {
        const p = corners[k];
        line(q, [p, [W * 0.5, cy]], 'rgba(242,215,153,.145)', 1);
        q.save();
        q.translate(...p);
        q.scale(k === 1 || k === 2 ? -1 : 1, k > 1 ? -1 : 1);
        const u = H * 0.004;
        q.scale(u, u);
        line(
          q,
          [
            [-3, 10],
            [-2, 7],
            [4, 7],
            [5, 3],
            [2, 3],
            [-1, 13],
          ],
          '#ceaf6a9c',
          0.42,
        );
        line(
          q,
          [
            [-3, 10],
            [7, 10],
            [9, 2],
            [12, 2],
          ],
          '#ceaf6a9c',
          0.42,
        );
        q.restore();
      }
    }
  }
  function instrument(c, P, half, s) {
    const g = s.game;
    const bevel = (k, z, b = 0.18) => {
      const a = k * half,
        l = a * (1 - b);
      return [
        [-l, -a],
        [l, -a],
        [a, -l],
        [a, l],
        [l, a],
        [-l, a],
        [-a, l],
        [-a, -l],
      ].map(([x, y]) => P(x, y, z));
    };
    const rise = half * 0.078;
    const gold = c.createLinearGradient(...P(-half, -half, 0), ...P(half, half, 0));
    for (const [t, r] of [
      [0, '#ffecb1'],
      [0.21, '#a26637'],
      [0.43, '#edc088'],
      [0.51, '#fff4b3'],
      [0.67, '#926345'],
      [1, '#e5b473'],
    ])
      gold.addColorStop(t, r);
    const lacquer = c.createLinearGradient(...P(0, -half, 0), ...P(0, half, 0));
    lacquer.addColorStop(0, '#3e5060');
    lacquer.addColorStop(0.45, '#1e2c3f');
    lacquer.addColorStop(1, '#10192a');
    c.save();
    c.shadowColor = '#020819df';
    c.shadowBlur = half * 0.21;
    c.shadowOffsetY = half * 0.08;
    const base = bevel(1, 0);
    poly(c, base, '#141421');
    c.restore();
    for (const [k, z, col] of [
      [1, 0.25, '#242234'],
      [1, 0.62, '#151125'],
      [0.995, 0.85, gold],
      [0.977, 1, lacquer],
      [0.925, 1, '#0a1421'],
      [0.902, 1, '#2e3c49'],
      [0.872, 1, '#161c2d'],
      [0.59, 1, gold],
      [0.574, 1, '#172336'],
      [0.527, 1, '#070f1d'],
    ])
      poly(c, bevel(k, z * rise, k < 0.6 ? 0.31 : 0.16), col);
    const [x, y] = P(0, 0, rise);
    const unit = half / 3;
    c.save();
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    for (let rel = 0; rel < 4; rel++) {
      const i = (s.seat + rel) % 4,
        active = window.JCAction.isActive(s, i);
      const seat = s.seats[i];
      const [R, O] = orient[rel],
        spot = (a, b) => P((a * R[0] + b * O[0]) * half, (a * R[1] + b * O[1]) * half, rise + 0.1);
      const text = spot(0, 0.729);
      c.save();
      c.translate(...text);
      c.rotate(rel === 1 ? -Math.PI / 2 : rel === 3 ? Math.PI / 2 : 0);
      c.fillStyle = active ? '#ffda7e' : '#e0c194';
      c.font = 'bold ' + Math.max(8, unit * 0.508) + 'px Georgia,serif';
      c.fillText(String(seat.score), 0, 0);
      c.restore();
      const wind = spot(-0.7, 0.69);
      const dealer = i === g.dealer;
      const fontSize = Math.max(10, unit * 0.6);
      const tagWidth = dealer ? 2.24 * fontSize : fontSize * 1.28;
      c.save();
      c.translate(...wind);
      c.shadowColor = dealer ? '#ed5d2180' : '#0009';
      c.shadowBlur = fontSize * 0.45;
      c.fillStyle = dealer ? '#ae2119' : active ? '#355561' : '#10212e';
      c.strokeStyle = dealer ? '#ffdf76' : active ? '#e2c98d' : '#668286';
      c.lineWidth = Math.max(0.85, unit * 0.036);
      c.beginPath();
      c.roundRect(-tagWidth / 2, -fontSize * 0.618, tagWidth, fontSize * 1.25, fontSize * 0.2);
      c.fill();
      c.stroke();
      c.shadowBlur = 0;
      c.fillStyle = dealer ? '#fff0a0' : active ? '#ffe1a0' : '#e7f2f8';
      c.font = 'bold ' + fontSize + 'px "PingFang SC",sans-serif';
      c.fillText(seat.wind ? seat.wind + (dealer ? '庄' : '') : String(g.dealerRolls?.find(x => x.seat === i)?.total ?? '待'), 0, 0.02 * fontSize);
      c.restore();
      const path = [spot(-0.53, 0.95), spot(-0.44, 0.89), spot(0.44, 0.89), spot(0.53, 0.95)];
      c.save();
      if (active) {
        c.shadowColor = '#ffb235';
        c.shadowBlur = unit * 0.45;
      }
      poly(c, path, active ? '#ffdb74' : '#657183');
      if (active) line(c, [spot(-0.33, 0.925), spot(0.33, 0.925)], '#fffbd7', Math.max(1, unit * 0.045));
      c.restore();
    }
    c.shadowColor = '#46fdde7a';
    c.shadowBlur = unit * 0.18;
    c.fillStyle = '#83f8ee';
    c.font = 'bold ' + Math.max(9, unit * 0.5) + 'px sans-serif';
    const hand = g.dealer === null ? '定庄' : g.circle ? g.circle.number + '圈 · ' + g.circle.position + '庄' : '第 ' + s.round + ' 局';
    c.fillText(hand, x, y - unit * 0.48, unit * 2.72);
    line(
      c,
      [
        [x - unit * 1.18, y - unit * 0.12],
        [x + unit * 1.18, y - unit * 0.12],
      ],
      '#71e7d777',
      1,
    );
    if (s.phase === 'roll') {
      c.font = 'bold ' + Math.max(9, unit * 0.53) + 'px sans-serif';
      c.fillText(g.dealer === null ? '第' + (g.dealerRolls.length + 1) + '掷' : g.opening ? '再掷' : '首掷', x, y + unit * 0.4);
    } else {
      c.font = 'bold ' + Math.max(11, unit * 0.63) + 'px sans-serif';
      c.fillText('余 ' + g.left, x, y + unit * 0.41);
    }
    c.restore();
    return base;
  }
  window.JCSurface = { poly, line, orient, drawCloth, instrument };
})();
