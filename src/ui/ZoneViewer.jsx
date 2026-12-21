import { useState } from 'react'
import { cardImageSrc } from '../data/cardImages.js'
import { CardTooltip } from './CardTooltip.jsx'

const CARD_W = 110
const CARD_H = 154

// Modal overlay that shows every card in a zone (e.g. the dusk pile), since
// the canvas only renders the top of the pile. Cards are passed top-first.
export function ZoneViewer({ title, cardIds, onClose, badgeTop = true, onPlayCard = null }) {
  // Grid cards are 110x154 — the art reads, the text doesn't — so hovering one
  // zooms it, the same way hovering a card on the board does.
  const [hovered, setHovered] = useState(null)

  const hoverCard = (cardId, key) => (e) => {
    // Touch has no hover: a tap would leave the zoom stuck over the grid.
    if (e.pointerType !== 'mouse') return
    const r = e.currentTarget.getBoundingClientRect()
    setHovered({ key, cardId, rect: { x: r.left, y: r.top, w: r.width, h: r.height } })
  }
  const unhoverCard = (key) => () => setHovered(h => (h?.key === key ? null : h))

  return (
    <div
      onClick={onClose}
      style={{
        position: 'absolute',
        inset: 0,
        background: 'rgba(4,6,12,0.3)',
        backdropFilter: 'blur(8px)',
        WebkitBackdropFilter: 'blur(8px)',
        zIndex: 300,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        pointerEvents: 'all',
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          background: 'linear-gradient(180deg, rgba(14,16,28,0.72) 0%, rgba(8,10,20,0.62) 100%)',
          backdropFilter: 'blur(18px) saturate(150%)',
          WebkitBackdropFilter: 'blur(18px) saturate(150%)',
          border: '1px solid rgba(255,255,255,0.09)',
          borderRadius: 18,
          padding: '18px 22px',
          maxWidth: '82vw',
          maxHeight: '82vh',
          boxShadow: '0 12px 48px rgba(0,0,0,0.45), inset 0 1px 0 rgba(255,255,255,0.06)',
          display: 'flex',
          flexDirection: 'column',
        }}
      >
        {/* Header */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
          <div style={{ fontSize: 15, fontWeight: 700, color: '#fff', letterSpacing: '0.02em' }}>
            {title}
            <span style={{ color: 'rgba(255,255,255,0.4)', fontWeight: 400, marginLeft: 8 }}>
              {cardIds.length} card{cardIds.length !== 1 ? 's' : ''}
            </span>
          </div>
          <button onClick={onClose} style={closeBtnStyle}>✕</button>
        </div>

        {/* Card grid */}
        {cardIds.length === 0 ? (
          <div style={{ color: 'rgba(255,255,255,0.4)', padding: '40px 30px', textAlign: 'center', fontSize: 13 }}>
            Empty
          </div>
        ) : (
          <div
            // Scrolling slides the cards out from under a zoom anchored to one
            // of them, and no pointer event follows to correct it.
            onScroll={() => setHovered(null)}
            style={{
            display: 'flex',
            flexWrap: 'wrap',
            gap: 10,
            overflowY: 'auto',
            paddingRight: 4,
          }}>
            {cardIds.map((cardId, i) => (
              <div
                key={`${cardId}-${i}`}
                onPointerEnter={hoverCard(cardId, `${cardId}-${i}`)}
                onPointerLeave={unhoverCard(`${cardId}-${i}`)}
                style={{
                  width: CARD_W,
                  height: CARD_H,
                  borderRadius: 8,
                  overflow: 'hidden',
                  border: badgeTop && i === 0 ? '2px solid rgba(255,0,153,0.6)' : '1px solid rgba(255,255,255,0.14)',
                  boxShadow: badgeTop && i === 0 ? '0 0 18px rgba(255,0,153,0.45)' : '0 4px 14px rgba(0,0,0,0.3)',
                  background: 'rgba(18,18,42,0.6)',
                  flexShrink: 0,
                  position: 'relative',
                }}
              >
                <img
                  src={cardImageSrc(cardId)}
                  alt={cardId}
                  style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
                  draggable={false}
                />
                {badgeTop && i === 0 && (
                  <div style={{
                    position: 'absolute', top: 0, left: 0, right: 0,
                    background: 'rgba(255,0,153,0.85)', fontSize: 9, color: '#fff',
                    textAlign: 'center', padding: '2px 0', letterSpacing: '0.06em', fontWeight: 700,
                  }}>
                    TOP
                  </div>
                )}
                {onPlayCard && (
                  <button
                    onClick={() => onPlayCard(cardId)}
                    style={{
                      position: 'absolute', bottom: 6, left: '50%', transform: 'translateX(-50%)',
                      border: 'none', borderRadius: 6, padding: '4px 12px', fontSize: 11, fontWeight: 700,
                      background: '#ff0099', color: '#fff', cursor: 'pointer', letterSpacing: '0.02em',
                      boxShadow: '0 0 14px rgba(255,0,153,0.5)',
                    }}
                  >
                    Play
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Outside the panel, so the scrolling grid can't clip it. The overlay
          fills the window from its top-left corner, so the card's own
          client-space rectangle places the zoom without conversion. */}
      {hovered && <CardTooltip cardId={hovered.cardId} rect={hovered.rect} />}
    </div>
  )
}

const closeBtnStyle = {
  border: 'none',
  borderRadius: 8,
  width: 28,
  height: 28,
  fontSize: 14,
  fontWeight: 700,
  cursor: 'pointer',
  background: 'rgba(255,255,255,0.06)',
  border: '1px solid rgba(255,255,255,0.1)',
  color: 'rgba(255,255,255,0.6)',
  lineHeight: 1,
}
