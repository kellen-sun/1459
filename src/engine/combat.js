import {
  AXIAL_DIRS,
  getDirectionIndex,
  getNeighborIds,
  hexDistance,
  oppositeDirection,
} from './hex.js';
import { hasSkill } from './skillTree.js';
import {
  addLog,
  claimRelicIfPresent,
  createIntelSnapshot,
  emptyUnits,
  getPlayerById,
  getTotalUnits,
  roll2d6,
} from './state.js';
import { refreshPassiveVisionIntel } from './vision.js';

/**
 * @param {import('./types.d.ts').UnitRoster} units
 * @param {number} count
 * @param {import('./types.d.ts').UnitType[]} [order]
 * @returns {number}
 */
export function applyUnitLosses(units, count, order = ['infantry', 'cavalry', 'archers', 'siege']) {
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

/**
 * @param {import('./types.d.ts').UnitRoster | null | undefined} units
 * @returns {number}
 */
export function computeUnitPower(units) {
  if (!units) return 0;
  return (
    (units.infantry || 0) * 1 +
    (units.archers || 0) * 1 +
    (units.cavalry || 0) * 1.5 +
    (units.siege || 0) * 2
  );
}

/**
 * @param {import('./types.d.ts').HexTile} from
 * @param {number} dist
 * @returns {{ moving: import('./types.d.ts').UnitRoster; remaining: import('./types.d.ts').UnitRoster }}
 */
export function splitMarchStack(from, dist) {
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

/**
 * @param {import('./types.d.ts').GameState} state
 * @param {string} playerId
 * @param {import('./types.d.ts').HexTile} from
 * @param {import('./types.d.ts').HexTile} to
 * @returns {boolean}
 */
export function isMarchBlockedByWall(state, playerId, from, to) {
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
 * Returns true if moving from fromTile into adjacent toTile crosses an enemy hard-block Stone Wall
 * on toTile's edge facing fromTile.
 * @param {import('./types.d.ts').HexTile | null | undefined} fromTile
 * @param {import('./types.d.ts').HexTile | null | undefined} toTile
 * @param {string} playerId
 * @returns {boolean}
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
 * @param {import('./types.d.ts').GameState} state
 * @param {string} playerId
 * @param {string} fromHexId
 * @returns {{ moveTargets: string[]; bombardTargets: string[] }}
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
 * @param {import('./types.d.ts').GameState} state
 * @param {string} playerId
 * @param {string} fromHexId
 * @param {string} toHexId
 * @returns {import('./types.d.ts').ActionResult<{ hit: boolean; losses: number; summary: string }>}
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
 * @param {import('./types.d.ts').GameState} state
 * @param {string} playerId
 * @param {string} fromHexId
 * @param {string} toHexId
 * @returns {import('./types.d.ts').ActionResult<{ outcome: 'reinforce' | 'occupy' | 'victory' | 'defeat'; hitWall?: boolean; wallBreached?: boolean; summary?: string }>}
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
    claimRelicIfPresent(state, player, to, refreshPassiveVisionIntel);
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

  const unitPower = computeUnitPower(moving);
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

    claimRelicIfPresent(state, player, to, refreshPassiveVisionIntel);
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

/**
 * @param {import('./types.d.ts').GameState} state
 * @param {import('./types.d.ts').PlayerState} loser
 * @param {import('./types.d.ts').PlayerState} conqueror
 */
export function eliminatePlayer(state, loser, conqueror) {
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
