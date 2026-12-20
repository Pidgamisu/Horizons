import http from 'http';
import { WebSocketServer, WebSocket } from 'ws';
import { createGameState, initDeck, opponent } from './engine/state.js';
import { startGame } from './engine/game.js';
import { applyAction, projectState, sanitizeEventForPlayer } from './engine/session.js';

// Re-exported for the tests and fuzz harness, which reach them through here.
export { advancePendingChoices, buildChoicePrompt } from './engine/session.js';

// ─── Room Management ──────────────────────────────────────────────────────────

const rooms = new Map(); // roomId -> Room

function createRoom(roomId) {
  return {
    id: roomId,
    players: {},       // { p1: ws, p2: ws }
    playerIds: {},     // { connectionId -> 'p1' | 'p2' }
    state: null,
    started: false,
  };
}

function getRoomId(url) {
  // URL format: ws://host/game/ROOMCODE
  const match = url?.match(/\/game\/([A-Z0-9]{4,8})/i);
  return match ? match[1].toUpperCase() : null;
}

function generateRoomCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  return Array.from({ length: 6 }, () => chars[Math.floor(Math.random() * chars.length)]).join('');
}

// ─── Message Helpers ──────────────────────────────────────────────────────────

function send(ws, msg) {
  if (ws?.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(msg));
  }
}

function sendError(ws, code, message) {
  send(ws, { type: 'ERROR', code, message });
}

/**
 * Broadcast different projections of game state to each player.
 * Each player only sees their own hand — opponent's hand is hidden.
 */
function broadcastState(room) {
  for (const [slot, ws] of Object.entries(room.players)) {
    send(ws, { type: 'GAME_STATE', state: projectState(room.state, slot), you: slot });
  }
}

/**
 * Broadcast events to both players (events are public — they describe what happened).
 * Some events contain private data (card draws) — filter those.
 */
function broadcastEvents(room, events) {
  for (const [slot, ws] of Object.entries(room.players)) {
    send(ws, { type: 'EVENTS', events: events.map(e => sanitizeEventForPlayer(e, slot)) });
  }
}

// ─── Message Handler ──────────────────────────────────────────────────────────

function handleMessage(ws, room, playerId, msg) {
  // The rules of applying an action (and everything that settles after it) live
  // in engine/session.js, shared with the in-browser practice game.
  const { events, error } = applyAction(room.state, playerId, msg);
  if (error) {
    sendError(ws, error.code, error.message);
    return;
  }
  // Broadcast events, then full state
  if (events.length > 0) broadcastEvents(room, events);
  broadcastState(room);
}

// ─── Server Setup ─────────────────────────────────────────────────────────────

export function createServer(port = 8080) {
  // Attach the WS server to a plain HTTP server so hosts (Render, etc.) can
  // hit an HTTP health check. A bare WebSocketServer({ port }) only answers
  // upgrade requests and returns 426 to a normal GET, which fails health checks.
  const httpServer = http.createServer((req, res) => {
    if (req.url === '/healthz' || req.url === '/') {
      res.writeHead(200, { 'Content-Type': 'text/plain' });
      res.end('ok');
      return;
    }
    res.writeHead(404);
    res.end();
  });
  const wss = new WebSocketServer({ server: httpServer });
  httpServer.listen(port);
  console.log(`Horizons game server listening on port ${port}`);

  // wss.close() won't close an externally-provided HTTP server, which would
  // leave the port bound (and tests / the process hanging). Tear down both.
  const closeWss = wss.close.bind(wss);
  wss.close = (cb) => closeWss(() => httpServer.close(cb));

  wss.on('connection', (ws, req) => {
    const url = req.url;
    let roomId = getRoomId(url);
    let room;
    let playerId;

    // Create or join a room
    if (!roomId || !rooms.has(roomId)) {
      roomId = roomId || generateRoomCode();
      room = createRoom(roomId);
      rooms.set(roomId, room);
    } else {
      room = rooms.get(roomId);
    }

    // Assign player slot
    if (!room.players.p1) {
      playerId = 'p1';
      room.players.p1 = ws;
    } else if (!room.players.p2) {
      playerId = 'p2';
      room.players.p2 = ws;
    } else {
      send(ws, { type: 'ERROR', code: 'ROOM_FULL', message: 'Room is full.' });
      ws.close();
      return;
    }

    room.playerIds[ws._socket?.remoteAddress ?? Math.random()] = playerId;

    send(ws, {
      type: 'JOINED',
      roomId,
      you: playerId,
      shareUrl: `ws://localhost:${port}/game/${roomId}`,
    });

    console.log(`${playerId} joined room ${roomId}`);

    // Start game when both players are connected
    if (room.players.p1 && room.players.p2 && !room.started) {
      room.started = true;
      room.state = createGameState();
      initDeck(room.state);
      room.state.pendingChoice = null;

      const events = startGame(room.state);
      broadcastEvents(room, events);
      broadcastState(room);
      console.log(`Game started in room ${roomId}`);
    } else if (room.started && room.state) {
      // A player rejoining a game already in progress: a reload, a dropped
      // socket, a phone waking from sleep. State is otherwise only ever sent at
      // the moment the second player first connects, so without this they get
      // JOINED and nothing after it, and sit on the waiting screen forever
      // while the game they are still in carries on without them.
      broadcastState(room);
      console.log(`${playerId} rejoined in-progress room ${roomId}`);
    }

    // Message handler
    ws.on('message', (data) => {
      let msg;
      try {
        msg = JSON.parse(data.toString());
      } catch {
        sendError(ws, 'INVALID_JSON', 'Message must be valid JSON.');
        return;
      }
      handleMessage(ws, room, playerId, msg);
    });

    // Disconnect handler
    ws.on('close', () => {
      console.log(`${playerId} disconnected from room ${roomId}`);
      // Notify opponent
      const oppSlot = opponent(playerId);
      if (room.players[oppSlot]) {
        send(room.players[oppSlot], { type: 'OPPONENT_DISCONNECTED' });
      }
      delete room.players[playerId];
      // Clean up empty rooms after a delay
      setTimeout(() => {
        if (!room.players.p1 && !room.players.p2) {
          rooms.delete(roomId);
          console.log(`Room ${roomId} closed.`);
        }
      }, 30_000);
    });
  });

  return wss;
}
