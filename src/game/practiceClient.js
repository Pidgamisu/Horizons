/**
 * PracticeClient — a full game against the bot, run entirely in the browser.
 *
 * It holds the authoritative engine state itself and applies intents through
 * engine/session.js, the same code the server uses, so the rules are identical
 * to an online game. It mirrors GameClient's surface (same methods, getters and
 * emitted events), so App.jsx, the board, the HUD and ChoicePrompt render it
 * exactly like a networked game. The human is always p1 and goes first.
 */
import { createGameState, initDeck, pendingEnergyPayment } from '../engine/state.js';
import { startGame } from '../engine/game.js';
import { applyAction, projectState, sanitizeEventForPlayer, advancePendingChoices, autoSkipDeadPriority } from '../engine/session.js';
import { decideBotAction, botChoiceAnswers } from './bot.js';

const HUMAN = 'p1';
const BOT = 'p2';

// Pauses before each bot step, long enough to follow what it is doing.
const BOT_DELAY = { ENERGIZE_CARD: 650, PLAY_CARD: 900, PASS_PRIORITY: 750, CHOOSE: 800 };

export class PracticeClient extends EventTarget {
  constructor() {
    super()
    this.isLocal = true
    this.playerId = HUMAN
    this.roomId = 'PRACTICE'
    this.engine = null      // full engine state (never sent to the UI as-is)
    this.gameState = null   // the human's projection, like GameClient's
    this.started = false
    this._timer = null
  }

  // ── Lifecycle ───────────────────────────────────────────────────────────────

  start() {
    if (this.started) return
    this.started = true
    this.engine = createGameState()
    initDeck(this.engine)
    this.engine.pendingChoice = null
    const events = startGame(this.engine)
    this.emit('joined', { playerId: HUMAN, roomId: this.roomId })
    this._publish(events)
  }

  // API parity with GameClient.
  connect() { this.start() }

  disconnect() {
    clearTimeout(this._timer)
    this._timer = null
    this.started = false
  }

  // ── Player actions (same signatures as GameClient) ───────────────────────────

  playCard(cardId, context = {}) { this._human({ type: 'PLAY_CARD', cardId, context }) }
  energizeCard(cardId) { this._human({ type: 'ENERGIZE_CARD', cardId }) }
  passPriority() { this._human({ type: 'PASS_PRIORITY' }) }
  choose(payload) { this._human({ type: 'CHOOSE', payload }) }
  concede() { this._human({ type: 'CONCEDE' }) }

  _human(msg) {
    if (!this.started) return
    const { events, error } = applyAction(this.engine, HUMAN, msg)
    if (error) {
      this.emit('gameError', { code: error.code, message: error.message })
      return
    }
    this._publish(events)
  }

  // ── Bot ─────────────────────────────────────────────────────────────────────

  _botHasMove() {
    const s = this.engine
    if (!this.started || s.phase !== 'active') return false
    if (s.pendingChoice) return s.pendingChoice.player === BOT
    return s.activePlayer === BOT
  }

  _scheduleBot() {
    clearTimeout(this._timer)
    if (!this._botHasMove()) return
    const s = this.engine
    const next = s.pendingChoice ? { type: 'CHOOSE' } : decideBotAction(s, BOT)
    this._timer = setTimeout(() => this._stepBot(), BOT_DELAY[next?.type] ?? 800)
  }

  _stepBot() {
    if (!this._botHasMove()) return
    const s = this.engine

    if (s.pendingChoice) {
      for (const payload of botChoiceAnswers(s, BOT)) {
        const { events, error } = applyAction(s, BOT, { type: 'CHOOSE', payload })
        if (!error) { this._publish(events); return }
      }
      // No answer the bot knows was accepted. A stuck prompt would freeze the
      // game for the human, so drop it and carry on, as the fuzz harness does.
      console.warn('[practice] bot could not answer', s.pendingChoice.type)
      s.pendingChoice = null
      advancePendingChoices(s)
      const events = []
      autoSkipDeadPriority(s, events)
      this._publish(events)
      return
    }

    const msg = decideBotAction(s, BOT)
    if (!msg) return
    let result = applyAction(s, BOT, msg)
    // An intent the engine refuses shouldn't stall the bot: pass instead.
    if (result.error && msg.type !== 'PASS_PRIORITY') {
      console.warn('[practice] bot intent refused', msg, result.error)
      result = applyAction(s, BOT, { type: 'PASS_PRIORITY' })
    }
    if (result.error) {
      console.warn('[practice] bot could not pass', result.error)
      return
    }
    this.emit('opponentAction', { action: msg.type, cardId: msg.cardId ?? null })
    this._publish(result.events)
  }

  // ── Output ──────────────────────────────────────────────────────────────────

  _publish(events) {
    if (events?.length) {
      this.emit('events', { events: events.map(e => sanitizeEventForPlayer(e, HUMAN)) })
    }
    this.gameState = projectState(this.engine, HUMAN)
    this.emit('stateUpdate', { state: this.gameState, you: HUMAN })
    this._scheduleBot()
  }

  emit(type, detail) {
    this.dispatchEvent(new CustomEvent(type, { detail }))
  }

  // ── Getters mirroring GameClient (used by the UI) ─────────────────────────────

  get myState() { return this.gameState?.players?.[HUMAN] }
  get opponentState() { return this.gameState?.players?.[BOT] }
  get isMyTurn() { return this.gameState?.turn === HUMAN }
  get holdingPriority() { return this.gameState?.activePlayer === HUMAN }
  get pendingChoice() { return this.gameState?.pendingChoice ?? null }
  get myChoicePending() { return this.pendingChoice?.player === HUMAN }
  get owesEnergyPayment() { return this.engine ? pendingEnergyPayment(this.engine, HUMAN) : false }
}

