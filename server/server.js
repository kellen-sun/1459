import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocket, WebSocketServer } from 'ws';
import { RoomManager } from './roomManager.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DEFAULT_STATIC_ROOT = path.resolve(__dirname, '..');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
};

function sendJson(ws, payload) {
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

function createStaticHandler(staticRoot) {
  const resolvedRoot = path.resolve(staticRoot);

  return (req, res) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Method Not Allowed');
      return;
    }

    let pathname;
    try {
      const parsed = new URL(req.url || '/', 'http://localhost');
      pathname = decodeURIComponent(parsed.pathname);
    } catch {
      res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Bad Request');
      return;
    }

    if (pathname === '/') {
      pathname = '/index.html';
    }

    const relativePath = pathname.replace(/^\/+/, '');
    const filePath = path.resolve(resolvedRoot, relativePath);

    // Prevent path traversal outside staticRoot
    if (filePath !== resolvedRoot && !filePath.startsWith(resolvedRoot + path.sep)) {
      res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Forbidden');
      return;
    }

    fs.stat(filePath, (statErr, stats) => {
      if (statErr || !stats.isFile()) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Not Found');
        return;
      }

      const ext = path.extname(filePath).toLowerCase();
      const contentType = MIME_TYPES[ext] || 'application/octet-stream';

      if (req.method === 'HEAD') {
        res.writeHead(200, {
          'Content-Type': contentType,
          'Content-Length': stats.size,
        });
        res.end();
        return;
      }

      fs.readFile(filePath, (readErr, data) => {
        if (readErr) {
          res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
          res.end('Internal Server Error');
          return;
        }
        res.writeHead(200, {
          'Content-Type': contentType,
          'Content-Length': data.length,
        });
        res.end(data);
      });
    });
  };
}

export function createServer(options = {}) {
  const staticRoot = options.staticRoot || DEFAULT_STATIC_ROOT;
  const roomManager = options.roomManager || new RoomManager(options.roomManagerOptions);

  const server = http.createServer(createStaticHandler(staticRoot));
  const wss = new WebSocketServer({ server, path: '/ws' });

  // roomCode -> Map<playerId, WebSocket>
  const roomSockets = new Map();
  // WebSocket -> { roomCode, playerId }
  const socketMeta = new WeakMap();

  function getSeatSocket(roomCode, playerId) {
    return roomSockets.get(roomCode)?.get(playerId) || null;
  }

  function broadcastRoomUpdate(room) {
    if (!room) return;
    for (const seat of room.seats) {
      const ws = getSeatSocket(room.roomCode, seat.playerId);
      if (ws) {
        sendJson(ws, roomManager.buildRoomUpdatePayload(room, seat));
      }
    }
  }

  function broadcastStateUpdate(room) {
    if (!room || !room.started || !room.state) return;
    for (const seat of room.seats) {
      const ws = getSeatSocket(room.roomCode, seat.playerId);
      if (ws) {
        sendJson(ws, roomManager.buildStateUpdatePayload(room, seat.playerId));
      }
    }
  }

  function detachSocket(ws) {
    const meta = socketMeta.get(ws);
    if (!meta) return;
    socketMeta.delete(ws);

    const seatsMap = roomSockets.get(meta.roomCode);
    if (seatsMap && seatsMap.get(meta.playerId) === ws) {
      seatsMap.delete(meta.playerId);
      if (seatsMap.size === 0) {
        roomSockets.delete(meta.roomCode);
      }
      const { room, removed } = roomManager.markDisconnected(meta.roomCode, meta.playerId);
      if (!removed && room) {
        broadcastRoomUpdate(room);
      }
    }
  }

  function attachSocket(ws, roomCode, playerId) {
    const existingMeta = socketMeta.get(ws);
    if (
      existingMeta &&
      (existingMeta.roomCode !== roomCode || existingMeta.playerId !== playerId)
    ) {
      detachSocket(ws);
    }

    let seatsMap = roomSockets.get(roomCode);
    if (!seatsMap) {
      seatsMap = new Map();
      roomSockets.set(roomCode, seatsMap);
    }

    const prevWs = seatsMap.get(playerId);
    if (prevWs && prevWs !== ws) {
      socketMeta.delete(prevWs);
      try {
        prevWs.close(4000, 'Replaced by new connection');
      } catch {
        // Ignore close errors on stale sockets
      }
    }

    seatsMap.set(playerId, ws);
    socketMeta.set(ws, { roomCode, playerId });
  }

  wss.on('connection', (ws) => {
    ws.on('message', (rawData) => {
      let msg;
      try {
        msg = JSON.parse(rawData.toString());
      } catch {
        sendJson(ws, { type: 'ACTION_ERROR', error: 'Invalid JSON message.' });
        return;
      }

      if (!msg || typeof msg !== 'object' || typeof msg.type !== 'string') {
        sendJson(ws, { type: 'ACTION_ERROR', error: 'Message must include a string type.' });
        return;
      }

      switch (msg.type) {
        case 'CREATE_ROOM': {
          detachSocket(ws);
          const result = roomManager.createRoom(msg.playerName, msg.maxPlayers);
          if (!result.ok) {
            sendJson(ws, { type: 'ACTION_ERROR', error: result.error });
            return;
          }
          attachSocket(ws, result.room.roomCode, result.seat.playerId);
          broadcastRoomUpdate(result.room);
          return;
        }

        case 'JOIN_ROOM': {
          const result = roomManager.joinRoom(msg.roomCode, msg.playerName, msg.sessionToken);
          if (!result.ok) {
            sendJson(ws, { type: 'ACTION_ERROR', error: result.error });
            return;
          }
          attachSocket(ws, result.room.roomCode, result.seat.playerId);
          broadcastRoomUpdate(result.room);
          if (result.room.started && result.room.state) {
            sendJson(ws, roomManager.buildStateUpdatePayload(result.room, result.seat.playerId));
          }
          return;
        }

        case 'START_MATCH': {
          const meta = socketMeta.get(ws);
          if (!meta) {
            sendJson(ws, { type: 'ACTION_ERROR', error: 'Join or create a room first.' });
            return;
          }
          const result = roomManager.startMatch(meta.roomCode, meta.playerId);
          if (!result.ok) {
            sendJson(ws, { type: 'ACTION_ERROR', error: result.error });
            return;
          }
          broadcastRoomUpdate(result.room);
          broadcastStateUpdate(result.room);
          return;
        }

        case 'ACTION': {
          const meta = socketMeta.get(ws);
          if (!meta) {
            sendJson(ws, { type: 'ACTION_ERROR', error: 'Join or create a room first.' });
            return;
          }
          const result = roomManager.handleAction(meta.roomCode, meta.playerId, msg.action);
          if (!result || !result.ok) {
            sendJson(ws, {
              type: 'ACTION_ERROR',
              error: result?.error || 'Action failed.',
            });
            return;
          }
          const room = roomManager.getRoom(meta.roomCode);
          broadcastStateUpdate(room);
          return;
        }

        default: {
          sendJson(ws, {
            type: 'ACTION_ERROR',
            error: `Unknown message type: ${msg.type}`,
          });
        }
      }
    });

    ws.on('close', () => {
      detachSocket(ws);
    });
  });

  function close() {
    roomManager.clearAllTimers();
    for (const client of wss.clients) {
      try {
        client.terminate();
      } catch {
        // Ignore termination errors
      }
    }
    return new Promise((resolve, reject) => {
      wss.close(() => {
        server.close((err) => {
          if (err) reject(err);
          else resolve();
        });
      });
    });
  }

  return { server, wss, roomManager, close };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === __filename;
if (isMain) {
  const port = Number(process.env.PORT) || 8000;
  const { server } = createServer();
  server.listen(port, () => {
    console.log(
      `1459 server listening on http://localhost:${port} (WebSocket at ws://localhost:${port}/ws)`
    );
  });
}
