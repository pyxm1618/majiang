// Each side has 17 stacks. Slot 0 is the top tile on seat zero's right.
// Wind order runs counterclockwise, the head of the wall moves clockwise.
export const STACK_MS = 850;
export const ROLL_MS = 3400;
export const TUMBLE_MS = 2180;
export const OPENING_MS = ROLL_MS + 1240 + 16 * 220 + 960;
export const secondRoller = (dealer, pair) => (dealer + pair[0] + pair[1] - 1) % 4;
export const DRAW_MS = 1480;
export const STACKS = 17;
const SIDE_SIZE = 2 * STACKS;
export const WALL_SIZE = 4 * SIDE_SIZE;
export const wrapSlot = (n) => (n + WALL_SIZE) % WALL_SIZE;
export const wallSeat = (slot) => (4 - Math.floor(wrapSlot(slot) / SIDE_SIZE)) % 4;
export const stackNumber = (slot) => Math.floor((wrapSlot(slot) % SIDE_SIZE) / 2) + 1;

export function openingPlan(dealer, first, second) {
  const firstTotal = first[0] + first[1];
  const roller = secondRoller(dealer, first);
  const skip = firstTotal + second[0] + second[1];
  const cut = wrapSlot((4 - roller) * SIDE_SIZE + skip * 2);
  return { first, second, roller, skip, cut };
}

// Offsets into the shuffled wall AFTER opening. For the jump the dealer
// takes the top tiles of stacks 25 and 27, then the three remaining singles.
export function dealSteps(dealer) {
  const steps = [];
  for (let n = 0; n < 12; n++) {
    const start = 4 * n;
    steps.push({ seat: (dealer + n) % 4, offsets: [start, start + 1, start + 2, start + 3] });
  }
  steps.push({ seat: dealer, offsets: [48, 52] });
  for (let n = 1; n <= 3; n++) steps.push({ seat: (dealer + n) % 4, offsets: [48 + n] });
  return steps;
}

// Reveal no wall values. A kong replacement also removes the upper tile first.
export function replacementSlot(cut, previousKongs) {
  return wrapSlot(cut + WALL_SIZE - 2 - 2 * Math.floor(previousKongs / 2) + (previousKongs % 2));
}
export function wallSlots(cut, remaining, kongs) {
  const slots = [];
  const start = WALL_SIZE - remaining - kongs;
  for (let i = start; i < WALL_SIZE - kongs; i++) {
    const offset = kongs % 2 === 1 && i === WALL_SIZE - kongs - 1 ? i + 1 : i;
    slots.push(wrapSlot(cut + offset));
  }
  return slots;
}
