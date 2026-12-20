/**
 * TutorialClient, a scripted, on-rails client that teaches Horizons in three
 * short lessons without an engine or a second player. It mirrors the public
 * surface of GameClient (same methods + emitted events) so App.jsx and the
 * board/HUD/ActionBar render it exactly like a real game.
 *
 *   1. Energy & scoring — energize, play a point, nobody answers, it rises.
 *   2. Responding       — they play a point; you see what passing does (it
 *                         rises for them), then rewind and stop it instead.
 *   3. Back and forth   — they answer your point, you answer their answer.
 *
 * Each "beat" is a hand-authored projection (the same shape the server
 * broadcasts) plus coaching metadata. The board always shows exactly what the
 * narration describes — never a step ahead of it. The player can only take the
 * taught action at each step; anything else gets a gentle nudge.
 *
 * Every card id appears at most once on the board in any beat: the board keys
 * card shapes by id, so a duplicate would make two cards share one shape.
 */

// Lesson 1
const INQUIRE = '04' // point, 6: when this rises, draw a card
const INSPECT = '65' // energized
const SORT    = '55' // energized
const POKE    = '84' // energized in lesson 2
const DELUSION = '48' // action, 2: put a point on the horizon into the dusk
const DRAWN   = '81' // the card Inquire draws
const REFILL1 = ['52', '86'] // end-of-turn refill after lesson 1
// Lesson 2 (their turn)
const MOMENTUM = '02' // their point, 6: when this rises, you gain 4 energy
const OPP_FUEL = ['73', '59'] // what they energized to pay for it
// Lesson 3 (a later turn)
const SPLENDOR = '37' // point, 5: when this rises, each player gains 4 energy
const DENY    = '70' // action, 1: dusk an action played in response to a point
const FUEL3   = ['75', '58'] // energized before the lesson starts
const OPP_FUEL3 = '87'
const ANXIETY = '64' // their action, 2: put the top card of the horizon into the dusk
const REFILL3 = ['23', '49', '57']

// Build a full per-player projection with sensible tutorial defaults; callers
// override just the fields that change between beats. The horizon is ordered
// newest-first (index 0 = top), matching the engine (play = unshift, rise =
// shift) and how BoardManager renders it.
function proj({
  turn = 'p1', active = 'p1', horizon = [], p1hand = [], p2handSize = 5,
  p1zenith = [], p2zenith = [], p1energy = 0, p2energy = 0, dusk = [], turnNumber = 1,
}) {
  const entry = ([cardId, playedBy]) => ({ cardId, playedBy, controlledBy: playedBy })
  return {
    phase: 'active', turn, activePlayer: active,
    turnNumber, winner: null,
    players: {
      p1: {
        hand: p1hand, handSize: p1hand.length,
        zenith: p1zenith, points: p1zenith.length, energy: p1energy,
        lockedFromPlaying: false, canPlayFromDusk: false,
      },
      p2: {
        hand: [], handSize: p2handSize,
        zenith: p2zenith, points: p2zenith.length, energy: p2energy,
        lockedFromPlaying: false,
      },
    },
    zones: { deckSize: 40, horizon: horizon.map(entry), dusk, reshufflesRemaining: 0 },
    pendingChoice: null,
    cardsPlayedThisTurn: horizon.length,
  }
}

// ── Lesson 1: energy & scoring ────────────────────────────────────────────────
const L1_HAND = [INQUIRE, INSPECT, SORT, POKE, DELUSION]
const L1 = { lesson: 1 }

// ── Lesson 2: responding ──────────────────────────────────────────────────────
const L2_HAND = [POKE, DELUSION, DRAWN, ...REFILL1]
const L2_DUSK = [INSPECT, SORT, ...OPP_FUEL]
const L2 = { lesson: 2 }
const L2_THEIR_POINT = proj({
  turn: 'p2', active: 'p1', turnNumber: 2,
  horizon: [[MOMENTUM, 'p2']], p1hand: L2_HAND, p2handSize: 2,
  p1zenith: [INQUIRE], dusk: L2_DUSK,
})

// ── Lesson 3: back and forth ──────────────────────────────────────────────────
const L3 = { lesson: 3 }
const L3_DUSK = [INSPECT, SORT, ...OPP_FUEL, POKE, DELUSION, MOMENTUM, '86', ...FUEL3]
const L3_BASE = { turnNumber: 5, p1zenith: [INQUIRE], p2zenith: ['13'], p2handSize: 3 }

const BEATS = [
  // ── Lesson 1 ──
  {
    ...L1, mode: 'continue', zones: ['myZenith'],
    state: proj({ p1hand: L1_HAND }),
    narration: 'You win Horizons by having the most **points** in your **zenith** (the glowing pile) when the deck runs out. Let’s score one.',
  },
  {
    ...L1, mode: 'action', expect: { action: 'energize', cardId: INSPECT }, highlight: INSPECT, zones: ['dusk'],
    state: proj({ p1hand: L1_HAND }),
    narration: 'Cards cost **energy**. You get energy by **energizing** a card you don’t need: it goes into the **dusk** (now glowing) and gives you **+3**. Click **Inspect**, then **Energize**.',
  },
  {
    ...L1, mode: 'action', expect: { action: 'energize', cardId: SORT }, highlight: SORT,
    state: proj({ p1hand: [INQUIRE, SORT, POKE, DELUSION], p1energy: 3, dusk: [INSPECT] }),
    narration: '3 energy. **Inquire** costs 6, so energize **Sort** too.',
  },
  {
    ...L1, mode: 'action', expect: { action: 'play', cardId: INQUIRE }, highlight: INQUIRE, zones: ['horizon'],
    state: proj({ p1hand: [INQUIRE, POKE, DELUSION], p1energy: 6, dusk: [INSPECT, SORT] }),
    narration: '6 energy. You can play a **point** on your own turn when the **horizon** is empty. Click **Inquire**, then **Play**.',
  },
  {
    ...L1, mode: 'continue', zones: ['horizon'],
    state: proj({ active: 'p2', horizon: [[INQUIRE, 'p1']], p1hand: [POKE, DELUSION], dusk: [INSPECT, SORT] }),
    narration: 'It hasn’t scored yet. A played card waits on the **horizon** so your opponent can **respond** to it. Now they decide.',
  },
  {
    ...L1, mode: 'continue', zones: ['myZenith'], oppAction: { action: 'PASS_PRIORITY' },
    state: proj({ p1hand: [POKE, DELUSION, DRAWN], p1zenith: [INQUIRE], dusk: [INSPECT, SORT] }),
    narration: 'They **passed**, so Inquire **rises**. It goes into your **zenith**, and then its text happens: you draw a card. That’s 1 **point**.',
  },
  {
    ...L1, mode: 'action', expect: { action: 'pass' },
    state: proj({ p1hand: [POKE, DELUSION, DRAWN], p1zenith: [INQUIRE], dusk: [INSPECT, SORT] }),
    narration: 'The **horizon** is empty on your turn, so passing ends your turn. Hit **End Turn** (or press Space).',
  },

  // ── Lesson 2 ──
  {
    ...L2, mode: 'continue', zones: ['horizon'], oppAction: { action: 'PLAY_CARD', cardId: MOMENTUM },
    state: L2_THEIR_POINT,
    narration: 'You drew back up to 5. Now it’s their turn: they energized two cards and played **Momentum**, a **point**. Their card is on top, so you choose what happens next.',
  },
  {
    ...L2, mode: 'action', expect: { action: 'pass' },
    state: L2_THEIR_POINT,
    narration: 'You can **respond** with an **action**, or **pass**. First see what passing does. Hit **Pass**.',
  },
  {
    ...L2, mode: 'continue', zones: ['oppZenith'], button: 'Rewind',
    state: proj({
      turn: 'p2', active: 'p2', turnNumber: 2, p1hand: L2_HAND, p2handSize: 2,
      p1zenith: [INQUIRE], p2zenith: [MOMENTUM], p2energy: 4, dusk: L2_DUSK,
    }),
    narration: 'Passing means “go ahead”. Momentum **rose** into their **zenith** (1 **point** to them) and its text gave them 4 energy. Let’s rewind and stop it instead.',
  },
  {
    ...L2, mode: 'action', expect: { action: 'energize', cardId: POKE }, highlight: POKE,
    state: L2_THEIR_POINT,
    narration: 'Same moment again. **Delusion** puts a **point** on the **horizon** into the **dusk**, and costs 2. Your energy is 0, so energize **Poke** first.',
  },
  {
    ...L2, mode: 'action', expect: { action: 'play', cardId: DELUSION }, highlight: DELUSION,
    state: proj({
      turn: 'p2', active: 'p1', turnNumber: 2, horizon: [[MOMENTUM, 'p2']],
      p1hand: [DELUSION, DRAWN, ...REFILL1], p2handSize: 2, p1energy: 3,
      p1zenith: [INQUIRE], dusk: [...L2_DUSK, POKE],
    }),
    narration: 'Now play **Delusion**.',
  },
  {
    ...L2, mode: 'continue', zones: ['horizon'],
    state: proj({
      turn: 'p2', active: 'p2', turnNumber: 2, horizon: [[DELUSION, 'p1'], [MOMENTUM, 'p2']],
      p1hand: [DRAWN, ...REFILL1], p2handSize: 2, p1energy: 1,
      p1zenith: [INQUIRE], dusk: [...L2_DUSK, POKE],
    }),
    narration: 'Delusion is on top. The **horizon** **rises** from the top down, so it goes first. It’s yours, so now they decide whether to answer it.',
  },
  {
    ...L2, mode: 'continue', zones: ['dusk'], button: 'Next lesson',
    oppAction: { action: 'PASS_PRIORITY' },
    events: [{ type: 'CARD_TO_DUSK_FROM_HORIZON', cardId: MOMENTUM }],
    state: proj({
      turn: 'p2', active: 'p2', turnNumber: 2, p1hand: [DRAWN, ...REFILL1], p2handSize: 2, p1energy: 1,
      p1zenith: [INQUIRE], dusk: [...L2_DUSK, POKE, DELUSION, MOMENTUM],
    }),
    narration: 'They passed. Delusion **rose** and sent Momentum to the **dusk**. A card taken off the **horizon** never **rises**: no **point**, and its text never happens.',
  },

  // ── Lesson 3 ──
  {
    ...L3, mode: 'action', expect: { action: 'play', cardId: SPLENDOR }, highlight: SPLENDOR,
    state: proj({ ...L3_BASE, p1hand: [SPLENDOR, DENY, DRAWN, '52'], p1energy: 6, dusk: L3_DUSK }),
    narration: 'A few turns later, on your turn. You’ve energized two cards for 6 energy. Play **Splendor**.',
  },
  {
    ...L3, mode: 'continue', zones: ['horizon'], oppAction: { action: 'PLAY_CARD', cardId: ANXIETY },
    state: proj({
      ...L3_BASE, active: 'p1', horizon: [[ANXIETY, 'p2'], [SPLENDOR, 'p1']], p2handSize: 1,
      p1hand: [DENY, DRAWN, '52'], p1energy: 1, p2energy: 1, dusk: [...L3_DUSK, OPP_FUEL3],
    }),
    narration: 'They energized a card and answered with **Anxiety**, which puts the top card of the **horizon** into the **dusk**. When it rises, that will be your Splendor.',
  },
  {
    ...L3, mode: 'action', expect: { action: 'play', cardId: DENY }, highlight: DENY,
    state: proj({
      ...L3_BASE, active: 'p1', horizon: [[ANXIETY, 'p2'], [SPLENDOR, 'p1']], p2handSize: 1,
      p1hand: [DENY, DRAWN, '52'], p1energy: 1, p2energy: 1, dusk: [...L3_DUSK, OPP_FUEL3],
    }),
    narration: 'Their card is on top, so you may answer it. **Deny Hostility** sends an **action** that answered a **point** to the **dusk**. Play it.',
  },
  {
    ...L3, mode: 'continue', zones: ['horizon'],
    state: proj({
      ...L3_BASE, active: 'p2', horizon: [[DENY, 'p1'], [ANXIETY, 'p2'], [SPLENDOR, 'p1']], p2handSize: 1,
      p1hand: [DRAWN, '52'], p1energy: 0, p2energy: 1, dusk: [...L3_DUSK, OPP_FUEL3],
    }),
    narration: 'Three cards deep. Yours is on top, so they decide. They have nothing left to answer with.',
  },
  {
    ...L3, mode: 'continue', zones: ['horizon'], oppAction: { action: 'PASS_PRIORITY' },
    events: [{ type: 'CARD_TO_DUSK_FROM_HORIZON', cardId: ANXIETY }],
    state: proj({
      ...L3_BASE, active: 'p2', horizon: [[SPLENDOR, 'p1']], p2handSize: 1,
      p1hand: [DRAWN, '52'], p1energy: 0, p2energy: 1, dusk: [...L3_DUSK, OPP_FUEL3, DENY, ANXIETY],
    }),
    narration: 'They passed. Deny Hostility **rose** and removed Anxiety. Splendor is on top again, and it’s yours, so they decide again.',
  },
  {
    ...L3, mode: 'continue', zones: ['myZenith'], oppAction: { action: 'PASS_PRIORITY' },
    state: proj({
      ...L3_BASE, p1zenith: [INQUIRE, SPLENDOR], p2handSize: 1,
      p1hand: [DRAWN, '52'], p1energy: 4, p2energy: 5, dusk: [...L3_DUSK, OPP_FUEL3, DENY, ANXIETY],
    }),
    narration: 'They passed, so Splendor **rises** into your **zenith**, then its text gives each player 4 energy. That’s 2 **points**.',
  },
  {
    ...L3, mode: 'action', expect: { action: 'pass' },
    state: proj({
      ...L3_BASE, p1zenith: [INQUIRE, SPLENDOR], p2handSize: 1,
      p1hand: [DRAWN, '52'], p1energy: 4, p2energy: 5, dusk: [...L3_DUSK, OPP_FUEL3, DENY, ANXIETY],
    }),
    narration: 'Energy you don’t spend disappears at the end of the turn, for both players. Hit **End Turn**.',
  },
  {
    ...L3, mode: 'continue', zones: ['deck'],
    state: proj({
      ...L3_BASE, turnNumber: 6, turn: 'p2', active: 'p2', p1zenith: [INQUIRE, SPLENDOR], p2handSize: 1,
      p1hand: [DRAWN, '52', ...REFILL3], dusk: [...L3_DUSK, OPP_FUEL3, DENY, ANXIETY],
    }),
    narration: 'You drew back up to 5. Every draw runs the deck down, and nothing reshuffles. When it runs out the sun sets: the game ends and the bigger **zenith** wins.',
  },
  {
    ...L3, mode: 'done',
    state: proj({
      ...L3_BASE, turnNumber: 6, turn: 'p2', active: 'p2', p1zenith: [INQUIRE, SPLENDOR], p2handSize: 1,
      p1hand: [DRAWN, '52', ...REFILL3], dusk: [...L3_DUSK, OPP_FUEL3, DENY, ANXIETY],
    }),
    narration: 'That’s Horizons: energize for energy, play **points**, and fight over the **horizon** with **actions**. Try a practice game against a bot, with hints.',
  },
]

// Each lesson's title, and where each beat sits within its lesson.
export const LESSONS = { 1: 'Energy & scoring', 2: 'Responding', 3: 'Back and forth' }
BEATS.forEach((beat, i) => {
  const same = BEATS.filter(b => b.lesson === beat.lesson)
  beat.step = same.indexOf(beat) + 1
  beat.steps = same.length
  beat.index = i
})

export class TutorialClient extends EventTarget {
  constructor() {
    super()
    this.isLocal = true
    this.playerId = 'p1'
    this.roomId = 'TUTORIAL'
    this.gameState = null
    this.i = -1
    this.started = false
  }

  // ── Lifecycle ───────────────────────────────────────────────────────────────

  start() {
    if (this.started) return
    this.started = true
    this.emit('joined', { playerId: 'p1', roomId: this.roomId })
    this._enter(0)
  }

  // Kept for API parity with GameClient (App calls connect() on networked play).
  connect() { this.start() }

  disconnect() {
    this.started = false
  }

  // ── Player actions (same signatures as GameClient) ───────────────────────────

  playCard(cardId) {
    const expect = this._expect()
    if (expect?.action === 'play') {
      if (expect.cardId === cardId) return this.next()
      return this._nudge('That’s not the card we need right now. Use the glowing card.')
    }
    if (expect?.action === 'energize') {
      return this._nudge('Use **Energize** on this one to gain energy, not Play.')
    }
    if (expect?.action === 'pass') return this._nudge('Hit **Pass** for this step.')
    this._nudge('Read this step, then click the button in the coach box.')
  }

  energizeCard(cardId) {
    const expect = this._expect()
    if (expect?.action === 'energize') {
      if (expect.cardId === cardId) return this.next()
      return this._nudge('Energize the glowing card.')
    }
    if (expect?.action === 'play') {
      return this._nudge('No need to energize now. **Play** the glowing card.')
    }
    if (expect?.action === 'pass') return this._nudge('Hit **Pass** for this step.')
    this._nudge('Read this step, then click the button in the coach box.')
  }

  passPriority() {
    const expect = this._expect()
    if (expect?.action === 'pass') return this.next()
    if (expect?.action === 'play') return this._nudge('Play the glowing card here, not pass.')
    if (expect?.action === 'energize') return this._nudge('Energize the glowing card here, not pass.')
    this._nudge('Read this step, then click the button in the coach box.')
  }
  choose() { /* no choice prompts in this scripted scenario */ }
  concede() { /* exiting is handled by the tutorial’s own Exit control */ }

  // ── Beat flow ────────────────────────────────────────────────────────────────

  next() {
    if (this.i < BEATS.length - 1) this._enter(this.i + 1)
  }

  _enter(index) {
    this.i = index
    const beat = BEATS[index]

    if (beat.events?.length) this.emit('events', { events: beat.events })
    if (beat.oppAction) this.emit('opponentAction', beat.oppAction)

    // The coach's highlights ride along on the state so the board draws them in
    // the same sync as the cards they point at.
    this.gameState = { ...beat.state, coach: { zones: beat.zones ?? [], cards: beat.highlight ? [beat.highlight] : [] } }
    this.emit('stateUpdate', { state: this.gameState, you: 'p1' })

    this.emit('beat', {
      index,
      lesson: beat.lesson,
      lessonTitle: LESSONS[beat.lesson],
      lessons: Object.keys(LESSONS).length,
      step: beat.step,
      steps: beat.steps,
      narration: beat.narration,
      mode: beat.mode,
      button: beat.button ?? null,
      highlight: beat.highlight ?? null,
    })
  }

  _beat() { return BEATS[this.i] }

  _expect() {
    const beat = this._beat()
    return beat?.mode === 'action' ? beat.expect : null
  }

  _nudge(message) { this.emit('coachNudge', { message }) }

  emit(type, detail) {
    this.dispatchEvent(new CustomEvent(type, { detail }))
  }

  // ── Getters mirroring GameClient (used by the UI) ─────────────────────────────

  get myState() { return this.gameState?.players?.p1 }
  get opponentState() { return this.gameState?.players?.p2 }
  get isMyTurn() { return this.gameState?.turn === 'p1' }
  get holdingPriority() { return this.gameState?.activePlayer === 'p1' }
  get pendingChoice() { return this.gameState?.pendingChoice ?? null }
  get myChoicePending() { return false }
  get owesEnergyPayment() { return false }
}
