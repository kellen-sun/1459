export { GameRoom } from './gameRoom.js';

function normalizeRoomCode(raw) {
  const cleaned = String(raw || 'LOBBY')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 8);
  return cleaned || 'LOBBY';
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (
      url.pathname === '/ws' &&
      request.headers.get('Upgrade')?.toLowerCase() === 'websocket'
    ) {
      const roomCode = normalizeRoomCode(url.searchParams.get('room'));
      const stub = env.GAME_ROOMS.getByName(roomCode);
      return stub.fetch(request);
    }

    return env.ASSETS.fetch(request);
  },
};
