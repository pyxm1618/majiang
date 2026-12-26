import { SCOREBOOK } from './public/scorebook.js';

export const NAMES = [
  '一万',
  '二万',
  '三万',
  '四万',
  '五万',
  '六万',
  '七万',
  '八万',
  '九万',
  '一筒',
  '二筒',
  '三筒',
  '四筒',
  '五筒',
  '六筒',
  '七筒',
  '八筒',
  '九筒',
  '一条',
  '二条',
  '三条',
  '四条',
  '五条',
  '六条',
  '七条',
  '八条',
  '九条',
  '东风',
  '南风',
  '西风',
  '北风',
  '红中',
  '发财',
  '白板',
];
export function randomBelow(n) {
  const limit = Math.floor(4294967296 / n) * n;
  const u = new Uint32Array(1);
  do {
    crypto.getRandomValues(u);
  } while (u[0] >= limit);
  return u[0] % n;
}
export function tileWall(rand = randomBelow) {
  const a = Array.from({ length: 136 }, (_, i) => i >> 2);
  for (let i = a.length - 1; i > 0; i--) {
    let j = rand(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
export const validTile = (t) => Number.isInteger(t) && t >= 0 && t < 34;
export function counts(hand) {
  const a = Array(34).fill(0);
  for (const t of hand) {
    if (!validTile(t)) return [];
    a[t]++;
  }
  return a;
}
const tileTypes = (h, m) => [...h, ...m.flatMap((z) => Array(z.kind === 'peng' ? 3 : 4).fill(z.t))];
function validMelds(melds) {
  if (!Array.isArray(melds) || melds.length > 4) return false;
  for (const m of melds) {
    if (!validTile(m?.t) || !['peng', 'an', 'ming', 'bu'].includes(m.kind)) return false;
  }
  return true;
}
export function missing(h, m = []) {
  if (!validMelds(m) || !Array.isArray(h) || !h.every(validTile)) return false;
  return (
    new Set(
      tileTypes(h, m)
        .filter((x) => x < 27)
        .map((t) => Math.floor(t / 9)),
    ).size <= 2
  );
}
function arrangements(c, sets, out, rem) {
  let a = c.findIndex((x) => x > 0);
  if (a === -1) {
    if (rem === 0) out.push([...sets]);
    return;
  }
  if (rem < 1) return;
  if (c[a] >= 3) {
    c[a] -= 3;
    sets.push(['p', a]);
    arrangements(c, sets, out, rem - 1);
    sets.pop();
    c[a] += 3;
  }
  if (a < 27 && a % 9 <= 6 && c[a + 1] && c[a + 2]) {
    c[a]--;
    c[a + 1]--;
    c[a + 2]--;
    sets.push(['s', a]);
    arrangements(c, sets, out, rem - 1);
    sets.pop();
    c[a]++;
    c[a + 1]++;
    c[a + 2]++;
  }
}
function decomps(h, m) {
  if (!missing(h, m) || h.length !== 14 - 3 * m.length) return [];
  const all = counts(tileTypes(h, m));
  if (!all.length || all.some((x) => x > 4)) return [];
  let c = counts(h),
    out = [];
  if (!m.length && c.every((x) => x % 2 === 0)) out.push({ seven: true, sets: [], pair: -1 });
  for (let i = 0; i < 34; i++) {
    if (c[i] < 2) continue;
    c[i] -= 2;
    const ds = [];
    arrangements(c, [], ds, 4 - m.length);
    for (const sets of ds) out.push({ seven: false, sets, pair: i });
    c[i] += 2;
  }
  return out;
}
export function rawWaits(h, m = []) {
  if (!missing(h, m) || h.length !== 13 - 3 * m.length) return [];
  const c = counts(tileTypes(h, m)),
    v = [];
  for (let i = 0; i < 34; i++) if (c[i] < 4 && decomps([...h, i], m).length) v.push(i);
  return v;
}
function classify(ds, t, unique) {
  if (!unique) return '';
  for (const d of ds)
    if (!d.seven && d.sets.some(([k, n]) => k === 's' && ((n % 9 === 0 && t === n + 2) || (n % 9 === 6 && t === n))))
      return '边张';
  for (const d of ds) if (!d.seven && d.sets.some(([k, n]) => k === 's' && t === n + 1)) return '坎张';
  if (ds.some((d) => d.pair === t || d.seven)) return '单钓';
  return '';
}
export function waits(hand, melds = []) {
  return rawWaits(hand, melds);
}

const isPungHand = (f) => !f.seven && f.sets.every(([kind]) => kind === 'p');
const hasDragon = (f) =>
  [0, 9, 18].some((start) =>
    [start, start + 3, start + 6].every((rank) => f.sets.some(([kind, n]) => kind === 's' && n === rank)),
  );

// Display the decomposition which earned the points, including exposed sets.
// The winning tile is part of that group, never an extra copy beside the hand.
export function winningGroups(hand, tile, melds, row, shape = '') {
  const full = [...hand, tile];
  const forms = decomps(full, melds).filter((form) => {
    if (/pairs$/i.test(row)) return form.seven;
    if (/dragon/i.test(row)) return hasDragon(form);
    if (/pung/i.test(row)) return isPungHand(form);
    return !form.seven;
  });
  const form = forms.find((f) => shape && classify([f], tile, true) === shape) || forms[0];
  if (!form) return [];
  const groups = melds.map(({ kind, t }) => ({ kind, tiles: Array(kind === 'peng' ? 3 : 4).fill(t) }));
  if (form.seven) {
    full.sort((a, b) => a - b);
    for (let i = 0; i < 14; i += 2) groups.push({ kind: 'pair', tiles: full.slice(i, i + 2) });
  } else {
    for (const [kind, n] of form.sets) {
      groups.push(kind === 's' ? { kind: 'sequence', tiles: [n, n + 1, n + 2] } : { kind: 'triplet', tiles: [n, n, n] });
    }
    groups.push({ kind: 'pair', tiles: [form.pair, form.pair] });
  }
  const choices = groups.slice(melds.length).filter((group) => group.tiles.includes(tile));
  const hit = choices.find(({ kind, tiles }) => {
    if (shape === '单钓') return kind === 'pair';
    if (kind !== 'sequence') return false;
    if (shape === '坎张') return tiles[1] === tile;
    return shape === '边张' && ((tiles[0] % 9 === 0 && tiles[2] === tile) || (tiles[0] % 9 === 6 && tiles[0] === tile));
  }) || choices[0];
  hit.hit = hit.tiles.lastIndexOf(tile);
  return groups;
}

// A hand can decompose in several ways. Identify the most specific matching
// rows here, then always settle from the signed-off table, including packages.
export function win(hand, tile, melds = []) {
  if (!Array.isArray(hand) || !validTile(tile)) return null;
  const full = [...hand, tile],
    forms = decomps(full, melds);
  if (!forms.length) return null;
  const waiting = rawWaits(hand, melds);
  const shape = classify(forms, tile, waiting.length === 1);
  const tiles = tileTypes(full, melds);
  const suits = new Set(tiles.filter((t) => t < 27).map((t) => Math.floor(t / 9)));
  const honors = tiles.some((t) => t >= 27);
  const mixed = suits.size === 1 && honors;
  const pure = suits.size === 1 && !honors;
  const wind = suits.size === 0;
  const closed = melds.every((m) => m.kind === 'an');
  const simple = tiles.every((t) => t < 27 && t % 9 !== 0 && t % 9 !== 8);
  const pung = forms.some(isPungHand);
  const seven = forms.some((f) => f.seven);
  const dragon = forms.some(hasDragon);
  const rows = [];
  const factors = [closed && '门清', simple && '断幺', shape].filter(Boolean);
  rows.push(['plain', 'good', 'double', 'triple'][factors.length]);
  if (pung) rows.push(simple ? (closed ? 'pungClosedSimple' : 'pungSimple') : 'pung');
  const extra = closed && (shape || simple) ? 'Two' : closed || shape || simple ? 'One' : '';
  if (pure || mixed) {
    const family = pure ? 'pure' : 'mix';
    rows.push(family + extra);
    if (pung) rows.push(pure && closed && simple ? 'pureClosedSimplePung' : family + (closed ? 'ClosedPung' : 'Pung'));
  }
  if (dragon) rows.push((pure ? 'pureDragon' : mixed ? 'mixDragon' : 'dragon') + extra);
  if (seven)
    rows.push(wind ? 'honorPairs' : pure ? 'purePairs' : mixed ? 'mixPairs' : simple ? 'simplePairs' : 'pairs');
  if (wind && pung) {
    // A single tile to make the pair is 风吊. A pair of pairs waiting for
    // either triplet is 风碰. These two rows are alternatives, not cumulative.
    if (shape === '单钓') rows.push(closed ? 'honorClosedWait' : 'honorWait');
    else rows.push(closed ? 'honorClosedPung' : 'honorPung');
  }
  return { rows, shape, factors, waits: waiting, dragon, melds };
}

export function tingOptions(full, melds = []) {
  const out = {};
  if (!Array.isArray(full) || !validMelds(melds) || full.length !== 14 - 3 * melds.length) return out;
  const all = counts(tileTypes(full, melds));
  if (!all.length || all.some((n) => n > 4)) return out;
  for (const tile of new Set(full)) {
    const rest = [...full];
    rest.splice(rest.indexOf(tile), 1);
    const options = waits(rest, melds);
    if (options.length) out[tile] = options;
  }
  return out;
}

const validSeat = (seat) => Number.isInteger(seat) && seat >= 0 && seat < 4;
export function classicPayment(row, { winner, dealer, from, fromTing, rob = false, melds = [] }) {
  if (!Object.hasOwn(SCOREBOOK, row)) throw Error('未知计分牌型');
  if (!validSeat(winner) || !validSeat(dealer)) throw Error('赢家或庄家座位无效');
  if (from !== null && (!validSeat(from) || from === winner)) throw Error('点炮座位无效');
  if (from !== null && typeof fromTing !== 'boolean') throw Error('点炮者上架状态不明');
  if (typeof rob !== 'boolean' || (rob && from === null)) throw Error('抢杠来源无效');
  if (!validMelds(melds)) throw Error('胡家副露无效');
  const [, name, open, banker, packOpen, packBanker, draw, drawBanker] = SCOREBOOK[row];
  const isDealer = winner === dealer,
    tsumo = from === null,
    pack = !tsumo && (rob || !fromTing);
  const delta = [0, 0, 0, 0];
  const payment = pack
    ? isDealer
      ? packBanker
      : packOpen
    : isDealer
      ? tsumo
        ? drawBanker
        : banker
      : tsumo
        ? draw
        : open;
  // The printed columns already include the self-draw multiplier. Only the
  // winner's completed kongs add points, once per payer even on a self-draw.
  const exposed = melds.filter(m => m.kind === 'ming' || m.kind === 'bu').length;
  const concealed = melds.filter(m => m.kind === 'an').length;
  const perSeat = exposed + 2 * concealed;
  if (pack) delta[from] = -(payment + 3 * perSeat);
  else {
    let idle = 0;
    for (let i = 0; i < 4; i++) {
      if (i === winner) continue;
      const base = isDealer ? payment : payment[i === dealer ? 2 : idle++];
      delta[i] = -(base + perSeat);
    }
  }
  delta[winner] = -delta.reduce((a, b) => a + b, 0);
  const column = pack
    ? isDealer
      ? '包庄'
      : '大包'
    : tsumo
      ? isDealer
        ? '庄家自摸'
        : '闲家自摸'
      : isDealer
        ? '庄家点胡'
        : '闲家点胡';
  const shown = pack ? payment : isDealer ? payment + '／家' : payment.join('/');
  return {
    row,
    label: name,
    column,
    items: [
      [name, ''],
      [column, shown],
    ],
    delta,
    pack,
    ...(perSeat ? { kong: { exposed, concealed, perSeat, baseTotal: delta[winner] - 3 * perSeat } } : {}),
  };
}

export function settle({ value, ...context }) {
  if (!value?.rows?.length) throw Error('缺少计分牌型');
  return value.rows
    .map((row) => classicPayment(row, { ...context, melds: value.melds ?? context.melds }))
    .sort((a, b) => b.delta[context.winner] - a.delta[context.winner])[0];
}
export function reserve(k) {
  return 14 + Math.max(0, k - 1) * 2 + (k % 2);
}
