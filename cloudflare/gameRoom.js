import { DurableObject } from 'cloudflare:workers';
import { createInitialState, HOUSE_PRESETS } from '../src/engine/gameEngine.js';
import { getPlayerView, applyAction } from '../src/engine/protocol.js';

function normalizeRoomCode(raw, fallback = 'LOBBY') {
  const cleaned = String(raw || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 8);
  return cleaned || fallback;
}

function sanitizePlayerName(playerName, fallback) {
  if (typeof playerName !== 'string') return fallback;
  const trimmed = playerName.trim().slice(0, 24);
  return trimmed.length > 0 ? trimmed : fallback;
}

function clampMaxPlayers(maxPlayers) {
  const parsed = Number(maxPlayers);
  if (!Number.isFinite(parsed)) return 4;
  return Math.max(2, Math.min(4, Math.floor(parsed)));
}

function sendJson(ws, payload) {
  try {
    ws.send(JSON.stringify(payload));
  } catch {
    // Ignore send errors on closed or closing WebSockets
  }
}

function buildRoomUpdatePayload(room, forSeat) {
  return {
    type: 'ROOM_UPDATE',
    roomCode: room.roomCode,
    hostPlayerId: room.hostPlayerId,
    yourPlayerId: forSeat ? forSeat.playerId : null,
    sessionToken: forSeat ? forSeat.sessionToken : null,
    started: room.started,
    maxPlayers: room.maxPlayers,
    seats: room.seats.map((s) => ({
      playerId: s.playerId,
      name: s.name,
      houseName: s.houseName,
      color: s.color,
      connected: s.connected,
    })),
  };
}

export class GameRoom extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.room = null;
  }

  async loadRoom() {
    if (this.room === null) {
      this.room = (await this.ctx.storage.get('room')) || null;
    }
    return this.room;
  }

  async saveRoom() {
    if (this.room) {
      await this.ctx.storage.put('room', this.room);
    } else {
      await this.ctx.storage.delete('room');
    }
  }

  replaceSeatSocket(playerId, activeWs) {
    for (const ws of this.ctx.getWebSockets()) {
      if (ws === activeWs) continue;
      const meta = ws.deserializeAttachment();
      if (meta && meta.playerId === playerId) {
        ws.serializeAttachment({ playerId: null, roomCode: meta.roomCode || null });
        try {
          ws.close(4000, 'Replaced by new connection');
        } catch {
          // Ignore close errors on stale sockets
        }
      }
    }
  }

  broadcastRoomUpdate() {
    if (!this.room) return;
    for (const ws of this.ctx.getWebSockets()) {
      const meta = ws.deserializeAttachment();
      if (!meta || !meta.playerId) continue;
      const seat = this.room.seats.find((s) => s.playerId === meta.playerId);
      if (seat) {
        sendJson(ws, buildRoomUpdatePayload(this.room, seat));
      }
    }
  }

  broadcastStateUpdate() {
    if (!this.room || !this.room.started || !this.room.state) return;
    for (const ws of this.ctx.getWebSockets()) {
      const meta = ws.deserializeAttachment();
      if (!meta || !meta.playerId) continue;
      const seat = this.room.seats.find((s) => s.playerId === meta.playerId);
      if (seat) {
        sendJson(ws, {
          type: 'STATE_UPDATE',
          view: getPlayerView(this.room.state, seat.playerId),
        });
      }
    }
  }

  async fetch(request) {
    if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
      return new Response('Expected WebSocket upgrade', { status: 426 });
    }

    const url = new URL(request.url);
    const roomCode = normalizeRoomCode(url.searchParams.get('room'));

    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);

    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({ playerId: null, roomCode });

    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws, message) {
    let msg;
    try {
      const text =
        typeof message === 'string'
          ? message
          : new TextDecoder().decode(message);
      msg = JSON.parse(text);
    } catch {
      sendJson(ws, { type: 'ACTION_ERROR', error: 'Invalid JSON message.' });
      return;
    }

    if (!msg || typeof msg !== 'object' || typeof msg.type !== 'string') {
      sendJson(ws, { type: 'ACTION_ERROR', error: 'Message must include a string type.' });
      return;
    }

    await this.loadRoom();
    const meta = ws.deserializeAttachment() || { playerId: null, roomCode: 'LOBBY' };

    switch (msg.type) {
      case 'CREATE_ROOM': {
        if (this.room && (this.room.started || this.room.seats.some((s) => s.connected))) {
          sendJson(ws, { type: 'ACTION_ERROR', error: 'Room code is already in use.' });
          return;
        }

        const roomCode = normalizeRoomCode(msg.roomCode, meta.roomCode || 'LOBBY');
        const maxPlayers = clampMaxPlayers(msg.maxPlayers);
        const preset = HOUSE_PRESETS[0];

        const seat = {
          playerId: preset.id,
          name: sanitizePlayerName(msg.playerName, preset.name),
          houseName: preset.name,
          color: preset.color,
          sessionToken: crypto.randomUUID(),
          connected: true,
        };

        this.room = {
          roomCode,
          maxPlayers,
          hostPlayerId: preset.id,
          started: false,
          seats: [seat],
          state: null,
        };

        ws.serializeAttachment({ playerId: seat.playerId, roomCode });
        await this.saveRoom();
        this.broadcastRoomUpdate();
        return;
      }

      case 'JOIN_ROOM': {
        if (!this.room) {
          sendJson(ws, { type: 'ACTION_ERROR', error: 'Room not found.' });
          return;
        }

        if (typeof msg.sessionToken === 'string' && msg.sessionToken.trim().length > 0) {
          const existingSeat = this.room.seats.find(
            (s) => s.sessionToken === msg.sessionToken
          );
          if (existingSeat) {
            existingSeat.connected = true;
            this.replaceSeatSocket(existingSeat.playerId, ws);
            ws.serializeAttachment({
              playerId: existingSeat.playerId,
              roomCode: this.room.roomCode,
            });
            await this.saveRoom();
            this.broadcastRoomUpdate();
            if (this.room.started && this.room.state) {
              sendJson(ws, {
                type: 'STATE_UPDATE',
                view: getPlayerView(this.room.state, existingSeat.playerId),
              });
            }
            return;
          }
        }

        if (this.room.started) {
          sendJson(ws, { type: 'ACTION_ERROR', error: 'Match has already started.' });
          return;
        }

        if (this.room.seats.length >= this.room.maxPlayers) {
          sendJson(ws, { type: 'ACTION_ERROR', error: 'Room is full.' });
          return;
        }

        const preset = HOUSE_PRESETS[this.room.seats.length];
        const seat = {
          playerId: preset.id,
          name: sanitizePlayerName(msg.playerName, preset.name),
          houseName: preset.name,
          color: preset.color,
          sessionToken: crypto.randomUUID(),
          connected: true,
        };

        this.room.seats.push(seat);
        ws.serializeAttachment({
          playerId: seat.playerId,
          roomCode: this.room.roomCode,
        });
        await this.saveRoom();
        this.broadcastRoomUpdate();
        return;
      }

      case 'START_MATCH': {
        if (!meta.playerId || !this.room) {
          sendJson(ws, { type: 'ACTION_ERROR', error: 'Join or create a room first.' });
          return;
        }
        if (this.room.hostPlayerId !== meta.playerId) {
          sendJson(ws, {
            type: 'ACTION_ERROR',
            error: 'Only the room host can start the match.',
          });
          return;
        }
        if (this.room.started) {
          sendJson(ws, { type: 'ACTION_ERROR', error: 'Match has already started.' });
          return;
        }
        if (this.room.seats.length < 2) {
          sendJson(ws, {
            type: 'ACTION_ERROR',
            error: 'At least 2 players are required to start.',
          });
          return;
        }

        const state = createInitialState(this.room.seats.length);
        state.onlineSimultaneousDraft = true;
        state.privacyCurtainEnabled = false;
        state.awaitingHandoff = false;

        for (const seat of this.room.seats) {
          const player = state.players.find((p) => p.id === seat.playerId);
          if (player) {
            player.name =
              seat.name === seat.houseName
                ? seat.houseName
                : `${seat.name} (${seat.houseName})`;
          }
        }

        this.room.state = state;
        this.room.started = true;
        await this.saveRoom();
        this.broadcastRoomUpdate();
        this.broadcastStateUpdate();
        return;
      }

      case 'ACTION': {
        if (!meta.playerId || !this.room) {
          sendJson(ws, { type: 'ACTION_ERROR', error: 'Join or create a room first.' });
          return;
        }
        if (!this.room.started || !this.room.state) {
          sendJson(ws, { type: 'ACTION_ERROR', error: 'Match has not started yet.' });
          return;
        }
        const seat = this.room.seats.find((s) => s.playerId === meta.playerId);
        if (!seat) {
          sendJson(ws, { type: 'ACTION_ERROR', error: 'Player is not seated in this room.' });
          return;
        }
        if (!msg.action || typeof msg.action !== 'object') {
          sendJson(ws, { type: 'ACTION_ERROR', error: 'Invalid action payload.' });
          return;
        }

        const result = applyAction(this.room.state, meta.playerId, msg.action);
        if (!result || !result.ok) {
          sendJson(ws, {
            type: 'ACTION_ERROR',
            error: result?.error || 'Action failed.',
          });
          return;
        }

        await this.saveRoom();
        this.broadcastStateUpdate();
        return;
      }

      default: {
        sendJson(ws, {
          type: 'ACTION_ERROR',
          error: `Unknown message type: ${msg.type}`,
        });
      }
    }
  }

  async handleDisconnect(ws) {
    const meta = ws.deserializeAttachment();
    if (!meta || !meta.playerId) return;

    await this.loadRoom();
    if (!this.room) return;

    const stillConnected = this.ctx.getWebSockets().some((other) => {
      if (other === ws) return false;
      const otherMeta = other.deserializeAttachment();
      return otherMeta && otherMeta.playerId === meta.playerId;
    });
    if (stillConnected) return;

    const seat = this.room.seats.find((s) => s.playerId === meta.playerId);
    if (seat && seat.connected) {
      seat.connected = false;
      await this.saveRoom();
      this.broadcastRoomUpdate();
    }
  }

  async webSocketClose(ws) {
    await this.handleDisconnect(ws);
  }

  async webSocketError(ws) {
    await this.handleDisconnect(ws);
  }
}
