import { describe, test, expect } from './helpers.js';
import { createGameState, initDeck, pointsOf } from '../src/engine/state.js';
import { startGame } from '../src/engine/game.js';
import { applyAction } from '../src/engine/session.js';
import { decideBotAction, botChoiceAnswers } from '../src/game/bot.js';

// Play one whole game with the practice bot in both seats, through the same
// applyAction the server and the practice client use.
function botVsBot() {
  const state = createGameState();
  initDeck(state);
  state.pendingChoice = null;
  startGame(state);
  let steps = 0, refused = 0, scored = false;
  while (state.phase === 'active' && steps++ < 3000) {
    if (state.pendingChoice) {
      const me = state.pendingChoice.player;
      const ok = botChoiceAnswers(state, me).some(
        payload => !applyAction(state, me, { type: 'CHOOSE', payload }).error);
      if (!ok) return { stuck: `no answer for ${state.pendingChoice.type}` };
      continue;
    }
    const me = state.activePlayer;
    const msg = decideBotAction(state, me);
    if (!msg) return { stuck: 'bot had priority but no intent' };
    if (applyAction(state, me, msg).error) {
      refused++;
      if (applyAction(state, me, { type: 'PASS_PRIORITY' }).error) return { stuck: 'pass refused' };
    }
    if (pointsOf(state, 'p1') + pointsOf(state, 'p2') > 0) scored = true;
  }
  return { ended: state.phase === 'ended', steps, refused, scored };
}

describe('Practice bot', () => {
  test('bot-vs-bot games always reach Sunset without getting stuck', () => {
    const results = Array.from({ length: 40 }, botVsBot);
    const stuck = results.filter(r => r.stuck).map(r => r.stuck);
    expect(stuck).toEqual([]);
    expect(results.every(r => r.ended)).toBe(true);
  });

  test('the bot actually scores points rather than only passing', () => {
    const results = Array.from({ length: 10 }, botVsBot);
    expect(results.filter(r => r.scored).length).toBeGreaterThan(5);
  });
});
