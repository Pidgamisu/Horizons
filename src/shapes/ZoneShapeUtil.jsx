import { BaseBoxShapeUtil } from 'tldraw'

// Card metrics — kept in sync with CardShapeUtil so zone slots read as cards.
const CW = 120
const CH = 168
const BACK_SRC = '/cards/back.png'

export class ZoneShapeUtil extends BaseBoxShapeUtil {
  static type = 'horizons-zone'

  getDefaultProps() {
    return {
      label: '',
      zoneType: 'hand',
      count: null,
      highlight: false,
      w: 160,
      h: 60,
    }
  }

  component(shape) {
    const { highlight, w, h } = shape.props
    // The tutorial's coach lights up the zone it is talking about, so "the dusk"
    // or "your zenith" in the narration points at a place on the table.
    return (
      <div style={{ position: 'relative', width: w, height: h, pointerEvents: 'none' }}>
        <ZoneBody {...shape.props} />
        {highlight && (
          <div style={{
            position: 'absolute', inset: -6, borderRadius: 16,
            border: '2px solid #ff66c4',
            boxShadow: '0 0 26px rgba(255,0,153,0.55), inset 0 0 18px rgba(255,0,153,0.18)',
            animation: 'zonePulse 1.4s ease-in-out infinite',
            pointerEvents: 'none',
          }} />
        )}
      </div>
    )
  }

  getIndicatorPath() { return undefined }
  indicator() { return null }
  canResize() { return false }
  canRotate() { return false }
  canEdit() { return false }
  canBind() { return false }
  canSelect() { return false }
}

function ZoneBody({ label, zoneType, count, w, h }) {
  // Single-card piles render as card-shaped slots; the deck is a stack of
  // card backs. Everything matches the card look (rounded 8px, card aspect).
  if (zoneType === 'deck' || zoneType === 'dusk' || zoneType === 'zenith' || zoneType === 'zenith-opp') {
    return <PileSlot kind={zoneType} label={label} count={count} w={w} h={h} />
  }

  // Large container zones (hands, horizon). No hard frame: each is a wash of
  // light that fades out toward its edges, so the board reads as places in the
  // sky rather than boxes on a table. Your side pink, the opponent's
  // aurora-green, and the horizon itself a pale line of light across the middle.
  if (zoneType === 'horizon') return <HorizonBand label={label} w={w} h={h} />

  const glow = {
    'hand':          'rgba(255,0,153,0.14)',
    'opponent-hand': 'rgba(77,255,176,0.10)',
  }[zoneType] || 'rgba(255,255,255,0.05)'

  return (
    <div style={{
      position: 'relative', width: w, height: h,
      padding: '6px 14px', pointerEvents: 'none',
    }}>
      <div style={{
        position: 'absolute', inset: 0,
        background: `radial-gradient(ellipse closest-side at 50% 50%, ${glow} 0%, ${glow} 55%, rgba(0,0,0,0) 100%)`,
      }} />
      <ZoneLabel>{label}</ZoneLabel>
    </div>
  )
}

// The horizon: two hairlines of light, brightest in the middle and fading to
// nothing at either end, with a faint glow between them where cards rise.
function HorizonBand({ label, w, h }) {
  const line = (edge) => ({
    position: 'absolute', left: 0, right: 0, [edge]: 0, height: 1,
    background: 'linear-gradient(90deg, rgba(236,228,190,0) 0%, rgba(236,228,190,0.55) 30%, ' +
      'rgba(255,248,220,0.8) 50%, rgba(236,228,190,0.55) 70%, rgba(236,228,190,0) 100%)',
    boxShadow: '0 0 12px rgba(236,228,190,0.35)',
  })
  return (
    <div style={{ position: 'relative', width: w, height: h, padding: '8px 14px', pointerEvents: 'none' }}>
      <div style={{
        position: 'absolute', inset: 0,
        background: 'radial-gradient(ellipse closest-side at 50% 50%, rgba(236,228,190,0.10) 0%, rgba(236,228,190,0.04) 60%, rgba(0,0,0,0) 100%)',
      }} />
      <div style={line('top')} />
      <div style={line('bottom')} />
      <ZoneLabel>{label}</ZoneLabel>
    </div>
  )
}

function ZoneLabel({ children }) {
  return (
    <span style={{
      position: 'relative',
      fontSize: 11,
      color: 'rgba(255,255,255,0.4)',
      letterSpacing: '0.18em',
      textTransform: 'uppercase',
      textShadow: '0 0 8px rgba(0,0,0,0.6)',
    }}>
      {children}
    </span>
  )
}

// A card-sized slot, centered in the zone box. For the deck it shows a stack of
// card backs (offset layers behind the top card); for trash/energize it's an empty
// card outline with the zone label. A count badge overlays the bottom.
function PileSlot({ kind, label, count, w, h }) {
  const isDeck = kind === 'deck'
  const n = count ?? 0
  const hasCards = n > 0
  const depth = isDeck ? Math.min(3, Math.max(0, n - 1)) : 0

  const tint = {
    deck:          'rgba(255,0,153,0.10)',
    dusk:          'rgba(255,153,77,0.16)',
    'zenith':      'rgba(154,255,77,0.16)',
    'zenith-opp':  'rgba(154,255,77,0.10)',
  }[kind] || 'rgba(255,255,255,0.04)'

  const stroke = {
    deck:          'rgba(255,0,153,0.30)',
    dusk:          'rgba(255,153,77,0.34)',
    'zenith':      'rgba(154,255,77,0.40)',
    'zenith-opp':  'rgba(154,255,77,0.26)',
  }[kind] || 'rgba(255,255,255,0.14)'

  return (
    <div style={{
      position: 'relative', width: w, height: h,
      display: 'flex', alignItems: 'center', justifyContent: 'center',
      pointerEvents: 'none',
    }}>
      <div style={{ position: 'relative', width: CW, height: CH }}>
        {/* Depth layers behind the top card (deck only) for a "stack" look. */}
        {Array.from({ length: depth }).map((_, i) => {
          const o = depth - i // furthest layer first
          return (
            <div key={i} style={{
              position: 'absolute', inset: 0,
              transform: `translate(${o * 2.5}px, ${o * 2.5}px)`,
              borderRadius: 8,
              background: '#0c0c1c',
              border: '1px solid rgba(255,255,255,0.08)',
              boxShadow: '0 2px 6px rgba(0,0,0,0.4)',
            }} />
          )
        })}

        {/* Top of the pile. */}
        <div style={{
          position: 'absolute', inset: 0,
          borderRadius: 8, overflow: 'hidden',
          border: `1px solid ${stroke}`,
          background: `radial-gradient(ellipse at 50% 50%, ${tint} 0%, rgba(0,0,0,0) 100%)`,
          boxShadow: hasCards ? '0 6px 20px rgba(0,0,0,0.45)' : `0 0 18px ${tint}, inset 0 0 14px ${tint}`,
          backdropFilter: 'blur(2px)',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
        }}>
          {isDeck && hasCards ? (
            <img
              src={BACK_SRC}
              alt="deck"
              draggable={false}
              style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
            />
          ) : (
            <span style={{
              fontSize: 11,
              color: 'rgba(255,255,255,0.3)',
              letterSpacing: '0.1em',
              textTransform: 'uppercase',
            }}>
              {label}
            </span>
          )}
        </div>
      </div>

      {/* Count badge. */}
      {count !== null && (
        <div style={{
          position: 'absolute',
          bottom: (h - CH) / 2 + 6,
          left: '50%', transform: 'translateX(-50%)',
          fontSize: 12, fontWeight: 800, color: '#fff',
          background: 'rgba(6,8,16,0.45)',
          backdropFilter: 'blur(6px)',
          border: '1px solid rgba(255,255,255,0.12)',
          borderRadius: 10, padding: '2px 9px',
          letterSpacing: '0.04em',
        }}>
          {count}
        </div>
      )}
    </div>
  )
}
