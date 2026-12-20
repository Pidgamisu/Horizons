/**
 * Session glue shared by the WebSocket server and the in-browser practice game.
 *
 * The engine (game.js / choices.js) applies one action at a time. Around every
 * action a real game also has to surface the next queued choice, skip dead
 * priority windows, and project the state down to what each player may see.
 * That used to live only in server.js, which pulls in `ws` and `http` and so
 * can't run in the browser. Keeping it here, pure, means a local bot game and a
 * networked one follow exactly the same rules.
 */
import { opponent, canPlayFromDusk, CHOICE_TRIGGER_TYPES, horizonEntryMatchesFilter, pendingEnergyPayment } from './state.js';
import { playCard, passPriority, energizeCard, isLivePriorityWindow } from './game.js';
import { resolveChoice } from './choices.js';

// ─── Projection ───────────────────────────────────────────────────────────────

/**
 * What one player may see of the game: their own hand, only a count of the
 * opponent's, and a choice prompt only if the choice is theirs.
 */
export function projectState(state, slot) {
  const opp = opponent(slot);
  return {
    phase: state.phase,
    turn: state.turn,
    activePlayer: state.activePlayer,
    turnNumber: state.turnNumber,
    winner: state.winner,
    players: {
      [slot]: {
        hand: state.players[slot].hand,
        handSize: state.players[slot].hand.length,
        zenith: state.players[slot].zenith,
        points: state.players[slot].zenith.length,
        energy: state.players[slot].energy,
        lockedFromPlaying: state.players[slot].lockedFromPlaying,
        canPlayFromDusk: canPlayFromDusk(state, slot), // Consult the Past (38)
      },
      [opp]: {
        hand: [],                                      // hidden
        handSize: state.players[opp].hand.length,     // count only
        zenith: state.players[opp].zenith,
        points: state.players[opp].zenith.length,
        energy: state.players[opp].energy,
        lockedFromPlaying: state.players[opp].lockedFromPlaying,
      },
    },
    zones: {
      deckSize: state.zones.deck.length,
      horizon: state.zones.horizon.map(e => ({
        cardId: e.cardId,
        playedBy: e.playedBy,
        controlledBy: e.controlledBy,
      })),
      dusk: state.zones.dusk,
      reshufflesRemaining: state.reshufflesRemaining,
    },
    pendingChoice: state.pendingChoice
      ? buildChoicePrompt(state, state.pendingChoice, slot)
      : null,
    cardsPlayedThisTurn: state.cardsPlayedThisTurn.length,
  };
}

// Choice types whose targets are cards on the horizon. For these the prompt is
// told which indexes are actually legal, so it never offers a card the engine
// would reject (e.g. a point when the card can only take an action).
const HORIZON_TARGET_CHOICES = new Set([
  'duskFromHorizon', 'returnToControllerHand', 'stealFromHorizon', 'gainControl',
  'moveFromHorizonToDeckTop', 'duskUnlessControllerPaysTarget',
  'controllerMovesCardFromHorizonTarget', 'putPointFromHorizonIntoZenith',
  'moveOnHorizonToTop', 'returnTwoDifferentControllers',
]);

/**
 * Build a choice prompt for a specific player.
 * If the choice is for the other player, send { waitingFor: 'opponent' }.
 */
export function buildChoicePrompt(state, choice, forPlayer) {
  if (choice.player !== forPlayer) {
    return { waitingFor: 'opponent', type: choice.type };
  }
  if (!HORIZON_TARGET_CHOICES.has(choice.type)) {
    return choice; // full choice data for the player who must respond
  }
  // Computed with the engine's own matcher, so the prompt and the rules can
  // never drift apart.
  const legalHorizonIndexes = state.zones.horizon
    .map((entry, i) => (horizonEntryMatchesFilter(entry, choice.filter) ? i : -1))
    .filter(i => i !== -1);
  return { ...choice, legalHorizonIndexes };
}

/** Hide drawn card identities from the player who didn't draw them. */
export function sanitizeEventForPlayer(event, forPlayer) {
  if (event.type === 'CARDS_DRAWN' && event.player && event.player !== forPlayer) {
    return { ...event, cards: event.cards?.map(() => '??') };
  }
  return event;
}

// ─── Pending Choice Management ────────────────────────────────────────────────

/**
 * Scan pendingTriggers for the next CHOICE_REQUIRED trigger,
 * pull it out, and set it as state.pendingChoice.
 * Returns true if a choice was set, false if no choices pending.
 */
export function advancePendingChoices(state) {
  // Filter out non-choice triggers (like registerTurnTrigger). CHOICE_TRIGGER_TYPES
  // is the single source of truth for which triggers surface to a player, shared
  // with the engine so the two never drift apart.
  const idx = state.pendingTriggers.findIndex(t => CHOICE_TRIGGER_TYPES.has(t.type));
  if (idx === -1) return false;

  const trigger = state.pendingTriggers.splice(idx, 1)[0];

  // Map trigger type → choice type
  const typeMap = {
    duskFromHandChoice:           'duskFromHand',
    duskAnyNumberFromHandChoice:  'duskAnyNumberFromHand',
    duskFromHorizonChoice:          'duskFromHorizon',
    returnHorizonCardToHandChoice:   'returnToControllerHand',
    stealFromHorizonChoice:          'stealFromHorizon',
    gainControlChoice:             'gainControl',
    putFromDuskToHandChoice:      'putFromDuskToHand',
    optionalEffectChoice:          'optional',
    additionalCost:                'additionalCost',
    lookAtTopN:                    'lookAtTopN',
    chooseNumber:                  'chooseNumber',
    opponentChoosesOne:            'opponentChoosesOne',
    controllerMovesCardFromHorizon:  'controllerMovesCardFromHorizon',
    revealUntilType:               'revealUntilType',
    chooseCardToDuskFromRevealedHand: 'chooseCardToDuskFromRevealedHand',
    putHandCardOnDeckTop:          'putHandCardOnDeckTop',
    putPointFromDuskIntoZenithChoice:    'putPointFromDuskIntoZenith',
    putPointFromHorizonIntoZenithChoice: 'putPointFromHorizonIntoZenith',
    moveOnHorizonToTopChoice:            'moveOnHorizonToTop',
    putFromDuskToDeckTopChoice:          'putFromDuskToDeckTop',
    opponentChoosesFromDuskChoice:       'opponentChoosesFromDusk',
    duskFromHandThenMatchCostChoice:     'duskFromHandThenMatchCost',
    returnTwoDifferentControllersChoice: 'returnTwoDifferentControllers',
  };

  state.pendingChoice = {
    ...trigger,
    type: typeMap[trigger.type] ?? trigger.type,
  };

  return true;
}

// ─── Applying an action ───────────────────────────────────────────────────────

/**
 * Apply one player intent to the game and settle everything that follows from
 * it: queued choices surface and dead priority windows are skipped.
 *
 * msg is { type: 'PLAY_CARD' | 'ENERGIZE_CARD' | 'PASS_PRIORITY' | 'CHOOSE' | 'CONCEDE', ... }.
 * Returns { events } on success or { error: { code, message } } when refused,
 * in which case nothing should be broadcast.
 */
export function applyAction(state, playerId, msg) {
  let events = [];

  switch (msg.type) {

    case 'PLAY_CARD': {
      if (state.pendingChoice) {
        return { error: { code: 'CHOICE_PENDING', message: 'You must respond to the pending choice first.' } };
      }
      events = playCard(state, playerId, msg.cardId, msg.context ?? {});
      break;
    }

    case 'ENERGIZE_CARD': {
      // A pending choice freezes everything else, but a player who owes energy
      // on that very choice has to be able to energize to pay it — otherwise a
      // ransom is only ever payable out of energy they happened to already have.
      if (state.pendingChoice && !pendingEnergyPayment(state, playerId)) {
        return { error: { code: 'CHOICE_PENDING', message: 'You must respond to the pending choice first.' } };
      }
      events = energizeCard(state, playerId, msg.cardId);
      break;
    }

    case 'PASS_PRIORITY': {
      if (state.pendingChoice) {
        return { error: { code: 'CHOICE_PENDING', message: 'You must respond to the pending choice first.' } };
      }
      events = passPriority(state, playerId);
      break;
    }

    case 'CHOOSE': {
      // Player responding to a CHOICE_REQUIRED prompt
      if (!state.pendingChoice) {
        return { error: { code: 'NO_CHOICE_PENDING', message: 'No choice is currently pending.' } };
      }
      if (state.pendingChoice.player !== playerId) {
        return { error: { code: 'NOT_YOUR_CHOICE', message: 'This choice is not yours to make.' } };
      }
      const { events: choiceEvents, error } = resolveChoice(state, playerId, msg.payload);
      if (error) {
        return { error: { code: 'INVALID_CHOICE', message: error } };
      }
      events = choiceEvents;

      // A confirmed "play for 0" puts the card on the horizon immediately.
      for (const ev of choiceEvents) {
        if (ev.type === 'FREE_PLAY_CONFIRMED') {
          events.push(...playCard(state, ev.player, ev.cardId, { free: true }));
        }
      }

      // After a choice resolves, check if more choices are pending
      if (!state.pendingChoice) {
        advancePendingChoices(state);
      }
      break;
    }

    case 'CONCEDE': {
      const opp = opponent(playerId);
      state.winner = opp;
      state.phase = 'ended';
      events = [{ type: 'GAME_OVER', winner: opp, reason: 'concede' }];
      break;
    }

    default:
      return { error: { code: 'UNKNOWN_MESSAGE', message: `Unknown message type: ${msg.type}` } };
  }

  // The engine reports a refused action as a leading ERROR event.
  if (events.length > 0 && events[0].type === 'ERROR') {
    const e = events[0];
    return { error: { code: e.code, message: e.message ?? e.code } };
  }

  // After any action, surface the next queued choice if one isn't already
  // pending. This covers every choice-producing trigger (CHOICE_REQUIRED,
  // ADDITIONAL_COST_REQUIRED, …); advancePendingChoices is a no-op when the
  // queue has no choice triggers.
  if (!state.pendingChoice) {
    advancePendingChoices(state);
  }

  // Auto-skip dead priority windows: a player should only hold priority on their
  // own main phase (their turn, empty horizon) or to respond to an opponent's card
  // on the horizon. In any other window there's nothing they could do, so pass on
  // their behalf — which may resolve the horizon or end the turn, cascading into
  // the next window. Stops as soon as a player can act, a choice surfaces, or
  // the game ends.
  autoSkipDeadPriority(state, events);

  return { events };
}

export function autoSkipDeadPriority(state, events) {
  // Guard bounds the cascade (resolve → return priority → resolve …) so a bug
  // can never spin forever.
  let guard = 0;
  while (
    state.phase === 'active' &&
    !state.winner &&
    !state.pendingChoice &&
    ++guard < 16 &&
    !isLivePriorityWindow(state, state.activePlayer)
  ) {
    events.push(...passPriority(state, state.activePlayer));
    if (!state.pendingChoice) advancePendingChoices(state);
  }
}
