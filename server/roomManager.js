import crypto from 'node:crypto';
import { createInitialState, HOUSE_PRESETS } from '../src/engine/gameEngine.js';
import { getPlayerView, applyAction } from '../src/engine/protocol.js';

const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ'; // Excludes confusing O, I (and digits 0, 1)
const ROOM_CODE_LENGTH = 4;
const DEFAULT_EMPTY_ROOM_TIMEOUT_MS = 5 * 60 * 1000;

export function generateRoomCode(existingCodes = new Set()) {
  for (let attempt = 0; attempt < 1000; attempt++) {
    let code = '';
    const bytes = crypto.randomBytes(ROOM_CODE_LENGTH);
    for (let i = 0; i < ROOM_CODE_LENGTH; i++) {
      code += ROOM_CODE_ALPHABET[bytes[i] % ROOM_CODE_ALPHABET.length];
    }
    if (!existingCodes.has(code)) {
      return code;
    }
  }
  throw new Error('Unable to generate unique room code.');
}

function normalizeRoomCode(roomCode) {
  if (typeof roomCode !== 'string') return '';
  return roomCode.trim().toUpperCase();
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

export class RoomManager {
  constructor(options = {}) {
    this.rooms = new Map();
    this.emptyRoomTimeoutMs =
      typeof options.emptyRoomTimeoutMs === 'number'
        ? options.emptyRoomTimeoutMs
        : DEFAULT_EMPTY_ROOM_TIMEOUT_MS;
  }

  getRoom(roomCode) {
    return this.rooms.get(normalizeRoomCode(roomCode)) || null;
  }

  getSeat(roomCode, playerId) {
    const room = this.getRoom(roomCode);
    if (!room) return null;
    return room.seats.find((s) => s.playerId === playerId) || null;
  }

  createRoom(playerName, maxPlayers = 4) {
    const roomCode = generateRoomCode(this.rooms);
    const clampedMax = clampMaxPlayers(maxPlayers);
    const preset = HOUSE_PRESETS[0];

    const seat = {
      playerId: preset.id,
      name: sanitizePlayerName(playerName, preset.name),
      houseName: preset.name,
      color: preset.color,
      sessionToken: crypto.randomUUID(),
      connected: true,
    };

    const room = {
      roomCode,
      hostPlayerId: seat.playerId,
      maxPlayers: clampedMax,
      started: false,
      seats: [seat],
      state: null,
      createdAt: Date.now(),
      cleanupTimer: null,
    };

    this.rooms.set(roomCode, room);
    return { ok: true, room, seat };
  }

  joinRoom(roomCode, playerName, sessionToken = null) {
    const code = normalizeRoomCode(roomCode);
    const room = this.rooms.get(code);
    if (!room) {
      return { ok: false, error: 'Room not found.' };
    }

    if (room.cleanupTimer) {
      clearTimeout(room.cleanupTimer);
      room.cleanupTimer = null;
    }

    if (typeof sessionToken === 'string' && sessionToken.trim().length > 0) {
      const existingSeat = room.seats.find((s) => s.sessionToken === sessionToken);
      if (existingSeat) {
        existingSeat.connected = true;
        return { ok: true, room, seat: existingSeat, reconnected: true };
      }
    }

    if (room.started) {
      return { ok: false, error: 'Match has already started.' };
    }

    if (room.seats.length >= room.maxPlayers) {
      return { ok: false, error: 'Room is full.' };
    }

    const preset = HOUSE_PRESETS[room.seats.length];
    const seat = {
      playerId: preset.id,
      name: sanitizePlayerName(playerName, preset.name),
      houseName: preset.name,
      color: preset.color,
      sessionToken: crypto.randomUUID(),
      connected: true,
    };

    room.seats.push(seat);
    return { ok: true, room, seat, reconnected: false };
  }

  startMatch(roomCode, playerId) {
    const code = normalizeRoomCode(roomCode);
    const room = this.rooms.get(code);
    if (!room) {
      return { ok: false, error: 'Room not found.' };
    }
    if (room.hostPlayerId !== playerId) {
      return { ok: false, error: 'Only the room host can start the match.' };
    }
    if (room.started) {
      return { ok: false, error: 'Match has already started.' };
    }
    if (room.seats.length < 2) {
      return { ok: false, error: 'At least 2 players are required to start.' };
    }

    const state = createInitialState(room.seats.length);
    state.onlineSimultaneousDraft = true;
    state.privacyCurtainEnabled = false;
    state.awaitingHandoff = false;

    for (const seat of room.seats) {
      const player = state.players.find((p) => p.id === seat.playerId);
      if (player) {
        player.name =
          seat.name === seat.houseName ? seat.houseName : `${seat.name} (${seat.houseName})`;
      }
    }

    room.state = state;
    room.started = true;
    return { ok: true, room };
  }

  handleAction(roomCode, playerId, action) {
    const code = normalizeRoomCode(roomCode);
    const room = this.rooms.get(code);
    if (!room) {
      return { ok: false, error: 'Room not found.' };
    }
    if (!room.started || !room.state) {
      return { ok: false, error: 'Match has not started yet.' };
    }
    const seat = room.seats.find((s) => s.playerId === playerId);
    if (!seat) {
      return { ok: false, error: 'Player is not seated in this room.' };
    }
    if (!action || typeof action !== 'object') {
      return { ok: false, error: 'Invalid action payload.' };
    }

    return applyAction(room.state, playerId, action);
  }

  buildRoomUpdatePayload(room, forSeat) {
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

  buildStateUpdatePayload(room, forPlayerId) {
    return {
      type: 'STATE_UPDATE',
      view: getPlayerView(room.state, forPlayerId),
    };
  }

  markDisconnected(roomCode, playerId) {
    const code = normalizeRoomCode(roomCode);
    const room = this.rooms.get(code);
    if (!room) return { room: null, removed: false };

    const seat = room.seats.find((s) => s.playerId === playerId);
    if (seat) {
      seat.connected = false;
    }

    const anyConnected = room.seats.some((s) => s.connected);
    if (!anyConnected) {
      if (!room.started) {
        if (room.cleanupTimer) {
          clearTimeout(room.cleanupTimer);
          room.cleanupTimer = null;
        }
        this.rooms.delete(code);
        return { room: null, removed: true };
      }

      if (!room.cleanupTimer && this.emptyRoomTimeoutMs >= 0) {
        room.cleanupTimer = setTimeout(() => {
          const current = this.rooms.get(code);
          if (current && current.seats.every((s) => !s.connected)) {
            this.rooms.delete(code);
          }
        }, this.emptyRoomTimeoutMs);
        if (typeof room.cleanupTimer.unref === 'function') {
          room.cleanupTimer.unref();
        }
      }
    }

    return { room, removed: false };
  }

  clearAllTimers() {
    for (const room of this.rooms.values()) {
      if (room.cleanupTimer) {
        clearTimeout(room.cleanupTimer);
        room.cleanupTimer = null;
      }
    }
  }
}
