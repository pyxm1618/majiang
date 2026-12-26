// Fixtures use real turns and a simulated clock. A specified winner gets 12.
import { start, rollDice } from '../engine.mjs';
export function electDealer(r, winner, rand) {
  while (r.game.dealer === null) {
    const seat = r.game.turn;
    rollDice(r, seat, r.turnSeq, r.game.rollReadyAt, winner == null ? rand : () => (seat === winner ? 5 : 0));
  }
}
export function completeThrows(r, rand, winner) {
  electDealer(r, winner, rand);
  for (let k = 0; k < 2; k++) rollDice(r, r.game.turn, r.turnSeq, r.game.rollReadyAt, rand);
}
export function dealRound(r, now = Date.now() - 60000, rand, winner) {
  start(r, now, rand);
  completeThrows(r, rand, winner);
}
