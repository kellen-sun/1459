import { AXIAL_DIRS, getNeighborIds } from './hex.js';
import {
  SKILL_BRANCHES,
  hasSkill,
  getNextTierNode,
  canAfford,
  deductCost,
} from './skillTree.js';
import {
  addLog,
  BUILD_COSTS,
  claimRelicIfPresent,
  createIntelSnapshot,
  getPlayerById,
  getTotalUnits,
  roll2d6,
  UNIT_COSTS,
  VALID_RESOURCES,
} from './state.js';
import { refreshPassiveVisionIntel } from './vision.js';

/**
 * Rolls 2d6 for the current Year and distributes resource harvests to all surviving players.
 * @param {import('./types.d.ts').GameState} state
 * @returns {{ roll: import('./types.d.ts').DiceRoll; gainsByPlayer: Record<string, import('./types.d.ts').Resources> }}
 */
export function startYearRollAndHarvest(state) {
  const roll = roll2d6();
  state.lastRoll = roll;

  /** @type {Record<string, import('./types.d.ts').Resources>} */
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
 * @param {import('./types.d.ts').GameState} state
 * @param {string} playerId
 * @param {import('./types.d.ts').ResourceType} resource
 * @returns {import('./types.d.ts').ActionResult<{ resource: import('./types.d.ts').ResourceType }>}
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
 * @param {import('./types.d.ts').GameState} state
 * @param {string} playerId
 * @param {import('./types.d.ts').ResourceType} giveResource
 * @param {import('./types.d.ts').ResourceType} getResource
 * @returns {import('./types.d.ts').ActionResult<{ giveResource: import('./types.d.ts').ResourceType; getResource: import('./types.d.ts').ResourceType }>}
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
 * Unlock the next tier in a Skill Tree branch.
 * @param {import('./types.d.ts').GameState} state
 * @param {string} playerId
 * @param {import('./types.d.ts').BranchId} branchId
 * @returns {import('./types.d.ts').ActionResult<{ node: import('./types.d.ts').SkillTierNode }>}
 */
export function unlockSkillTier(state, playerId, branchId) {
  if (state.phase !== 'playing') return { ok: false, error: 'Not in active play.' };
  const player = getPlayerById(state, playerId);
  if (!player || player.eliminated) return { ok: false, error: 'Invalid player.' };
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
 * Build an Outpost on an adjacent neutral hex that the player holds an Intel Card for (1 Food, 1 Wood).
 * @param {import('./types.d.ts').GameState} state
 * @param {string} playerId
 * @param {string} hexId
 * @returns {import('./types.d.ts').ActionResult}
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
  claimRelicIfPresent(state, player, tile, refreshPassiveVisionIntel);
  player.intelCards[hexId] = createIntelSnapshot(tile, state.year);
  if (hasSkill(player, 'construction', 3)) {
    refreshPassiveVisionIntel(state);
  }
  addLog(state, `${player.name} established an Outpost at ${tile.label}.`);
  return { ok: true };
}

/**
 * Upgrade an owned Outpost (including your Capital) into a City (requires Construction Tier 2, 2 Wood + 2 Stone).
 * @param {import('./types.d.ts').GameState} state
 * @param {string} playerId
 * @param {string} hexId
 * @returns {import('./types.d.ts').ActionResult}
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
 * @param {import('./types.d.ts').GameState} state
 * @param {string} playerId
 * @param {string} hexId
 * @param {number} edgeIndex
 * @returns {import('./types.d.ts').ActionResult<{ edgeIndex: number }>}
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
 * @param {import('./types.d.ts').GameState} state
 * @param {string} playerId
 * @param {string} hexId
 * @param {import('./types.d.ts').UnitType} unitType
 * @returns {import('./types.d.ts').ActionResult<{ unitType: import('./types.d.ts').UnitType; count: number }>}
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
