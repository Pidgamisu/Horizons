// The board's sky: an aurora seen from the horizon. Warm red on the left where
// the dusk sits, a pale curtain of light rising through the middle where the
// horizon is, and teal night on the right toward the zenith.
//
// It is all soft gradients (no images, no filters) so it stays cheap to paint,
// and the layers drift very slowly so the sky feels alive without pulling the
// eye off the cards. Rendered as tldraw's Background component, which sits in
// screen space behind the camera, so it never pans or zooms with the board.

const layer = {
  position: 'absolute',
  pointerEvents: 'none',
  willChange: 'transform, opacity',
}

export function AuroraBackground() {
  return (
    <div style={{ position: 'absolute', inset: 0, overflow: 'hidden', background: '#06101a' }}>
      {/* The sky's base wash, red → ember → pale → moss → deep teal. */}
      <div style={{
        ...layer, inset: 0,
        background:
          'linear-gradient(100deg, #3a0f0d 0%, #6e2419 18%, #8c3a24 32%, #7a5a3a 44%, ' +
          '#4a5236 54%, #1f3127 66%, #10242b 80%, #07141b 100%)',
      }} />

      {/* Red glow pooled low on the left. Every blob is sized closest-side so
          it fades to nothing before its box ends: no visible seams. */}
      <div style={{
        ...layer, left: '-30%', top: '-15%', width: '90%', height: '140%',
        background: 'radial-gradient(ellipse closest-side at 50% 55%, rgba(205,62,42,0.85) 0%, rgba(160,44,32,0.45) 45%, rgba(0,0,0,0) 100%)',
        animation: 'auroraDriftA 38s ease-in-out infinite alternate',
      }} />

      {/* Ember-orange body, just left of the curtain. */}
      <div style={{
        ...layer, left: '0%', top: '0%', width: '62%', height: '130%',
        background: 'radial-gradient(ellipse closest-side at 60% 60%, rgba(232,134,90,0.7) 0%, rgba(205,104,62,0.3) 50%, rgba(0,0,0,0) 100%)',
        animation: 'auroraDriftB 46s ease-in-out infinite alternate',
      }} />

      {/* Green-teal glow fading into the night on the right. */}
      <div style={{
        ...layer, left: '35%', top: '-20%', width: '90%', height: '140%',
        background: 'radial-gradient(ellipse closest-side at 40% 45%, rgba(52,100,72,0.55) 0%, rgba(22,64,72,0.3) 50%, rgba(0,0,0,0) 100%)',
        animation: 'auroraDriftA 52s ease-in-out infinite alternate-reverse',
      }} />

      {/* The curtain: a tall, pale band leaning to the right as it rises. */}
      <div style={{
        ...layer, left: '36%', top: '-35%', width: '24%', height: '170%',
        transformOrigin: '50% 80%',
        background:
          'radial-gradient(ellipse closest-side at 50% 55%, rgba(240,228,190,0.75) 0%, ' +
          'rgba(214,206,160,0.45) 35%, rgba(140,148,100,0.15) 70%, rgba(0,0,0,0) 100%)',
        animation: 'auroraCurtain 30s ease-in-out infinite alternate',
      }} />

      {/* A fainter echo of the curtain, so the band has depth. */}
      <div style={{
        ...layer, left: '47%', top: '-25%', width: '16%', height: '160%',
        transformOrigin: '50% 80%',
        background: 'radial-gradient(ellipse closest-side at 50% 50%, rgba(176,196,146,0.4) 0%, rgba(0,0,0,0) 100%)',
        animation: 'auroraCurtainEcho 24s ease-in-out infinite alternate',
      }} />

      {/* A handful of stars, mostly on the dark side. */}
      <div style={{
        ...layer, inset: 0, opacity: 0.8,
        background: STARS,
        animation: 'auroraTwinkle 9s ease-in-out infinite alternate',
      }} />

      {/* The board sits on top of all this, so dim it evenly and darken the
          edges: the sky should be felt behind the cards, not read over them. */}
      <div style={{
        ...layer, inset: 0,
        background:
          'radial-gradient(ellipse 120% 90% at 50% 50%, rgba(4,6,12,0.22) 0%, rgba(4,6,12,0.45) 60%, rgba(4,6,12,0.8) 100%)',
      }} />
    </div>
  )
}

const STARS = [
  [43, 60], [45, 70], [51, 80], [68, 52], [71, 34], [77, 46], [83, 72], [88, 22],
  [91, 58], [62, 18], [95, 40], [58, 88], [80, 90], [74, 12], [86, 64],
].map(([x, y], i) => {
  const r = i % 4 === 0 ? 1.6 : 1
  return `radial-gradient(circle at ${x}% ${y}%, rgba(255,255,255,0.9) 0, rgba(255,255,255,0) ${r}px)`
}).join(', ')

export const AURORA_KEYFRAMES = `
  @keyframes auroraDriftA {
    from { transform: translate3d(0, 0, 0) scale(1); }
    to   { transform: translate3d(4%, -3%, 0) scale(1.08); }
  }
  @keyframes auroraDriftB {
    from { transform: translate3d(0, 0, 0) scale(1); opacity: 0.85; }
    to   { transform: translate3d(-5%, 2%, 0) scale(1.1); opacity: 1; }
  }
  @keyframes auroraCurtain {
    from { transform: rotate(14deg) scaleX(1);    opacity: 0.85; }
    to   { transform: rotate(20deg) scaleX(1.25); opacity: 1; }
  }
  @keyframes auroraCurtainEcho {
    from { transform: rotate(22deg) translateX(0);  opacity: 0.6; }
    to   { transform: rotate(16deg) translateX(12%); opacity: 1; }
  }
  @keyframes auroraTwinkle {
    from { opacity: 0.55; }
    to   { opacity: 0.9; }
  }
  @media (prefers-reduced-motion: reduce) {
    [style*="aurora"] { animation: none !important; }
  }
`
