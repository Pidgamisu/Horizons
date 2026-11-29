import { getCard } from '../data/cardDb.js';
import {
  createHorizonEntry, createTurnFlags,
  drawCards, sendToDusk, sendToZenith, opponent, controllerOf, computeActualCost, revealablePoints,
  isDeckSpent, pointsOf, removeFromHorizon, removeHorizonEntry, pendingEnergyPayment,
} from './state.js';
import { validatePlay } from './validation.js';
import { executeEffects, executeOnPlayEffects, executeEffectList, flushHorizonTriggers } from '../effects/executor.js';

// ─── Game Lifecycle ───────────────────────────────────────────────────────────

export function startGame(state) {
  state.phase = 'active';
  state.turn = 'p1';
  state.activePlayer = 'p1';
  state.turnNumber = 1;

  // Both players draw opening hands of 5
  drawCards(state, 'p1', 5);
  drawCards(state, 'p2', 5);

  // Reset draw tracking (opening hands don't count as "drawn this turn")
  state.cardsDrawnThisTurn = { p1: 0, p2: 0 };

  return [{ type: 'GAME_STARTED', firstPlayer: 'p1' }];
}

// ─── Playing a Card ───────────────────────────────────────────────────────────

export function playCard(state, playerId, cardId, context = {}) {
  if (state.phase !== 'active') return [{ type: 'ERROR', code: 'GAME_NOT_ACTIVE' }];

  // A granted free play (Metamorphosis 61, Reinstate 84, Predict 54) bypasses
  // priority, play restrictions, energy cost, and additional costs.
  if (!context.free) {
    if (state.activePlayer !== playerId) return [{ type: 'ERROR', code: 'NOT_YOUR_PRIORITY' }];
    const error = validatePlay(state, playerId, cardId, context);
    if (error) return [{ type: 'ERROR', code: 'INVALID_PLAY', message: error }];
  }

  const card = getCard(cardId);
  const events = [];

  if (!context.free) {
    // Pay energy cost
    const cost = computeActualCost(state, cardId, playerId, context);
    state.players[playerId].energy -= cost;
    events.push({ type: 'ENERGY_SPENT', player: playerId, amount: cost });

    // Dawn (049) buys its discount by showing points to the opponent. The
    // discount was being applied silently, so the card was free and the price
    // — the information — was never actually paid.
    const revealMod = (card.costModifiers ?? []).find(
      m => m.condition === 'revealThreePointsFromHand');
    if (revealMod && cost === 0) {
      const shown = revealablePoints(state, playerId, cardId).slice(0, 3);
      if (shown.length === 3) {
        events.push({ type: 'POINTS_REVEALED', player: playerId, cards: shown });
      }
    }
    // A one-shot grant: it applied to this card, so it is spent.
    if (state.turnFlags.nextCardFreeFor === playerId) state.turnFlags.nextCardFreeFor = null;

    // Pay additional costs (validated separately, surfaced as pending choices)
    for (const addCost of card.additionalCosts ?? []) {
      state.pendingTriggers.push({ type: 'additionalCost', player: playerId, cost: addCost, cardId });
      events.push({ type: 'ADDITIONAL_COST_REQUIRED', player: playerId, cost: addCost });
    }
  } else {
    events.push({ type: 'FREE_PLAY', player: playerId, cardId });
  }

  // Remove from source zone
  if (context.fromDusk) {
    const idx = state.zones.dusk.indexOf(cardId);
    state.zones.dusk.splice(idx, 1);
  } else {
    const hand = state.players[playerId].hand;
    hand.splice(hand.indexOf(cardId), 1);
  }

  // Build horizon entry
  const entry = createHorizonEntry(cardId, playerId, {
    respondedToCardIndex: state.zones.horizon.length > 0 ? 0 : null,
    respondedToCardType:  state.zones.horizon.length > 0 ? getCard(state.zones.horizon[0].cardId).type : null,
  });

  // Injustice (67): if this player's next action is protected, lock responses
  // to this entry and consume the protection.
  if (card.type === 'action' && state.turnFlags.protectNextSelfAction === playerId) {
    entry.responsesLocked = true;
    state.turnFlags.protectNextSelfAction = null;
  }

  // Place on top of horizon
  state.zones.horizon.unshift(entry);

  // Track play
  state.cardsPlayedThisTurn.push({ cardId, playedBy: playerId });

  events.push({ type: 'CARD_PLAYED', player: playerId, cardId, horizonSize: state.zones.horizon.length });

  // Fire on-play effects (Insanity 18, Erase Reason 11, Invest 27)
  const onPlayEvents = executeOnPlayEffects(state, entry);
  events.push(...onPlayEvents);

  // Check static triggers (Sow 29, Reap 30, Treasure Anew 24, Endure 21, Trip 37)
  const triggerEvents = checkPlayTriggers(state, entry, playerId);
  events.push(...triggerEvents);

  // Purity (044): "if an opponent responds to this". The responded-to card is
  // the one directly beneath the card just played.
  const respondedTo = state.zones.horizon[1];
  if (respondedTo && controllerOf(respondedTo) !== playerId) {
    for (const se of getCard(respondedTo.cardId).staticEffects ?? []) {
      if (se.type === 'trigger' && se.on === 'opponentRespondsToThis') {
        // Purity (044) fires a single effect; Pay No Mind (047) dusks itself AND
        // draws, so the trigger takes either one `effect` or an `effects` list.
        const list = se.effects ?? [se.effect];
        events.push(...executeEffectList(state, list, controllerOf(respondedTo), respondedTo));
      }
    }
  }
  events.push(...flushHorizonTriggers(state));

  // The opponent of the card just played is the only one who may respond to it.
  state.activePlayer = opponent(playerId);
  events.push({ type: 'PRIORITY_PASSED', to: state.activePlayer });

  return events;
}

// ─── Priority Passing ─────────────────────────────────────────────────────────

/**
 * A player only ever holds priority in two situations:
 *   1. Their own main phase — their turn with an empty horizon.
 *   2. There's an opponent-controlled card on top of the horizon to respond to.
 * Every other window is "dead": there's no way to act, so the player should be
 * skipped rather than handed a pass-only prompt.
 */
export function isLivePriorityWindow(state, playerId) {
  const horizon = state.zones.horizon;
  if (state.turn === playerId && horizon.length === 0) return true;        // own main phase
  if (horizon.length > 0 && controllerOf(horizon[0]) !== playerId) return true; // opponent's card to respond to
  return false;
}

export function passPriority(state, playerId) {
  if (state.phase !== 'active') return [{ type: 'ERROR', code: 'GAME_NOT_ACTIVE' }];
  if (state.activePlayer !== playerId) return [{ type: 'ERROR', code: 'NOT_YOUR_PRIORITY' }];

  // Empty horizon: there is nothing to pass to — an action needs a card to
  // respond to and a point needs your own turn — so a pass here is how the turn
  // player ends their turn.
  //
  // The turn player is not the only one who can be left holding priority over an
  // empty horizon, though. Priority goes to the opponent of the top card's
  // controller, and the card below it can then leave the horizon without ever
  // rising: a counter (Reimburse 76, By Any Means 67, …) dusking it, or Pay No
  // Mind (47) / Purity (44) dusking themselves. The responder is then sitting on
  // an empty horizon during someone else's turn. That is not their turn to end —
  // priority goes back to the turn player, who still has the rest of their turn.
  if (state.zones.horizon.length === 0) {
    if (playerId !== state.turn) {
      state.activePlayer = state.turn;
      return [{ type: 'PRIORITY_RETURNED', to: state.turn }];
    }
    return endTurn(state);
  }

  // Rulebook p4: only the opponent of the top card's controller may respond to
  // it, so their pass alone makes it rise — the controller never passes their
  // own card. (validatePlay enforces the other half: you cannot respond to a
  // card you control.)
  const events = [...riseTopOfHorizon(state)];
  if (state.winner) return events;

  events.push(...grantPriorityAfterRise(state));
  return events;
}

/**
 * Hand priority to whoever may act now that a card has left the horizon.
 *
 * Rulebook p4: "the next card down becomes the new top, and the opponent of the
 * player who played it may respond to it or pass." That is not always the turn
 * player — with an interleaved horizon it is whoever did not control the card
 * now on top. Only once the horizon is empty does the turn player get their
 * main phase back.
 */
function grantPriorityAfterRise(state) {
  const next = state.zones.horizon[0];
  const to = next ? opponent(controllerOf(next)) : state.turn;
  state.activePlayer = to;
  return [{ type: 'PRIORITY_RETURNED', to }];
}

// ─── Rising ───────────────────────────────────────────────────────────────────

/**
 * The top card of the horizon rises.
 *
 * Rulebook order (p2 / p4): the card LEAVES the horizon first — into the dusk if
 * it's an action, into its controller's zenith if it's a point — and only then
 * does its controller do the card's text. That ordering matters: a risen card is
 * never a legal target for its own effect, and a point is already banked (and
 * counts for Sunset scoring) before its text runs.
 */
export function riseTopOfHorizon(state) {
  if (state.zones.horizon.length === 0) return [];
  const events = [];

  const entry = state.zones.horizon[0];
  const card = getCard(entry.cardId);
  const controller = controllerOf(entry);

  events.push({ type: 'CARD_RISING', cardId: entry.cardId, controller });

  // 1. Off the horizon, into its destination.
  removeHorizonEntry(state, entry, { rose: true });
  if (entry.returnToHandOnRise) {
    // Reverse (052) / Forever Borrow (036): the borrowed card goes back to
    // whoever originally played it instead of to the dusk or a zenith.
    const owner = entry.returnToHandOnRise;
    state.players[owner].hand.push(entry.cardId);
    events.push({ type: 'CARD_RETURNED_TO_HAND', cardId: entry.cardId, player: owner });
  } else if (card.type === 'point') {
    sendToZenith(state, controller, entry.cardId);
    events.push({ type: 'CARD_TO_ZENITH', cardId: entry.cardId, player: controller });
  } else {
    sendToDusk(state, entry.cardId, true);
    events.push({ type: 'CARD_TO_DUSK', cardId: entry.cardId });
  }

  // 2. Now the controller does the card's text.
  const effectEvents = executeEffects(state, entry);
  events.push(...effectEvents);

  // Fire "opponent's card took effect" triggers (Share the Loot 085)
  if (!state.winner) {
    events.push(...checkRiseTriggers(state, entry));
  }

  // Anything watching for a card to leave the horizon fires now that the board
  // has settled (Plead 010, Pride 046, Fuzzy Memory 082).
  events.push(...flushHorizonTriggers(state));

  // The card has finished rising — if the deck ran dry, the sun sets now.
  events.push(...checkSunset(state));

  return events;
}

// ─── Sunset ───────────────────────────────────────────────────────────────────

/**
 * Sunset (rulebook p8): once the deck is empty and no reshuffles remain, finish
 * letting the current card rise, then put everything left on the horizon into
 * the dusk and end the game. Most points in your zenith wins.
 *
 * Called after a card finishes rising and after the end-of-turn refill — the two
 * moments the deck can run dry. A tie is a draw; only Answer Fate (048) can hand
 * back a reshuffle and push Sunset further out.
 */
export function checkSunset(state) {
  if (state.phase !== 'active' || state.winner) return [];
  if (!isDeckSpent(state)) return [];

  const events = [{ type: 'SUNSET' }];

  // Anything still on the horizon never rises — it goes straight to the dusk.
  for (const entry of state.zones.horizon) {
    sendToDusk(state, entry.cardId);
    events.push({ type: 'CARD_TO_DUSK', cardId: entry.cardId, reason: 'sunset' });
  }
  state.zones.horizon = [];
  state.pendingHorizonDepartures = [];

  const p1 = pointsOf(state, 'p1');
  const p2 = pointsOf(state, 'p2');
  state.winner = p1 === p2 ? 'draw' : (p1 > p2 ? 'p1' : 'p2');
  state.phase = 'ended';

  events.push({ type: 'GAME_OVER', winner: state.winner, reason: 'sunset', points: { p1, p2 } });
  return events;
}

// ─── End of Turn ──────────────────────────────────────────────────────────────

export function endTurn(state) {
  if (state.zones.horizon.length > 0) {
    return [{ type: 'ERROR', code: 'HORIZON_NOT_EMPTY', message: 'Horizon must be empty to end the turn.' }];
  }

  const events = [];
  const currentPlayer = state.turn;
  const otherPlayer = opponent(currentPlayer);
  const isFirstTurn = state.turnNumber === 1;

  // 2. Wipe energy for both players
  state.players.p1.energy = 0;
  state.players.p2.energy = 0;
  events.push({ type: 'ENERGY_WIPED' });

  // 4. Current player draws up to 5
  const currentHand = state.players[currentPlayer].hand.length;
  const drawCount = Math.max(0, 5 - currentHand);
  if (drawCount > 0) {
    const drawn = drawCards(state, currentPlayer, drawCount);
    events.push({ type: 'CARDS_DRAWN', player: currentPlayer, cards: drawn });
  }

  // 5. If this is turn 1 (P1's first turn), P2 also draws up to 5 now
  if (isFirstTurn && currentPlayer === 'p1') {
    const p2Hand = state.players[otherPlayer].hand.length;
    const p2Draw = Math.max(0, 5 - p2Hand);
    if (p2Draw > 0) {
      const drawn = drawCards(state, otherPlayer, p2Draw);
      events.push({ type: 'CARDS_DRAWN', player: otherPlayer, cards: drawn });
    }
  }

  // 5b. Capture deferred "start of next turn" triggers (Prepare 50 draw, Last
  //     Chance 76 trash, …) before the per-turn reset wipes pendingTriggers.
  const deferred = state.pendingTriggers.filter(
    t => t.type === 'draw' || t.type === 'endOfTurnDusk' || t.type === 'gainEnergy'
  );

  // 6. Reset per-turn state
  state.cardsPlayedThisTurn = [];
  state.cardsDrawnThisTurn = { p1: 0, p2: 0 };
  state.cardsToDuskThisTurn = [];
  state.energizedThisTurn = { p1: [], p2: [] };
  state.turnFlags = createTurnFlags();
  state.players.p1.lockedFromPlaying = false;
  state.players.p2.lockedFromPlaying = false;
  state.players.p1.pointResponseToActions = false;
  state.players.p2.pointResponseToActions = false;
  state.pendingTriggers = []; // clear all leftover triggers

  // 6b. Fire the captured deferred triggers AFTER the refill + reset: queued
  //     draws happen now (on top of the 5-card hand); a deferred trash becomes
  //     a choice the owner resolves at the start of their next turn.
  const triggerEvents = flushDeferredTriggers(state, deferred);
  events.push(...triggerEvents);

  // 7. Pass turn
  state.turn = otherPlayer;
  state.activePlayer = otherPlayer;
  state.turnNumber++;

  events.push({ type: 'TURN_ENDED', nextTurn: otherPlayer, turnNumber: state.turnNumber });

  // The refill is the usual way the deck runs dry.
  events.push(...checkSunset(state));

  return events;
}

// ─── Energizing ──────────────────────────────────────────────────────────────────

export function energizeCard(state, playerId, cardId) {
  if (state.phase !== 'active') return [{ type: 'ERROR', code: 'GAME_NOT_ACTIVE' }];
  // Energizing normally needs priority. The exception is a player who owes energy
  // on the open prompt (a ransom, or Auction/Bid's "pay any amount"): they are
  // being asked for energy at a moment that was never their priority, so they
  // may energize to fund it mid-payment. See pendingEnergyPayment.
  if (state.activePlayer !== playerId && !pendingEnergyPayment(state, playerId)) {
    return [{ type: 'ERROR', code: 'NOT_YOUR_PRIORITY' }];
  }

  const hand = state.players[playerId].hand;
  const idx = hand.indexOf(cardId);
  if (idx === -1) return [{ type: 'ERROR', code: 'CARD_NOT_IN_HAND' }];

  hand.splice(idx, 1);
  // Must go through sendToDusk: that is what records the card as having entered
  // the dusk this turn, which Delve (003) and Angst (020) read. Energizing is the
  // commonest way anything reaches the dusk — and the main way a POINT gets
  // there at all, since points otherwise rise into a zenith.
  sendToDusk(state, cardId);
  state.energizedThisTurn[playerId].push(cardId);
  state.players[playerId].energy += 3;

  return [{ type: 'CARD_ENERGIZED', player: playerId, cardId, energyNow: state.players[playerId].energy }];
}

// ─── Trigger Helpers ──────────────────────────────────────────────────────────

function checkPlayTriggers(state, newEntry, playedBy) {
  const events = [];

  for (const horizonEntry of state.zones.horizon) {
    if (horizonEntry === newEntry) continue;
    const card = getCard(horizonEntry.cardId);
    const entryController = controllerOf(horizonEntry);

    for (const se of card.staticEffects ?? []) {
      if (se.type !== 'trigger') continue;
      const { on, effect } = se;

      if (on === 'opponentPlaysCard' && playedBy !== entryController) {
        events.push(...executeStaticTriggerEffect(state, effect, entryController));
      }
      if (on === 'anyPlayerPlaysCard') {
        events.push(...executeStaticTriggerEffect(state, effect, playedBy, entryController));
      }
      // Sow (27), Offer Perspective (22) — actions only.
      if (on === 'anyPlayerPlaysAction' && getCard(newEntry.cardId).type === 'action') {
        events.push(...executeStaticTriggerEffect(state, effect, playedBy, entryController));
      }
      // Avoid Conflict (32) counts only the opponent's actions, so it needs its
      // own tally rather than the shared cardsPlayedThisTurn length.
      if (on === 'nthCardPlayedThisTurn' && matchesNthTrigger(state, se, newEntry, playedBy, entryController)) {
        if (effect.type === 'duskSelf') {
          const idx = state.zones.horizon.indexOf(horizonEntry);
          if (idx !== -1) {
            removeFromHorizon(state, idx);
            sendToDusk(state, horizonEntry.cardId, true);
            events.push({ type: 'CARD_TO_DUSK_BY_TRIGGER', cardId: horizonEntry.cardId });
          }
        }
      }
    }
  }

  return events;
}

/**
 * Does an nth-card-played trigger fire on this play? Plain form counts every
 * card played this turn (nobody uses it today); with `filter` and `by` it
 * counts only the matching plays, which is how Avoid Conflict (32) watches for
 * its opponent's second action.
 */
function matchesNthTrigger(state, se, newEntry, playedBy, entryController) {
  if (!se.filter && !se.by) return se.n === state.cardsPlayedThisTurn.length;
  if (se.by === 'opponent' && playedBy === entryController) return false;
  const tally = state.cardsPlayedThisTurn.filter(p => {
    if (se.by === 'opponent' && p.playedBy === entryController) return false;
    return !se.filter || getCard(p.cardId).type === se.filter;
  }).length;
  return tally === se.n;
}

function checkRiseTriggers(state, resolvedEntry) {
  const events = [];
  const resolvedController = controllerOf(resolvedEntry);

  // Endure Hatred (19) — watches the opponent's actions rise from the horizon.
  if (getCard(resolvedEntry.cardId).type === 'action') {
    for (const horizonEntry of state.zones.horizon) {
      if (horizonEntry === resolvedEntry) continue;
      const watcherController = controllerOf(horizonEntry);
      if (watcherController === resolvedController) continue;
      for (const se of getCard(horizonEntry.cardId).staticEffects ?? []) {
        if (se.type === 'trigger' && se.on === 'opponentActionRises') {
          events.push(...executeStaticTriggerEffect(state, se.effect, watcherController));
        }
      }
    }
  }

  // Share the Loot (75) — find if any active trigger matches "opponentCardTakesEffect"
  for (const trigger of state.pendingTriggers) {
    if (trigger.type === 'registerTurnTrigger' && trigger.on === 'opponentCardTakesEffect') {
      if (resolvedController !== trigger.owner) {
        events.push(...executeStaticTriggerEffect(state, trigger.effect, trigger.owner));
      }
    }
  }

  return events;
}

function executeStaticTriggerEffect(state, effect, contextPlayer, thatPlayer) {
  const events = [];
  const target = effect.player === 'controller' ? contextPlayer
    : effect.player === 'thatPlayer' ? (thatPlayer ?? contextPlayer)
    : effect.player === 'opponentOfPlayer' ? opponent(contextPlayer)
    : effect.player === 'both' ? 'both'
    : contextPlayer;

  switch (effect.type) {
    case 'draw': {
      if (target === 'both') {
        const d1 = drawCards(state, 'p1', effect.count);
        const d2 = drawCards(state, 'p2', effect.count);
        events.push({ type: 'CARDS_DRAWN', p1: d1, p2: d2 });
      } else {
        const drawn = drawCards(state, target, effect.count);
        events.push({ type: 'CARDS_DRAWN', player: target, cards: drawn });
      }
      break;
    }
    case 'gainEnergy': {
      if (target === 'both') {
        state.players.p1.energy += effect.amount;
        state.players.p2.energy += effect.amount;
        events.push({ type: 'ENERGY_GAINED', both: effect.amount });
      } else {
        state.players[target].energy += effect.amount;
        events.push({ type: 'ENERGY_GAINED', player: target, amount: effect.amount });
      }
      break;
    }
    case 'duskFromHand': {
      // Reap (30) — each player must trash a card
      const players = target === 'both' ? ['p1', 'p2'] : [target];
      for (const p of players) {
        state.pendingTriggers.push({ type: 'duskFromHandChoice', player: p, count: effect.count ?? 1 });
        events.push({ type: 'CHOICE_REQUIRED', player: p, choiceType: 'duskFromHand', count: effect.count ?? 1 });
      }
      break;
    }
  }

  return events;
}

function flushDeferredTriggers(state, deferred) {
  const events = [];
  for (const trigger of deferred) {
    if (trigger.type === 'draw') {
      // Prepare (50) etc. — draw on top of the refilled hand.
      const drawn = drawCards(state, trigger.player, trigger.count);
      events.push({ type: 'CARDS_DRAWN', player: trigger.player, cards: drawn, reason: 'endOfTurnTrigger' });
    } else if (trigger.type === 'gainEnergy') {
      // Strobe Brightness (88) — queued before the wipe, paid after it.
      state.players[trigger.player].energy += trigger.amount;
      events.push({ type: 'ENERGY_GAINED', player: trigger.player, amount: trigger.amount, reason: 'endOfTurnTrigger' });
    } else if (trigger.type === 'endOfTurnDusk') {
      // Last Chance (76) — the owner now chooses which cards to trash. Clamp to
      // what they actually hold; an empty hand trashes nothing.
      const effective = Math.min(trigger.count, state.players[trigger.player].hand.length);
      if (effective === 0) continue;
      state.pendingTriggers.push({ type: 'duskFromHandChoice', player: trigger.player, count: effective, optional: false });
      events.push({ type: 'CHOICE_REQUIRED', player: trigger.player, choiceType: 'duskFromHand', count: effective });
    }
  }
  return events;
}
