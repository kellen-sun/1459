import { hexDistance } from './hex.js';
import {
  addLog,
  claimRelicIfPresent,
  createIntelSnapshot,
  getActivePlayer,
} from './state.js';
import { refreshPassiveVisionIntel } from './vision.js';
import { startYearRollAndHarvest } from './economy.js';

const DRAFT_RANK_COSTS = [0, 2, 5, 30, 40];
const DRAFT_ORDINALS = ['1st', '2nd', '3rd', '4th', '5th'];

/**
 * Turn 0 Draft: Scout a hex (up to 5).
 * @param {import('./types.d.ts').GameState} state
 * @param {string} hexId
 * @returns {import('./types.d.ts').ActionResult}
 */
export function draftScoutHex(state, hexId) {
  if (state.phase !== 'draft_scout') return { ok: false, error: 'Not in scout draft phase.' };
  const player = getActivePlayer(state);
  if (!player) return { ok: false, error: 'Invalid active player.' };
  const tile = state.tiles[hexId];
  if (!tile) return { ok: false, error: 'Invalid hex.' };
  if (player.draftScoutedIds.includes(hexId)) {
    return { ok: false, error: 'You already scouted this hex.' };
  }
  if (player.draftScoutedIds.length >= 5) {
    return { ok: false, error: 'You have already scouted 5 hexes.' };
  }

  player.draftScoutedIds.push(hexId);
  player.intelCards[hexId] = createIntelSnapshot(tile, state.year);

  if (player.draftScoutedIds.length === 5) {
    state.phase = 'draft_rank';
  }
  return { ok: true };
}

/**
 * Turn 0 Draft: Toggle a scouted hex in the active player's top-3 Capital ranking.
 * @param {import('./types.d.ts').GameState} state
 * @param {string} hexId
 * @returns {import('./types.d.ts').ActionResult<{ rankedIds: string[] }>}
 */
export function toggleCapitalRank(state, hexId) {
  if (state.phase !== 'draft_rank') {
    return { ok: false, error: 'Not in capital ranking phase.' };
  }
  const player = getActivePlayer(state);
  if (!player) return { ok: false, error: 'Invalid active player.' };
  if (!player.draftScoutedIds.includes(hexId)) {
    return { ok: false, error: 'Choose one of your 5 scouted hexes to rank.' };
  }

  const existingIdx = player.draftRankedIds.indexOf(hexId);
  if (existingIdx !== -1) {
    player.draftRankedIds.splice(existingIdx, 1);
    return { ok: true, rankedIds: [...player.draftRankedIds] };
  }

  if (player.draftRankedIds.length < 3) {
    player.draftRankedIds.push(hexId);
    return { ok: true, rankedIds: [...player.draftRankedIds] };
  }

  return { ok: false, error: 'Already ranked 3 hexes. Click a ranked hex to change it.' };
}

/**
 * Turn 0 Draft: Confirm the active player's 3 ranked Capital choices.
 * Advances to the next player's draft, or resolves all Capitals simultaneously after the last player.
 * @param {import('./types.d.ts').GameState} state
 * @returns {import('./types.d.ts').ActionResult}
 */
export function confirmCapitalRanks(state) {
  if (state.phase !== 'draft_rank') {
    return { ok: false, error: 'Not in capital ranking phase.' };
  }
  const player = getActivePlayer(state);
  if (!player) return { ok: false, error: 'Invalid active player.' };
  if (player.draftRankedIds.length !== 3) {
    return { ok: false, error: 'Rank 3 of your 5 scouted hexes before confirming.' };
  }

  if (state.activePlayerIndex < state.players.length - 1) {
    state.activePlayerIndex += 1;
    state.phase = 'draft_scout';
    if (state.privacyCurtainEnabled) state.awaitingHandoff = true;
  } else {
    resolveSimultaneousCapitals(state);
    state.activePlayerIndex = 0;
    state.phase = 'playing';
    if (state.privacyCurtainEnabled) state.awaitingHandoff = true;
    startYearRollAndHarvest(state);
  }
  return { ok: true };
}

/**
 * Simultaneously resolves starting Capitals for all players from their secret preference lists,
 * enforcing >= 2 hex spacing wherever possible while minimizing preference cost.
 * @param {import('./types.d.ts').GameState} state
 */
export function resolveSimultaneousCapitals(state) {
  const players = state.players;
  const prefLists = players.map((p) => {
    const ranked = p.draftRankedIds.slice(0, 3);
    const fallback = p.draftScoutedIds.filter((id) => !ranked.includes(id));
    return [...ranked, ...fallback];
  });

  /** @type {{ score: number; assignment: Array<{ hexId: string; rankIdx: number }> } | null} */
  let bestSpaced = null;
  /** @type {{ score: number; assignment: Array<{ hexId: string; rankIdx: number }> } | null} */
  let bestDistinct = null;
  /** @type {Array<{ hexId: string; rankIdx: number }>} */
  const current = [];

  function search(playerIdx, costSoFar) {
    if (playerIdx === players.length) {
      let allSpaced = true;
      for (let i = 0; i < current.length; i++) {
        const tileA = state.tiles[current[i].hexId];
        for (let j = i + 1; j < current.length; j++) {
          const tileB = state.tiles[current[j].hexId];
          const dist = hexDistance(tileA, tileB);
          if (dist === 0) return; // Never place two Capitals on the exact same hex
          if (dist < 2) allSpaced = false;
        }
      }

      const score = costSoFar + Math.random() * 0.01;
      if (allSpaced) {
        if (!bestSpaced || score < bestSpaced.score) {
          bestSpaced = { score, assignment: current.map((c) => ({ ...c })) };
        }
      }
      if (!bestDistinct || score < bestDistinct.score) {
        bestDistinct = { score, assignment: current.map((c) => ({ ...c })) };
      }
      return;
    }

    const prefs = prefLists[playerIdx];
    for (let rankIdx = 0; rankIdx < prefs.length; rankIdx++) {
      const hexId = prefs[rankIdx];
      if (!state.tiles[hexId]) continue;
      current.push({ hexId, rankIdx });
      search(playerIdx + 1, costSoFar + (DRAFT_RANK_COSTS[rankIdx] ?? 50));
      current.pop();
    }
  }

  search(0, 0);

  const chosen = (bestSpaced || bestDistinct)?.assignment || [];

  for (let i = 0; i < players.length; i++) {
    const player = players[i];
    const pick = chosen[i];
    if (!pick) continue;

    const tile = state.tiles[pick.hexId];
    tile.ownerId = player.id;
    tile.building = 'outpost';
    tile.isCapital = true;
    tile.unitOwnerId = null;
    tile.units = { infantry: 0, archers: 0, cavalry: 0, siege: 0 };
    player.capitalHexId = pick.hexId;
    player.intelCards[pick.hexId] = createIntelSnapshot(tile, state.year);
    claimRelicIfPresent(state, player, tile, refreshPassiveVisionIntel);

    if (pick.rankIdx === 0) {
      player.draftResultNote = `Your 1st choice (${tile.label}) was uncontested — your Capital stands there!`;
    } else {
      const ordinal = DRAFT_ORDINALS[pick.rankIdx] || `${pick.rankIdx + 1}th`;
      player.draftResultNote = `Your higher Capital choice was contested nearby — your Capital was founded at your ${ordinal} choice (${tile.label}).`;
    }
  }

  addLog(state, `All Capitals founded. Year ${state.year} begins.`);
}
