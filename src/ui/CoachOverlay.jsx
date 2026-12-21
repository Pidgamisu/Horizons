import { useEffect, useState } from 'react'
import { cardImageSrc, cardName } from '../data/cardImages.js'

// The game's vocabulary is colour-coded the same way as the printed rulebook,
// so a term means the same thing on the page and on screen. Order matters:
// "point card" must read as a point, not match something earlier.
const TERM_COLOURS = [
  [/\bzenith\b/i, '#9aff4d'],   // green
  [/\bdusk\b/i, '#ffab5e'],     // orange
  [/\bhorizon\b/i, '#5ee7f5'],  // cyan
  [/\bactions?\b/i, '#5bb8ff'], // blue
  [/\bpoints?\b/i, '#ff6b9d'],  // pink
]

// Anything bold that isn't game vocabulary — card names, button labels — stays
// the colour of the surrounding text and is distinguished by weight alone, so
// colour in the coaching text only ever means "this is a game term".
function termColour(text) {
  for (const [pattern, colour] of TERM_COLOURS) {
    if (pattern.test(text)) return colour
  }
  return 'inherit'
}

// Render **bold** spans inside otherwise plain coaching text.
export function renderText(text) {
  return text.split(/\*\*(.+?)\*\*/g).map((chunk, i) =>
    i % 2 === 1
      ? <strong key={i} style={{ color: termColour(chunk) }}>{chunk}</strong>
      : chunk
  )
}

/** "passed", "played Delusion" — what the opponent just did, for a status chip. */
export function describeOpponentAction({ action, cardId }) {
  if (action === 'PASS_PRIORITY') return 'passed'
  if (action === 'ENERGIZE_CARD') return `energized ${cardName(cardId)}`
  if (action === 'PLAY_CARD') return `played ${cardName(cardId)}`
  return null
}

/**
 * CoachOverlay — the instructional layer for the scripted tutorial. It listens
 * to the TutorialClient's 'beat' and 'coachNudge' events and renders the current
 * step's guidance, an optional highlighted card, and a Continue/Finish control.
 * The cards and zones a step talks about also glow on the board itself
 * (BoardManager reads them from the state's `coach` field).
 * The board, HUD and ActionBar render normally underneath from the same client.
 */
export function CoachOverlay({ client, onExit, onPractice }) {
  const [beat, setBeat] = useState(null)
  const [nudge, setNudge] = useState(null)
  const [oppAction, setOppAction] = useState(null)

  useEffect(() => {
    // An opponent move belongs to the beat it arrives with, so it is cleared
    // when the next beat starts unless that beat brings its own.
    let pendingOpp = null
    const onOpp = ({ detail }) => { pendingOpp = describeOpponentAction(detail) }
    const onBeat = ({ detail }) => {
      setBeat(detail); setNudge(null)
      setOppAction(pendingOpp); pendingOpp = null
    }
    const onNudge = ({ detail }) => {
      setNudge(detail.message)
      setTimeout(() => setNudge(n => (n === detail.message ? null : n)), 3200)
    }
    client.addEventListener('opponentAction', onOpp)
    client.addEventListener('beat', onBeat)
    client.addEventListener('coachNudge', onNudge)
    return () => {
      client.removeEventListener('opponentAction', onOpp)
      client.removeEventListener('beat', onBeat)
      client.removeEventListener('coachNudge', onNudge)
    }
  }, [client])

  if (!beat) return null

  const isDone = beat.mode === 'done'
  const showButton = beat.mode === 'continue' || isDone

  return (
    <div style={{
      position: 'absolute', top: 16, left: '50%', transform: 'translateX(-50%)',
      width: 'min(560px, calc(100vw - 32px))', zIndex: 300, pointerEvents: 'all',
      background: 'rgba(8,10,20,0.55)', backdropFilter: 'blur(16px) saturate(140%)',
      border: '1px solid rgba(255,0,153,0.35)', borderRadius: 14,
      boxShadow: '0 16px 50px rgba(0,0,0,0.55)',
      padding: '14px 18px', color: '#fff',
    }}>
      <div style={{
        display: 'flex', alignItems: 'center', justifyContent: 'space-between',
        gap: 10, marginBottom: 8,
      }}>
        <span style={{
          fontSize: 10, fontWeight: 800, letterSpacing: '0.14em',
          textTransform: 'uppercase', color: '#ff66c4',
          display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '4px 8px',
        }}>
          Lesson {beat.lesson} of {beat.lessons} · {beat.lessonTitle}
          <StepDots step={beat.step} steps={beat.steps} />
        </span>
        <button
          onClick={onExit}
          style={{
            flexShrink: 0, background: 'none', border: 'none', cursor: 'pointer',
            color: 'rgba(255,255,255,0.4)', fontSize: 11, fontWeight: 600,
            textDecoration: 'underline', textUnderlineOffset: 2,
          }}
        >
          Exit
        </button>
      </div>

      <div style={{ display: 'flex', gap: 14, alignItems: 'center' }}>
        {beat.highlight && (
          <img
            src={cardImageSrc(beat.highlight)}
            alt={cardName(beat.highlight)}
            draggable={false}
            style={{
              width: 64, flexShrink: 0, borderRadius: 7,
              border: '2px solid #ff0099', boxShadow: '0 0 14px rgba(255,0,153,0.5)',
            }}
          />
        )}
        <div>
          {oppAction && (
            <div style={{
              display: 'inline-block', marginBottom: 5, padding: '2px 8px', borderRadius: 6,
              background: 'rgba(77,255,176,0.12)', border: '1px solid rgba(77,255,176,0.35)',
              color: '#9fffd6', fontSize: 11, fontWeight: 700, letterSpacing: '0.04em',
            }}>
              Opponent {oppAction}
            </div>
          )}
          <p style={{ margin: 0, fontSize: 14, lineHeight: 1.5, color: 'rgba(255,255,255,0.92)' }}>
            {renderText(beat.narration)}
          </p>
        </div>
      </div>

      {nudge && (
        <div style={{
          marginTop: 10, padding: '7px 11px', borderRadius: 8,
          background: 'rgba(255,152,0,0.16)', border: '1px solid rgba(255,152,0,0.4)',
          color: '#ffcc80', fontSize: 12.5, fontWeight: 600,
        }}>
          {renderText(nudge)}
        </div>
      )}

      {showButton && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 12 }}>
          {isDone && onPractice ? (
            <>
              <CoachButton onClick={onPractice}>Practice vs bot</CoachButton>
              <CoachButton onClick={onExit} secondary>Finish</CoachButton>
            </>
          ) : (
            <CoachButton onClick={isDone ? onExit : () => client.next()}>
              {isDone ? 'Finish' : (beat.button ?? 'Continue')}
            </CoachButton>
          )}
        </div>
      )}
    </div>
  )
}

function CoachButton({ onClick, secondary, children }) {
  return (
    <button
      onClick={onClick}
      style={{
        background: secondary ? 'rgba(255,255,255,0.08)' : '#ff0099',
        color: '#fff', border: secondary ? '1px solid rgba(255,255,255,0.18)' : 'none',
        borderRadius: 9, padding: '9px 20px', fontSize: 14, fontWeight: 700,
        cursor: 'pointer', letterSpacing: '0.02em',
      }}
    >
      {children}
    </button>
  )
}

// Where this step sits in its lesson: filled dots for steps done or current.
function StepDots({ step, steps }) {
  return (
    <span style={{ display: 'inline-flex', gap: 3 }} aria-label={`Step ${step} of ${steps}`}>
      {Array.from({ length: steps }, (_, i) => (
        <span key={i} style={{
          width: 5, height: 5, borderRadius: '50%',
          background: i < step ? '#ff66c4' : 'rgba(255,255,255,0.18)',
        }} />
      ))}
    </span>
  )
}
