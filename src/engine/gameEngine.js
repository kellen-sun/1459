import { generateMap } from './mapGen.js';
import { getNeighborIds, hexDistance } from './hex.js';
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

export const BUILD_COSTS = {
  city: { food: 0, wood: 2, stone: 2 },
  wall: { food: 0, wood: 0, stone: 2 },
  army: { food: 2, wood: 0, stone: 0 },
};

let nextTradeId = 1;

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
    richness: tile.richness,
    diceNumber: tile.diceNumber,
    baseYield: tile.baseYield,
    relic: tile.relic ? { ...tile.relic } : null,
    ownerId: tile.ownerId,
    building: tile.building,
    hasWall: tile.hasWall,
    army: tile.army,
  };
}

export function createInitialState(playerCount = 4) {
  const count = Math.max(2, Math.min(4, playerCount));
  const tiles = generateMap();
  const players = HOUSE_PRESETS.slice(0, count).map((preset) => ({
    ...preset,
    eliminated: false,
    capitalHexId: null,
    resources: { food: 4, wood: 3, stone: 3 },
    skills: {
      economy: 0,
      fortification: 0,
      warfare: 0,
      falconry: 0,
    },
    relicsClaimed: [],
    draftScoutedIds: [],
    draftRankedIds: [],
    draftResultNote: null,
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
        text: `Anno Domini ${START_YEAR}. ${count} Houses embark into the shrouded frontier. Draft Phase: Scout 5 hexes, then secretly rank your top 3 Capital choices.`,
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
 * Minimum hex distance from a player's owned territory to target hex.
 */
export function getMinDistanceToTerritory(state, playerId, targetHexId) {
  const target = state.tiles[targetHexId];
  if (!target) return 99;
  const owned = getOwnedTiles(state, playerId);
  if (owned.length === 0) return 1;
  let best = 99;
  for (const t of owned) {
    const d = hexDistance(t, target);
    if (d < best) best = d;
  }
  return best;
}

/**
 * Computes Food cost to send a Scout Bird to targetHexId.
 */
export function getScoutCost(state, playerId, targetHexId) {
  const player = getPlayerById(state, playerId);
  if (!player) return 99;
  if (hasSkill(player, 'falconry', 3)) {
    return 1; // Master Cartographer: flat 1 Food
  }
  const dist = getMinDistanceToTerritory(state, playerId, targetHexId);
  const penaltyReduction = hasSkill(player, 'falconry', 1) ? 1 : 0;
  return Math.max(1, 1 + Math.max(0, dist - 1 - penaltyReduction));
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
    tile.building = 'capital';
    tile.army = 2;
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

  addLog(
    state,
    `All Houses simultaneously founded their Capitals across the shrouded frontier. Year ${state.year} begins!`
  );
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
  }

  // Reset army movement flags & harvest matching tiles
  for (const tile of Object.values(state.tiles)) {
    tile.armyMovedThisYear = false;
    if (!tile.ownerId || tile.resource === 'none' || !tile.diceNumber) continue;

    const owner = getPlayerById(state, tile.ownerId);
    if (!owner || owner.eliminated) continue;

    const isCityOrCap = tile.building === 'city' || tile.building === 'capital';
    const exactMatch = tile.diceNumber === roll.sum;
    const grandCharterMatch =
      isCityOrCap &&
      hasSkill(owner, 'economy', 3) &&
      Math.abs(tile.diceNumber - roll.sum) === 1;

    if (exactMatch || grandCharterMatch) {
      let amount = tile.baseYield;
      if (isCityOrCap) {
        amount *= 2;
        if (hasSkill(owner, 'economy', 2)) amount += 1;
      }
      owner.resources[tile.resource] += amount;
      gainsByPlayer[owner.id][tile.resource] += amount;
    }
  }

  // Capital baseline drip: +1 Food (or capital resource if not none) so players always have agency
  for (const p of state.players) {
    if (p.eliminated || !p.capitalHexId) continue;
    const capTile = state.tiles[p.capitalHexId];
    const dripRes = capTile && capTile.resource !== 'none' ? capTile.resource : 'food';
    p.resources[dripRes] += 1;
    gainsByPlayer[p.id][dripRes] += 1;
  }

  addLog(
    state,
    `Year ${state.year} Roll: [${roll.d1}] + [${roll.d2}] = ${roll.sum}. All realms harvest matching tiles.`
  );
  return { roll, gainsByPlayer };
}

/**
 * Send a Scout Bird to reveal any hex and stamp a fresh Hexagon Intel Card with the current year.
 */
export function sendScoutBird(state, playerId, hexId) {
  if (state.phase !== 'playing') return { ok: false, error: 'Game is not in active play.' };
  const player = getPlayerById(state, playerId);
  const tile = state.tiles[hexId];
  if (!player || !tile) return { ok: false, error: 'Invalid target.' };

  const cost = getScoutCost(state, playerId, hexId);
  if (player.resources.food < cost) {
    return { ok: false, error: `Need ${cost} Food to send a Scout Bird to ${tile.label}.` };
  }

  player.resources.food -= cost;
  player.intelCards[hexId] = createIntelSnapshot(tile, state.year);
  const revealedLabels = [tile.label];

  // Falconry Tier 2: Keen Eyes reveals 1 random adjacent hex for free
  if (hasSkill(player, 'falconry', 2)) {
    const neighbors = getNeighborIds(tile.q, tile.r, state.tiles);
    const unrevealed = neighbors.filter(
      (nid) => !player.intelCards[nid] || player.intelCards[nid].observedYear < state.year
    );
    const bonusPool = unrevealed.length > 0 ? unrevealed : neighbors;
    if (bonusPool.length > 0) {
      const bonusId = bonusPool[Math.floor(Math.random() * bonusPool.length)];
      const bonusTile = state.tiles[bonusId];
      player.intelCards[bonusId] = createIntelSnapshot(bonusTile, state.year);
      revealedLabels.push(bonusTile.label);
    }
  }

  addLog(
    state,
    `${player.name} dispatched a Scout Bird (${cost} Food) and charted ${revealedLabels.join(' & ')}.`
  );
  return { ok: true, revealedLabels };
}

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
    player.skills[branchId] = 3; // Full branch unlocked for free!
    player.relicsClaimed.push(tile.relic.name);
    addLog(
      state,
      `✦ ${player.name} claimed the ${tile.relic.name} at ${tile.label}, mastering the entire ${SKILL_BRANCHES[branchId].name} tree!`
    );
  }
}

/**
 * Build a City on an owned hex (requires Economy Tier 1).
 */
export function buildCity(state, playerId, hexId) {
  const player = getPlayerById(state, playerId);
  const tile = state.tiles[hexId];
  if (!player || !tile || tile.ownerId !== playerId) {
    return { ok: false, error: 'Must own this hex.' };
  }
  if (!hasSkill(player, 'economy', 1)) {
    return { ok: false, error: 'Unlock Settlers Charter (Economy Tier 1) first.' };
  }
  if (tile.building) {
    return { ok: false, error: 'This hex already has a settlement.' };
  }
  if (!canAfford(player.resources, BUILD_COSTS.city)) {
    return { ok: false, error: 'Need 2 Wood and 2 Stone to build a City.' };
  }

  deductCost(player.resources, BUILD_COSTS.city);
  tile.building = 'city';
  player.intelCards[hexId] = createIntelSnapshot(tile, state.year);
  addLog(state, `${player.name} founded a City at ${tile.label}.`);
  return { ok: true };
}

/**
 * Build a Wall on an owned hex (requires Fortification Tier 1).
 */
export function buildWall(state, playerId, hexId) {
  const player = getPlayerById(state, playerId);
  const tile = state.tiles[hexId];
  if (!player || !tile || tile.ownerId !== playerId) {
    return { ok: false, error: 'Must own this hex.' };
  }
  if (!hasSkill(player, 'fortification', 1)) {
    return { ok: false, error: 'Unlock Stone Walls (Fortification Tier 1) first.' };
  }
  if (tile.hasWall) {
    return { ok: false, error: 'Wall already built here.' };
  }
  if (!canAfford(player.resources, BUILD_COSTS.wall)) {
    return { ok: false, error: 'Need 2 Stone to fortify with Walls.' };
  }

  deductCost(player.resources, BUILD_COSTS.wall);
  tile.hasWall = true;
  player.intelCards[hexId] = createIntelSnapshot(tile, state.year);
  addLog(state, `${player.name} raised Stone Walls at ${tile.label}.`);
  return { ok: true };
}

/**
 * Recruit army strength on an owned hex (2 Food -> +1 strength, or +2 with Warfare Tier 1).
 */
export function recruitArmy(state, playerId, hexId) {
  const player = getPlayerById(state, playerId);
  const tile = state.tiles[hexId];
  if (!player || !tile || tile.ownerId !== playerId) {
    return { ok: false, error: 'Must own this hex.' };
  }
  if (!canAfford(player.resources, BUILD_COSTS.army)) {
    return { ok: false, error: 'Need 2 Food to recruit troops.' };
  }

  deductCost(player.resources, BUILD_COSTS.army);
  const gain = hasSkill(player, 'warfare', 1) ? 2 : 1;
  tile.army += gain;
  player.intelCards[hexId] = createIntelSnapshot(tile, state.year);
  addLog(state, `${player.name} recruited +${gain} army at ${tile.label} (now ${tile.army}).`);
  return { ok: true, gain };
}

/**
 * March an army from fromHexId to an adjacent toHexId.
 * Handles peaceful expansion, Relic capture, and 2d6 combat with adjacency modifiers.
 */
export function marchArmy(state, playerId, fromHexId, toHexId) {
  if (state.phase !== 'playing') return { ok: false, error: 'Not in active play.' };
  const player = getPlayerById(state, playerId);
  const from = state.tiles[fromHexId];
  const to = state.tiles[toHexId];

  if (!player || !from || !to) return { ok: false, error: 'Invalid hexes.' };
  if (from.ownerId !== playerId || from.army <= 0) {
    return { ok: false, error: 'No army available on source hex.' };
  }
  if (from.armyMovedThisYear) {
    return { ok: false, error: 'This army has already marched this year.' };
  }
  if (hexDistance(from, to) !== 1) {
    return { ok: false, error: 'Armies can only march to adjacent hexes.' };
  }

  // Case 1: Friendly hex -> merge armies
  if (to.ownerId === playerId) {
    to.army += from.army;
    from.army = 0;
    to.armyMovedThisYear = true;
    player.intelCards[toHexId] = createIntelSnapshot(to, state.year);
    player.intelCards[fromHexId] = createIntelSnapshot(from, state.year);
    addLog(state, `${player.name} marched army from ${from.label} to reinforce ${to.label}.`);
    return { ok: true, outcome: 'reinforce' };
  }

  // Case 2: Neutral hex -> claim territory & reveal fresh intel
  if (!to.ownerId) {
    to.ownerId = playerId;
    to.army = from.army;
    from.army = 0;
    to.armyMovedThisYear = true;
    claimRelicIfPresent(state, player, to);
    player.intelCards[toHexId] = createIntelSnapshot(to, state.year);
    player.intelCards[fromHexId] = createIntelSnapshot(from, state.year);
    addLog(state, `${player.name} marched into uncharted ${to.label} and claimed it.`);
    return { ok: true, outcome: 'claim' };
  }

  // Case 3: Enemy hex -> 2d6 Combat!
  const defender = getPlayerById(state, to.ownerId);
  const atkRoll = roll2d6();
  const defRoll = roll2d6();

  // Flanking: count other adjacent friendly hexes with armies
  const toNeighbors = getNeighborIds(to.q, to.r, state.tiles);
  const flankingArmies = toNeighbors.filter(
    (nid) => nid !== fromHexId && state.tiles[nid].ownerId === playerId && state.tiles[nid].army > 0
  ).length;
  const flankBonusPerArmy = hasSkill(player, 'warfare', 2) ? 2 : 1;
  const atkBonus = flankingArmies * flankBonusPerArmy;

  // Defense bonuses: Wall (+2), Capital (+2), Watchtowers (+1 per adjacent walled friendly hex), Citadel (+3)
  let rawDefBonus = 0;
  if (to.hasWall) rawDefBonus += 2;
  if (to.building === 'capital') rawDefBonus += 2;
  if (hasSkill(defender, 'fortification', 2)) {
    const adjacentWalls = toNeighbors.filter(
      (nid) => state.tiles[nid].ownerId === defender.id && state.tiles[nid].hasWall
    ).length;
    rawDefBonus += adjacentWalls;
  }
  if (
    hasSkill(defender, 'fortification', 3) &&
    (to.building === 'capital' || (to.building === 'city' && to.hasWall))
  ) {
    rawDefBonus += 3;
  }

  // Siegecraft ignores up to 2 points of enemy fortification defense
  const siegeNegation = hasSkill(player, 'warfare', 3) ? Math.min(2, rawDefBonus) : 0;
  const defBonus = Math.max(0, rawDefBonus - siegeNegation);

  const atkTotal = atkRoll.sum + from.army + atkBonus;
  const defTotal = defRoll.sum + to.army + defBonus;

  const summary = `Battle at ${to.label}: ${player.name} (${atkRoll.sum} + ${from.army} army + ${atkBonus} flank = ${atkTotal}) vs ${defender.name} (${defRoll.sum} + ${to.army} army + ${defBonus} def = ${defTotal})`;

  if (atkTotal > defTotal) {
    // Attacker wins!
    const margin = atkTotal - defTotal;
    const atkLosses = margin >= 4 ? 0 : Math.min(from.army - 1, 1);
    const survivors = Math.max(1, from.army - atkLosses);
    const wasCapital = to.building === 'capital';

    from.army = 0;
    to.ownerId = playerId;
    to.army = survivors;
    to.armyMovedThisYear = true;
    if (wasCapital) {
      to.building = 'city';
    }

    claimRelicIfPresent(state, player, to);
    player.intelCards[toHexId] = createIntelSnapshot(to, state.year);
    defender.intelCards[toHexId] = createIntelSnapshot(to, state.year);
    addLog(state, `⚔ ${summary} — ${player.name} VICTORY! (${survivors} survived)`);

    if (wasCapital) {
      eliminatePlayer(state, defender, player);
    }
    return { ok: true, outcome: 'victory', summary };
  } else {
    // Defender holds!
    const atkLosses = Math.max(1, Math.ceil(from.army / 2));
    const defLosses = to.army > 0 && defTotal - atkTotal <= 2 ? 1 : 0;
    from.army = Math.max(0, from.army - atkLosses);
    from.armyMovedThisYear = true;
    to.army = Math.max(0, to.army - defLosses);

    player.intelCards[toHexId] = createIntelSnapshot(to, state.year);
    defender.intelCards[fromHexId] = createIntelSnapshot(from, state.year);
    addLog(state, `🛡 ${summary} — ${defender.name} HELD! (Attacker lost ${atkLosses})`);
    return { ok: true, outcome: 'defeat', summary };
  }
}

function eliminatePlayer(state, loser, conqueror) {
  loser.eliminated = true;
  loser.capitalHexId = null;

  // Remaining non-captured tiles of the eliminated player become neutral
  for (const tile of Object.values(state.tiles)) {
    if (tile.ownerId === loser.id) {
      tile.ownerId = null;
      tile.army = 0;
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
        to.intelCards[meta.hexId] = { ...card };
      }
    }
  }
  for (const meta of trade.requestIntelMeta) {
    const card = to.intelCards[meta.hexId];
    if (card) {
      const existing = from.intelCards[meta.hexId];
      if (!existing || card.observedYear >= existing.observedYear) {
        from.intelCards[meta.hexId] = { ...card };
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
