// Gold marks whose TURN it is; pink (below) marks who holds PRIORITY. They are
// different things — you can hold priority on the opponent's turn — so they
// get different colours rather than one highlight doing both jobs.
const TURN_COLOR = '#ffc94d'

const HUD_KEYFRAMES = `
  @keyframes priorityPulse {
    0%, 100% { opacity: 1; }
    50% { opacity: 0.6; }
  }
  @keyframes turnAnnounce {
    0%   { opacity: 0; transform: translate(-50%, -50%) scale(0.85); }
    15%  { opacity: 1; transform: translate(-50%, -50%) scale(1); }
    70%  { opacity: 1; transform: translate(-50%, -50%) scale(1); }
    100% { opacity: 0; transform: translate(-50%, -50%) scale(1.04); }
  }
`

function TurnBadge({ isMyTurn, small = false }) {
  return (
    <div style={{
      display: 'inline-block',
      fontSize: small ? 11 : 12, fontWeight: 800, letterSpacing: '0.08em',
      whiteSpace: 'nowrap',
      padding: small ? '4px 8px' : '4px 10px', borderRadius: 6,
      color: isMyTurn ? '#1a1200' : 'rgba(255,255,255,0.6)',
      background: isMyTurn ? TURN_COLOR : 'rgba(255,255,255,0.08)',
      boxShadow: isMyTurn ? '0 0 14px rgba(255,201,77,0.45)' : 'none',
      transition: 'all 0.25s',
    }}>
      {isMyTurn ? 'YOUR TURN' : (small ? 'THEIR TURN' : "OPPONENT'S TURN")}
    </div>
  )
}

// Flashes across the middle of the board each time the turn changes hands.
// Keyed on the turn number so it remounts — and so replays — every turn.
function TurnAnnouncement({ isMyTurn, turnNumber, narrow }) {
  return (
    <div key={turnNumber} style={{
      position: 'absolute', top: '42%', left: '50%',
      transform: 'translate(-50%, -50%)', opacity: 0,
      animation: 'turnAnnounce 1.8s ease-out forwards',
      pointerEvents: 'none', zIndex: 150,
      padding: narrow ? '10px 22px' : '14px 36px', borderRadius: 14,
      // Words written on the sky, not a box: no frame, just a halo.
      background: 'radial-gradient(ellipse closest-side, rgba(6,8,16,0.55) 0%, rgba(6,8,16,0) 100%)',
      textShadow: isMyTurn ? '0 0 24px rgba(255,201,77,0.7)' : '0 0 18px rgba(0,0,0,0.8)',
      color: isMyTurn ? TURN_COLOR : 'rgba(255,255,255,0.75)',
      fontSize: narrow ? 20 : 30, fontWeight: 800, letterSpacing: '0.08em',
      textTransform: 'uppercase', whiteSpace: 'nowrap',
    }}>
      {isMyTurn ? 'Your turn' : "Opponent's turn"}
    </div>
  )
}

function PlayerPanel({ label, state, holdingPriority, isMyTurn, align = 'left', onConcede, compact = false }) {
  const isRight = align === 'right'
  const handCount = state?.handSize ?? state?.hand?.length ?? 0

  return (
    <div style={{
      display: 'flex',
      flexDirection: isRight ? 'row-reverse' : 'row',
      alignItems: 'center',
      gap: compact ? 10 : 14,
      padding: compact ? '6px 12px' : '10px 18px',
      background: holdingPriority ? 'rgba(255,0,153,0.12)' : 'rgba(8,10,20,0.28)',
      backdropFilter: 'blur(14px) saturate(140%)',
      WebkitBackdropFilter: 'blur(14px) saturate(140%)',
      borderRadius: 14,
      border: `1px solid ${holdingPriority ? 'rgba(255,0,153,0.35)' : 'rgba(255,255,255,0.07)'}`,
      boxShadow: isMyTurn ? `inset 3px 0 0 ${TURN_COLOR}` : 'none',
      transition: 'all 0.25s',
      // A fixed 290 is wider than half a phone, which is what made the bottom
      // panel sit under the Pass button.
      minWidth: compact ? 0 : 290,
      ...(compact ? { maxWidth: '100%', overflow: 'hidden' } : {}),
    }}>
      <div style={{ display: 'flex', flexDirection: 'column', flex: 1,
                    alignItems: isRight ? 'flex-end' : 'flex-start' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 7,
                      flexDirection: isRight ? 'row-reverse' : 'row' }}>
          <span style={{ fontSize: 11, fontWeight: 600, letterSpacing: '0.1em',
                         textTransform: 'uppercase', color: isMyTurn ? TURN_COLOR : 'rgba(255,255,255,0.35)' }}>
            {label}
          </span>
          {holdingPriority && (
            <span style={{ fontSize: 10, background: '#ff0099', color: '#fff',
                           padding: '1px 6px', borderRadius: 3, fontWeight: 700,
                           animation: 'priorityPulse 1.5s ease-in-out infinite' }}>
              PRIORITY
            </span>
          )}
        </div>
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: compact ? 10 : 14 }}>
        <Stat value={state?.energy ?? 0} label="energy" color="#4fc3f7" />
        {!compact && (
          <Stat value={handCount} label="hand" color="rgba(255,255,255,0.7)" />
        )}
      </div>

      {onConcede && (
        <button
          onClick={onConcede}
          title="Concede this game"
          style={{
            pointerEvents: 'all',
            marginLeft: 4,
            background: 'transparent',
            color: 'rgba(255,100,100,0.55)',
            border: '1px solid rgba(255,100,100,0.25)',
            borderRadius: 7, padding: compact ? '6px 8px' : '6px 10px',
            fontSize: 11, fontWeight: 700, cursor: 'pointer',
            letterSpacing: '0.04em', whiteSpace: 'nowrap',
          }}
        >
          {compact ? 'Quit' : 'Concede'}
        </button>
      )}
    </div>
  )
}

function Stat({ value, label, color }) {
  return (
    <div style={{ textAlign: 'center' }}>
      <div style={{ fontSize: 20, fontWeight: 700, color, lineHeight: 1 }}>{value}</div>
      <div style={{ fontSize: 9, color: 'rgba(255,255,255,0.3)', textTransform: 'uppercase',
                    letterSpacing: '0.06em' }}>{label}</div>
    </div>
  )
}

export function HUD({ myState, oppState, isMyTurn, holdingPriority, turnNumber, passEndsTurn = false, onConcede, narrow = false }) {
  // On a phone the board fills the screen and BoardManager reserves a band at
  // the top and bottom for exactly these two bars. They run the full width
  // rather than sitting in corners, which is what made them overlap each other
  // and the Pass button.
  if (narrow) {
    return (
      <>
        <style>{HUD_KEYFRAMES}</style>
        <TurnAnnouncement isMyTurn={isMyTurn} turnNumber={turnNumber} narrow />
        <div style={{
          position: 'absolute', top: 6, left: 8, right: 52,
          pointerEvents: 'none', zIndex: 100,
          display: 'flex', alignItems: 'center', gap: 8,
        }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <PlayerPanel label="Opponent" state={oppState} holdingPriority={!holdingPriority}
                         isMyTurn={!isMyTurn} align="left" compact />
          </div>
          <div style={{
            flexShrink: 0, textAlign: 'center', color: 'rgba(255,255,255,0.5)',
            fontSize: 10, fontWeight: 800, lineHeight: 1,
            padding: '5px 7px', borderRadius: 8,
            border: `1px solid ${isMyTurn ? 'rgba(255,201,77,0.45)' : 'rgba(255,255,255,0.08)'}`,
          }}>
            <div style={{ letterSpacing: '0.1em', opacity: 0.6, marginBottom: 4 }}>
              TURN {turnNumber ?? 1}
            </div>
            <TurnBadge isMyTurn={isMyTurn} small />
          </div>
        </div>

        {/* Left of the Pass button, which pins itself to the bottom right. */}
        <div style={{
          position: 'absolute', bottom: 8, left: 8, right: 152,
          pointerEvents: 'none', zIndex: 100,
        }}>
          <PlayerPanel label="You" state={myState} holdingPriority={holdingPriority}
                       isMyTurn={isMyTurn} align="left" onConcede={onConcede} compact />
        </div>
      </>
    )
  }

  return (
    <>
      <style>{HUD_KEYFRAMES}</style>
      <TurnAnnouncement isMyTurn={isMyTurn} turnNumber={turnNumber} />
      {/* Opponent — top left */}
      <div style={{
        position: 'absolute', top: 14, left: 16,
        pointerEvents: 'none', zIndex: 100,
      }}>
        <PlayerPanel label="Opponent" state={oppState} holdingPriority={!holdingPriority} isMyTurn={!isMyTurn} align="left" />
      </div>

      {/* Turn indicator — top right corner */}
      <div style={{
        position: 'absolute', top: 12, right: 16,
        textAlign: 'right', color: 'rgba(255,255,255,0.25)', fontSize: 12,
        pointerEvents: 'none', zIndex: 100,
      }}>
        <div style={{ fontSize: 10, letterSpacing: '0.1em', textTransform: 'uppercase' }}>Turn</div>
        <div style={{ fontSize: 24, fontWeight: 800, color: 'rgba(255,255,255,0.55)', lineHeight: 1.1 }}>
          {turnNumber ?? 1}
        </div>
        <div style={{ margin: '5px 0 4px' }}><TurnBadge isMyTurn={isMyTurn} /></div>
        <div style={{ fontSize: 10, marginTop: 3, opacity: 0.4 }}>SPACE to {passEndsTurn ? 'end turn' : 'pass'}</div>
      </div>

      {/* You — bottom left, beside the action bar */}
      <div style={{
        position: 'absolute', bottom: 20, left: 16,
        pointerEvents: 'none', zIndex: 100,
      }}>
        <PlayerPanel label="You" state={myState} holdingPriority={holdingPriority} isMyTurn={isMyTurn} align="left" onConcede={onConcede} />
      </div>
    </>
  )
}
