import { BaseBoxShapeUtil } from 'tldraw'
import { cardImageSrc } from '../data/cardImages.js'
import { getClient } from '../game/activeClient.js'

const CW = 120
const CH = 168

export class CardShapeUtil extends BaseBoxShapeUtil {
  static type = 'horizons-card'

  getDefaultProps() {
    return {
      cardId: null,
      faceUp: false,
      zone: 'hand',
      owner: null,
      selected: false,
      targeted: false,
      dimmed: false,
      mine: false,
      pileCount: null,
      horizonIndex: null,
      horizonIsTop: false,
      playable: false,
      energizeOnly: false,
      chunky: false,
      w: CW,
      h: CH,
    }
  }

  component(shape) {
    const { cardId, faceUp, selected, targeted, dimmed, zone, horizonIndex, horizonIsTop, playable, energizeOnly, chunky, mine, pileCount, w, h } = shape.props
    const onHorizon = zone === 'horizon'
    const showActions = selected && zone === 'hand' && playable && cardId

    const OWNER = mine
      ? { line: '#ff4fb0', glow: 'rgba(255,79,176,0.55)', label: 'YOURS' }
      : { line: '#4dffb0', glow: 'rgba(77,255,176,0.55)', label: 'THEIRS' }

    const border = targeted ? '2px solid #00e5ff'
      : selected ? '2px solid #ff0099'
      // On the horizon a card belongs to someone, and which someone decides
      // whether you may respond to it and whose card you are about to lose.
      : onHorizon ? `2px solid ${OWNER.line}`
      : '1px solid rgba(255,255,255,0.14)'

    const glow = targeted ? '0 0 22px rgba(0,229,255,0.6), 0 0 4px rgba(0,229,255,0.8)'
      : selected ? '0 0 26px rgba(255,0,153,0.6), 0 0 4px rgba(255,0,153,0.8)'
      : onHorizon ? `0 6px 22px rgba(0,0,0,0.4), 0 0 18px ${OWNER.glow}`
      // Resting cards float a little: a soft shadow under, a faint light around.
      : '0 6px 18px rgba(0,0,0,0.35), 0 0 10px rgba(236,228,190,0.08)'

    // Clicks are resolved by the editor (see App.jsx via editor.getShapeAtPoint),
    // so the card content is presentational and lets pointer events fall through
    // to tldraw's own input handling.
    return (
      <div
        style={{
        width: w,
        height: h,
        borderRadius: 9,
        border,
        opacity: dimmed ? 0.4 : 1,
        boxShadow: glow,
        overflow: 'hidden',
        background: '#12122a',
        transition: 'box-shadow 0.15s, opacity 0.15s',
        pointerEvents: 'none',
        position: 'relative',
      }}>
        {faceUp && cardId ? (
          <img
            src={cardImageSrc(cardId)}
            alt={cardId}
            style={{ width: '100%', height: '100%', display: 'block', objectFit: 'cover' }}
            draggable={false}
          />
        ) : (
          <img
            src="/cards/back.png"
            alt="card back"
            style={{ width: '100%', height: '100%', display: 'block', objectFit: 'cover' }}
            draggable={false}
          />
        )}


        {pileCount !== null && (
          <div style={{
            position: 'absolute', bottom: chunky ? 8 : 5, left: '50%',
            transform: 'translateX(-50%)',
            // Drawn in board units and shrunk by the camera, same as the
            // Play/Energize buttons, so it needs to be oversized on a phone.
            fontSize: chunky ? 22 : 12,
            fontWeight: 800, color: '#fff',
            background: 'rgba(6,8,16,0.5)',
            backdropFilter: 'blur(6px)',
            border: '1px solid rgba(255,255,255,0.14)',
            borderRadius: 10,
            padding: chunky ? '4px 14px' : '2px 9px',
            letterSpacing: '0.04em',
          }}>
            {pileCount}
          </div>
        )}

        {onHorizon && (
          <div style={{
            position: 'absolute', top: 4, left: 4,
            background: OWNER.line, color: '#12122a',
            fontSize: 9, fontWeight: 800,
            padding: '2px 5px', borderRadius: 4,
            letterSpacing: '0.06em',
          }}>
            {OWNER.label}
          </div>
        )}

        {onHorizon && horizonIndex !== null && (
          <div style={{
            position: 'absolute', top: 4, right: 4,
            background: horizonIsTop ? '#ff0099' : 'rgba(6,8,16,0.5)',
            backdropFilter: 'blur(6px)',
            boxShadow: horizonIsTop ? '0 0 10px rgba(255,0,153,0.6)' : 'none',
            color: horizonIsTop ? '#fff' : 'rgba(255,255,255,0.55)',
            fontSize: 9, fontWeight: 800,
            padding: '2px 5px', borderRadius: 4,
            letterSpacing: '0.04em',
            border: horizonIsTop ? 'none' : '1px solid rgba(255,255,255,0.12)',
          }}>
            {horizonIsTop ? 'TOP' : `#${horizonIndex + 1}`}
          </div>
        )}

        {/* Play / Energize actions on the selected hand card. Buttons opt back into
            pointer events (the card itself is pointer-events:none) and stop
            propagation so tldraw's canvas input doesn't swallow the click. */}
        {showActions && (
          <div style={{
            position: 'absolute', left: 0, right: 0, bottom: 0,
            display: 'flex', flexDirection: 'column', gap: 6,
            padding: 8,
            background: 'linear-gradient(to top, rgba(7,8,16,0.8) 45%, rgba(7,8,16,0))',
            pointerEvents: 'none',
          }}>
            {/* While energizeOnly, the hand is open purely to fund an owed payment —
                playing is still frozen behind the prompt, so Play is hidden. */}
            {!energizeOnly && (
              <CardActionButton label="Play" bg="#ff0099" chunky={chunky}
                onClick={() => getClient().playCard(cardId)} />
            )}
            <CardActionButton label="Energize" sub="+3" bg={energizeOnly ? '#ff0099' : 'rgba(255,255,255,0.14)'} chunky={chunky}
              onClick={() => getClient().energizeCard(cardId)} />
          </div>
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
}

function CardActionButton({ label, sub, bg, onClick, chunky = false }) {
  // Act on pointerdown: it always fires on the button itself, before tldraw's
  // canvas listeners or the hold-gesture timer can interfere with a click.
  return (
    <button
      onPointerDown={e => { e.stopPropagation(); e.preventDefault(); onClick() }}
      style={{
        pointerEvents: 'all',
        width: '100%',
        background: bg, color: '#fff',
        border: '1px solid rgba(255,255,255,0.14)', borderRadius: 7,
        backdropFilter: 'blur(8px)',
        boxShadow: bg === '#ff0099' ? '0 0 14px rgba(255,0,153,0.45)' : 'none',
        // These are drawn in board units and shrunk by the camera, so on a
        // phone they have to be oversized here to end up thumb-sized on screen.
        // The padding is what makes the thumb target, so the text can be sized
        // purely to fit: "Energize +3" has to sit inside a 120-unit card, and
        // at the old 22px it ran off the end.
        padding: chunky ? '18px 0' : '6px 0',
        fontSize: chunky ? 17 : 13,
        fontWeight: 700,
        whiteSpace: 'nowrap',
        letterSpacing: chunky ? '0.01em' : '0.04em', cursor: 'pointer',
      }}
    >
      {label}{sub && <span style={{ opacity: 0.6, fontSize: 10, marginLeft: 5 }}>{sub}</span>}
    </button>
  )
}

export const CARD_SIZE = { w: CW, h: CH }
