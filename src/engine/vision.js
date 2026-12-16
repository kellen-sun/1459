import { getNeighborIds, getVertexTriangleHexIds } from './hex.js';
import { hasSkill } from './skillTree.js';
import {
  addLog,
  createIntelSnapshot,
  getMinDistanceToTerritory,
  getPlayerById,
} from './state.js';

/**
 * Returns true if playerId currently has Live Vision on hexId via:
 * 1. Owning the hex or stationing units on it,
 * 2. Live Spy (Scouting T3) designated on hexId, or
 * 3. Watchtowers (Construction T3) on any adjacent hex owned by playerId.
 * @param {import('./types.d.ts').GameState} state
 * @param {string} playerId
 * @param {string} hexId
 * @returns {boolean}
 */
export function hasLiveVision(state, playerId, hexId) {
  if (!state || !playerId || !hexId) return false;
  const player = getPlayerById(state, playerId);
  const tile = state.tiles?.[hexId];
  if (!player || !tile) return false;

  if (tile.ownerId === playerId || tile.unitOwnerId === playerId) {
    return true;
  }

  if (hasSkill(player, 'scouting', 3) && player.liveSpyHexId === hexId) {
    return true;
  }

  if (hasSkill(player, 'construction', 3)) {
    const neighbors = getNeighborIds(tile.q, tile.r, state.tiles);
    if (neighbors.some((nid) => state.tiles[nid]?.ownerId === playerId)) {
      return true;
    }
  }

  return false;
}

/**
 * Refreshes static Intel Card snapshots for all hexes where a surviving player
 * currently has Live Vision (owned settlements/Capital, troop-occupied hexes,
 * Scouting T3 Live Spy, and Construction T3 Watchtower border hexes).
 * @param {import('./types.d.ts').GameState} state
 */
export function refreshPassiveVisionIntel(state) {
  if (!state || !state.tiles) return;
  const tiles = Object.values(state.tiles);
  for (const player of state.players) {
    if (player.eliminated) continue;
    for (const tile of tiles) {
      if (hasLiveVision(state, player.id, tile.id)) {
        player.intelCards[tile.id] = createIntelSnapshot(tile, state.year);
      }
    }
  }
}

/**
 * Designate 1 distant hex as playerId's Live Spy (requires Scouting Tier 3).
 * Immediately refreshes its Intel Card and keeps it live each Year without leaking its coordinate.
 * @param {import('./types.d.ts').GameState} state
 * @param {string} playerId
 * @param {string} hexId
 * @returns {import('./types.d.ts').ActionResult<{ hexId: string; label: string }>}
 */
export function setLiveSpy(state, playerId, hexId) {
  if (state.phase !== 'playing') {
    return { ok: false, error: 'Game is not in active play.' };
  }
  const player = getPlayerById(state, playerId);
  const tile = state.tiles?.[hexId];
  if (!player || player.eliminated || !tile) {
    return { ok: false, error: 'Invalid player or target hex.' };
  }
  if (!hasSkill(player, 'scouting', 3)) {
    return { ok: false, error: 'Unlock Live Spy (Scouting Tier 3) first.' };
  }

  player.liveSpyHexId = hexId;
  player.intelCards[hexId] = createIntelSnapshot(tile, state.year);
  addLog(state, `${player.name} placed a Live Spy.`);
  return { ok: true, hexId, label: tile.label };
}

/**
 * Computes Food cost to scout targetHexId:
 * - Distance 1 (On-Foot Scout): 1 Food
 * - Distance > 1 (Scout Bird): 1 + (dist - 1) Food
 * @param {import('./types.d.ts').GameState} state
 * @param {string} playerId
 * @param {string} targetHexId
 * @returns {number}
 */
export function getScoutCost(state, playerId, targetHexId) {
  const player = getPlayerById(state, playerId);
  if (!player) return 99;
  const dist = getMinDistanceToTerritory(state, playerId, targetHexId);
  if (dist <= 1) return 1;
  return 1 + (dist - 1);
}

/**
 * Evaluates whether playerId can scout targetHexId (On-Foot at dist 1, or Scout Bird at dist > 1).
 * Returns { ok, mode: 'foot' | 'bird' | null, cost, error? }.
 * @param {import('./types.d.ts').GameState} state
 * @param {string} playerId
 * @param {string} targetHexId
 * @returns {{ ok: boolean; mode: 'foot' | 'bird' | null; cost: number; error?: string }}
 */
export function canScoutHex(state, playerId, targetHexId) {
  if (state.phase !== 'playing') {
    return { ok: false, mode: null, cost: 0, error: 'Game is not in active play.' };
  }
  const player = getPlayerById(state, playerId);
  const tile = state.tiles[targetHexId];
  if (!player || player.eliminated || !tile) {
    return { ok: false, mode: null, cost: 0, error: 'Invalid target.' };
  }

  const dist = getMinDistanceToTerritory(state, playerId, targetHexId);
  if (dist === 0) {
    return {
      ok: false,
      mode: 'foot',
      cost: 0,
      error: 'You already have live vision on this hex.',
    };
  }

  if (dist === 1) {
    const cost = 1;
    if (player.resources.food < cost) {
      return {
        ok: false,
        mode: 'foot',
        cost,
        error: `Need ${cost} Food to send an On-Foot Scout to ${tile.label}.`,
      };
    }
    return { ok: true, mode: 'foot', cost };
  }

  const cost = 1 + (dist - 1);
  if (!hasSkill(player, 'scouting', 1)) {
    return {
      ok: false,
      mode: 'bird',
      cost,
      error: 'Unlock Scout Bird (Scouting Tier 1) to scout hexes beyond adjacent range.',
    };
  }
  if (player.resources.food < cost) {
    return {
      ok: false,
      mode: 'bird',
      cost,
      error: `Need ${cost} Food to send a Scout Bird to ${tile.label}.`,
    };
  }
  return { ok: true, mode: 'bird', cost };
}

/**
 * Scout a hex (On-Foot at distance 1, or Scout Bird at distance > 1 with Scouting Tier 1)
 * and stamp a fresh Hexagon Intel Card with the current year.
 * @param {import('./types.d.ts').GameState} state
 * @param {string} playerId
 * @param {string} hexId
 * @returns {import('./types.d.ts').ActionResult<{ mode: 'foot' | 'bird' | null; cost: number; revealedLabels: string[]; revealedIds: string[] }>}
 */
export function sendScoutBird(state, playerId, hexId) {
  const check = canScoutHex(state, playerId, hexId);
  if (!check.ok) return { ok: false, error: check.error || 'Cannot scout this hex.' };

  const player = getPlayerById(state, playerId);
  if (!player) return { ok: false, error: 'Invalid player.' };

  player.resources.food -= check.cost;
  const isWideSweep = check.mode === 'bird' && hasSkill(player, 'scouting', 2);
  const targetIds = isWideSweep
    ? getVertexTriangleHexIds(
        hexId,
        state.tiles,
        (id) => !player.intelCards[id] || player.intelCards[id].observedYear < state.year
      )
    : [hexId];

  const revealedLabels = [];
  for (const tid of targetIds) {
    const t = state.tiles[tid];
    if (!t) continue;
    player.intelCards[tid] = createIntelSnapshot(t, state.year);
    revealedLabels.push(t.label);
  }

  const scoutLabel =
    check.mode === 'foot'
      ? 'an On-Foot Scout'
      : isWideSweep
      ? 'a Wide Sweep Scout Bird'
      : 'a Scout Bird';
  addLog(
    state,
    `${player.name} dispatched ${scoutLabel} (${check.cost} Food) and charted ${revealedLabels.join(', ')}.`
  );
  return { ok: true, mode: check.mode, cost: check.cost, revealedLabels, revealedIds: targetIds };
}

export const scoutHex = sendScoutBird;
