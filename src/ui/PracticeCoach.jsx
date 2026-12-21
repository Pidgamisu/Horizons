import { useEffect, useState } from 'react'
import { getCard } from '../data/cardDb.js'
import { cardName } from '../data/cardImages.js'
import { stoppersFor } from '../game/bot.js'
import { renderText, describeOpponentAction } from './CoachOverlay.jsx'

const HINTS_KEY = 'horizons_practice_hints'

// "Delusion" or "Delusion or Anxiety" — names in bold, joined for a sentence.
const names = (ids) => ids.map(id => `**${cardName(id)}**`).join(' or ')
const cost = (id) => getCard(id).energyCost ?? 0

/**
 * One line of advice for the position the human is in. It only ever explains
 * the options; it never plays for them.
 */
export function practiceHint(state, me) {
  if (!state || state.phase !== 'active') return null
  const choice = state.pendingChoice
  if (choice?.player === me) return null // the choice prompt explains itself
  if (choice) return 'The bot is making a choice…'

  const horizon = state.zones.horizon
  const top = horizon[0]
  const mine = state.players[me]

  if (state.activePlayer !== me) {
    if (!top) return 'The bot’s turn. When it plays a **point** you’ll get a chance to respond.'
    return 'The bot is deciding whether to answer your card. If it passes, your card **rises**.'
  }

  // Own turn, empty horizon: the main phase.
  if (!top) {
    if (!mine.hand.length) return 'Your hand is empty. **End Turn** to draw back up to 5.'
    const points = mine.hand.filter(id => getCard(id).type === 'point').sort((a, b) => cost(a) - cost(b))
    if (!points.length) {
      return 'No **points** in hand. Energize cards you won’t use, then **End Turn**: you draw back up to 5.'
    }
    const cheapest = points[0]
    if (mine.energy >= cost(cheapest)) {
      return `You have ${mine.energy} energy, enough for **${cardName(cheapest)}**. Play it, or **End Turn**.`
    }
    return `**${cardName(cheapest)}** costs ${cost(cheapest)}. Energize cards you don’t need (+3 each) to afford it.`
  }

  // A card of the bot's is on top: respond or let it rise.
  const theirs = getCard(top.cardId)
  const stoppers = stoppersFor(mine.hand, horizon)
  const lead = theirs.type === 'point'
    ? `The bot played **${cardName(top.cardId)}**, a **point**.`
    : `The bot answered with **${cardName(top.cardId)}**.`
  const how = stoppers.length
    ? `${names(stoppers)} can stop it (energize first if you’re short on energy).`
    : 'Nothing in your hand can stop it.'
  const pass = theirs.type === 'point' ? 'Pass to let it rise into their **zenith**.' : 'Pass to let it rise.'
  return `${lead} ${how} ${pass}`
}

/**
 * The practice game's coach bar: what the bot just did, plus (if hints are on)
 * a plain-language reading of the position. Sits where the tutorial's coach
 * box does, so moving from the tutorial into practice feels continuous.
 */
export function PracticeCoach({ client, gameState, myPlayerId, onExit }) {
  const [hints, setHints] = useState(() => localStorage.getItem(HINTS_KEY) !== 'off')
  const [last, setLast] = useState(null)

  useEffect(() => {
    let timer = null
    const onAction = ({ detail }) => {
      setLast(describeOpponentAction(detail))
      clearTimeout(timer)
      timer = setTimeout(() => setLast(null), 4000)
    }
    client.addEventListener('opponentAction', onAction)
    return () => { client.removeEventListener('opponentAction', onAction); clearTimeout(timer) }
  }, [client])

  const toggle = () => {
    localStorage.setItem(HINTS_KEY, hints ? 'off' : 'on')
    setHints(!hints)
  }

  const hint = hints ? practiceHint(gameState, myPlayerId) : null

  return (
    <div style={{
      position: 'absolute', top: 16, left: '50%', transform: 'translateX(-50%)',
      width: 'min(520px, calc(100vw - 32px))', zIndex: 300, pointerEvents: 'all',
      background: 'rgba(8,10,20,0.5)', backdropFilter: 'blur(16px) saturate(140%)',
      border: '1px solid rgba(255,0,153,0.3)', borderRadius: 12,
      boxShadow: '0 12px 40px rgba(0,0,0,0.5)',
      padding: '10px 14px', color: '#fff',
    }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
        <span style={{
          fontSize: 10, fontWeight: 800, letterSpacing: '0.14em',
          textTransform: 'uppercase', color: '#ff66c4',
        }}>
          Practice vs Bot
        </span>
        {last && (
          <span style={{ fontSize: 12, color: '#9fffd6', fontWeight: 600 }}>
            Bot {last}
          </span>
        )}
        <span style={{ flex: 1 }} />
        <LinkButton onClick={toggle}>{hints ? 'Hide hints' : 'Show hints'}</LinkButton>
        <LinkButton onClick={onExit}>Exit</LinkButton>
      </div>
      {hint && (
        <p style={{ margin: '6px 0 0', fontSize: 13, lineHeight: 1.45, color: 'rgba(255,255,255,0.9)' }}>
          {renderText(hint)}
        </p>
      )}
    </div>
  )
}

function LinkButton({ onClick, children }) {
  return (
    <button
      onClick={onClick}
      style={{
        background: 'none', border: 'none', cursor: 'pointer', padding: 0,
        color: 'rgba(255,255,255,0.45)', fontSize: 11, fontWeight: 600,
        textDecoration: 'underline', textUnderlineOffset: 2,
      }}
    >
      {children}
    </button>
  )
}
