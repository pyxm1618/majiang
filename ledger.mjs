// Points have no exchange value. One payer's shortfall is never charged to a different seat.
export const OPENING_CHIPS = 50;
const fourAmounts = (a) => Array.isArray(a) && a.length === 4 && [...a].every(Number.isSafeInteger);
const totalPoints = (a) => a.reduce((x, y) => x + y, 0);

export function settleLedger(before, nominal, winner, openingChips = OPENING_CHIPS) {
  if (![OPENING_CHIPS, 100].includes(openingChips)) throw Error('起始积分异常');
  if (!fourAmounts(before) || before.some((x) => x < 1) || totalPoints(before) !== 4 * openingChips)
    throw Error('积分账目异常');
  if (
    !fourAmounts(nominal) || totalPoints(nominal) !== 0 ||
    (winner !== null && (!Number.isInteger(winner) || winner < 0 || winner > 3)) ||
    nominal.some((d, i) => (i === winner ? d <= 0 : d > 0))
  ) throw Error('计分凭证异常');

  const delta = before.map((balance, i) => (nominal[i] < 0 ? Math.max(-balance, nominal[i]) : 0));
  if (winner !== null) delta[winner] = -totalPoints(delta);
  const after = before.map((balance, i) => balance + delta[i]);
  const zeroSeats = after.flatMap((v, i) => (v === 0 ? [i] : []));
  const ranks = after.map((b) => 1 + after.filter((n) => n > b).length);
  return { before: [...before], nominal: [...nominal], delta, after, zeroSeats, ranks, total: totalPoints(after) };
}
