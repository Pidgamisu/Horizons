export function ActionBar({
  holdingPriority,
  myChoicePending,
  onPass,
  passEndsTurn = false,
  narrow = false,
}) {
  const canAct = holdingPriority && !myChoicePending

  return (
    <div style={{
      position: 'absolute',
      // Centred on a wide screen; pinned to the bottom right on a phone, where
      // the centre is taken by the player's own stats bar.
      bottom: narrow ? 8 : 20,
      ...(narrow
        ? { right: 8 }
        : { left: '50%', transform: 'translateX(-50%)' }),
      display: 'flex',
      alignItems: 'center',
      gap: 10,
      padding: '10px 16px',
      background: 'rgba(8,10,20,0.3)',
      backdropFilter: 'blur(14px) saturate(140%)',
      WebkitBackdropFilter: 'blur(14px) saturate(140%)',
      borderRadius: 16,
      border: '1px solid rgba(255,255,255,0.07)',
      zIndex: 100,
      pointerEvents: 'all',
    }}>

      {/* Pass priority — Play/Energize now live on the cards, Concede on the panel */}
      <ActionButton
        label={passEndsTurn ? 'End Turn' : 'Pass'}
        // No keyboard on a phone, and the wider "End Turn" label needs the room
        // or it runs over the Quit button beside it.
        shortcut={narrow ? undefined : 'Space'}
        onClick={onPass}
        disabled={!canAct}
        variant={!canAct ? 'ghost' : passEndsTurn ? 'endTurn' : 'pass'}
      />

      {/* Status indicator */}
      {myChoicePending && (
        <div style={{
          position: 'absolute',
          top: -30, left: '50%',
          transform: 'translateX(-50%)',
          background: '#ff9800',
          color: '#000',
          fontSize: 11,
          fontWeight: 700,
          padding: '3px 10px',
          borderRadius: 6,
          whiteSpace: 'nowrap',
          letterSpacing: '0.05em',
        }}>
          CHOICE REQUIRED ↓
        </div>
      )}

      {!holdingPriority && !myChoicePending && (
        <div style={{
          position: 'absolute',
          top: -30, left: '50%',
          transform: 'translateX(-50%)',
          color: 'rgba(255,255,255,0.3)',
          fontSize: 11,
          whiteSpace: 'nowrap',
        }}>
          Opponent's priority
        </div>
      )}
    </div>
  )
}

function ActionButton({ label, shortcut, onClick, disabled, variant = 'secondary', tooltip }) {
  const colors = {
    primary:   { bg: '#ff0099', hover: '#ff33ad', text: '#fff' },
    secondary: { bg: 'rgba(255,255,255,0.08)', hover: 'rgba(255,255,255,0.14)', text: 'rgba(255,255,255,0.8)' },
    pass:      { bg: 'rgba(76,175,80,0.2)', hover: 'rgba(76,175,80,0.35)', text: '#81c784' },
    endTurn:   { bg: 'rgba(255,201,77,0.18)', hover: 'rgba(255,201,77,0.32)', text: '#ffc94d' },
    ghost:     { bg: 'transparent', hover: 'rgba(255,255,255,0.05)', text: 'rgba(255,255,255,0.2)' },
    danger:    { bg: 'transparent', hover: 'rgba(244,67,54,0.1)', text: 'rgba(255,100,100,0.5)' },
  }

  const c = colors[variant]

  return (
    <div style={{ position: 'relative' }}>
      <button
        onClick={disabled ? undefined : onClick}
        title={tooltip}
        style={{
          background: disabled ? 'rgba(255,255,255,0.04)' : c.bg,
          color: disabled ? 'rgba(255,255,255,0.2)' : c.text,
          border: '1px solid rgba(255,255,255,0.08)',
          borderRadius: 8,
          padding: '7px 16px',
          fontSize: 13,
          fontWeight: 600,
          cursor: disabled ? 'not-allowed' : 'pointer',
          display: 'flex',
          alignItems: 'center',
          gap: 6,
          transition: 'all 0.15s',
          whiteSpace: 'nowrap',
          letterSpacing: '0.02em',
        }}
      >
        {label}
        {shortcut && (
          <span style={{
            fontSize: 10,
            opacity: 0.45,
            background: 'rgba(255,255,255,0.08)',
            padding: '1px 5px',
            borderRadius: 3,
          }}>
            {shortcut}
          </span>
        )}
      </button>
    </div>
  )
}
