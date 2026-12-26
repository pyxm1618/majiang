// Dice are rotated in three axes before projection; opposite faces sum to seven.
const dots = [
  [],
  [[0, 0]],
  [
    [-1, -1],
    [1, 1],
  ],
  [
    [-1, -1],
    [0, 0],
    [1, 1],
  ],
  [
    [-1, -1],
    [1, -1],
    [-1, 1],
    [1, 1],
  ],
  [
    [-1, -1],
    [1, -1],
    [0, 0],
    [-1, 1],
    [1, 1],
  ],
  [
    [-1, -1],
    [-1, 0],
    [-1, 1],
    [1, -1],
    [1, 0],
    [1, 1],
  ],
];
const orientations = [
  [0, 1, 1, 1, 2, 1],
  [0, -1, 1, 1, 2, 1],
  [1, 1, 0, 1, 2, 1],
  [1, -1, 0, 1, 2, 1],
  [2, -1, 0, 1, 1, 1],
  [2, 1, 0, 1, 1, 1],
];
const ease = (t) => 1 - (1 - t) ** 3;
function cube(c, x, y, size, result, roll, side) {
  const u = Math.min(1, roll);
  const a = (1 - u) ** 1.55 * 13 * side,
    b = (1 - u) ** 1.6 * 9,
    r = (1 - u) ** 2 * 10 + side * 0.25;
  const X = Math.cos(a),
    Y = Math.sin(a),
    U = Math.cos(b),
    V = Math.sin(b),
    cs = Math.cos(r),
    sn = Math.sin(r);
  const bounce = Math.abs(Math.sin(u * Math.PI * 3.5)) * (1 - u) * 0.77;
  y -= size * (bounce + 0.48 * (1 - u) ** 3);
  function project(p) {
    const xx = U * p[0] + V * p[2],
      zz = U * p[2] - V * p[0],
      yy = X * p[1] - Y * zz,
      z = Y * p[1] + X * zz;
    const q = cs * xx - sn * yy,
      f = sn * xx + cs * yy;
    return [x + size * q, y + size * (f * 0.893 - z * 0.45), f * 0.45 + z * 0.893];
  }
  const others = [1, 2, 3].filter((n) => n !== result && n !== 7 - result);
  const values = [others[0], 7 - others[0], others[1], 7 - others[1], 7 - result, result];
  const faces = [];
  // Close the small bevels where the rounded faces meet.
  const vertices = [];
  for (const a of [-0.49, 0.49])
    for (const b of [-0.49, 0.49]) for (const k of [-0.49, 0.49]) vertices.push(project([a, b, k]));
  vertices.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  function hull(points) {
    const h = [];
    for (const p of points) {
      while (h.length > 1) {
        const a = h.at(-2),
          b = h.at(-1);
        if ((b[0] - a[0]) * (p[1] - a[1]) > (b[1] - a[1]) * (p[0] - a[0])) break;
        h.pop();
      }
      h.push(p);
    }
    h.pop();
    return h;
  }
  const shape = hull(vertices).concat(hull([...vertices].reverse()));
  c.save();
  c.beginPath();
  for (const [x, y] of shape) c.lineTo(x, y);
  c.closePath();
  c.fillStyle = '#eadfc6';
  c.fill();
  c.strokeStyle = '#f0e7d5';
  c.lineWidth = size * 0.035;
  c.lineJoin = 'round';
  c.stroke();
  c.restore();

  orientations.forEach(([axis, sign, l, ls, h, hs], i) => {
    const place = (m, n) => {
      const p = [0, 0, 0];
      p[axis] = 0.5 * sign;
      p[l] = ls * m;
      p[h] = hs * n;
      return project(p);
    };
    const center = place(0, 0);
    if (center[2] <= 0) return;
    const left = place(1, 0),
      down = place(0, 1);
    faces.push({ center, left, down, value: values[i] });
  });
  faces.sort((a, b) => a.center[2] - b.center[2]);
  for (const { center: q, left: l, down: d, value } of faces) {
    c.save();
    c.transform(l[0] - q[0], l[1] - q[1], d[0] - q[0], d[1] - q[1], q[0], q[1]);
    const light = Math.round(158 + 207 * q[2]);
    const ivory = c.createLinearGradient(-0.45, -0.45, 0.5, 0.5);
    ivory.addColorStop(0, '#fff9df');
    ivory.addColorStop(0.22, 'rgb(' + light + ',' + (light - 3) + ',' + (light - 12) + ')');
    ivory.addColorStop(1, 'rgb(' + (light - 11) + ',' + (light - 16) + ',' + (light - 29) + ')');
    c.fillStyle = ivory;
    c.beginPath();
    c.roundRect(-0.5, -0.5, 1, 1, 0.103);
    c.fill();
    c.lineWidth = 0.022;
    c.strokeStyle = '#fff4da';
    c.stroke();
    for (const [a, b] of dots[value]) {
      const x = a * 0.257,
        y = b * 0.257,
        r = value === 1 ? 0.173 : 0.093;
      c.fillStyle = '#fff';
      c.beginPath();
      c.arc(x, y + 0.019, r, 0, Math.PI * 2);
      c.fill();
      const g = c.createRadialGradient(x + 0.019, y + 0.028, 0, x, y, r);
      g.addColorStop(0, value === 1 || value === 4 ? '#f73927' : '#283848');
      g.addColorStop(1, value === 1 || value === 4 ? '#92111a' : '#0c1020');
      c.fillStyle = g;
      c.beginPath();
      c.arc(x, y, r, 0, Math.PI * 2);
      c.fill();
    }
    c.restore();
  }
}
function curvedBox(c, x, y, w, h, r, bg, outline) {
  c.beginPath();
  c.roundRect(x - w / 2, y - h / 2, w, h, r);
  c.fillStyle = bg;
  c.fill();
  if (outline) {
    c.strokeStyle = outline;
    c.lineWidth = 1.4;
    c.stroke();
  }
}
export function castPair(c, stage, pair, from, progress) {
  const { W, H, cy, half } = stage;
  const size = Math.min(W * 0.093, H * 0.079, half * 0.81),
    t = Math.min(1, progress);
  const cx = W * 0.5;
  c.save();
  c.shadowColor = '#01040fee';
  c.shadowBlur = size * 0.38;
  curvedBox(
    c,
    cx,
    cy,
    Math.max(size * 3.75, half * 2.18),
    Math.max(size * 2.36, half * 1.73),
    size * 0.36,
    '#132131',
    '#cc9f57',
  );
  c.shadowBlur = 0;
  curvedBox(
    c,
    cx,
    cy,
    Math.max(size * 3.75, half * 2.18) - 8,
    Math.max(size * 2.36, half * 1.73) - 8,
    size * 0.31,
    '#203736',
    '#706044',
  );
  // Retain all four seat markers when the dice tray covers the counter.
  const w = Math.max(size * 3.75, half * 2.18);
  const h = Math.max(size * 2.36, half * 1.73);
  const font = Math.max(10, size * 0.31);
  for (let rel = 0; rel < 4; rel++) {
    const seat = (stage.s.seat + rel) % 4,
      dealer = seat === stage.s.game.dealer;
    const x = cx + (rel === 1 || rel === 2 ? 1 : -1) * (w / 2 - font * 0.65);
    const y = cy + (rel === 0 || rel === 1 ? 1 : -1) * (h / 2 - font * 0.5);
    curvedBox(
      c,
      x,
      y,
      font * (dealer ? 2.4 : 1.45),
      font * 1.36,
      font * 0.25,
      dealer ? '#a82219' : '#112334',
      dealer ? '#ffdf76' : '#af905d',
    );
    c.fillStyle = dealer ? '#ffeba7' : '#ffefd0';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.font = 'bold ' + font + 'px "PingFang SC",sans-serif';
    c.fillText(stage.s.seats[seat].wind + (dealer ? '庄' : ''), x, y + font * 0.03);
  }
  const direction = [
    [0, 1],
    [1, 0],
    [0, -1],
    [-1, 0],
  ][from];
  for (let j = 0; j < 2; j++) {
    const a = j ? 1 : -1;
    const u = Math.min(1, t * (j ? 1 : 1.09));
    const x =
      cx + direction[0] * W * 0.22 * (1 - ease(u)) + a * size * (0.73 + 0.23 * Math.sin(Math.PI * u * 2) * (1 - u));
    const y = cy + direction[1] * H * 0.18 * (1 - ease(u)) + a * size * 0.074;
    c.save();
    c.translate(x + size * 0.05, y + size * 0.41);
    c.scale(1, 0.6);
    const shadow = c.createRadialGradient(0, 0, 0, 0, 0, size * 0.92);
    shadow.addColorStop(0, 'rgba(3,6,12,.75)');
    shadow.addColorStop(1, 'rgba(3,6,12,0)');
    c.fillStyle = shadow;
    c.fillRect(-size, -size, 2 * size, 2 * size);
    c.restore();
    cube(c, x, y, size, pair[j], u, a);
  }
  c.restore();
}
