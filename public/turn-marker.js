// Projected table pieces and DOM controls use the canvas's CSS pixels.
export function bounds(points) {
  const xs = points.map((p) => p[0]), ys = points.map((p) => p[1]);
  return { left: Math.min(...xs), top: Math.min(...ys), right: Math.max(...xs), bottom: Math.max(...ys) };
}

const clamp = (v, min, max) => Math.max(min, Math.min(v, max));
const overlap = (a, b) =>
  Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left) + 2) *
  Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) + 2);

function choosePosition(marker, badge, stage, blocked) {
  const self = marker.parentElement.classList.contains('rel0');
  const sides = self ? ['left', 'right', 'above', 'below'] : ['below', 'right', 'left', 'above'];
  const center = (badge.left + badge.right) / 2;
  const gap = clamp((badge.right - badge.left) * .22, 8, 18);
  let best;
  // Keep the tail of the label on the same portrait. Try a shorter label
  // before covering another player's tiles or a touch target.
  const label = marker.querySelector('.turn-action');
  const full = marker.getAttribute('aria-label');
  const short = full.replace('等待', '').replace('轮到你', '请你').replace('你可以', '你可').replace('你可抢杠胡', '可抢杠胡');
  for (const mode of ['normal', 'flat', 'compact', 'short', 'narrow']) {
    marker.dataset.size = mode;
    const text = mode === 'short' || mode === 'narrow' ? short : full;
    if (label.textContent !== text) label.textContent = text;
    const w = marker.offsetWidth, h = marker.offsetHeight;
    for (const side of sides) {
      const vertical = side === 'above' || side === 'below';
      const span = vertical ? w : h;
      const anchors = vertical ? [center] : [.37, .68, .82, .22, .52, .92].map((k) => badge.top + (badge.bottom - badge.top) * k);
      for (const distance of [gap, gap + 7, gap + 15]) for (const anchor of anchors) for (const offset of [.5, .24, .76, .12, .88]) {
        const x = vertical ? clamp(anchor - w * offset, 4, stage.width - w - 4)
          : side === 'left' ? badge.left - distance - w : badge.right + distance;
        const y = vertical ? (side === 'above' ? badge.top - distance - h : badge.bottom + distance)
          : clamp(anchor - h * offset, 4, stage.height - h - 4);
        const pin = anchor - (vertical ? x : y);
        if (x < 3 || y < 3 || x + w > stage.width - 3 || y + h > stage.height - 3 || pin < 6 || pin > span - 6) continue;
        const rect = { left: x, top: y, right: x + w, bottom: y + h };
        let cost = 0;
        for (const obstacle of blocked) {
          cost += overlap(rect, obstacle);
          if (best && cost >= best.cost) break;
        }
        if (!best || cost < best.cost) best = { ...rect, cost, pin, side, mode, text };
        if (cost === 0) return best;
      }
    }
  }
  return best;
}

export function positionTurns(can, blocked) {
  const root = can.parentElement, stage = can.getBoundingClientRect();
  const localRect = (el) => {
    const r = el.getBoundingClientRect();
    return { left: r.left - stage.left, right: r.right - stage.left, top: r.top - stage.top, bottom: r.bottom - stage.top };
  };
  for (const el of root.querySelectorAll('.opbadge,.opbadge b,.opbadge em,.opbadge .wind,.dealer-seal,.tool,.table-info,.move,.listening'))
    blocked.push(localRect(el));
  for (const marker of root.querySelectorAll('.seat-turn')) {
    const badge = localRect(marker.parentElement);
    const spot = choosePosition(marker, badge, stage, blocked);
    if (!spot) continue;
    marker.dataset.side = spot.side;
    marker.dataset.size = spot.mode;
    const label = marker.querySelector('.turn-action');
    if (label.textContent !== spot.text) label.textContent = spot.text;
    marker.style.left = (spot.left - badge.left) + 'px';
    marker.style.top = (spot.top - badge.top) + 'px';
    marker.style.setProperty('--pin', spot.pin + 'px');
    blocked.push(spot);
  }
}
