/**
 * A simple practice opponent. It reads the full engine state (it's the engine's
 * own process, so there is nothing to hide from it) and returns ONE intent at a
 * time, in the same message shape the server accepts. The practice client asks
 * again after each action, so a plan like "energize two cards, then play a
 * point" unfolds as three separate, visible steps.
 *
 * It is deliberately plain so a new player can read what it's doing:
 *   - On its own turn it plays the cheapest point it can afford, energizing its
 *     least useful cards to pay for it, then ends the turn.
 *   - When you put a point on the horizon (or answer one of its cards with an
 *     action) it sometimes stops it with an action that removes a card.
 *   - Otherwise it passes.
 */
import { getCard } from '../data/cardDb.js';
import { computeActualCost, controllerOf, horizonEntryMatchesFilter, opponent } from '../engine/state.js';
import { validatePlay } from '../engine/validation.js';

// Effects that take a card off the horizon. An action whose first effect is one
// of these can stop the card it responds to.
const REMOVAL = new Set([
  'duskFromHorizon', 'returnToControllerHand', 'moveFromHorizonToDeckTop',
  'moveFromHorizonToHand', 'putPointFromHorizonIntoZenith', 'duskTopOfHorizon',
  'duskAllFromHorizon', 'duskUnlessControllerPays',
]);

// Points that hurt their own controller or lock them out — fine for a human
// who knows what they are doing, confusing when a beginner watches a bot do it.
const AVOID_POINTS = new Set(['07', '09', '16', '21', '29']);

// Actions the bot plays on its own turn to draw towards a point: plain draws
// with no downside it would have to understand.
const DIG = new Set(['57', '68', '81']);

// How often the bot answers a card it could stop. Below 1 so a beginner sees
// their points rise and learns the bot is beatable.
const RESPOND_CHANCE = 0.6;

// Decisions about one horizon entry are made once, so the bot doesn't re-roll
// halfway through energizing to pay for a response.
const respondDecisions = new WeakMap();

/** Would this play be legal if energy were no object? */
function legalIgnoringEnergy(state, me, cardId) {
  const player = state.players[me];
  const saved = player.energy;
  player.energy = 999;
  const err = validatePlay(state, me, cardId);
  player.energy = saved;
  if (err) return false;
  // A card that needs an exact amount of energy can't be paid for by
  // over-energizing, so only take it when the real amount is already right.
  if ((getCard(cardId).playRestrictions ?? []).some(r => r.type === 'exactEnergy')) {
    return !validatePlay(state, me, cardId);
  }
  return true;
}

/** Can a removal action actually hit the top card of the horizon? */
function canStopTop(state, cardId) {
  const top = state.zones.horizon[0];
  const first = getCard(cardId).effects?.[0];
  if (!top || !first || !REMOVAL.has(first.type)) return false;
  if (first.type === 'duskTopOfHorizon') return true;
  if (first.type === 'duskAllFromHorizon') return true;
  return horizonEntryMatchesFilter(top, first.filter ?? 'any');
}

/**
 * Order hand cards from least to most worth keeping, so energizing spends the
 * dead weight first: points it can't use, then actions that don't stop
 * anything, keeping removal for last.
 */
function fodderOrder(state, me, keep) {
  const score = (id) => {
    const c = getCard(id);
    const removal = REMOVAL.has(c.effects?.[0]?.type);
    if (c.type === 'point') return AVOID_POINTS.has(id) ? 0 : 2;
    return removal ? 3 : 1;
  };
  return state.players[me].hand
    .filter(id => !keep.includes(id))
    .sort((a, b) => score(a) - score(b));
}

/** Intent to pay for and then play `cardId`, or null if it can't be paid for. */
function payThenPlay(state, me, cardId, reserve = []) {
  const cost = computeActualCost(state, cardId, me);
  const energy = state.players[me].energy;
  if (energy >= cost) return { type: 'PLAY_CARD', cardId };
  const fodder = fodderOrder(state, me, [cardId, ...reserve]);
  const needed = Math.ceil((cost - energy) / 3);
  if (fodder.length < needed) return null;
  return { type: 'ENERGIZE_CARD', cardId: fodder[0] };
}

function mainPhase(state, me) {
  const hand = state.players[me].hand;
  // Keep one removal action back, if there is one, to answer the human's turn.
  const removal = hand.find(id => getCard(id).type === 'action' && REMOVAL.has(getCard(id).effects?.[0]?.type));
  const points = hand
    .filter(id => getCard(id).type === 'point' && !AVOID_POINTS.has(id) && legalIgnoringEnergy(state, me, id))
    .sort((a, b) => computeActualCost(state, a, me) - computeActualCost(state, b, me));

  for (const reserve of [removal ? [removal] : [], []]) {
    for (const id of points) {
      const step = payThenPlay(state, me, id, reserve);
      if (step) return step;
    }
  }

  // No point to play. Dig for one with a card-draw action, if it can pay.
  for (const id of hand.filter(id => DIG.has(id) && legalIgnoringEnergy(state, me, id))) {
    const step = payThenPlay(state, me, id, removal ? [removal] : [])
    if (step) return step;
  }

  // Otherwise cycle: energize dead weight so the end-of-turn refill draws
  // fresh cards. Without this a hand full of unplayable cards never changes,
  // the deck never runs down, and the game never reaches Sunset.
  if (hand.length > 3) {
    const fodder = fodderOrder(state, me, removal ? [removal] : []);
    if (fodder.length) return { type: 'ENERGIZE_CARD', cardId: fodder[0] };
  }
  return { type: 'PASS_PRIORITY' }; // nothing worth doing: end the turn
}

function respond(state, me) {
  const horizon = state.zones.horizon;
  const top = horizon[0];
  const topCard = getCard(top.cardId);
  // Worth stopping: a point they're about to score, or an action of theirs
  // aimed at the bot's own card underneath it.
  const threatens = topCard.type === 'point' ||
    (horizon[1] && controllerOf(horizon[1]) === me);
  if (!threatens) return { type: 'PASS_PRIORITY' };

  if (!respondDecisions.has(top)) respondDecisions.set(top, Math.random() < RESPOND_CHANCE);
  if (!respondDecisions.get(top)) return { type: 'PASS_PRIORITY' };

  const stoppers = state.players[me].hand
    .filter(id => getCard(id).type === 'action' && canStopTop(state, id) && legalIgnoringEnergy(state, me, id))
    .sort((a, b) => computeActualCost(state, a, me) - computeActualCost(state, b, me));
  for (const id of stoppers) {
    const step = payThenPlay(state, me, id);
    if (step) return step;
  }
  return { type: 'PASS_PRIORITY' };
}

/** The bot's next intent while it holds priority, or null if it isn't its move. */
export function decideBotAction(state, me) {
  if (state.phase !== 'active' || state.pendingChoice) return null;
  if (state.activePlayer !== me) return null;
  if (state.zones.horizon.length === 0) {
    return state.turn === me ? mainPhase(state, me) : { type: 'PASS_PRIORITY' };
  }
  if (controllerOf(state.zones.horizon[0]) !== me) return respond(state, me);
  return { type: 'PASS_PRIORITY' };
}

/**
 * Candidate answers to the bot's pending choice, best first. The caller tries
 * each until the engine accepts one, so a guess that turns out illegal costs
 * nothing.
 */
export function botChoiceAnswers(state, me) {
  const c = state.pendingChoice;
  const dusk = state.zones.dusk;
  const n = c.count ?? 1;
  const t = c.type;
  const isPoint = (id) => getCard(id).type === 'point';
  const pointsFirst = (ids) => [...ids].sort((a, b) => Number(isPoint(b)) - Number(isPoint(a)));
  const leastUseful = fodderOrder(state, me, []);
  const them = opponent(me);

  // Horizon targets: their cards before ours, top of the horizon first.
  const horizonOrder = state.zones.horizon
    .map((entry, i) => ({ entry, i }))
    .filter(({ entry }) => c.filter === undefined || horizonEntryMatchesFilter(entry, c.filter))
    .sort((a, b) => Number(controllerOf(b.entry) === them) - Number(controllerOf(a.entry) === them) || a.i - b.i)
    .map(({ i }) => ({ horizonIndex: i }));

  switch (t) {
    case 'optional': return [{ accept: true }, { accept: false }];
    // Pay energy to save a card, but never hand over cards from the dusk:
    // that can return the very card that targeted ours, to be played again.
    case 'duskUnlessControllerPays':
      return c.ransom?.type === 'payEnergy' ? [{ pay: true }, { pay: false }] : [{ pay: false }];
    case 'mayPlayFromHand':
    case 'mayPlayTopOfDeck':
    case 'confirmFreePlay': return [{ play: false }];
    case 'duskAnyNumberFromHand': return [{ cardIds: [] }, { cardIds: leastUseful.slice(0, 1) }];
    case 'duskFromHand': return [{ cardIds: leastUseful.slice(0, n) }];
    case 'putFromDuskToHand':
    case 'putFromDuskToDeckTop': return [{ cardIds: pointsFirst(dusk).slice(0, n) }];
    case 'putFromDuskToDeckBottom': return [{ cardIds: dusk.slice(0, n) }];
    // Choosing what the OPPONENT gets: hand them the actions, not points.
    case 'opponentChoosesFromDusk': return [{ cardIds: pointsFirst(dusk).reverse().slice(0, n) }];
    case 'putPointFromDuskIntoZenith': return [{ cardId: dusk.find(isPoint) }];
    case 'putHandCardOnDeckTop':
    case 'duskFromHandThenMatchCost': return leastUseful.map(cardId => ({ cardId }));
    case 'chooseCardToDuskFromRevealedHand': {
      const shown = c.revealedHand ?? c.revealedCards ?? [];
      return pointsFirst(shown).map(cardId => ({ cardId }));
    }
    case 'opponentChoosesOne': {
      const shown = c.revealedCards ?? c.revealedHand ?? [];
      return pointsFirst(shown).map(cardId => ({ cardId }));
    }
    case 'lookAtTopN': return (c.revealed ?? []).map(duskCardId => ({ duskCardId }));
    case 'chooseNumber': return [{ number: 1 }, { number: 0 }, { number: 2 }];
    case 'revealUntilType': return [{ cardType: 'point' }, { cardType: 'action' }];
    case 'controllerMovesCardFromHorizon': return [{ destination: 'deckBottom' }, { destination: 'deckTop' }];
    case 'returnTwoDifferentControllers': {
      const byController = {};
      state.zones.horizon.forEach((e, i) => { (byController[controllerOf(e)] ??= []).push(i); });
      const groups = Object.values(byController);
      return groups.length >= 2 ? [{ horizonIndexes: [groups[0][0], groups[1][0]] }] : [];
    }
    case 'additionalCost': {
      const cost = c.cost ?? {};
      if (cost.type === 'putHandCardOnDeckTop') return leastUseful.map(cardId => ({ cardId }));
      if (cost.type === 'payAnyAmount') return [{ amount: 0 }];
      const from = cost.type === 'putFromDuskToDeckBottom' ? dusk : leastUseful;
      return [{ cardIds: from.slice(0, cost.count ?? 1) }];
    }
    default:
      // Every remaining prompt targets a card on the horizon.
      return horizonOrder.length
        ? horizonOrder
        : state.zones.horizon.map((_, i) => ({ horizonIndex: i }));
  }
}

/**
 * Which of these hand cards could stop the top card of a (projected) horizon?
 * Used by the practice hints. A projection's horizon entries don't carry
 * what they responded to, so that is rebuilt from the card beneath.
 */
export function stoppersFor(hand, horizon) {
  const top = horizon[0];
  if (!top) return [];
  const entry = { ...top, respondedToCardType: horizon[1] ? getCard(horizon[1].cardId).type : null };
  return hand.filter(id => {
    const c = getCard(id);
    const first = c.effects?.[0];
    if (c.type !== 'action' || !first || !REMOVAL.has(first.type)) return false;
    if (first.type === 'duskTopOfHorizon' || first.type === 'duskAllFromHorizon') return true;
    return horizonEntryMatchesFilter(entry, first.filter ?? 'any');
  });
}
