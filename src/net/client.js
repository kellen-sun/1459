/**
 * Browser WebSocket Client Adapter for 1459 Online Multiplayer (T-014C).
 * Implements the Section 4 WebSocket Protocol Contract from ARCHITECTURE.md.
 */

const SESSION_STORAGE_KEY = '1459_online_session';
const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const ROOM_CODE_LENGTH = 4;

export function generateLocalRoomCode() {
  let code = '';
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const bytes = new Uint8Array(ROOM_CODE_LENGTH);
    crypto.getRandomValues(bytes);
    for (let i = 0; i < ROOM_CODE_LENGTH; i++) {
      code += ROOM_CODE_ALPHABET[bytes[i] % ROOM_CODE_ALPHABET.length];
    }
    return code;
  }
  for (let i = 0; i < ROOM_CODE_LENGTH; i++) {
    code += ROOM_CODE_ALPHABET[Math.floor(Math.random() * ROOM_CODE_ALPHABET.length)];
  }
  return code;
}

function buildWsUrl(baseUrl, roomCode) {
  const normalized = typeof roomCode === 'string' ? roomCode.trim().toUpperCase() : '';
  if (!normalized) return baseUrl;
  try {
    const parsed = new URL(baseUrl);
    parsed.searchParams.set('room', normalized);
    return parsed.toString();
  } catch {
    const sep = baseUrl.includes('?') ? '&' : '?';
    return `${baseUrl}${sep}room=${encodeURIComponent(normalized)}`;
  }
}

const PRODUCTION_WS_URL = 'wss://game-1459.game-1459.workers.dev/ws';

function getDefaultWsUrl() {
  const loc = typeof window !== 'undefined' ? window.location : globalThis.location;
  if (loc && loc.hostname) {
    const host = loc.hostname.toLowerCase();
    if (host === 'kellensun.com' || host.endsWith('.kellensun.com') || host.endsWith('.github.io')) {
      return PRODUCTION_WS_URL;
    }
  }
  if (loc && loc.host) {
    const protocol = loc.protocol === 'https:' ? 'wss://' : 'ws://';
    return `${protocol}${loc.host}/ws`;
  }
  return 'ws://localhost:8000/ws';
}

function readSavedSession() {
  try {
    if (typeof sessionStorage === 'undefined') return null;
    const raw = sessionStorage.getItem(SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    const roomCode = typeof parsed.roomCode === 'string' ? parsed.roomCode.trim().toUpperCase() : '';
    const playerName = typeof parsed.playerName === 'string' ? parsed.playerName : '';
    const sessionToken = typeof parsed.sessionToken === 'string' ? parsed.sessionToken : '';
    if (!roomCode || !sessionToken) return null;
    return { roomCode, playerName, sessionToken };
  } catch {
    return null;
  }
}

function writeSavedSession(session) {
  try {
    if (typeof sessionStorage === 'undefined') return;
    sessionStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(session));
  } catch {
    // Ignore storage errors (e.g. private browsing or restricted environments)
  }
}

function clearSavedSession() {
  try {
    if (typeof sessionStorage === 'undefined') return;
    sessionStorage.removeItem(SESSION_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
}

/**
 * Creates a WebSocket client adapter for online multiplayer rooms.
 *
 * @param {object} [handlers]
 * @param {(msg: object) => void} [handlers.onRoomUpdate]
 * @param {(view: object) => void} [handlers.onStateUpdate]
 * @param {(errorText: string) => void} [handlers.onError]
 * @param {(status: 'disconnected' | 'connecting' | 'connected') => void} [handlers.onStatus]
 * @param {string} [handlers.wsUrl] Optional WebSocket URL override
 * @param {string | { wsUrl?: string }} [options] Optional URL string or options object
 */
export function createOnlineClient(handlers = {}, options = {}) {
  const onRoomUpdate = typeof handlers.onRoomUpdate === 'function' ? handlers.onRoomUpdate : () => {};
  const onStateUpdate = typeof handlers.onStateUpdate === 'function' ? handlers.onStateUpdate : () => {};
  const onError = typeof handlers.onError === 'function' ? handlers.onError : () => {};
  const onStatus = typeof handlers.onStatus === 'function' ? handlers.onStatus : () => {};

  const overrideUrl =
    typeof options === 'string'
      ? options
      : (options && options.wsUrl) || handlers.wsUrl || null;
  const wsUrl = overrideUrl || getDefaultWsUrl();

  let socket = null;
  let activeUrl = null;
  let status = 'disconnected';
  let connectPromise = null;
  let outboundQueue = [];
  let intentionalClose = false;
  let lastPlayerName = '';

  function setStatus(nextStatus) {
    if (status === nextStatus) return;
    status = nextStatus;
    onStatus(status);
  }

  function isSocketOpen() {
    const openState = typeof WebSocket !== 'undefined' ? WebSocket.OPEN : 1;
    return Boolean(socket && socket.readyState === openState);
  }

  function flushQueue() {
    if (!isSocketOpen()) return;
    while (outboundQueue.length > 0) {
      const payload = outboundQueue.shift();
      socket.send(payload);
    }
  }

  function handleIncomingMessage(rawData) {
    let msg;
    try {
      msg = JSON.parse(typeof rawData === 'string' ? rawData : String(rawData));
    } catch {
      onError('Received malformed message from server.');
      return;
    }

    if (!msg || typeof msg !== 'object') return;

    switch (msg.type) {
      case 'ROOM_UPDATE': {
        const roomCode = typeof msg.roomCode === 'string' ? msg.roomCode.trim().toUpperCase() : '';
        const sessionToken = typeof msg.sessionToken === 'string' ? msg.sessionToken : '';
        let playerName = lastPlayerName;
        if (Array.isArray(msg.seats) && msg.yourPlayerId != null) {
          const ownSeat = msg.seats.find((seat) => seat && seat.playerId === msg.yourPlayerId);
          if (ownSeat && typeof ownSeat.name === 'string' && ownSeat.name) {
            playerName = ownSeat.name;
          }
        }
        if (!playerName) {
          const prev = readSavedSession();
          if (prev && prev.roomCode === roomCode && prev.playerName) {
            playerName = prev.playerName;
          }
        }
        if (roomCode && sessionToken) {
          writeSavedSession({ roomCode, playerName, sessionToken });
        }
        onRoomUpdate(msg);
        break;
      }

      case 'STATE_UPDATE': {
        onStateUpdate(msg.view);
        break;
      }

      case 'ACTION_ERROR': {
        onError(msg.error || 'Action rejected by server.');
        break;
      }

      default:
        break;
    }
  }

  function closeActiveSocket() {
    outboundQueue = [];
    connectPromise = null;
    activeUrl = null;

    if (socket) {
      const ws = socket;
      socket = null;
      ws.onopen = null;
      ws.onmessage = null;
      ws.onerror = null;
      ws.onclose = null;
      try {
        ws.close();
      } catch {
        // Ignore close errors
      }
    }
  }

  function connect(roomCode) {
    const targetUrl = buildWsUrl(wsUrl, roomCode);

    if (activeUrl === targetUrl) {
      if (isSocketOpen()) {
        return Promise.resolve();
      }
      if (connectPromise) {
        return connectPromise;
      }
    } else if (socket || connectPromise) {
      intentionalClose = true;
      closeActiveSocket();
      setStatus('disconnected');
    }

    if (typeof WebSocket === 'undefined') {
      const err = new Error('WebSocket is not available in this environment.');
      onError(err.message);
      return Promise.reject(err);
    }

    intentionalClose = false;
    activeUrl = targetUrl;
    setStatus('connecting');

    connectPromise = new Promise((resolve, reject) => {
      let settled = false;
      let ws;
      try {
        ws = new WebSocket(targetUrl);
      } catch (err) {
        connectPromise = null;
        activeUrl = null;
        setStatus('disconnected');
        onError(err && err.message ? err.message : 'Failed to open WebSocket connection.');
        reject(err);
        return;
      }

      socket = ws;

      ws.onopen = () => {
        if (socket !== ws) return;
        settled = true;
        connectPromise = null;
        setStatus('connected');
        flushQueue();
        resolve();
      };

      ws.onmessage = (event) => {
        if (socket !== ws) return;
        handleIncomingMessage(event.data);
      };

      ws.onerror = () => {
        if (socket !== ws || intentionalClose) return;
        onError('WebSocket connection error.');
        if (!settled) {
          settled = true;
          connectPromise = null;
          reject(new Error('WebSocket connection error.'));
        }
      };

      ws.onclose = () => {
        if (socket !== ws) return;
        socket = null;
        activeUrl = null;
        connectPromise = null;
        outboundQueue = [];
        setStatus('disconnected');
        if (!settled) {
          settled = true;
          if (intentionalClose) {
            resolve();
          } else {
            reject(new Error('WebSocket closed before connecting.'));
          }
        }
      };
    });

    return connectPromise;
  }

  function sendPayload(message) {
    const serialized = JSON.stringify(message);
    if (isSocketOpen()) {
      socket.send(serialized);
      return true;
    }
    if (connectPromise) {
      outboundQueue.push(serialized);
      return true;
    }
    onError('Not connected to server.');
    return false;
  }

  async function createRoom(playerName, maxPlayers) {
    lastPlayerName = typeof playerName === 'string' ? playerName : '';
    const roomCode = generateLocalRoomCode();
    await connect(roomCode);
    sendPayload({
      type: 'CREATE_ROOM',
      playerName: lastPlayerName,
      maxPlayers,
      roomCode,
    });
  }

  async function joinRoom(roomCode, playerName, sessionToken) {
    const normalizedCode = String(roomCode || '').trim().toUpperCase();
    const saved = readSavedSession();
    const resolvedToken =
      sessionToken ||
      (saved && saved.roomCode === normalizedCode ? saved.sessionToken : undefined);
    const resolvedName =
      typeof playerName === 'string' && playerName.length > 0
        ? playerName
        : saved && saved.roomCode === normalizedCode
          ? saved.playerName
          : '';

    lastPlayerName = resolvedName;
    await connect(normalizedCode);

    const message = {
      type: 'JOIN_ROOM',
      roomCode: normalizedCode,
      playerName: resolvedName,
    };
    if (resolvedToken) {
      message.sessionToken = resolvedToken;
    }
    sendPayload(message);
  }

  function startMatch() {
    return sendPayload({ type: 'START_MATCH' });
  }

  function sendAction(action) {
    return sendPayload({ type: 'ACTION', action });
  }

  function disconnect() {
    intentionalClose = true;
    clearSavedSession();
    closeActiveSocket();
    setStatus('disconnected');
  }

  function getSavedSession() {
    return readSavedSession();
  }

  return {
    connect,
    createRoom,
    joinRoom,
    startMatch,
    sendAction,
    disconnect,
    getSavedSession,
  };
}
