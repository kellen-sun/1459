import { generateMap } from './mapGen.js';
import { hexDistance } from './hex.js';
import { SKILL_BRANCHES } from './skillTree.js';

export const START_YEAR = 1459;

export const HOUSE_PRESETS = [
  { id: 'p1', name: 'House Crimson', color: '#a82c24' },
  { id: 'p2', name: 'House Azure', color: '#27598f' },
  { id: 'p3', name: 'House Emerald', color: '#2e7346' },
  { id: 'p4', name: 'House Amber', color: '#b57b1b' },
];

/** @type {Record<import('./types.d.ts').UnitType, import('./types.d.ts').Resources>} */
export const UNIT_COSTS = {
  infantry: { food: 2, wood: 0, stone: 0 },
  archers: { food: 1, wood: 1, stone: 0 },
  cavalry: { food: 2, wood: 1, stone: 0 },
  siege: { food: 0, wood: 2, stone: 2 },
};

/** @type {Record<'outpost' | 'city' | 'wallEdge', import('./types.d.ts').Resources>} */
export const BUILD_COSTS = {
  outpost: { food: 1, wood: 1, stone: 0 },
  city: { food: 0, wood: 2, stone: 2 },
  wallEdge: { food: 0, wood: 0, stone: 1 },
};

/** @type {import('./types.d.ts').ResourceType[]} */
export const VALID_RESOURCES = ['food', 'wood', 'stone'];

/**
 * @param {import('./types.d.ts').Resources | null | undefined} resources
 * @param {Partial<import('./types.d.ts').Resources> | null | undefined} cost
 */
export function refundCost(resources, cost) {
  if (!resources || !cost) return;
  resources.food += cost.food || 0;
  resources.wood += cost.wood || 0;
  resources.stone += cost.stone || 0;
}

/**
 * @param {import('./types.d.ts').UnitRoster | null | undefined} units
 * @returns {number}
 */
export function getTotalUnits(units) {
  if (!units) return 0;
  return (units.infantry || 0) + (units.archers || 0) + (units.cavalry || 0) + (units.siege || 0);
}

/**
 * @param {boolean[] | null | undefined} walls
 * @returns {number}
 */
export function getWallCount(walls) {
  if (!Array.isArray(walls)) return 0;
  return walls.filter(Boolean).length;
}

/**
 * @returns {import('./types.d.ts').UnitRoster}
 */
export function emptyUnits() {
  return { infantry: 0, archers: 0, cavalry: 0, siege: 0 };
}

/**
 * @returns {import('./types.d.ts').DiceRoll}
 */
export function roll2d6() {
  const d1 = Math.floor(Math.random() * 6) + 1;
  const d2 = Math.floor(Math.random() * 6) + 1;
  return { d1, d2, sum: d1 + d2 };
}

/**
 * @param {import('./types.d.ts').HexTile} tile
 * @param {number} year
 * @returns {import('./types.d.ts').IntelCard}
 */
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

/**
 * @param {number} [playerCount]
 * @returns {import('./types.d.ts').GameState}
 */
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

/**
 * @param {import('./types.d.ts').GameState} state
 * @returns {import('./types.d.ts').PlayerState | undefined}
 */
export function getActivePlayer(state) {
  return state.players[state.activePlayerIndex];
}

/**
 * @param {import('./types.d.ts').GameState} state
 * @param {string | null | undefined} playerId
 * @returns {import('./types.d.ts').PlayerState | null}
 */
export function getPlayerById(state, playerId) {
  if (!playerId) return null;
  return state.players.find((p) => p.id === playerId) || null;
}

/**
 * @param {import('./types.d.ts').GameState} state
 * @param {string} text
 */
export function addLog(state, text) {
  state.log.unshift({ year: state.year, text });
  if (state.log.length > 80) state.log.pop();
}

/**
 * @param {import('./types.d.ts').GameState} state
 * @param {string} playerId
 * @returns {import('./types.d.ts').HexTile[]}
 */
export function getOwnedTiles(state, playerId) {
  return Object.values(state.tiles).filter((t) => t.ownerId === playerId);
}

/**
 * Minimum hex distance from any hex owned OR unit-occupied by playerId to targetHexId.
 * @param {import('./types.d.ts').GameState} state
 * @param {string} playerId
 * @param {string} targetHexId
 * @returns {number}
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
 * Claim a Relic on a tile if unclaimed, immediately unlocking its entire Skill Tree branch.
 * @param {import('./types.d.ts').GameState} state
 * @param {import('./types.d.ts').PlayerState} player
 * @param {import('./types.d.ts').HexTile} tile
 * @param {((state: import('./types.d.ts').GameState) => void) | null} [onRefreshVision]
 */
export function claimRelicIfPresent(state, player, tile, onRefreshVision = null) {
  if (tile.relic && !tile.relic.claimed) {
    tile.relic.claimed = true;
    const branchId = tile.relic.branchId;
    const branch = SKILL_BRANCHES[branchId];
    if (branch) {
      player.skills[branchId] = branch.tiers.length; // Full branch unlocked for free!
      player.relicsClaimed.push(tile.relic.name);
      if (branchId === 'construction' && typeof onRefreshVision === 'function') {
        onRefreshVision(state);
      }
      addLog(
        state,
        `✦ ${player.name} claimed the ${tile.relic.name} at ${tile.label}, mastering the entire ${branch.name} tree!`
      );
    }
  }
}
