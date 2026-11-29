import { useEffect, useState } from 'react'
import { cardImageSrc } from '../data/cardImages.js'

const ASPECT = 120 / 168   // the card shape's own proportions
const GAP = 18             // breathing room between the card and its zoom
const MARGIN = 12          // keep the zoom off the window edges

const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), hi)

/**
 * The zoomed card shown while the mouse rests on one. Cards are drawn on the
 * board at 120x168 units and the camera usually shrinks them further, so the
 * art and text are unreadable in place — hovering blows one up beside itself.
 *
 * `rect` is the hovered card's rectangle in screen pixels (see App.jsx), so the
 * zoom is anchored to the card rather than to the cursor: the panel then holds
 * still while the mouse moves around inside the card, instead of trailing it.
 */
export function CardTooltip({ cardId, rect }) {
  const [visible, setVisible] = useState(false)

  // Short delay before showing — sweeping the mouse across the board shouldn't
  // flash a zoom of every card on the way.
  useEffect(() => {
    setVisible(false)
    if (!cardId) return
    const t = setTimeout(() => setVisible(true), 110)
    return () => clearTimeout(t)
  }, [cardId])

  if (!cardId || !rect || !visible) return null

  const vw = window.innerWidth
  const vh = window.innerHeight

  // Big enough to read, but never taller than the window: roughly half the
  // height on a laptop, and it shrinks rather than overflowing on a short one.
  const h = Math.round(Math.min(clamp(vh * 0.58, 260, 560), vh - MARGIN * 2))
  const w = Math.round(h * ASPECT)

  // Beside the card on whichever side has room; centred over it as a last
  // resort (a card in the middle of a narrow window).
  const roomRight = vw - (rect.x + rect.w) - GAP - MARGIN
  const roomLeft = rect.x - GAP - MARGIN
  let x
  let origin
  if (roomRight >= w) {
    x = rect.x + rect.w + GAP
    origin = 'left center'
  } else if (roomLeft >= w) {
    x = rect.x - GAP - w
    origin = 'right center'
  } else {
    x = clamp(rect.x + rect.w / 2 - w / 2, MARGIN, vw - w - MARGIN)
    origin = 'center center'
  }
  const y = clamp(rect.y + rect.h / 2 - h / 2, MARGIN, vh - h - MARGIN)

  return (
    <div style={{
      position: 'absolute',
      left: x,
      top: y,
      width: w,
      height: h,
      borderRadius: 12,
      overflow: 'hidden',
      // Matches the card shape's own backing, so art with any transparency in
      // it doesn't show the board through the zoom.
      background: '#12122a',
      border: '1px solid rgba(255,255,255,0.18)',
      boxShadow: '0 18px 60px rgba(0,0,0,0.75), 0 0 0 1px rgba(255,0,153,0.18)',
      zIndex: 350,
      pointerEvents: 'none',
      animation: 'horizons-card-zoom 0.12s ease-out',
      transformOrigin: origin,
    }}>
      <img
        src={cardImageSrc(cardId)}
        alt={cardId}
        style={{ width: '100%', height: '100%', display: 'block', objectFit: 'cover' }}
        draggable={false}
      />
    </div>
  )
}
