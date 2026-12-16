import { generateMap } from './mapGen.js';
import {
  AXIAL_DIRS,
  getDirectionIndex,
  getNeighborIds,
  getVertexTriangleHexIds,
  hexDistance,
  oppositeDirection,
} from './hex.js';
import {
  SKILL_BRANCHES,
  hasSkill,
  getNextTierNode,
  canAfford,
  deductCost,
} from './skillTree.js';

export const START_YEAR = 1459;

export const HOUSE_PRESETS = [
  { id: 'p1', name: 'House Crimson', color: '#a82c24' },
  { id: 'p2', name: 'House Azure', color: '#27598f' },
  { id: 'p3', name: 'House Emerald', color: '#2e7346' },
  { id: 'p4', name: 'House Amber', color: '#b57b1b' },
];

export const UNIT_COSTS = {
  infantry: { food: 2, wood: 0, stone: 0 },
  archers: { food: 1, wood: 1, stone: 0 },
  cavalry: { food: 2, wood: 1, stone: 0 },
  siege: { food: 0, wood: 2, stone: 2 },
};

export const BUILD_COSTS = {
  outpost: { food: 1, wood: 1, stone: 0 },
  city: { food: 0, wood: 2, stone: 2 },
  wallEdge: { food: 0, wood: 0, stone: 1 },
};

const VALID_RESOURCES = ['food', 'wood', 'stone'];

let nextTradeId = 1;
let nextOrderId = 1;

function refundCost(resources, cost) {
  if (!resources || !cost) return;
  resources.food += cost.food || 0;
  resources.wood += cost.wood || 0;
  resources.stone += cost.stone || 0;
}

export function getTotalUnits(units) {
  if (!units) return 0;
  return (units.infantry || 0) + (units.archers || 0) + (units.cavalry || 0) + (units.siege || 0);
}

export function getWallCount(walls) {
  if (!Array.isArray(walls)) return 0;
  return walls.filter(Boolean).length;
}

function emptyUnits() {
  return { infantry: 0, archers: 0, cavalry: 0, siege: 0 };
}

function applyUnitLosses(units, count, order = ['infantry', 'cavalry', 'archers', 'siege']) {
  let remaining = Math.max(0, count);
  let removed = 0;
  for (const type of order) {
    if (remaining <= 0) break;
    const avail = units[type] || 0;
    const take = Math.min(avail, remaining);
    units[type] = avail - take;
    remaining -= take;
    removed += take;
  }
  return removed;
}

function cloneIntelCard(card) {
  return {
    ...card,
    relic: card.relic ? { ...card.relic } : null,
    walls: Array.isArray(card.walls) ? [...card.walls] : [false, false, false, false, false, false],
    units: card.units
      ? {
          infantry: card.units.infantry || 0,
          archers: card.units.archers || 0,
          cavalry: card.units.cavalry || 0,
          siege: card.units.siege || 0,
        }
      : emptyUnits(),
  };
}

export function roll2d6() {
  const d1 = Math.floor(Math.random() * 6) + 1;
  const d2 = Math.floor(Math.random() * 6) + 1;
  return { d1, d2, sum: d1 + d2 };
}

export function createIntelSnapshot(tile, year) {
  return {
    hexId: tile.id,
    label: tile.label,
    observedYear: year,
    resource: tile.resource,
    diceNumber: tile.diceNumber,
    relic: tile.relic ? { ...tile.relic } : null,
    ownerId: tile.ownerId,
    building: tile.building,
    isCapital: Boolean(tile.isCapital),
    unitOwnerId: tile.unitOwnerId || null,
    walls: Array.isArray(tile.walls) ? [...tile.walls] : [false, false, false, false, false, false],
    units: tile.units
      ? {
          infantry: tile.units.infantry || 0,
          archers: tile.units.archers || 0,
          cavalry: tile.units.cavalry || 0,
          siege: tile.units.siege || 0,
        }
      : emptyUnits(),
  };
}

export function createInitialState(playerCount = 4) {
  const count = Math.max(2, Math.min(4, playerCount));
  const tiles = generateMap();
  const players = HOUSE_PRESETS.slice(0, count).map((preset) => ({
    ...preset,
    eliminated: false,
    capitalHexId: null,
    liveSpyHexId: null,
    tithePending: true,
    resources: { food: 0, wood: 0, stone: 0 },
    skills: {
      scouting: 0,
      construction: 0,
      warfare: 0,
    },
    relicsClaimed: [],
    draftScoutedIds: [],
    draftRankedIds: [],
    draftResultNote: null,
    queuedOrders: [],
    lockedInYear: false,
    intelCards: {}, // hexId -> IntelCard (static snapshot)
  }));

  return {
    year: START_YEAR,
    phase: 'draft_scout', // 'draft_scout' | 'draft_rank' | 'playing' | 'gameover'
    players,
    activePlayerIndex: 0,
    awaitingHandoff: false, // First player starts immediately; switches on turn change
    privacyCurtainEnabled: true,
    tiles,
    lastRoll: null,
    pendingTrades: [], // { id, fromPlayerId, toPlayerId, offerIntelIds, offerResources, requestIntelIds, requestResources, createdYear }
    winnerId: null,
    log: [
      {
        year: START_YEAR,
        text: `Anno Domini ${START_YEAR}. Draft Phase: scout 5 hexes and rank your top 3 Capital picks.`,
      },
    ],
  };
}

export function getActivePlayer(state) {
  return state.players[state.activePlayerIndex];
}

export function getPlayerById(state, playerId) {
  return state.players.find((p) => p.id === playerId) || null;
}

export function addLog(state, text) {
  state.log.unshift({ year: state.year, text });
  if (state.log.length > 80) state.log.pop();
}

export function getOwnedTiles(state, playerId) {
  return Object.values(state.tiles).filter((t) => t.ownerId === playerId);
}

/**
 * Returns true if playerId currently has Live Vision on hexId via:
 * 1. Owning the hex or stationing units on it,
 * 2. Live Spy (Scouting T3) designated on hexId, or
 * 3. Watchtowers (Construction T3) on any adjacent hex owned by playerId.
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
 * Refreshes static Intel Card snapshots for all passive live-vision sources
 * (Scouting T3 Live Spy and Construction T3 Watchtower border hexes).
 */
export function refreshPassiveVisionIntel(state) {
  if (!state || !state.tiles) return;
  for (const player of state.players) {
    if (player.eliminated) continue;

    if (hasSkill(player, 'scouting', 3) && player.liveSpyHexId) {
      const spyTile = state.tiles[player.liveSpyHexId];
      if (spyTile) {
        player.intelCards[spyTile.id] = createIntelSnapshot(spyTile, state.year);
      }
    }

    if (hasSkill(player, 'construction', 3)) {
      const owned = getOwnedTiles(state, player.id);
      for (const ownedTile of owned) {
        const neighbors = getNeighborIds(ownedTile.q, ownedTile.r, state.tiles);
        for (const nid of neighbors) {
          const neighborTile = state.tiles[nid];
          if (neighborTile) {
            player.intelCards[nid] = createIntelSnapshot(neighborTile, state.year);
          }
        }
      }
    }
  }
}

/**
 * Designate 1 distant hex as playerId's Live Spy (requires Scouting Tier 3).
 * Immediately refreshes its Intel Card and keeps it live each Year without leaking its coordinate.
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
 * Minimum hex distance from any hex owned OR unit-occupied by playerId to targetHexId.
 */
export function getMinDistanceToTerritory(state, playerId, targetHexId) {
  const target = state.tiles[targetHexId];
  if (!target) return 99;
  const presence = Object.values(state.tiles).filter(
    (t) => t.ownerId === playerId || t.unitOwnerId === playerId
  );
  if (presence.length === 0) return 1;
  let best = 99;
  for (const t of presence) {
    const d = hexDistance(t, target);
    if (d < best) best = d;
  }
  return best;
}

/**
 * Computes Food cost to scout targetHexId:
 * - Distance 1 (On-Foot Scout): 1 Food
 * - Distance > 1 (Scout Bird): 1 + (dist - 1) Food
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

const DRAFT_RANK_COSTS = [0, 2, 5, 30, 40];
const DRAFT_ORDINALS = ['1st', '2nd', '3rd', '4th', '5th'];

/**
 * Turn 0 Draft: Scout a hex (up to 5).
 */
export function draftScoutHex(state, hexId) {
  if (state.phase !== 'draft_scout') return { ok: false, error: 'Not in scout draft phase.' };
  const player = getActivePlayer(state);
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
 */
export function toggleCapitalRank(state, hexId) {
  if (state.phase !== 'draft_rank') {
    return { ok: false, error: 'Not in capital ranking phase.' };
  }
  const player = getActivePlayer(state);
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
 */
export function confirmCapitalRanks(state) {
  if (state.phase !== 'draft_rank') {
    return { ok: false, error: 'Not in capital ranking phase.' };
  }
  const player = getActivePlayer(state);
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
 */
export function resolveSimultaneousCapitals(state) {
  const players = state.players;
  const prefLists = players.map((p) => {
    const ranked = p.draftRankedIds.slice(0, 3);
    const fallback = p.draftScoutedIds.filter((id) => !ranked.includes(id));
    return [...ranked, ...fallback];
  });

  let bestSpaced = null;
  let bestDistinct = null;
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
    claimRelicIfPresent(state, player, tile);

    if (pick.rankIdx === 0) {
      player.draftResultNote = `Your 1st choice (${tile.label}) was uncontested — your Capital stands there!`;
    } else {
      const ordinal = DRAFT_ORDINALS[pick.rankIdx] || `${pick.rankIdx + 1}th`;
      player.draftResultNote = `Your higher Capital choice was contested nearby — your Capital was founded at your ${ordinal} choice (${tile.label}).`;
    }
  }

  addLog(state, `All Capitals founded. Year ${state.year} begins.`);
}

/**
 * Rolls 2d6 for the current Year and distributes resource harvests to all surviving players.
 */
export function startYearRollAndHarvest(state) {
  const roll = roll2d6();
  state.lastRoll = roll;

  const gainsByPlayer = {};
  for (const p of state.players) {
    gainsByPlayer[p.id] = { food: 0, wood: 0, stone: 0 };
    if (!p.eliminated) {
      p.tithePending = true;
    }
  }

  // Reset per-year movement & bombardment flags, and harvest matching settled tiles
  for (const tile of Object.values(state.tiles)) {
    tile.movedThisYear = false;
    tile.bombardedThisYear = false;
    if (!tile.ownerId || !tile.building || tile.resource === 'none' || !tile.diceNumber) continue;

    const owner = getPlayerById(state, tile.ownerId);
    if (!owner || owner.eliminated) continue;

    if (tile.diceNumber === roll.sum) {
      const amount = tile.building === 'city' ? 2 : tile.building === 'outpost' ? 1 : 0;
      if (amount > 0) {
        owner.resources[tile.resource] += amount;
        gainsByPlayer[owner.id][tile.resource] += amount;
      }
    }
  }

  refreshPassiveVisionIntel(state);

  addLog(
    state,
    `Year ${state.year} Roll: [${roll.d1}] + [${roll.d2}] = ${roll.sum}. All realms harvest matching tiles & may claim their Capital Tithe.`
  );
  return { roll, gainsByPlayer };
}

/**
 * Claim the annual Capital Baseline Tithe (+1 of chosen resource: 'food' | 'wood' | 'stone').
 */
export function claimCapitalTithe(state, playerId, resource) {
  if (state.phase !== 'playing') return { ok: false, error: 'Game is not in active play.' };
  const player = getPlayerById(state, playerId);
  if (!player || player.eliminated) return { ok: false, error: 'Invalid player.' };
  if (!player.tithePending) {
    return { ok: false, error: 'You have already claimed your Capital Tithe this year.' };
  }
  if (!VALID_RESOURCES.includes(resource)) {
    return { ok: false, error: 'Choose food, wood, or stone for your Capital Tithe.' };
  }

  player.resources[resource] += 1;
  player.tithePending = false;
  addLog(state, `${player.name} claimed their Capital Tithe (+1 ${resource}).`);
  return { ok: true, resource };
}

/**
 * Royal Merchant 3:1 fallback exchange (trade 3 of giveResource for 1 of getResource).
 */
export function merchantExchange(state, playerId, giveResource, getResource) {
  if (state.phase !== 'playing') return { ok: false, error: 'Game is not in active play.' };
  const player = getPlayerById(state, playerId);
  if (!player || player.eliminated) return { ok: false, error: 'Invalid player.' };
  if (!VALID_RESOURCES.includes(giveResource) || !VALID_RESOURCES.includes(getResource)) {
    return { ok: false, error: 'Invalid resource type.' };
  }
  if (giveResource === getResource) {
    return { ok: false, error: 'Select two different resources to exchange.' };
  }
  if (player.resources[giveResource] < 3) {
    return { ok: false, error: `Need at least 3 ${giveResource} to exchange with the Royal Merchant.` };
  }

  player.resources[giveResource] -= 3;
  player.resources[getResource] += 1;
  addLog(
    state,
    `${player.name} exchanged 3 ${giveResource} for 1 ${getResource} with the Royal Merchant.`
  );
  return { ok: true, giveResource, getResource };
}

/**
 * Scout a hex (On-Foot at distance 1, or Scout Bird at distance > 1 with Scouting Tier 1)
 * and stamp a fresh Hexagon Intel Card with the current year.
 */
export function sendScoutBird(state, playerId, hexId) {
  const check = canScoutHex(state, playerId, hexId);
  if (!check.ok) return { ok: false, error: check.error };

  const player = getPlayerById(state, playerId);
  const tile = state.tiles[hexId];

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

/**
 * Unlock the next tier in a Skill Tree branch.
 */
export function unlockSkillTier(state, playerId, branchId) {
  if (state.phase !== 'playing') return { ok: false, error: 'Not in active play.' };
  const player = getPlayerById(state, playerId);
  const nextNode = getNextTierNode(player, branchId);
  if (!nextNode) return { ok: false, error: 'Branch already mastered.' };
  if (!canAfford(player.resources, nextNode.cost)) {
    return { ok: false, error: 'Insufficient resources for this skill.' };
  }

  deductCost(player.resources, nextNode.cost);
  player.skills[branchId] = nextNode.tier;
  if (branchId === 'construction' && nextNode.tier >= 3) {
    refreshPassiveVisionIntel(state);
  }
  addLog(
    state,
    `${player.name} researched ${nextNode.name} (${SKILL_BRANCHES[branchId].name} Tier ${nextNode.tier}).`
  );
  return { ok: true, node: nextNode };
}

/**
 * Claim a Relic on a tile if unclaimed, immediately unlocking its entire Skill Tree branch.
 */
function claimRelicIfPresent(state, player, tile) {
  if (tile.relic && !tile.relic.claimed) {
    tile.relic.claimed = true;
    const branchId = tile.relic.branchId;
    const branch = SKILL_BRANCHES[branchId];
    if (branch) {
      player.skills[branchId] = branch.tiers.length; // Full branch unlocked for free!
      player.relicsClaimed.push(tile.relic.name);
      if (branchId === 'construction') {
        refreshPassiveVisionIntel(state);
      }
      addLog(
        state,
        `✦ ${player.name} claimed the ${tile.relic.name} at ${tile.label}, mastering the entire ${branch.name} tree!`
      );
    }
  }
}

/**
 * Build an Outpost on an adjacent neutral hex that the player holds an Intel Card for (1 Food, 1 Wood).
 */
export function buildOutpost(state, playerId, hexId) {
  if (state.phase !== 'playing') return { ok: false, error: 'Game is not in active play.' };
  const player = getPlayerById(state, playerId);
  const tile = state.tiles[hexId];
  if (!player || player.eliminated || !tile) {
    return { ok: false, error: 'Invalid player or hex.' };
  }
  if (tile.ownerId) {
    return { ok: false, error: 'Outposts can only be built on neutral hexes.' };
  }
  if (tile.unitOwnerId && tile.unitOwnerId !== playerId) {
    return { ok: false, error: 'Cannot build an Outpost on a hex occupied by enemy troops.' };
  }
  if (!player.intelCards[hexId]) {
    return { ok: false, error: 'You must hold an Intel Card for this hex before settling it.' };
  }
  const neighbors = getNeighborIds(tile.q, tile.r, state.tiles);
  const adjacentOwned = neighbors.some((nid) => state.tiles[nid].ownerId === playerId);
  if (!adjacentOwned) {
    return { ok: false, error: 'Outposts must be adjacent to your existing settlements.' };
  }
  if (!canAfford(player.resources, BUILD_COSTS.outpost)) {
    return { ok: false, error: 'Need 1 Food and 1 Wood to build an Outpost.' };
  }

  deductCost(player.resources, BUILD_COSTS.outpost);
  tile.ownerId = playerId;
  tile.building = 'outpost';
  claimRelicIfPresent(state, player, tile);
  player.intelCards[hexId] = createIntelSnapshot(tile, state.year);
  if (hasSkill(player, 'construction', 3)) {
    refreshPassiveVisionIntel(state);
  }
  addLog(state, `${player.name} established an Outpost at ${tile.label}.`);
  return { ok: true };
}

/**
 * Upgrade an owned Outpost (including your Capital) into a City (requires Construction Tier 2, 2 Wood + 2 Stone).
 */
export function buildCity(state, playerId, hexId) {
  if (state.phase !== 'playing') return { ok: false, error: 'Game is not in active play.' };
  const player = getPlayerById(state, playerId);
  const tile = state.tiles[hexId];
  if (!player || !tile || tile.ownerId !== playerId) {
    return { ok: false, error: 'Must own this hex.' };
  }
  if (!hasSkill(player, 'construction', 2)) {
    return { ok: false, error: 'Unlock Cities (Construction Tier 2) first.' };
  }
  if (tile.building !== 'outpost') {
    return { ok: false, error: 'Only Outposts (including your Capital) can be upgraded to a City.' };
  }
  if (!canAfford(player.resources, BUILD_COSTS.city)) {
    return { ok: false, error: 'Need 2 Wood and 2 Stone to upgrade to a City.' };
  }

  deductCost(player.resources, BUILD_COSTS.city);
  tile.building = 'city';
  player.intelCards[hexId] = createIntelSnapshot(tile, state.year);
  const targetDesc = tile.isCapital ? `their Capital at ${tile.label}` : tile.label;
  addLog(state, `${player.name} upgraded ${targetDesc} into a City (+2 yield).`);
  return { ok: true };
}

/**
 * Build a directional Wall segment on one of the 6 edges (0..5) of an owned hex (requires Construction Tier 1, 1 Stone).
 */
export function buildEdgeWall(state, playerId, hexId, edgeIndex) {
  if (state.phase !== 'playing') return { ok: false, error: 'Game is not in active play.' };
  const player = getPlayerById(state, playerId);
  const tile = state.tiles[hexId];
  if (!player || !tile || tile.ownerId !== playerId) {
    return { ok: false, error: 'Must own this hex.' };
  }
  if (!hasSkill(player, 'construction', 1)) {
    return { ok: false, error: 'Unlock Stone Walls (Construction Tier 1) first.' };
  }
  if (!Number.isInteger(edgeIndex) || edgeIndex < 0 || edgeIndex >= 6) {
    return { ok: false, error: 'Invalid wall edge index (must be 0..5).' };
  }
  if (tile.walls[edgeIndex]) {
    return { ok: false, error: `A wall already guards the ${AXIAL_DIRS[edgeIndex].name} edge here.` };
  }
  if (!canAfford(player.resources, BUILD_COSTS.wallEdge)) {
    return { ok: false, error: 'Need 1 Stone to build a directional Wall segment.' };
  }

  deductCost(player.resources, BUILD_COSTS.wallEdge);
  tile.walls[edgeIndex] = true;
  player.intelCards[hexId] = createIntelSnapshot(tile, state.year);
  addLog(
    state,
    `${player.name} fortified the ${AXIAL_DIRS[edgeIndex].name} edge of ${tile.label} with a Stone Wall.`
  );
  return { ok: true, edgeIndex };
}

/**
 * Recruit a unit ('infantry' | 'archers' | 'cavalry' | 'siege') on an owned hex.
 */
export function recruitUnit(state, playerId, hexId, unitType) {
  if (state.phase !== 'playing') return { ok: false, error: 'Game is not in active play.' };
  const player = getPlayerById(state, playerId);
  const tile = state.tiles[hexId];
  if (!player || !tile || tile.ownerId !== playerId) {
    return { ok: false, error: 'Must own this hex.' };
  }
  const cost = UNIT_COSTS[unitType];
  if (!cost) {
    return { ok: false, error: 'Invalid unit type.' };
  }
  if (unitType === 'archers' && !hasSkill(player, 'warfare', 1)) {
    return { ok: false, error: 'Unlock Archers (Warfare Tier 1) to recruit Archers.' };
  }
  if (unitType === 'cavalry' && !hasSkill(player, 'warfare', 2)) {
    return { ok: false, error: 'Unlock Cavalry (Warfare Tier 2) to recruit Cavalry.' };
  }
  if (unitType === 'siege' && !hasSkill(player, 'warfare', 3)) {
    return { ok: false, error: 'Unlock Siege Machine (Warfare Tier 3) to recruit Siege Machines.' };
  }
  if (!canAfford(player.resources, cost)) {
    return { ok: false, error: `Insufficient resources to recruit ${unitType}.` };
  }

  deductCost(player.resources, cost);
  tile.unitOwnerId = playerId;
  tile.units[unitType] = (tile.units[unitType] || 0) + 1;
  player.intelCards[hexId] = createIntelSnapshot(tile, state.year);
  addLog(
    state,
    `${player.name} recruited 1 ${unitType} at ${tile.label} (total ${getTotalUnits(tile.units)}).`
  );
  return { ok: true, unitType, count: tile.units[unitType] };
}

/**
 * Returns true if moving from fromTile into adjacent toTile crosses an enemy hard-block Stone Wall
 * on toTile's edge facing fromTile.
 */
export function isEdgeBlockedByEnemyWall(fromTile, toTile, playerId) {
  if (!fromTile || !toTile) return false;
  const dir = getDirectionIndex(fromTile, toTile);
  const opp = oppositeDirection(dir);
  if (dir < 0 || opp < 0) return false;
  return Boolean(
    toTile.ownerId &&
      toTile.ownerId !== playerId &&
      Array.isArray(toTile.walls) &&
      toTile.walls[opp] === true
  );
}

/**
 * Returns valid march targets (1-hex for all units respecting hard-block walls unless Siege is present,
 * plus 2-hex for Cavalry through unblocked, unwalled hexes)
 * and valid Archer bombardment targets (adjacent enemy hexes, shooting over walls).
 */
export function getValidMarchTargets(state, playerId, fromHexId) {
  if (state.phase !== 'playing') return { moveTargets: [], bombardTargets: [] };
  const from = state.tiles[fromHexId];
  if (!from || from.unitOwnerId !== playerId || getTotalUnits(from.units) <= 0) {
    return { moveTargets: [], bombardTargets: [] };
  }

  const moveSet = new Set();
  if (!from.movedThisYear) {
    const hasSiege = (from.units.siege || 0) > 0;
    const neighbors = getNeighborIds(from.q, from.r, state.tiles);

    for (const nid of neighbors) {
      const target = state.tiles[nid];
      if (!hasSiege && isEdgeBlockedByEnemyWall(from, target, playerId)) {
        continue; // Hard-blocked by enemy wall
      }
      moveSet.add(nid);
    }

    // Cavalry 2-hex movement: both steps must avoid enemy walls, and intermediate hex must have no enemy units or settlement
    if ((from.units.cavalry || 0) > 0) {
      for (const midId of neighbors) {
        const mid = state.tiles[midId];
        const midHasEnemySettlement = Boolean(mid.ownerId && mid.ownerId !== playerId);
        const midHasEnemyUnits = Boolean(mid.unitOwnerId && mid.unitOwnerId !== playerId);
        if (midHasEnemySettlement || midHasEnemyUnits) continue;
        if (isEdgeBlockedByEnemyWall(from, mid, playerId)) continue;

        const secondStepIds = getNeighborIds(mid.q, mid.r, state.tiles);
        for (const destId of secondStepIds) {
          const dest = state.tiles[destId];
          if (hexDistance(from, dest) !== 2) continue;
          if (isEdgeBlockedByEnemyWall(mid, dest, playerId)) continue; // Cavalry cannot jump walls
          moveSet.add(destId);
        }
      }
    }
  }

  let bombardTargets = [];
  if ((from.units.archers || 0) > 0 && !from.bombardedThisYear) {
    bombardTargets = getNeighborIds(from.q, from.r, state.tiles).filter((nid) => {
      const t = state.tiles[nid];
      const hasEnemyUnits = Boolean(t.unitOwnerId && t.unitOwnerId !== playerId);
      const hasEnemySettlement = Boolean(t.ownerId && t.ownerId !== playerId);
      return hasEnemyUnits || hasEnemySettlement;
    });
  }

  return { moveTargets: [...moveSet], bombardTargets };
}

/**
 * Archer ranged bombardment from an adjacent hex occupied by friendly Archers (1 hex away).
 * Shoots over walls — ignores hard-block walls!
 */
export function bombardHex(state, playerId, fromHexId, toHexId) {
  if (state.phase !== 'playing') return { ok: false, error: 'Not in active play.' };
  const player = getPlayerById(state, playerId);
  const from = state.tiles[fromHexId];
  const to = state.tiles[toHexId];

  if (!player || !from || !to) return { ok: false, error: 'Invalid hexes.' };
  if (from.unitOwnerId !== playerId) return { ok: false, error: 'Must have friendly units on the firing hex.' };
  if ((from.units.archers || 0) <= 0) {
    return { ok: false, error: 'No Archers available on source hex.' };
  }
  if (from.bombardedThisYear) {
    return { ok: false, error: 'Archers on this hex have already bombarded this year.' };
  }
  if (hexDistance(from, to) !== 1) {
    return { ok: false, error: 'Archers can only bombard adjacent enemy hexes (1 hex away).' };
  }

  const enemyId =
    to.unitOwnerId && to.unitOwnerId !== playerId
      ? to.unitOwnerId
      : to.ownerId && to.ownerId !== playerId
        ? to.ownerId
        : null;
  if (!enemyId) {
    return { ok: false, error: 'Target must contain enemy units or an enemy settlement.' };
  }

  const defender = getPlayerById(state, enemyId);
  const atkRoll = roll2d6();
  const defRoll = roll2d6();
  const archerCount = from.units.archers;
  const defUnits = getTotalUnits(to.units);

  const atk = atkRoll.sum + archerCount * 2;
  const def = defRoll.sum + defUnits; // Ignores walls!

  let actualLosses = 0;
  if (atk > def) {
    const margin = atk - def;
    const rawLosses = margin >= 4 ? 2 : 1;
    actualLosses = applyUnitLosses(to.units, rawLosses, ['infantry', 'archers', 'cavalry', 'siege']);
    if (getTotalUnits(to.units) === 0) {
      to.unitOwnerId = null;
    }
  }

  from.bombardedThisYear = true;
  player.intelCards[toHexId] = createIntelSnapshot(to, state.year);
  if (defender) {
    defender.intelCards[toHexId] = createIntelSnapshot(to, state.year);
    defender.intelCards[fromHexId] = createIntelSnapshot(from, state.year);
  }

  const summary = `Volley from ${from.label} → ${to.label}: ${player.name} (${atkRoll.sum} + ${archerCount * 2} archers = ${atk}) vs ${defender ? defender.name : 'Enemy'} (${defRoll.sum} + ${defUnits} garrison = ${def}, walls bypassed)`;

  if (atk > def) {
    addLog(
      state,
      `🏹 ${summary} — ${actualLosses > 0 ? `${actualLosses} enemy unit(s) struck down!` : 'Garrison already empty!'}`
    );
  } else {
    addLog(state, `🏹 ${summary} — Arrows fell short of the garrison.`);
  }

  return { ok: true, hit: atk > def, losses: actualLosses, summary };
}

/**
 * March units from fromHexId to toHexId.
 * - Distance 1: entire stack moves together (blocked by enemy walls unless Siege is present).
 * - Distance 2: Cavalry-only raid through an unblocked, unwalled intermediate hex.
 * Handles reinforcement, neutral occupation (NO auto-claim!), Ruin capture, Siege wall-breaking, and 2d6 combat.
 */
export function marchArmy(state, playerId, fromHexId, toHexId) {
  if (state.phase !== 'playing') return { ok: false, error: 'Not in active play.' };
  const player = getPlayerById(state, playerId);
  const from = state.tiles[fromHexId];
  const to = state.tiles[toHexId];

  if (!player || !from || !to) return { ok: false, error: 'Invalid hexes.' };
  if (from.unitOwnerId !== playerId || getTotalUnits(from.units) <= 0) {
    return { ok: false, error: 'No units available on source hex.' };
  }
  if (from.movedThisYear) {
    return { ok: false, error: 'Units on this hex have already marched this year.' };
  }

  const dist = hexDistance(from, to);
  if (dist !== 1 && dist !== 2) {
    return { ok: false, error: 'Units can only march 1 hex (or 2 hexes for Cavalry).' };
  }

  let moving;
  let remaining;
  let stepFrom = from;

  if (dist === 1) {
    moving = {
      infantry: from.units.infantry || 0,
      archers: from.units.archers || 0,
      cavalry: from.units.cavalry || 0,
      siege: from.units.siege || 0,
    };
    remaining = emptyUnits();
    if (isEdgeBlockedByEnemyWall(from, to, playerId) && moving.siege === 0) {
      return {
        ok: false,
        error: 'Blocked by an enemy Stone Wall! Go around, bombard with Archers, or bring a Siege Machine.',
      };
    }
  } else {
    if ((from.units.cavalry || 0) <= 0) {
      return { ok: false, error: 'Only Cavalry can march 2 hexes in a year.' };
    }
    const passableMids = getNeighborIds(from.q, from.r, state.tiles)
      .map((nid) => state.tiles[nid])
      .filter(
        (mid) =>
          hexDistance(mid, to) === 1 &&
          (!mid.ownerId || mid.ownerId === playerId) &&
          (!mid.unitOwnerId || mid.unitOwnerId === playerId) &&
          !isEdgeBlockedByEnemyWall(from, mid, playerId)
      );
    if (passableMids.length === 0) {
      return { ok: false, error: 'No unblocked path for Cavalry to march 2 hexes.' };
    }
    const unwalledMid = passableMids.find((mid) => !isEdgeBlockedByEnemyWall(mid, to, playerId));
    if (!unwalledMid) {
      return {
        ok: false,
        error: 'Blocked by an enemy Stone Wall! Go around, bombard with Archers, or bring a Siege Machine.',
      };
    }
    stepFrom = unwalledMid;
    moving = { infantry: 0, archers: 0, cavalry: from.units.cavalry, siege: 0 };
    remaining = {
      infantry: from.units.infantry || 0,
      archers: from.units.archers || 0,
      cavalry: 0,
      siege: from.units.siege || 0,
    };
  }

  const enemyOwnerId =
    to.unitOwnerId && to.unitOwnerId !== playerId
      ? to.unitOwnerId
      : to.ownerId && to.ownerId !== playerId
        ? to.ownerId
        : null;

  // Case 1: Friendly settlement or neutral hex already occupied by friendly troops -> merge armies
  if (!enemyOwnerId && (to.ownerId === playerId || to.unitOwnerId === playerId)) {
    to.units.infantry += moving.infantry;
    to.units.archers += moving.archers;
    to.units.cavalry += moving.cavalry;
    to.units.siege += moving.siege;
    to.unitOwnerId = playerId;
    from.units = remaining;
    if (getTotalUnits(remaining) === 0) {
      from.unitOwnerId = null;
      from.movedThisYear = true;
    }
    to.movedThisYear = true;
    player.intelCards[toHexId] = createIntelSnapshot(to, state.year);
    player.intelCards[fromHexId] = createIntelSnapshot(from, state.year);
    addLog(
      state,
      `${player.name} marched ${dist === 2 ? 'Cavalry ' : ''}from ${from.label} to reinforce ${to.label}.`
    );
    return { ok: true, outcome: 'reinforce' };
  }

  // Case 2: Unoccupied neutral hex -> occupy & reveal WITHOUT auto-claiming ownerId/building!
  if (!enemyOwnerId && !to.ownerId) {
    to.unitOwnerId = playerId;
    to.units = { ...moving };
    from.units = remaining;
    if (getTotalUnits(remaining) === 0) {
      from.unitOwnerId = null;
      from.movedThisYear = true;
    }
    to.movedThisYear = true;
    claimRelicIfPresent(state, player, to);
    player.intelCards[toHexId] = createIntelSnapshot(to, state.year);
    player.intelCards[fromHexId] = createIntelSnapshot(from, state.year);
    if (hasSkill(player, 'construction', 3)) {
      refreshPassiveVisionIntel(state);
    }
    addLog(
      state,
      `${player.name} marched ${dist === 2 ? 'Cavalry ' : ''}into neutral ${to.label} and stationed troops there.`
    );
    return { ok: true, outcome: 'occupy' };
  }

  // Case 3: Enemy hex (enemy settlement and/or enemy units) -> Hard-Block / Siege Breach + 2d6 Combat!
  const defender = getPlayerById(state, enemyOwnerId);
  const dir = getDirectionIndex(stepFrom, to);
  const opp = oppositeDirection(dir);
  const hitWall = isEdgeBlockedByEnemyWall(stepFrom, to, playerId);

  if (hitWall && moving.siege === 0) {
    return {
      ok: false,
      error: 'Blocked by an enemy Stone Wall! Go around, bombard with Archers, or bring a Siege Machine.',
    };
  }

  let wallBreached = false;
  if (hitWall && moving.siege > 0) {
    to.walls[opp] = false;
    wallBreached = true;
    addLog(
      state,
      `🪨 ${player.name}'s Siege Machine smashed through the ${AXIAL_DIRS[opp].name} Stone Wall at ${to.label}!`
    );
  }

  const atkRoll = roll2d6();
  const defRoll = roll2d6();

  // Flanking: +1 per other adjacent hex with friendly units
  const toNeighbors = getNeighborIds(to.q, to.r, state.tiles);
  const flankingHexes = toNeighbors.filter(
    (nid) =>
      nid !== fromHexId &&
      state.tiles[nid].unitOwnerId === playerId &&
      getTotalUnits(state.tiles[nid].units) > 0
  ).length;

  const unitPower =
    moving.infantry * 1 +
    moving.archers * 1 +
    moving.cavalry * 1.5 +
    moving.siege * 2;
  const atkTotal = atkRoll.sum + unitPower + flankingHexes;

  const totalDefUnits = getTotalUnits(to.units);
  const capitalBonus = to.isCapital ? 2 : 0;
  const defTotal = defRoll.sum + totalDefUnits + capitalBonus;

  const breachNote = wallBreached ? ` [Wall ${AXIAL_DIRS[opp].name} Breached]` : '';
  const summary = `Battle at ${to.label}${breachNote}: ${player.name} (${atkRoll.sum} + ${unitPower} pwr + ${flankingHexes} flank = ${atkTotal}) vs ${defender ? defender.name : 'Enemy'} (${defRoll.sum} + ${totalDefUnits} units${capitalBonus ? ' + 2 capital' : ''} = ${defTotal})`;

  const movingCount = getTotalUnits(moving);

  if (atkTotal > defTotal) {
    // Attacker wins!
    const margin = atkTotal - defTotal;
    const atkLosses = margin >= 4 ? 0 : Math.min(movingCount - 1, 1);
    applyUnitLosses(moving, atkLosses, ['infantry', 'cavalry', 'archers', 'siege']);
    const survivors = getTotalUnits(moving);
    const wasCapital = Boolean(to.isCapital);

    from.units = remaining;
    if (getTotalUnits(remaining) === 0) {
      from.unitOwnerId = null;
      from.movedThisYear = true;
    }

    if (to.ownerId && to.ownerId !== playerId) {
      to.ownerId = playerId;
    }
    to.unitOwnerId = playerId;
    to.units = { ...moving };
    to.movedThisYear = true;
    to.bombardedThisYear = false;
    if (wasCapital) {
      to.isCapital = false;
    }

    claimRelicIfPresent(state, player, to);
    player.intelCards[toHexId] = createIntelSnapshot(to, state.year);
    player.intelCards[fromHexId] = createIntelSnapshot(from, state.year);
    if (hasSkill(player, 'construction', 3)) {
      refreshPassiveVisionIntel(state);
    }
    if (defender) {
      defender.intelCards[toHexId] = createIntelSnapshot(to, state.year);
    }
    addLog(state, `⚔ ${summary} — ${player.name} VICTORY! (${survivors} survived)`);

    if (wasCapital && defender) {
      eliminatePlayer(state, defender, player);
    }
    return { ok: true, outcome: 'victory', hitWall, wallBreached, summary };
  } else {
    // Defender holds!
    const atkLosses = Math.max(1, Math.ceil(movingCount / 2));
    const actualAtkLosses = applyUnitLosses(moving, atkLosses, ['infantry', 'cavalry', 'archers', 'siege']);
    from.units = {
      infantry: remaining.infantry + moving.infantry,
      archers: remaining.archers + moving.archers,
      cavalry: remaining.cavalry + moving.cavalry,
      siege: remaining.siege + moving.siege,
    };
    if (getTotalUnits(from.units) === 0) {
      from.unitOwnerId = null;
    }
    from.movedThisYear = true;

    const defLosses = totalDefUnits > 0 && defTotal - atkTotal <= 2 ? 1 : 0;
    applyUnitLosses(to.units, defLosses, ['infantry', 'cavalry', 'archers', 'siege']);
    if (getTotalUnits(to.units) === 0) {
      to.unitOwnerId = null;
    }

    player.intelCards[toHexId] = createIntelSnapshot(to, state.year);
    player.intelCards[fromHexId] = createIntelSnapshot(from, state.year);
    if (defender) {
      defender.intelCards[fromHexId] = createIntelSnapshot(from, state.year);
      defender.intelCards[toHexId] = createIntelSnapshot(to, state.year);
    }
    addLog(state, `🛡 ${summary} — ${defender ? defender.name : 'Defender'} HELD! (Attacker lost ${actualAtkLosses})`);
    return { ok: true, outcome: 'defeat', hitWall, wallBreached, summary };
  }
}

function eliminatePlayer(state, loser, conqueror) {
  loser.eliminated = true;
  loser.capitalHexId = null;
  loser.liveSpyHexId = null;
  loser.queuedOrders = [];
  loser.lockedInYear = false;

  // Remaining non-captured tiles and units of the eliminated player become neutral
  for (const tile of Object.values(state.tiles)) {
    if (tile.ownerId === loser.id) {
      tile.ownerId = null;
      tile.isCapital = false;
    }
    if (tile.unitOwnerId === loser.id) {
      tile.unitOwnerId = null;
      tile.units = emptyUnits();
    }
  }

  // Cancel pending trades involving the eliminated player
  state.pendingTrades = state.pendingTrades.filter(
    (tr) => tr.fromPlayerId !== loser.id && tr.toPlayerId !== loser.id
  );

  addLog(state, `👑 ${loser.name}'s Capital fell to ${conqueror.name}! ${loser.name} is eliminated!`);

  const survivors = state.players.filter((p) => !p.eliminated);
  if (survivors.length === 1) {
    state.phase = 'gameover';
    state.winnerId = survivors[0].id;
    addLog(state, `🏆 ${survivors[0].name} is the Last House Standing and wins the realm!`);
  }
}

/**
 * Propose a truthful trade offer between two players.
 * Offered Intel Cards are referenced by hexId + observedYear (contents stay hidden until accepted).
 */
export function proposeTrade(state, offer) {
  const from = getPlayerById(state, offer.fromPlayerId);
  const to = getPlayerById(state, offer.toPlayerId);
  if (!from || !to || from.id === to.id || to.eliminated) {
    return { ok: false, error: 'Invalid trade partner.' };
  }

  const offerRes = {
    food: Math.max(0, offer.offerResources?.food || 0),
    wood: Math.max(0, offer.offerResources?.wood || 0),
    stone: Math.max(0, offer.offerResources?.stone || 0),
  };
  const reqRes = {
    food: Math.max(0, offer.requestResources?.food || 0),
    wood: Math.max(0, offer.requestResources?.wood || 0),
    stone: Math.max(0, offer.requestResources?.stone || 0),
  };

  if (!canAfford(from.resources, offerRes)) {
    return { ok: false, error: 'You do not have the offered resources.' };
  }

  const offerIntelIds = (offer.offerIntelIds || []).filter((id) => Boolean(from.intelCards[id]));
  const requestIntelIds = (offer.requestIntelIds || []).filter((id) => Boolean(to.intelCards[id]));

  const hasOffer =
    offerIntelIds.length > 0 || offerRes.food + offerRes.wood + offerRes.stone > 0;
  const hasRequest =
    requestIntelIds.length > 0 || reqRes.food + reqRes.wood + reqRes.stone > 0;

  if (!hasOffer && !hasRequest) {
    return { ok: false, error: 'Select at least one Intel Card or resource to trade.' };
  }

  const trade = {
    id: `trade_${nextTradeId++}`,
    fromPlayerId: from.id,
    toPlayerId: to.id,
    offerIntelMeta: offerIntelIds.map((id) => ({
      hexId: id,
      label: from.intelCards[id].label,
      observedYear: from.intelCards[id].observedYear,
    })),
    requestIntelMeta: requestIntelIds.map((id) => ({
      hexId: id,
      label: to.intelCards[id].label,
      observedYear: to.intelCards[id].observedYear,
    })),
    offerResources: offerRes,
    requestResources: reqRes,
    createdYear: state.year,
  };

  state.pendingTrades.push(trade);
  addLog(state, `✉ ${from.name} sent a sealed trade dispatch to ${to.name}.`);
  return { ok: true, trade };
}

/**
 * Target player accepts or declines a pending trade offer.
 */
export function respondToTrade(state, tradeId, accept) {
  const idx = state.pendingTrades.findIndex((t) => t.id === tradeId);
  if (idx === -1) return { ok: false, error: 'Trade offer not found.' };
  const trade = state.pendingTrades[idx];
  const from = getPlayerById(state, trade.fromPlayerId);
  const to = getPlayerById(state, trade.toPlayerId);

  if (!accept) {
    state.pendingTrades.splice(idx, 1);
    addLog(state, `${to.name} declined ${from.name}'s trade offer.`);
    return { ok: true, accepted: false };
  }

  if (!canAfford(from.resources, trade.offerResources)) {
    state.pendingTrades.splice(idx, 1);
    return { ok: false, error: `${from.name} no longer has the offered resources. Offer voided.` };
  }
  if (!canAfford(to.resources, trade.requestResources)) {
    return { ok: false, error: 'You do not have the requested resources to accept.' };
  }

  // Transfer resources
  deductCost(from.resources, trade.offerResources);
  to.resources.food += trade.offerResources.food;
  to.resources.wood += trade.offerResources.wood;
  to.resources.stone += trade.offerResources.stone;

  deductCost(to.resources, trade.requestResources);
  from.resources.food += trade.requestResources.food;
  from.resources.wood += trade.requestResources.wood;
  from.resources.stone += trade.requestResources.stone;

  // Transfer truthful static Intel Cards (only overwrite if incoming card is newer or missing)
  for (const meta of trade.offerIntelMeta) {
    const card = from.intelCards[meta.hexId];
    if (card) {
      const existing = to.intelCards[meta.hexId];
      if (!existing || card.observedYear >= existing.observedYear) {
        to.intelCards[meta.hexId] = cloneIntelCard(card);
      }
    }
  }
  for (const meta of trade.requestIntelMeta) {
    const card = to.intelCards[meta.hexId];
    if (card) {
      const existing = from.intelCards[meta.hexId];
      if (!existing || card.observedYear >= existing.observedYear) {
        from.intelCards[meta.hexId] = cloneIntelCard(card);
      }
    }
  }

  state.pendingTrades.splice(idx, 1);
  addLog(state, `🤝 ${from.name} and ${to.name} sealed a truthful trade agreement!`);
  return { ok: true, accepted: true };
}

/**
 * End current player's turn; advances to next surviving player, or rolls a new Year!
 */
export function endPlayerTurn(state) {
  if (state.phase !== 'playing') return { ok: false, error: 'Cannot end turn now.' };

  const total = state.players.length;
  let nextIdx = state.activePlayerIndex;
  let wrappedYear = false;

  for (let step = 1; step <= total; step++) {
    const candidate = (state.activePlayerIndex + step) % total;
    if (candidate <= state.activePlayerIndex) {
      wrappedYear = true;
    }
    if (!state.players[candidate].eliminated) {
      nextIdx = candidate;
      break;
    }
  }

  state.activePlayerIndex = nextIdx;
  if (wrappedYear) {
    state.year += 1;
    startYearRollAndHarvest(state);
  }

  if (state.privacyCurtainEnabled) {
    state.awaitingHandoff = true;
  }
  return { ok: true, wrappedYear };
}

// ---------------------------------------------------------------------------
// Simultaneous WEGO Order Queueing & Lock-In Helpers (T-026A)
// ---------------------------------------------------------------------------

/**
 * Queue a directional Stone Wall segment for Phase A resolution.
 * Immediately reserves 1 Stone from player.resources (refunded on cancel).
 */
export function queueBuildEdgeWall(state, playerId, hexId, edgeIndex) {
  if (state.phase !== 'playing') return { ok: false, error: 'Game is not in active play.' };
  const player = getPlayerById(state, playerId);
  const tile = state.tiles?.[hexId];
  if (!player || player.eliminated || !tile) {
    return { ok: false, error: 'Invalid player or hex.' };
  }
  if (player.lockedInYear) {
    return { ok: false, error: 'Orders are already locked in for this year.' };
  }
  if (tile.ownerId !== playerId) {
    return { ok: false, error: 'Must own this hex.' };
  }
  if (!hasSkill(player, 'construction', 1)) {
    return { ok: false, error: 'Unlock Stone Walls (Construction Tier 1) first.' };
  }
  if (!Number.isInteger(edgeIndex) || edgeIndex < 0 || edgeIndex >= 6) {
    return { ok: false, error: 'Invalid wall edge index (must be 0..5).' };
  }
  if (tile.walls[edgeIndex]) {
    return { ok: false, error: `A wall already guards the ${AXIAL_DIRS[edgeIndex].name} edge here.` };
  }
  const alreadyQueued = player.queuedOrders.some(
    (o) => o.type === 'wall' && o.hexId === hexId && o.edgeIndex === edgeIndex
  );
  if (alreadyQueued) {
    return { ok: false, error: 'A Stone Wall order is already queued on this edge.' };
  }
  if (!canAfford(player.resources, BUILD_COSTS.wallEdge)) {
    return { ok: false, error: 'Need 1 Stone to queue a directional Wall segment.' };
  }

  deductCost(player.resources, BUILD_COSTS.wallEdge);
  const order = {
    id: `order_${nextOrderId++}`,
    type: 'wall',
    hexId,
    edgeIndex,
    cost: { ...BUILD_COSTS.wallEdge },
  };
  player.queuedOrders.push(order);
  return { ok: true, order };
}

/**
 * Queue an Outpost build on an adjacent neutral hex for Phase A resolution.
 * Immediately reserves 1 Food + 1 Wood from player.resources (refunded on cancel or bounce).
 */
export function queueBuildOutpost(state, playerId, hexId) {
  if (state.phase !== 'playing') return { ok: false, error: 'Game is not in active play.' };
  const player = getPlayerById(state, playerId);
  const tile = state.tiles?.[hexId];
  if (!player || player.eliminated || !tile) {
    return { ok: false, error: 'Invalid player or hex.' };
  }
  if (player.lockedInYear) {
    return { ok: false, error: 'Orders are already locked in for this year.' };
  }
  if (tile.ownerId) {
    return { ok: false, error: 'Outposts can only be built on neutral hexes.' };
  }
  if (tile.unitOwnerId && tile.unitOwnerId !== playerId) {
    return { ok: false, error: 'Cannot build an Outpost on a hex occupied by enemy troops.' };
  }
  if (!player.intelCards[hexId]) {
    return { ok: false, error: 'You must hold an Intel Card for this hex before settling it.' };
  }
  const neighbors = getNeighborIds(tile.q, tile.r, state.tiles);
  const adjacentOwned = neighbors.some((nid) => state.tiles[nid].ownerId === playerId);
  if (!adjacentOwned) {
    return { ok: false, error: 'Outposts must be adjacent to your existing settlements.' };
  }
  const alreadyQueued = player.queuedOrders.some(
    (o) => o.type === 'outpost' && o.hexId === hexId
  );
  if (alreadyQueued) {
    return { ok: false, error: 'An Outpost order is already queued on this hex.' };
  }
  if (!canAfford(player.resources, BUILD_COSTS.outpost)) {
    return { ok: false, error: 'Need 1 Food and 1 Wood to queue an Outpost.' };
  }

  deductCost(player.resources, BUILD_COSTS.outpost);
  const order = {
    id: `order_${nextOrderId++}`,
    type: 'outpost',
    hexId,
    cost: { ...BUILD_COSTS.outpost },
  };
  player.queuedOrders.push(order);
  return { ok: true, order };
}

/**
 * Queue an Archer bombardment for Phase B resolution.
 * Replaces any existing queued bombard order from fromHexId for this player.
 */
export function queueBombard(state, playerId, fromHexId, toHexId) {
  if (state.phase !== 'playing') return { ok: false, error: 'Game is not in active play.' };
  const player = getPlayerById(state, playerId);
  const from = state.tiles?.[fromHexId];
  const to = state.tiles?.[toHexId];
  if (!player || player.eliminated || !from || !to) {
    return { ok: false, error: 'Invalid player or hexes.' };
  }
  if (player.lockedInYear) {
    return { ok: false, error: 'Orders are already locked in for this year.' };
  }
  if (from.unitOwnerId !== playerId || (from.units.archers || 0) <= 0) {
    return { ok: false, error: 'No Archers available on source hex.' };
  }
  const { bombardTargets } = getValidMarchTargets(state, playerId, fromHexId);
  if (!bombardTargets.includes(toHexId)) {
    return { ok: false, error: 'Target must be an adjacent enemy hex.' };
  }

  player.queuedOrders = player.queuedOrders.filter(
    (o) => !(o.type === 'bombard' && o.fromHexId === fromHexId)
  );
  const order = {
    id: `order_${nextOrderId++}`,
    type: 'bombard',
    fromHexId,
    toHexId,
  };
  player.queuedOrders.push(order);
  return { ok: true, order };
}

/**
 * Queue a March order for Phase C resolution.
 * Replaces any existing queued march order from fromHexId for this player.
 */
export function queueMarch(state, playerId, fromHexId, toHexId) {
  if (state.phase !== 'playing') return { ok: false, error: 'Game is not in active play.' };
  const player = getPlayerById(state, playerId);
  const from = state.tiles?.[fromHexId];
  const to = state.tiles?.[toHexId];
  if (!player || player.eliminated || !from || !to) {
    return { ok: false, error: 'Invalid player or hexes.' };
  }
  if (player.lockedInYear) {
    return { ok: false, error: 'Orders are already locked in for this year.' };
  }
  if (from.unitOwnerId !== playerId || getTotalUnits(from.units) <= 0) {
    return { ok: false, error: 'No units available on source hex.' };
  }
  const { moveTargets } = getValidMarchTargets(state, playerId, fromHexId);
  if (!moveTargets.includes(toHexId)) {
    return { ok: false, error: 'Invalid march target from this hex.' };
  }

  player.queuedOrders = player.queuedOrders.filter(
    (o) => !(o.type === 'march' && o.fromHexId === fromHexId)
  );
  const order = {
    id: `order_${nextOrderId++}`,
    type: 'march',
    fromHexId,
    toHexId,
  };
  player.queuedOrders.push(order);
  return { ok: true, order };
}

/**
 * Cancel a queued order before lock-in and refund any reserved resources.
 */
export function cancelQueuedOrder(state, playerId, orderId) {
  const player = getPlayerById(state, playerId);
  if (!player || player.eliminated) {
    return { ok: false, error: 'Invalid player.' };
  }
  if (player.lockedInYear) {
    return { ok: false, error: 'Cannot cancel orders after locking in the year.' };
  }
  const idx = player.queuedOrders.findIndex((o) => o.id === orderId);
  if (idx === -1) {
    return { ok: false, error: 'Queued order not found.' };
  }
  const [removed] = player.queuedOrders.splice(idx, 1);
  if (removed.cost) {
    refundCost(player.resources, removed.cost);
  }
  return { ok: true, order: removed };
}

/**
 * Returns { lockedCount, totalSurvivors } for the current WEGO planning year.
 */
export function getLockedInProgress(state) {
  const survivors = state.players.filter((p) => !p.eliminated);
  const lockedCount = survivors.filter((p) => p.lockedInYear).length;
  return { lockedCount, totalSurvivors: survivors.length };
}

function computeUnitPower(units) {
  if (!units) return 0;
  return (
    (units.infantry || 0) * 1 +
    (units.archers || 0) * 1 +
    (units.cavalry || 0) * 1.5 +
    (units.siege || 0) * 2
  );
}

function splitMarchStack(from, dist) {
  if (dist === 2) {
    return {
      moving: { infantry: 0, archers: 0, cavalry: from.units.cavalry || 0, siege: 0 },
      remaining: {
        infantry: from.units.infantry || 0,
        archers: from.units.archers || 0,
        cavalry: 0,
        siege: from.units.siege || 0,
      },
    };
  }
  return {
    moving: {
      infantry: from.units.infantry || 0,
      archers: from.units.archers || 0,
      cavalry: from.units.cavalry || 0,
      siege: from.units.siege || 0,
    },
    remaining: emptyUnits(),
  };
}

function isMarchBlockedByWall(state, playerId, from, to) {
  const dist = hexDistance(from, to);
  if (dist === 1) {
    return isEdgeBlockedByEnemyWall(from, to, playerId) && (from.units.siege || 0) === 0;
  }
  if (dist === 2) {
    if ((from.units.cavalry || 0) <= 0) return false;
    const passableMids = getNeighborIds(from.q, from.r, state.tiles)
      .map((nid) => state.tiles[nid])
      .filter(
        (mid) =>
          hexDistance(mid, to) === 1 &&
          (!mid.ownerId || mid.ownerId === playerId) &&
          (!mid.unitOwnerId || mid.unitOwnerId === playerId) &&
          !isEdgeBlockedByEnemyWall(from, mid, playerId)
      );
    const unwalledMid = passableMids.find((mid) => !isEdgeBlockedByEnemyWall(mid, to, playerId));
    return !unwalledMid;
  }
  return false;
}

/**
 * Deterministically resolves all queued WEGO orders for the current Year in strict Phase A → B → C order:
 *   Phase A: Construction (Stone Walls first, then Outposts with contested-neutral bounce & refund)
 *   Phase B: Simultaneous Archer Bombardments (all rolls computed before applying losses)
 *   Phase C: Simultaneous Marches & Combat (Wall check → Head-on crossings → Shared destinations → Standard marches)
 * Then resets queues/locks, increments state.year, and triggers startYearRollAndHarvest (unless gameover).
 */
export function resolveSimultaneousYear(state) {
  if (state.phase !== 'playing') {
    return { ok: false, error: 'Game is not in active play.' };
  }

  // -------------------------------------------------------------------------
  // Phase A — Construction (Walls & Outposts)
  // -------------------------------------------------------------------------
  // A1: Stone Walls resolve first so they can block Phase C marches!
  for (const p of state.players) {
    if (p.eliminated) continue;
    for (const order of p.queuedOrders) {
      if (order.type !== 'wall') continue;
      const tile = state.tiles[order.hexId];
      if (tile && tile.ownerId === p.id && !tile.walls[order.edgeIndex]) {
        tile.walls[order.edgeIndex] = true;
        p.intelCards[order.hexId] = createIntelSnapshot(tile, state.year);
        addLog(
          state,
          `${p.name} fortified the ${AXIAL_DIRS[order.edgeIndex].name} edge of ${tile.label} with a Stone Wall.`
        );
      } else {
        refundCost(p.resources, order.cost);
      }
    }
  }

  // A2: Outposts grouped by target hexId (2+ players on same neutral hex bounce & refund)
  const outpostGroups = new Map();
  for (const p of state.players) {
    if (p.eliminated) continue;
    for (const order of p.queuedOrders) {
      if (order.type !== 'outpost') continue;
      if (!outpostGroups.has(order.hexId)) {
        outpostGroups.set(order.hexId, []);
      }
      outpostGroups.get(order.hexId).push({ player: p, order });
    }
  }

  for (const [hexId, entries] of outpostGroups.entries()) {
    const tile = state.tiles[hexId];
    if (!tile) {
      for (const e of entries) refundCost(e.player.resources, e.order.cost);
      continue;
    }

    if (entries.length >= 2) {
      for (const e of entries) {
        refundCost(e.player.resources, e.order.cost);
      }
      const names = entries.map((e) => e.player.name).join(' & ');
      addLog(
        state,
        `⚔ Contested Outpost at ${tile.label}: ${names} bounced and must secure it with troops or negotiate!`
      );
    } else {
      const { player, order } = entries[0];
      if (!tile.ownerId && (!tile.unitOwnerId || tile.unitOwnerId === player.id)) {
        tile.ownerId = player.id;
        tile.building = 'outpost';
        claimRelicIfPresent(state, player, tile);
        player.intelCards[hexId] = createIntelSnapshot(tile, state.year);
        if (hasSkill(player, 'construction', 3)) {
          refreshPassiveVisionIntel(state);
        }
        addLog(state, `${player.name} established an Outpost at ${tile.label}.`);
      } else {
        refundCost(player.resources, order.cost);
      }
    }
  }

  // -------------------------------------------------------------------------
  // Phase B — Simultaneous Archer Bombardments
  // -------------------------------------------------------------------------
  const bombardShots = [];
  for (const p of state.players) {
    if (p.eliminated) continue;
    for (const order of p.queuedOrders) {
      if (order.type !== 'bombard') continue;
      const from = state.tiles[order.fromHexId];
      const to = state.tiles[order.toHexId];
      if (!from || !to) continue;
      if (from.unitOwnerId !== p.id || (from.units.archers || 0) <= 0) continue;
      if (hexDistance(from, to) !== 1) continue;

      const enemyId =
        to.unitOwnerId && to.unitOwnerId !== p.id
          ? to.unitOwnerId
          : to.ownerId && to.ownerId !== p.id
            ? to.ownerId
            : null;
      if (!enemyId) continue;

      const defender = getPlayerById(state, enemyId);
      const atkRoll = roll2d6();
      const defRoll = roll2d6();
      const archerCount = from.units.archers;
      const defUnits = getTotalUnits(to.units);
      const atk = atkRoll.sum + archerCount * 2;
      const def = defRoll.sum + defUnits;
      const rawLosses = atk > def ? (atk - def >= 4 ? 2 : 1) : 0;

      bombardShots.push({
        player: p,
        defender,
        from,
        to,
        fromHexId: order.fromHexId,
        toHexId: order.toHexId,
        atkRoll,
        defRoll,
        archerCount,
        defUnits,
        atk,
        def,
        rawLosses,
      });
    }
  }

  for (const shot of bombardShots) {
    let actualLosses = 0;
    if (shot.rawLosses > 0) {
      actualLosses = applyUnitLosses(shot.to.units, shot.rawLosses, [
        'infantry',
        'archers',
        'cavalry',
        'siege',
      ]);
      if (getTotalUnits(shot.to.units) === 0) {
        shot.to.unitOwnerId = null;
      }
    }
    shot.from.bombardedThisYear = true;

    const summary = `Volley from ${shot.from.label} → ${shot.to.label}: ${shot.player.name} (${shot.atkRoll.sum} + ${shot.archerCount * 2} archers = ${shot.atk}) vs ${shot.defender ? shot.defender.name : 'Enemy'} (${shot.defRoll.sum} + ${shot.defUnits} garrison = ${shot.def}, walls bypassed)`;
    if (shot.atk > shot.def) {
      addLog(
        state,
        `🏹 ${summary} — ${actualLosses > 0 ? `${actualLosses} enemy unit(s) struck down!` : 'Garrison already empty!'}`
      );
    } else {
      addLog(state, `🏹 ${summary} — Arrows fell short of the garrison.`);
    }
  }

  for (const shot of bombardShots) {
    shot.player.intelCards[shot.toHexId] = createIntelSnapshot(shot.to, state.year);
    if (shot.defender) {
      shot.defender.intelCards[shot.toHexId] = createIntelSnapshot(shot.to, state.year);
      shot.defender.intelCards[shot.fromHexId] = createIntelSnapshot(shot.from, state.year);
    }
  }

  // -------------------------------------------------------------------------
  // Phase C — Simultaneous Marches & Combat
  // -------------------------------------------------------------------------
  const marchEntries = [];
  for (const p of state.players) {
    if (p.eliminated) continue;
    for (const order of p.queuedOrders) {
      if (order.type !== 'march') continue;
      const from = state.tiles[order.fromHexId];
      const to = state.tiles[order.toHexId];
      if (!from || !to) continue;
      if (from.unitOwnerId !== p.id || getTotalUnits(from.units) <= 0) continue;
      marchEntries.push({
        player: p,
        order,
        fromHexId: order.fromHexId,
        toHexId: order.toHexId,
        from,
        to,
        handled: false,
      });
    }
  }

  // C1: Wall Check First (catches walls freshly raised in Phase A!)
  for (const entry of marchEntries) {
    if (isMarchBlockedByWall(state, entry.player.id, entry.from, entry.to)) {
      entry.from.movedThisYear = true;
      entry.player.intelCards[entry.toHexId] = createIntelSnapshot(entry.to, state.year);
      addLog(
        state,
        `🧱 ${entry.player.name}'s march to ${entry.to.label} was blocked by a newly raised Stone Wall!`
      );
      entry.handled = true;
    }
  }

  // C2: Head-On Crossing (A → B while B → A between two different players)
  for (let i = 0; i < marchEntries.length; i++) {
    const e1 = marchEntries[i];
    if (e1.handled || e1.player.eliminated || state.phase === 'gameover') continue;

    for (let j = i + 1; j < marchEntries.length; j++) {
      const e2 = marchEntries[j];
      if (e2.handled || e2.player.eliminated) continue;
      if (e1.player.id === e2.player.id) continue;
      if (e1.fromHexId !== e2.toHexId || e1.toHexId !== e2.fromHexId) continue;

      if (
        e1.from.unitOwnerId !== e1.player.id ||
        getTotalUnits(e1.from.units) <= 0 ||
        e2.from.unitOwnerId !== e2.player.id ||
        getTotalUnits(e2.from.units) <= 0
      ) {
        continue;
      }

      const dist = hexDistance(e1.from, e1.to);
      const s1 = splitMarchStack(e1.from, dist);
      const s2 = splitMarchStack(e2.from, dist);

      const roll1 = roll2d6();
      const roll2 = roll2d6();
      const pwr1 = computeUnitPower(s1.moving);
      const pwr2 = computeUnitPower(s2.moving);
      const total1 = roll1.sum + pwr1;
      const total2 = roll2.sum + pwr2;

      const clashSummary = `Head-on border battle (${e1.from.label} ↔ ${e2.from.label}): ${e1.player.name} (${roll1.sum} + ${pwr1} = ${total1}) vs ${e2.player.name} (${roll2.sum} + ${pwr2} = ${total2})`;

      if (total1 === total2) {
        applyUnitLosses(s1.moving, 1);
        applyUnitLosses(s2.moving, 1);
        e1.from.units = {
          infantry: s1.remaining.infantry + s1.moving.infantry,
          archers: s1.remaining.archers + s1.moving.archers,
          cavalry: s1.remaining.cavalry + s1.moving.cavalry,
          siege: s1.remaining.siege + s1.moving.siege,
        };
        e2.from.units = {
          infantry: s2.remaining.infantry + s2.moving.infantry,
          archers: s2.remaining.archers + s2.moving.archers,
          cavalry: s2.remaining.cavalry + s2.moving.cavalry,
          siege: s2.remaining.siege + s2.moving.siege,
        };
        if (getTotalUnits(e1.from.units) === 0) e1.from.unitOwnerId = null;
        if (getTotalUnits(e2.from.units) === 0) e2.from.unitOwnerId = null;
        e1.from.movedThisYear = true;
        e2.from.movedThisYear = true;
        addLog(state, `⚔ ${clashSummary} — Stalemate! Both armies repulsed with losses.`);
      } else {
        const e1Won = total1 > total2;
        const winner = e1Won ? e1 : e2;
        const loser = e1Won ? e2 : e1;
        const wStack = e1Won ? s1 : s2;
        const lStack = e1Won ? s2 : s1;
        const margin = Math.abs(total1 - total2);

        const wCount = getTotalUnits(wStack.moving);
        const wLosses = margin >= 4 ? 0 : Math.min(wCount - 1, 1);
        applyUnitLosses(wStack.moving, wLosses);

        const lCount = getTotalUnits(lStack.moving);
        const lLosses = Math.max(1, Math.ceil(lCount / 2));
        applyUnitLosses(lStack.moving, lLosses);

        // Breach enemy wall if winner brought Siege across a walled edge
        if (dist === 1 && isEdgeBlockedByEnemyWall(winner.from, loser.from, winner.player.id)) {
          const dir = getDirectionIndex(winner.from, loser.from);
          const opp = oppositeDirection(dir);
          if (opp >= 0) loser.from.walls[opp] = false;
        }

        const wasCapital = Boolean(loser.from.isCapital);

        // Update winner's origin hex
        winner.from.units = wStack.remaining;
        if (getTotalUnits(wStack.remaining) === 0) {
          winner.from.unitOwnerId = null;
          winner.from.movedThisYear = true;
        }

        // Winner advances into loser's hex (capturing settlement/Capital if owned by loser)
        if (loser.from.ownerId && loser.from.ownerId !== winner.player.id) {
          loser.from.ownerId = winner.player.id;
        }
        loser.from.unitOwnerId = winner.player.id;
        loser.from.units = { ...wStack.moving };
        loser.from.movedThisYear = true;
        loser.from.bombardedThisYear = false;
        if (wasCapital) {
          loser.from.isCapital = false;
        }

        claimRelicIfPresent(state, winner.player, loser.from);
        if (hasSkill(winner.player, 'construction', 3)) {
          refreshPassiveVisionIntel(state);
        }

        addLog(
          state,
          `⚔ ${clashSummary} — ${winner.player.name} VICTORY and advanced into ${loser.from.label}!`
        );

        if (wasCapital) {
          eliminatePlayer(state, loser.player, winner.player);
        }
      }

      e1.player.intelCards[e1.fromHexId] = createIntelSnapshot(e1.from, state.year);
      e1.player.intelCards[e2.fromHexId] = createIntelSnapshot(e2.from, state.year);
      e2.player.intelCards[e1.fromHexId] = createIntelSnapshot(e1.from, state.year);
      e2.player.intelCards[e2.fromHexId] = createIntelSnapshot(e2.from, state.year);

      e1.handled = true;
      e2.handled = true;
      break;
    }
  }

  // C3: Shared Destination (A → C and B → C by 2+ different players)
  const destGroups = new Map();
  for (const entry of marchEntries) {
    if (entry.handled || entry.player.eliminated) continue;
    if (!destGroups.has(entry.toHexId)) {
      destGroups.set(entry.toHexId, []);
    }
    destGroups.get(entry.toHexId).push(entry);
  }

  for (const [toHexId, group] of destGroups.entries()) {
    if (state.phase === 'gameover') break;
    const activeEntries = group.filter(
      (e) =>
        !e.handled &&
        !e.player.eliminated &&
        e.from.unitOwnerId === e.player.id &&
        getTotalUnits(e.from.units) > 0 &&
        !e.from.movedThisYear
    );
    const distinctPlayers = new Set(activeEntries.map((e) => e.player.id));
    if (distinctPlayers.size < 2) continue;

    const toTile = state.tiles[toHexId];
    const contenders = activeEntries.map((entry) => {
      const dist = hexDistance(entry.from, toTile);
      const stack = splitMarchStack(entry.from, dist);
      const roll = roll2d6();
      const power = computeUnitPower(stack.moving);
      return {
        entry,
        stack,
        roll,
        power,
        total: roll.sum + power,
      };
    });

    contenders.sort((a, b) => b.total - a.total);
    const topScore = contenders[0].total;
    const secondScore = contenders[1].total;
    const scoreText = contenders
      .map((c) => `${c.entry.player.name} (${c.roll.sum} + ${c.power} = ${c.total})`)
      .join(' vs ');

    if (topScore === secondScore) {
      // Exact tie at the top: all converging armies take losses and bounce back
      for (const c of contenders) {
        const count = getTotalUnits(c.stack.moving);
        const loss = c.total === topScore ? 1 : Math.max(1, Math.ceil(count / 2));
        applyUnitLosses(c.stack.moving, loss);
        c.entry.from.units = {
          infantry: c.stack.remaining.infantry + c.stack.moving.infantry,
          archers: c.stack.remaining.archers + c.stack.moving.archers,
          cavalry: c.stack.remaining.cavalry + c.stack.moving.cavalry,
          siege: c.stack.remaining.siege + c.stack.moving.siege,
        };
        if (getTotalUnits(c.entry.from.units) === 0) c.entry.from.unitOwnerId = null;
        c.entry.from.movedThisYear = true;
        c.entry.player.intelCards[toHexId] = createIntelSnapshot(toTile, state.year);
        c.entry.handled = true;
      }
      addLog(
        state,
        `⚔ Converging clash at ${toTile.label}: ${scoreText} — Stalemate! All armies repulsed.`
      );
    } else {
      const winner = contenders[0];
      const losers = contenders.slice(1);
      const margin = topScore - secondScore;

      // Apply clash losses to winner's moving stack (leaves >= 1 survivor)
      const wCount = getTotalUnits(winner.stack.moving);
      const wLosses = margin >= 4 ? 0 : Math.min(wCount - 1, 1);
      applyUnitLosses(winner.stack.moving, wLosses);
      winner.entry.from.units = {
        infantry: winner.stack.remaining.infantry + winner.stack.moving.infantry,
        archers: winner.stack.remaining.archers + winner.stack.moving.archers,
        cavalry: winner.stack.remaining.cavalry + winner.stack.moving.cavalry,
        siege: winner.stack.remaining.siege + winner.stack.moving.siege,
      };

      // Bounce all losing contenders back to their origins with losses
      for (const l of losers) {
        const lCount = getTotalUnits(l.stack.moving);
        const lLosses = Math.max(1, Math.ceil(lCount / 2));
        applyUnitLosses(l.stack.moving, lLosses);
        l.entry.from.units = {
          infantry: l.stack.remaining.infantry + l.stack.moving.infantry,
          archers: l.stack.remaining.archers + l.stack.moving.archers,
          cavalry: l.stack.remaining.cavalry + l.stack.moving.cavalry,
          siege: l.stack.remaining.siege + l.stack.moving.siege,
        };
        if (getTotalUnits(l.entry.from.units) === 0) l.entry.from.unitOwnerId = null;
        l.entry.from.movedThisYear = true;
        l.entry.handled = true;
      }

      addLog(
        state,
        `⚔ Converging clash at ${toTile.label}: ${scoreText} — ${winner.entry.player.name} won the field!`
      );

      // Winner completes their arrival onto toHexId (handling neutral occupy, defender combat, Capital capture, etc.)
      marchArmy(state, winner.entry.player.id, winner.entry.fromHexId, toHexId);
      winner.entry.handled = true;

      for (const l of losers) {
        l.entry.player.intelCards[toHexId] = createIntelSnapshot(toTile, state.year);
      }
    }
  }

  // C4: Standard Marches (remaining unhandled marches)
  for (const entry of marchEntries) {
    if (entry.handled || entry.player.eliminated || state.phase === 'gameover') continue;
    if (
      entry.from.unitOwnerId !== entry.player.id ||
      getTotalUnits(entry.from.units) <= 0 ||
      entry.from.movedThisYear
    ) {
      entry.handled = true;
      continue;
    }
    marchArmy(state, entry.player.id, entry.fromHexId, entry.toHexId);
    entry.handled = true;
  }

  // -------------------------------------------------------------------------
  // Finish Year — Reset queues/locks & advance Year
  // -------------------------------------------------------------------------
  for (const p of state.players) {
    p.queuedOrders = [];
    p.lockedInYear = false;
  }

  if (state.phase !== 'gameover') {
    state.year += 1;
    const firstSurvivorIdx = state.players.findIndex((p) => !p.eliminated);
    state.activePlayerIndex = firstSurvivorIdx >= 0 ? firstSurvivorIdx : 0;
    startYearRollAndHarvest(state);
  }

  return { ok: true, year: state.year, phase: state.phase };
}

/**
 * Lock in playerId's queued orders for the current WEGO planning Year.
 * When the final surviving House locks in, automatically calls resolveSimultaneousYear(state).
 */
export function lockInYearOrders(state, playerId) {
  if (state.phase !== 'playing') {
    return { ok: false, error: 'Game is not in active play.' };
  }
  const player = getPlayerById(state, playerId);
  if (!player || player.eliminated) {
    return { ok: false, error: 'Invalid player.' };
  }

  player.lockedInYear = true;

  const allLocked = state.players.every((p) => p.eliminated || p.lockedInYear);
  if (allLocked) {
    resolveSimultaneousYear(state);
    if (state.phase !== 'gameover') {
      state.awaitingHandoff = Boolean(state.privacyCurtainEnabled);
    }
    return { ok: true, resolvedYear: true };
  }

  const total = state.players.length;
  for (let step = 1; step <= total; step++) {
    const candidate = (state.activePlayerIndex + step) % total;
    const p = state.players[candidate];
    if (!p.eliminated && !p.lockedInYear) {
      state.activePlayerIndex = candidate;
      break;
    }
  }
  state.awaitingHandoff = Boolean(state.privacyCurtainEnabled);
  return { ok: true, resolvedYear: false };
}

/**
 * Undo a player's WEGO Year lock-in before the final surviving House locks in.
 */
export function unlockYearOrders(state, playerId) {
  if (state.phase !== 'playing') {
    return { ok: false, error: 'Game is not in active play.' };
  }
  const player = getPlayerById(state, playerId);
  if (!player || player.eliminated) {
    return { ok: false, error: 'Invalid player.' };
  }
  if (!player.lockedInYear) {
    return { ok: false, error: 'Orders are not locked in for this year.' };
  }

  player.lockedInYear = false;
  return { ok: true };
}
