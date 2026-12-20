import { useEffect, useRef, useState, useCallback } from 'react'
import { Tldraw, useEditor } from 'tldraw'
import 'tldraw/tldraw.css'
import { gameClient } from './game/client.js'
import { TutorialClient } from './game/tutorialClient.js'
import { PracticeClient } from './game/practiceClient.js'
import { setClient } from './game/activeClient.js'
import { BoardManager } from './game/BoardManager.js'
import { CardShapeUtil } from './shapes/CardShapeUtil.jsx'
import { ZoneShapeUtil } from './shapes/ZoneShapeUtil.jsx'
import { HUD } from './ui/HUD.jsx'
import { ActionBar } from './ui/ActionBar.jsx'
import { ChoicePrompt } from './ui/ChoicePrompt.jsx'
import { GameOver, Lobby, Toast, BrandBackdrop } from './ui/GameOver.jsx'
import { CardTooltip } from './ui/CardTooltip.jsx'
import { ZoneViewer } from './ui/ZoneViewer.jsx'

// Face-up piles whose full contents are readable at any time (rulebook p5).
const PILE_ZONES = new Set(['dusk', 'zenith', 'zenith-opp'])
import { CoachOverlay } from './ui/CoachOverlay.jsx'
import { PracticeCoach } from './ui/PracticeCoach.jsx'
import { useIsNarrow } from './ui/useIsNarrow.js'
import { cardName } from './data/cardImages.js'

const CUSTOM_SHAPE_UTILS = [CardShapeUtil, ZoneShapeUtil]

// Events where a card is removed from the horizon before resolving (= countered):
// trashed, bounced to hand, stolen, moved to the deck, or trashed by a trigger.
const HORIZON_REMOVAL_EVENTS = new Set([
  'CARD_TO_DUSK_FROM_HORIZON',
  'CARD_RETURNED_TO_HAND',
  'CARD_STOLEN_TO_HAND',
  'CARD_TO_DECK',
  'CARD_TO_DUSK_BY_TRIGGER',
])

function GameCanvas({ gameState, myPlayerId, selectedCard, onCardClick, onHorizonCardClick, onCardHover, onZoneClick }) {
  const editor = useEditor()
  const boardRef = useRef(null)
  const hasFitRef = useRef(false)

  useEffect(() => {
    if (!editor) return
    editor.setCurrentTool('select')
    // Disable tldraw's default "double-click empty canvas → create a text shape".
    // The board is fully managed by BoardManager; players never author shapes,
    // and the cards' content is pointer-events:none so dbl-clicks land on the
    // canvas behind them and would otherwise spawn an editable text box.
    const idle = editor.getStateDescendant('select.idle')
    if (idle) idle.onDoubleClick = () => undefined
    boardRef.current = new BoardManager(editor)
    hasFitRef.current = false
    // Re-sync game state now that editor is ready
    if (gameState && myPlayerId) {
      boardRef.current.syncState(gameState, myPlayerId)
    }
    return () => { boardRef.current?.dispose(); boardRef.current = null }
  }, [editor])

  useEffect(() => {
    if (!editor || !boardRef.current || !gameState || !myPlayerId) return
    boardRef.current.syncState(gameState, myPlayerId)
    // Fit once the board actually has cards on it. Fitting on a timer instead
    // raced the first sync: the player who JOINS a game gets their state after
    // the editor mounts, so the fit ran against an empty page and zoomed to
    // nothing — their cards were laid out correctly but far too small to see,
    // and nothing re-fit until something else moved the camera.
    if (!hasFitRef.current && boardRef.current.hasCards()) {
      // Called directly, not via requestAnimationFrame: a hidden tab fires no
      // frames, and the board must be framed correctly there too. It declines
      // when the canvas has no real size yet, and then this stays false so the
      // next resize does the framing instead of skipping it forever.
      hasFitRef.current = boardRef.current.fitBoard()
    }
  }, [editor, gameState, myPlayerId])

  // Undo has no meaning here: the board is entirely server-driven and the player
  // never authors a shape. It isn't harmless either — BoardManager syncs with
  // history:'ignore', but an animation applies its movement on later ticks,
  // outside that block, so those writes land in the undo stack. Ctrl+Z then
  // rewinds cards to wherever they used to be while the game state stays put,
  // leaving the board showing a position that isn't real.
  useEffect(() => {
    if (!editor) return
    const onKeyDown = (e) => {
      if (!(e.ctrlKey || e.metaKey)) return
      const key = e.key.toLowerCase()
      if (key !== 'z' && key !== 'y') return
      // Never swallow it while the player is typing (the room code field).
      const t = e.target
      if (t?.closest?.('input, textarea, [contenteditable="true"]')) return
      e.preventDefault()
      e.stopImmediatePropagation()
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [editor])

  // Re-frame the board when the canvas changes size. Without this the camera is
  // fitted once and never again, so resizing the window (or anything else that
  // resizes the canvas) leaves the board badly framed — too small, or cropped.
  useEffect(() => {
    if (!editor) return
    const container = editor.getContainer()
    if (!container) return

    // Refit immediately rather than on a debounce, so the board tracks the
    // canvas as it is being resized instead of snapping once the drag stops.
    // refitIfResized() is a no-op when the size hasn't actually changed, and
    // ResizeObserver already coalesces to one callback per frame, so this is
    // cheap even mid-drag.
    const refit = () => { if (hasFitRef.current) boardRef.current?.refitIfResized() }

    let observer = null
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(refit)
      observer.observe(container)
    }
    // Fallback: ResizeObserver is delivered through the rendering lifecycle, so
    // it can be missed where frames aren't being produced. A window resize event
    // is a plain event and fires regardless.
    window.addEventListener('resize', refit)

    return () => {
      observer?.disconnect()
      window.removeEventListener('resize', refit)
    }
  }, [editor])

  useEffect(() => {
    if (!editor || !boardRef.current) return
    boardRef.current.setSelectedCard(selectedCard)
  }, [editor, selectedCard])

  useEffect(() => {
    if (!editor) return

    const container = editor.getContainer()

    // Taps are recognised from the pointer events themselves rather than from a
    // click. A touch screen often never produces one here: tldraw handles the
    // canvas's pointer events for panning and pinching, and once those are
    // consumed the browser has no tap to synthesise a click from. DOM buttons
    // kept working because they are real elements, so the symptom was that
    // cards alone ignored being tapped.
    const TAP_SLOP = 12      // px of travel still counted as a tap, not a drag
    const TAP_TIMEOUT = 800  // ms; longer is a press, and pans are slow too
    let down = null

    const resolveTap = (clientX, clientY) => {
      // Resolve which card was tapped using the editor's own hit-testing.
      // Cards are locked, so hitLocked is required; hitInside catches taps
      // anywhere within the filled card, not just its edge.
      const point = editor.screenToPage({ x: clientX, y: clientY })
      const shape = editor.getShapeAtPoint(point, {
        hitInside: true,
        hitLocked: true,
        filter: (s) =>
          (s.type === 'horizons-card' && !!s.props.cardId) ||
          (s.type === 'horizons-zone' && PILE_ZONES.has(s.props.zoneType)),
      })
      if (!shape) return
      // Tapping anywhere on a face-up pile (a card in it or the zone itself)
      // opens the full-pile viewer, since the canvas only shows the top cards.
      if (shape.type === 'horizons-zone') { onZoneClick(shape.props.zoneType); return }
      const { cardId, zone } = shape.props
      if (PILE_ZONES.has(zone)) onZoneClick(zone)
      else if (zone === 'hand') onCardClick(cardId)
      else if (zone === 'horizon') onHorizonCardClick(cardId, editor)
    }

    const onPointerDown = (e) => {
      // The on-card Play/Energize buttons are theirs to handle.
      if (e.target?.closest?.('button')) { down = null; return }
      down = { x: e.clientX, y: e.clientY, at: Date.now(), id: e.pointerId }
    }
    const onPointerUp = (e) => {
      const start = down
      down = null
      if (!start || start.id !== e.pointerId) return
      if (Math.hypot(e.clientX - start.x, e.clientY - start.y) > TAP_SLOP) return
      if (Date.now() - start.at > TAP_TIMEOUT) return
      resolveTap(e.clientX, e.clientY)
    }
    const onPointerCancel = () => { down = null }

    container.addEventListener('pointerdown', onPointerDown)
    container.addEventListener('pointerup', onPointerUp)
    container.addEventListener('pointercancel', onPointerCancel)
    return () => {
      container.removeEventListener('pointerdown', onPointerDown)
      container.removeEventListener('pointerup', onPointerUp)
      container.removeEventListener('pointercancel', onPointerCancel)
    }
  }, [editor, onCardClick, onHorizonCardClick, onZoneClick])

  // Hovering a card zooms it. Cards are 120x168 board units and the camera
  // shrinks the whole board to fit, so a card in place is far too small to
  // read — resting the mouse on one blows it up beside itself (CardTooltip).
  useEffect(() => {
    if (!editor || !onCardHover) return
    const container = editor.getContainer()

    // What the zoom is currently showing, as card + where that card sits on
    // screen, so a camera move re-anchors it instead of leaving it adrift.
    let shown = null
    const clear = () => { if (shown !== null) { shown = null; onCardHover(null) } }

    const onPointerMove = (e) => {
      // Touch and pen have no hover: a finger "moving" over the board is a pan,
      // and the zoom would sit under the finger for the rest of the gesture.
      if (e.pointerType !== 'mouse') return
      // A button held down is a drag of the board, not a hover.
      if (e.buttons !== 0) { clear(); return }

      const point = editor.screenToPage({ x: e.clientX, y: e.clientY })
      const shape = editor.getShapeAtPoint(point, {
        hitInside: true,
        hitLocked: true,
        // Only cards the player is allowed to see: the deck and the opponent's
        // hand are face-down, and zooming those would hand over the game.
        filter: (s) => s.type === 'horizons-card' && !!s.props.cardId && s.props.faceUp,
      })
      if (!shape) { clear(); return }

      const bounds = editor.getShapePageBounds(shape)
      if (!bounds) { clear(); return }
      const tl = editor.pageToScreen({ x: bounds.minX, y: bounds.minY })
      const br = editor.pageToScreen({ x: bounds.maxX, y: bounds.maxY })
      const rect = {
        x: Math.round(tl.x), y: Math.round(tl.y),
        w: Math.round(br.x - tl.x), h: Math.round(br.y - tl.y),
      }

      // Re-render only when something actually moved — a mouse crossing a card
      // fires this dozens of times for one unchanged zoom.
      if (shown && shown.cardId === shape.props.cardId &&
          shown.rect.x === rect.x && shown.rect.y === rect.y &&
          shown.rect.w === rect.w && shown.rect.h === rect.h) return

      shown = { cardId: shape.props.cardId, rect }
      onCardHover(shown.cardId, rect)
    }

    // Leaving the canvas (onto the HUD, the action bar, another window) and
    // clicking both end the hover; a wheel zoom moves the card out from under
    // the anchored panel, and no pointermove follows to correct it.
    container.addEventListener('pointermove', onPointerMove)
    container.addEventListener('pointerleave', clear)
    container.addEventListener('pointerdown', clear)
    container.addEventListener('wheel', clear, { passive: true })
    return () => {
      container.removeEventListener('pointermove', onPointerMove)
      container.removeEventListener('pointerleave', clear)
      container.removeEventListener('pointerdown', clear)
      container.removeEventListener('wheel', clear)
    }
  }, [editor, onCardHover])

  return null
}

export default function App() {
  const [screen, setScreen] = useState('lobby')
  const [gameState, setGameState] = useState(null)
  const [myPlayerId, setMyPlayerId] = useState(null)
  const [selectedCard, setSelectedCard] = useState(null)
  const [toasts, setToasts] = useState([])
  const [roomId, setRoomId] = useState(null)
  const [hoveredCard, setHoveredCard] = useState(null)
  const [viewingZone, setViewingZone] = useState(null)
  const [revealedHand, setRevealedHand] = useState(null)
  // The client the UI is driving: the networked singleton, the scripted
  // TutorialClient, or a PracticeClient running a bot game in the browser. All
  // share the same surface + emitted events.
  const [client, setActiveClient] = useState(gameClient)
  const narrow = useIsNarrow()
  // 'live' | 'reconnecting' | 'lost'. The board is entirely server-driven, so a
  // dropped socket leaves it frozen on the last state it received — visually
  // identical to a game that is simply waiting. Without this the player has no
  // way to tell the difference, and every click silently does nothing.
  const [connection, setConnection] = useState('live')
  const isTutorial = client instanceof TutorialClient
  const isPractice = client instanceof PracticeClient
  // Tutorial and practice run in the page: no socket, so no connection banner.
  const isLocal = !!client.isLocal
  const rootRef = useRef(null)

  const connect = useCallback((id) => {
    setClient(gameClient)
    setActiveClient(gameClient)
    setConnection('live')
    gameClient.connect(id)
    setRoomId(id)
    setScreen('waiting')
  }, [])

  // Swap in a client that runs in the page (tutorial or practice). The start
  // effect below kicks it off once App is subscribed to it.
  const startLocal = useCallback((local) => {
    client.disconnect?.()
    setClient(local)        // module indirection (for the on-card Play/Energize buttons)
    setActiveClient(local)  // triggers re-subscribe + the start effect below
    setRoomId(local.roomId)
    setGameState(null)
    setSelectedCard(null)
    setScreen('game')
  }, [client])
  const startTutorial = useCallback(() => startLocal(new TutorialClient()), [startLocal])
  const startPractice = useCallback(() => startLocal(new PracticeClient()), [startLocal])

  const leaveLocal = useCallback(() => {
    client.disconnect()
    setClient(gameClient)
    setActiveClient(gameClient)
    setScreen('lobby')
    setGameState(null)
    setMyPlayerId(null)
    setSelectedCard(null)
  }, [client])

  useEffect(() => {
    const onJoined = ({ detail }) => {
      setMyPlayerId(detail.playerId)
      setRoomId(detail.roomId)
    }
    const onStateUpdate = ({ detail }) => {
      setMyPlayerId(detail.you)
      setGameState(detail.state)
      if (detail.state.phase === 'active') setScreen('game')
      if (detail.state.phase === 'ended') setScreen('ended')
    }
    const onEvents = ({ detail }) => {
      for (const ev of detail.events) {
        // Any effect that removes a card from the horizon before it resolves = countered.
        if (HORIZON_REMOVAL_EVENTS.has(ev.type)) addToast(`${cardName(ev.cardId)} countered!`)
        if (ev.type === 'HORIZON_CLEARED') addToast(`Horizon cleared — ${ev.cards?.length ?? 0} to the dusk`)
        if (ev.type === 'HAND_REVEALED') {
          const me = client.playerId
          const opp = me === 'p1' ? 'p2' : 'p1'
          if (ev.target === 'both' && ev.cards && !Array.isArray(ev.cards)) {
            setRevealedHand({ title: "Opponent's hand (revealed)", cardIds: ev.cards[opp] ?? [] })
          } else if (Array.isArray(ev.cards)) {
            if (ev.target === me) addToast('Your hand was revealed')
            else setRevealedHand({ title: "Opponent's hand (revealed)", cardIds: ev.cards })
          }
        }
        if (ev.type === 'POINTS_REVEALED') {
          // Dawn's discount is paid for in information, so the opponent has to
          // actually see the three cards, not just be told a number.
          if (ev.player === client.playerId) addToast('You revealed three points')
          else setRevealedHand({ title: 'Opponent revealed three points', cardIds: ev.cards })
        }
        if (ev.type === 'CONTROL_GAINED') addToast('Gained control of a card')
        if (ev.type === 'HORIZON_POSITIONS_SWAPPED') addToast('Horizon order swapped!')
        if (ev.type === 'GAME_OVER') {
          addToast(ev.winner === myPlayerId ? '🎉 You win!' : 'You lose.', ev.winner === myPlayerId ? 'success' : 'error')
        }
      }
    }
    const onError = ({ detail }) => {
      if (detail.code === 'RECONNECT_FAILED') setConnection('lost')
      addToast(`⚠ ${detail.message}`, 'error')
    }
    const onConnected = () => setConnection('live')
    const onDropped = () => setConnection(c => (c === 'lost' ? c : 'reconnecting'))
    const onDisconn = () => addToast('Opponent disconnected. Waiting…', 'warning')

    client.addEventListener('joined', onJoined)
    client.addEventListener('stateUpdate', onStateUpdate)
    client.addEventListener('events', onEvents)
    client.addEventListener('gameError', onError)
    client.addEventListener('opponentDisconnected', onDisconn)
    client.addEventListener('connected', onConnected)
    client.addEventListener('disconnected', onDropped)

    return () => {
      client.removeEventListener('joined', onJoined)
      client.removeEventListener('stateUpdate', onStateUpdate)
      client.removeEventListener('events', onEvents)
      client.removeEventListener('gameError', onError)
      client.removeEventListener('opponentDisconnected', onDisconn)
      client.removeEventListener('connected', onConnected)
      client.removeEventListener('disconnected', onDropped)
    }
  }, [client, myPlayerId])

  // Start a local client (tutorial / practice) once it's the active one.
  // Declared after the listener effect so App (and the CoachOverlay child) are
  // subscribed before start() synchronously emits the first state. The
  // `started` guard is idempotent.
  useEffect(() => {
    if (client.isLocal && !client.started) client.start()
  }, [client])

  const handleCardClick = useCallback((cardCode) => {
    setSelectedCard(prev => prev === cardCode ? null : cardCode)
  }, [])

  const handleHorizonCardClick = useCallback((cardCode, editor) => {
    const choice = client.pendingChoice
    if (!choice || choice.player !== myPlayerId) return
    const horizonChoiceTypes = ['duskFromHorizon', 'duskFromHorizonChoice', 'returnToControllerHand',
      'returnHorizonCardToHandChoice', 'stealFromHorizon', 'stealFromHorizonChoice',
      'gainControl', 'gainControlChoice']
    if (!horizonChoiceTypes.includes(choice.type)) return
    const horizonShapes = editor.getCurrentPageShapes()
      .filter(s => s.type === 'horizons-card' && s.props.zone === 'horizon')
      .sort((a, b) => a.y - b.y)
    const idx = horizonShapes.findIndex(s => s.props.cardId === cardCode)
    if (idx === -1) return
    client.choose({ horizonIndex: idx })
    setSelectedCard(null)
  }, [client, myPlayerId])

  // `rect` is where the hovered card sits on screen, so the zoom can be placed
  // beside the card itself rather than chasing the cursor.
  const handleCardHover = useCallback((cardId, rect) => {
    setHoveredCard(cardId ? { cardId, rect } : null)
  }, [])


  const handleZoneClick = useCallback((zoneType) => {
    setViewingZone(zoneType)
  }, [])

  const handlePlayFromDusk = useCallback((cardId) => {
    client.playCard(cardId, { fromDusk: true })
    setViewingZone(null)
    setSelectedCard(null)
  }, [client])

  const handlePlay = useCallback(() => {
    if (!selectedCard) return
    client.playCard(selectedCard)
    setSelectedCard(null)
  }, [client, selectedCard])

  const handleEnergize = useCallback(() => {
    if (!selectedCard) return
    client.energizeCard(selectedCard)
    setSelectedCard(null)
  }, [client, selectedCard])

  // Keyboard shortcuts (mirror the ActionBar): Space = pass, P = play, V = energize.
  useEffect(() => {
    const onKey = (e) => {
      if (screen !== 'game') return
      if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return
      const canAct = client.holdingPriority && !client.myChoicePending
      if (e.code === 'Space') {
        e.preventDefault()
        if (canAct) client.passPriority()
      } else if (e.code === 'KeyP') {
        e.preventDefault()
        if (canAct) handlePlay()
      } else if (e.code === 'KeyV') {
        e.preventDefault()
        // Energizing is also legal mid-prompt when it is funding an owed payment.
        if (canAct || client.owesEnergyPayment) handleEnergize()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [screen, client, handlePlay, handleEnergize])

  // Block zoom gestures (ctrl+wheel / trackpad pinch) over the UI overlays.
  // tldraw handles zoom inside its own container, but the HUD/dialogs are
  // siblings on top of it, so a zoom gesture there falls through to the
  // browser and zooms the whole page. Suppress the default when the gesture
  // isn't over the canvas. Native listener with passive:false so we can
  // preventDefault (React's onWheel is passive and can't).
  useEffect(() => {
    const root = rootRef.current
    if (!root) return
    const onWheel = (e) => {
      if (!e.ctrlKey) return // only zoom gestures carry ctrlKey
      if (e.target.closest?.('.tl-container')) return // over the canvas: let tldraw zoom
      e.preventDefault()
    }
    root.addEventListener('wheel', onWheel, { passive: false })
    return () => root.removeEventListener('wheel', onWheel)
  }, [screen])

  // Clear the selection once the selected card leaves the hand — covers the
  // on-card Play/Energize buttons, which act via gameClient directly.
  useEffect(() => {
    const hand = gameState?.players?.[myPlayerId]?.hand
    if (selectedCard && hand && !hand.includes(selectedCard)) setSelectedCard(null)
  }, [gameState, myPlayerId, selectedCard])

  const handlePass = useCallback(() => client.passPriority(), [client])
  const handleConcede = useCallback(() => {
    if (window.confirm('Concede this game?')) client.concede()
  }, [client])

  const addToast = (msg, type = 'info') => {
    const id = Date.now() + Math.random()
    setToasts(prev => [...prev, { id, msg, type }])
    setTimeout(() => setToasts(prev => prev.filter(t => t.id !== id)), 3200)
  }

  const myState = gameState?.players?.[myPlayerId]
  const oppSlot = myPlayerId === 'p1' ? 'p2' : 'p1'
  const oppState = gameState?.players?.[oppSlot]
  const holdingPriority = gameState?.activePlayer === myPlayerId
  const isMyTurn = gameState?.turn === myPlayerId
  // Mirrors passPriority in the engine: a pass over an empty horizon ends the
  // turn, but only for the turn player — anyone else just hands priority back.
  const passEndsTurn = holdingPriority && isMyTurn &&
    (gameState?.zones?.horizon?.length ?? 0) === 0
  const pendingChoice = gameState?.pendingChoice ?? null
  const myChoicePending = pendingChoice?.player === myPlayerId

  if (screen === 'lobby') return (
    <>
      <Lobby onConnect={connect} onStartTutorial={startTutorial} onStartPractice={startPractice} />
    </>
  )
  // The waiting screen is also reachable with a dead socket — a drop before the
  // first state arrives, or a reload while offline — and on its own it is
  // indistinguishable from simply waiting for an opponent who hasn't joined yet.
  if (screen === 'waiting') return (
    <>
      <WaitingScreen roomId={roomId} />
      {!isLocal && connection !== 'live' && <ConnectionBanner status={connection} />}
    </>
  )

  return (
    <div ref={rootRef} style={{ position: 'relative', width: '100%', height: '100%', overflow: 'hidden' }}>
      <div style={{ position: 'absolute', inset: 0 }}>
        <Tldraw
          licenseKey="tldraw-nathaniel-lefcourt-2031-06-29/WyJBcndlb0lIQSIsWyIqLmhvcml6b25zY2FyZGdhbWUuY29tIl0sOSwiMjAzMS0wNi0yOSJd.Q0PRtvJv0XqsyXrQ6EoSYar9yN9xpsGmG/5kMtaXm8m8jcfe54SkKrGkbj23uRrgbQCIzU2fG8zSPT/pG/c1YA"
          shapeUtils={CUSTOM_SHAPE_UTILS}
          hideUi
          // ContextMenu is disabled outright: on a touch screen tldraw opens it
          // on long-press, which is the same gesture the game uses to enlarge a
          // card, so holding a card popped up an editor menu (Edit / Copy as /
          // Export as) over the board. Players never author shapes here, so the
          // menu has nothing useful to offer either.
          components={{ Background: DarkBackground, ContextMenu: null }}
        >
          <GameCanvas
            gameState={gameState}
            myPlayerId={myPlayerId}
            selectedCard={selectedCard}
            onCardClick={handleCardClick}
            onHorizonCardClick={handleHorizonCardClick}
            onCardHover={handleCardHover}
            onZoneClick={handleZoneClick}
          />
        </Tldraw>
      </div>

      {gameState && (
        <HUD
          myState={myState}
          oppState={oppState}
          isMyTurn={isMyTurn}
          holdingPriority={holdingPriority}
          turnNumber={gameState.turnNumber}
          passEndsTurn={passEndsTurn}
          onConcede={isTutorial ? undefined : handleConcede}
          narrow={narrow}
        />
      )}

      {isTutorial && screen === 'game' && (
        <CoachOverlay client={client} onExit={leaveLocal} onPractice={startPractice} />
      )}

      {isPractice && screen === 'game' && (
        <PracticeCoach client={client} gameState={gameState} myPlayerId={myPlayerId} onExit={leaveLocal} />
      )}

      {screen === 'game' && (
        <ActionBar
          holdingPriority={holdingPriority}
          myChoicePending={myChoicePending}
          onPass={handlePass}
          passEndsTurn={passEndsTurn}
          narrow={narrow}
        />
      )}

      {myChoicePending && pendingChoice && (
        <ChoicePrompt
          choice={pendingChoice}
          myHand={myState?.hand ?? []}
          horizonCards={gameState?.zones?.horizon ?? []}
          duskCards={gameState?.zones?.dusk ?? []}
          myEnergy={myState?.energy ?? 0}
          myPlayerId={myPlayerId}
          onRespond={(payload) => { client.choose(payload); setSelectedCard(null) }}
        />
      )}

      {/* The zoom is anchored to a card on the board, so it has nothing to say
          once something is covering the board — and the mouse sitting still
          over a card while a prompt opens produces no event to clear it. */}
      {hoveredCard && screen === 'game' && !viewingZone && !revealedHand &&
       !myChoicePending && (
        <CardTooltip cardId={hoveredCard.cardId} rect={hoveredCard.rect} />
      )}

      {viewingZone === 'dusk' && (
        <ZoneViewer
          title={myState?.canPlayFromDusk ? 'Dusk — you may play from here' : 'Dusk'}
          cardIds={[...(gameState?.zones?.dusk ?? [])].reverse()}
          onClose={() => setViewingZone(null)}
          onPlayCard={myState?.canPlayFromDusk ? handlePlayFromDusk : null}
        />
      )}

      {viewingZone === 'zenith' && (
        <ZoneViewer
          title="Your Zenith"
          cardIds={[...(myState?.zenith ?? [])].reverse()}
          onClose={() => setViewingZone(null)}
        />
      )}

      {viewingZone === 'zenith-opp' && (
        <ZoneViewer
          title="Their Zenith"
          cardIds={[...(oppState?.zenith ?? [])].reverse()}
          onClose={() => setViewingZone(null)}
        />
      )}

      {revealedHand && (
        <ZoneViewer
          title={revealedHand.title}
          cardIds={revealedHand.cardIds}
          badgeTop={false}
          onClose={() => setRevealedHand(null)}
        />
      )}

      {screen === 'ended' && gameState && (
        <GameOver
          winner={gameState.winner}
          myPlayerId={myPlayerId}
          myPoints={myState?.points ?? 0}
          oppPoints={oppState?.points ?? 0}
          onPlayAgain={() => {
            client.disconnect()
            setClient(gameClient)
            setActiveClient(gameClient)
            setScreen('lobby')
            setGameState(null)
            setMyPlayerId(null)
            setSelectedCard(null)
          }}
        />
      )}

      {!isLocal && connection !== 'live' && <ConnectionBanner status={connection} />}

      {/* Toasts drop below the tutorial / practice coach box rather than onto it. */}
      <div style={{
        position: 'absolute', top: isTutorial ? 120 : isPractice ? 60 : 76,
        left: '50%', transform: 'translateX(-50%)',
        display: 'flex', flexDirection: 'column', gap: 6, zIndex: 400, pointerEvents: 'none'
      }}>
        {toasts.map(t => <Toast key={t.id} msg={t.msg} type={t.type} />)}
      </div>
    </div>
  )
}

/**
 * Shown whenever the socket is not live. The board keeps rendering underneath
 * (the last state is still worth seeing) but the player is told why nothing
 * they do is landing, and given the one action that actually recovers it.
 */
function ConnectionBanner({ status }) {
  const lost = status === 'lost'
  return (
    <div style={{
      position: 'absolute', top: 16, left: '50%', transform: 'translateX(-50%)',
      zIndex: 600, pointerEvents: 'all',
      display: 'flex', alignItems: 'center', gap: 12,
      padding: '10px 16px', borderRadius: 10,
      background: lost ? 'rgba(60,10,20,0.96)' : 'rgba(48,32,8,0.96)',
      border: `1px solid ${lost ? 'rgba(255,80,110,0.5)' : 'rgba(255,176,32,0.5)'}`,
      color: '#fff', fontSize: 13, fontWeight: 600,
      boxShadow: '0 10px 30px rgba(0,0,0,0.5)',
    }}>
      <span style={{ color: lost ? '#ff8fa3' : '#ffd08a' }}>
        {lost ? 'Disconnected from the server.' : 'Connection lost, reconnecting…'}
      </span>
      {lost && (
        <button
          onClick={() => window.location.reload()}
          style={{
            border: 'none', borderRadius: 7, padding: '6px 14px',
            fontSize: 12, fontWeight: 700, cursor: 'pointer',
            background: '#ff0099', color: '#fff',
          }}
        >
          Reload
        </button>
      )}
    </div>
  )
}

function DarkBackground() {
  return <div style={{
    position: 'absolute', inset: 0,
    background: 'radial-gradient(ellipse at 50% 50%, #0e0e1f 0%, #07070f 100%)'
  }} />
}

function WaitingScreen({ roomId }) {
  const shareUrl = `${window.location.origin}${window.location.pathname}?room=${roomId}`
  return (
    <BrandBackdrop>
      <div style={{
        textAlign: 'center', color: '#fff', display: 'flex',
        flexDirection: 'column', alignItems: 'center', gap: 18
      }}>
        <div style={{
          width: 40, height: 40, border: '3px solid rgba(255,255,255,0.1)',
          borderTop: '3px solid #ff0099', borderRadius: '50%',
          animation: 'spin 1s linear infinite'
        }} />
        <p style={{ fontSize: 18, opacity: 0.8 }}>Waiting for opponent…</p>
        <p style={{ fontSize: 22, letterSpacing: '0.05em' }}>Room: <strong>{roomId}</strong></p>
        <p style={{ fontSize: 12, opacity: 0.4, marginTop: 4 }}>Send them this link:</p>
        <code
          onClick={() => navigator.clipboard?.writeText(shareUrl)}
          title="Click to copy"
          style={{
            fontSize: 12, background: 'rgba(255,255,255,0.07)', padding: '8px 16px',
            borderRadius: 6, color: '#ff0099', userSelect: 'all', cursor: 'pointer',
            maxWidth: 420, wordBreak: 'break-all'
          }}>
          {shareUrl}
        </code>
        <p style={{ fontSize: 11, opacity: 0.3 }}>Click the link to copy</p>
      </div>
    </BrandBackdrop>
  )
}
