// Only for tests that begin after the two seat decisions. Use the same
// state transitions as a live room, advancing a test clock to each release.
import { start, rollDice } from '../engine.mjs';
export function completeThrows(r, rand) {
  for (let k = 0; k < 2; k++) rollDice(r, r.game.turn, r.turnSeq, r.game.rollReadyAt, rand);
}
export function dealRound(r, now = Date.now() - 30000, rand) {
  start(r, now, rand);
  completeThrows(r, rand);
}
