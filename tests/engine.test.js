/**
 * Automated Engine Verification Suite for 1459
 * Zero-dependency ES module test suite runnable via:
 *   /System/Library/Frameworks/JavaScriptCore.framework/Versions/A/Helpers/jsc -m tests/engine.test.js
 *   node tests/engine.test.js
 */

import {
  AXIAL_DIRS,
  MAP_RADIUS,
  axialToPixel,
  generateHexCoords,
  getDirectionIndex,
  getNeighborIds,
  getVertexTriangleHexIds,
  hexDistance,
  hexEdgeSegment,
  hexKey,
  oppositeDirection,
} from '../src/engine/hex.js';

import { generateMap } from '../src/engine/mapGen.js';

import {
  BRANCH_LIST,
  SKILL_BRANCHES,
  canAfford,
  deductCost,
  getBranchMaxTier,
  getNextTierNode,
  hasSkill,
} from '../src/engine/skillTree.js';

import {
  START_YEAR,
  bombardHex,
  buildCity,
  buildEdgeWall,
  buildOutpost,
  canScoutHex,
  cancelQueuedOrder,
  claimCapitalTithe,
  confirmCapitalRanks,
  createInitialState,
  createIntelSnapshot,
  draftScoutHex,
  endPlayerTurn,
  getActivePlayer,
  getLockedInProgress,
  getTotalUnits,
  getValidMarchTargets,
  hasLiveVision,
  lockInYearOrders,
  marchArmy,
  merchantExchange,
  proposeTrade,
  queueBombard,
  queueBuildEdgeWall,
  queueBuildOutpost,
  queueMarch,
  recruitUnit,
  resolveSimultaneousCapitals,
  resolveSimultaneousYear,
  respondToTrade,
  sendScoutBird,
  setLiveSpy,
  startYearRollAndHarvest,
  toggleCapitalRank,
  unlockSkillTier,
  unlockYearOrders,
} from '../src/engine/gameEngine.js';

// ---------------------------------------------------------------------------
// Mini Test Runner
// ---------------------------------------------------------------------------

const results = [];

function log(line) {
  if (typeof console !== 'undefined' && typeof console.log === 'function') {
    console.log(line);
  } else if (typeof print === 'function') {
    print(line);
  }
}

function assert(cond, msg = 'Assertion failed') {
  if (!cond) {
    throw new Error(msg);
  }
}

function assertEq(actual, expected, msg = '') {
  if (actual !== expected) {
    const prefix = msg ? `${msg}: ` : '';
    throw new Error(`${prefix}expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
  }
}

function test(name, fn) {
  try {
    fn();
    results.push({ name, ok: true });
    log(`✓ ${name}`);
  } catch (err) {
    const message = err && err.message ? err.message : String(err);
    results.push({ name, ok: false, error: message });
    log(`✗ ${name}`);
    log(`    ${message}`);
  }
}

// ---------------------------------------------------------------------------
// 1. Map Generation Tests
// ---------------------------------------------------------------------------

test('generateMap: produces 61 hexes with 49 balanced resource hexes and 12 barren hexes', () => {
  for (let run = 0; run < 10; run++) {
    const tiles = generateMap();
    const list = Object.values(tiles);
    assertEq(list.length, 61, 'total hex count');

    const counts = { food: 0, wood: 0, stone: 0, none: 0 };
    for (const tile of list) {
      assert(!('richness' in tile), `tile ${tile.id} must not have richness`);
      assert(!('baseYield' in tile), `tile ${tile.id} must not have baseYield`);
      assert(tile.resource in counts, `unexpected resource ${tile.resource}`);
      counts[tile.resource] += 1;

      if (tile.resource === 'none') {
        assertEq(tile.diceNumber, null, `barren tile ${tile.id} diceNumber`);
      } else {
        assert(
          Number.isInteger(tile.diceNumber) && tile.diceNumber >= 2 && tile.diceNumber <= 12,
          `resource tile ${tile.id} diceNumber out of range: ${tile.diceNumber}`
        );
      }
      assertEq(tile.walls.length, 6, 'walls array length');
      assertEq(tile.ownerId, null, 'initial ownerId');
      assertEq(tile.building, null, 'initial building');
      assertEq(tile.isCapital, false, 'initial isCapital');
    }

    assertEq(counts.none, 12, 'barren hex count');
    assertEq(counts.food + counts.wood + counts.stone, 49, 'resource hex count');
    const minRes = Math.min(counts.food, counts.wood, counts.stone);
    const maxRes = Math.max(counts.food, counts.wood, counts.stone);
    assert(maxRes - minRes <= 1, `unbalanced resources: ${JSON.stringify(counts)}`);
  }
});

test('generateMap: places 3 distinct Ruins (scouting, construction, warfare) spaced >= 3 hexes apart', () => {
  for (let run = 0; run < 10; run++) {
    const tiles = generateMap();
    const relicTiles = Object.values(tiles).filter((t) => t.relic !== null);
    assertEq(relicTiles.length, 3, 'ruin count');

    const branchIds = new Set(relicTiles.map((t) => t.relic.branchId));
    assert(branchIds.has('scouting'), 'missing scouting ruin');
    assert(branchIds.has('construction'), 'missing construction ruin');
    assert(branchIds.has('warfare'), 'missing warfare ruin');

    const origin = { q: 0, r: 0 };
    for (const rt of relicTiles) {
      assertEq(rt.relic.claimed, false, 'ruin starts unclaimed');
      assert(rt.resource !== 'none', 'ruin should not be on a barren hex');
      const distFromOrigin = hexDistance(rt, origin);
      assert(distFromOrigin >= 1 && distFromOrigin <= 3, `ruin ${rt.id} ring ${distFromOrigin} out of 1..3`);
    }

    for (let i = 0; i < relicTiles.length; i++) {
      for (let j = i + 1; j < relicTiles.length; j++) {
        const d = hexDistance(relicTiles[i], relicTiles[j]);
        assert(
          d >= 3,
          `ruins ${relicTiles[i].id} and ${relicTiles[j].id} too close (distance ${d})`
        );
      }
    }
  }
});

// ---------------------------------------------------------------------------
// 2. Hex Math Tests
// ---------------------------------------------------------------------------

test('hex.js: hexDistance, getDirectionIndex, and oppositeDirection invariants', () => {
  const origin = { q: 0, r: 0 };
  assertEq(hexDistance(origin, origin), 0, 'self distance');

  for (let i = 0; i < AXIAL_DIRS.length; i++) {
    const d = AXIAL_DIRS[i];
    const neighbor = { q: d.q, r: d.r };
    assertEq(hexDistance(origin, neighbor), 1, `neighbor distance dir ${i}`);
    assertEq(getDirectionIndex(origin, neighbor), i, `direction index ${i}`);

    const opp = oppositeDirection(i);
    assertEq(oppositeDirection(opp), i, `double opposite for ${i}`);
    assertEq(getDirectionIndex(neighbor, origin), opp, `reverse direction for ${i}`);
    assertEq(d.q + AXIAL_DIRS[opp].q, 0, `opposite dq sum for ${i}`);
    assertEq(d.r + AXIAL_DIRS[opp].r, 0, `opposite dr sum for ${i}`);
  }

  assertEq(hexDistance(origin, { q: 2, r: -1 }), 2, 'distance 2');
  assertEq(hexDistance({ q: -2, r: 3 }, { q: 1, r: -1 }), 4, 'distance 4');
  assertEq(getDirectionIndex(origin, { q: 2, r: 0 }), -1, 'non-adjacent dir index');
  assertEq(oppositeDirection(-1), -1, 'invalid opposite -1');
  assertEq(oppositeDirection(6), -1, 'invalid opposite 6');
});

test('hex.js: hexEdgeSegment aligns each edge midpoint toward its neighbor direction', () => {
  const size = 40;
  const center = axialToPixel(0, 0, size);

  for (let dirIdx = 0; dirIdx < 6; dirIdx++) {
    const seg = hexEdgeSegment(center.x, center.y, size, dirIdx);

    // Both endpoints lie on the hex circumcircle of radius `size`
    const r1 = Math.hypot(seg.x1 - center.x, seg.y1 - center.y);
    const r2 = Math.hypot(seg.x2 - center.x, seg.y2 - center.y);
    assert(Math.abs(r1 - size) < 0.1, `dir ${dirIdx} vertex 1 radius ${r1}`);
    assert(Math.abs(r2 - size) < 0.1, `dir ${dirIdx} vertex 2 radius ${r2}`);

    // Midpoint of the edge points in the exact direction of the neighbor center
    const mx = (seg.x1 + seg.x2) / 2;
    const my = (seg.y1 + seg.y2) / 2;
    const d = AXIAL_DIRS[dirIdx];
    const neighborPos = axialToPixel(d.q, d.r, size);
    const expectedMx = (center.x + neighborPos.x) / 2;
    const expectedMy = (center.y + neighborPos.y) / 2;

    assert(
      Math.hypot(mx - expectedMx, my - expectedMy) < 0.1,
      `dir ${dirIdx} (${d.name}) edge midpoint mismatch: got (${mx},${my}) vs expected (${expectedMx},${expectedMy})`
    );
  }
});

test('hex.js: getVertexTriangleHexIds returns 3 mutually adjacent hexes for all 61 hexes', () => {
  const coords = generateHexCoords(MAP_RADIUS);
  assertEq(coords.length, 61, '61 coords');
  const tilesById = {};
  for (const c of coords) {
    tilesById[c.id] = c;
  }

  for (const c of coords) {
    const tri = getVertexTriangleHexIds(c.id, tilesById);
    assertEq(tri.length, 3, `triangle length for ${c.id}`);
    assertEq(new Set(tri).size, 3, `triangle uniqueness for ${c.id}`);
    assert(tri.includes(c.id), `triangle for ${c.id} includes target`);

    const [a, b, d] = tri.map((id) => tilesById[id]);
    assert(a && b && d, `all triangle hexes exist for ${c.id}`);
    assertEq(hexDistance(a, b), 1, `dist(a,b) for ${c.id}`);
    assertEq(hexDistance(a, d), 1, `dist(a,d) for ${c.id}`);
    assertEq(hexDistance(b, d), 1, `dist(b,d) for ${c.id}`);
  }

  // Prefer function picks triangle with preferred unrevealed hexes
  const preferredSet = new Set([hexKey(1, 0), hexKey(1, -1)]);
  const chosen = getVertexTriangleHexIds(hexKey(0, 0), tilesById, (id) => preferredSet.has(id));
  assert(chosen.includes(hexKey(1, 0)) && chosen.includes(hexKey(1, -1)), 'preferFn selects preferred triangle');
});

// ---------------------------------------------------------------------------
// 3. Skill Tree Tests
// ---------------------------------------------------------------------------

test('skillTree.js: 3x3 symmetric branches (depths 3, 3, 3) and helper functions', () => {
  assertEq(BRANCH_LIST.length, 3, 'branch count');
  for (const branchId of ['scouting', 'construction', 'warfare']) {
    const branch = SKILL_BRANCHES[branchId];
    assert(Boolean(branch), `branch ${branchId} exists`);
    assertEq(branch.tiers.length, 3, `${branchId} depth`);
    assertEq(getBranchMaxTier(branchId), 3, `${branchId} getBranchMaxTier`);
    assertEq(branch.tiers.map((t) => t.tier).join(','), '1,2,3', `${branchId} tier numbering`);
  }
  assertEq(getBranchMaxTier('nonexistent'), 0, 'unknown branch max tier');

  const player = { skills: { scouting: 0, construction: 2, warfare: 3 } };
  assertEq(hasSkill(player, 'scouting', 1), false, 'scouting 0 < 1');
  assertEq(hasSkill(player, 'construction', 2), true, 'construction 2 >= 2');
  assertEq(hasSkill(player, 'construction', 3), false, 'construction 2 < 3');
  assertEq(hasSkill(player, 'warfare', 3), true, 'warfare 3 >= 3');

  assertEq(getNextTierNode(player, 'scouting').tier, 1, 'next scouting tier');
  assertEq(getNextTierNode(player, 'construction').tier, 3, 'next construction tier');
  assertEq(getNextTierNode(player, 'warfare'), null, 'maxed warfare next tier is null');

  const res = { food: 3, wood: 2, stone: 1 };
  assertEq(canAfford(res, { food: 3, wood: 2, stone: 1 }), true, 'exact affordability');
  assertEq(canAfford(res, { food: 4, wood: 0, stone: 0 }), false, 'insufficient food');
  assertEq(canAfford(res, { food: 0, wood: 0, stone: 2 }), false, 'insufficient stone');

  deductCost(res, { food: 2, wood: 1, stone: 1 });
  assertEq(res.food, 1, 'remaining food');
  assertEq(res.wood, 1, 'remaining wood');
  assertEq(res.stone, 0, 'remaining stone');
});

// ---------------------------------------------------------------------------
// 4. Turn 0 Ranked Simultaneous Blind Pick Draft Tests
// ---------------------------------------------------------------------------

test('createInitialState: every House starts with zero resources (0 Food, 0 Wood, 0 Stone)', () => {
  for (const playerCount of [2, 3, 4]) {
    const state = createInitialState(playerCount);
    assertEq(state.players.length, playerCount, `player count ${playerCount}`);
    for (const player of state.players) {
      assertEq(player.resources.food, 0, `${player.id} (${playerCount}P) starts with 0 food`);
      assertEq(player.resources.wood, 0, `${player.id} (${playerCount}P) starts with 0 wood`);
      assertEq(player.resources.stone, 0, `${player.id} (${playerCount}P) starts with 0 stone`);
    }
  }
});

test('Turn 0 Draft: scouting 5 hexes, ranking top 3, and validation guards', () => {
  const state = createInitialState(2);
  assertEq(state.phase, 'draft_scout', 'initial phase');
  assertEq(state.year, START_YEAR, 'initial year');

  const ids = Object.keys(state.tiles);
  assertEq(draftScoutHex(state, ids[0]).ok, true, 'scout 1');
  assertEq(draftScoutHex(state, ids[0]).ok, false, 'duplicate scout rejected');
  assertEq(toggleCapitalRank(state, ids[0]).ok, false, 'cannot rank during draft_scout');

  for (let i = 1; i < 5; i++) {
    assertEq(draftScoutHex(state, ids[i]).ok, true, `scout ${i + 1}`);
  }
  assertEq(state.phase, 'draft_rank', 'transitions to draft_rank after 5 scouts');
  assertEq(getActivePlayer(state).intelCards[ids[0]].observedYear, START_YEAR, 'intel card stamped');

  // Ranking validations
  assertEq(toggleCapitalRank(state, ids[10]).ok, false, 'cannot rank unscouted hex');
  assertEq(toggleCapitalRank(state, ids[0]).ok, true, 'rank #1');
  assertEq(toggleCapitalRank(state, ids[1]).ok, true, 'rank #2');
  assertEq(confirmCapitalRanks(state).ok, false, 'cannot confirm with only 2 ranked');

  // Toggle off and re-rank
  assertEq(toggleCapitalRank(state, ids[1]).ok, true, 'unrank #2');
  assertEq(getActivePlayer(state).draftRankedIds.length, 1, '1 ranked after toggle off');
  assertEq(toggleCapitalRank(state, ids[2]).ok, true, 'rank #2 new');
  assertEq(toggleCapitalRank(state, ids[3]).ok, true, 'rank #3');
  assertEq(toggleCapitalRank(state, ids[4]).ok, false, 'cannot rank 4th hex');

  assertEq(confirmCapitalRanks(state).ok, true, 'confirm p1 ranks');
  assertEq(state.activePlayerIndex, 1, 'advanced to p2');
  assertEq(state.phase, 'draft_scout', 'p2 starts in draft_scout');
});

test('Turn 0 Draft: simultaneous resolution enforces >= 2 hex spacing, Outpost Capital setup, and private notes', () => {
  const state = createInitialState(3);

  // Deliberately contest 1st choices on the exact same center hex (0,0) and adjacent hex (1,0),
  // while providing well-spaced backup choices across the board.
  const picksByPlayer = [
    [hexKey(0, 0), hexKey(-3, 0), hexKey(-3, 3), hexKey(0, -3), hexKey(2, -3)],
    [hexKey(0, 0), hexKey(1, 0), hexKey(3, 0), hexKey(3, -3), hexKey(0, 3)],
    [hexKey(1, 0), hexKey(0, 0), hexKey(-2, 3), hexKey(2, 2), hexKey(-3, 2)],
  ];

  for (let pIdx = 0; pIdx < 3; pIdx++) {
    const picks = picksByPlayer[pIdx];
    for (const id of picks) {
      assertEq(draftScoutHex(state, id).ok, true, `p${pIdx + 1} scout ${id}`);
    }
    assertEq(state.phase, 'draft_rank', `p${pIdx + 1} in draft_rank`);
    for (let r = 0; r < 3; r++) {
      assertEq(toggleCapitalRank(state, picks[r]).ok, true, `p${pIdx + 1} rank ${r}`);
    }
    assertEq(confirmCapitalRanks(state).ok, true, `p${pIdx + 1} confirm`);
  }

  assertEq(state.phase, 'playing', 'transitions to playing after final player confirms');
  assertEq(state.activePlayerIndex, 0, 'resets activePlayerIndex to 0');
  assert(state.lastRoll !== null && state.lastRoll.sum >= 2 && state.lastRoll.sum <= 12, 'Year 1 roll executed');

  // Verify >= 2 hex spacing between all Capitals
  const capitals = state.players.map((p) => state.tiles[p.capitalHexId]);
  for (let i = 0; i < capitals.length; i++) {
    const p = state.players[i];
    const cap = capitals[i];
    assert(Boolean(cap), `${p.id} has a capital`);
    assertEq(cap.ownerId, p.id, `${p.id} owns capital`);
    assertEq(cap.building, 'outpost', `${p.id} capital starts as outpost`);
    assertEq(cap.isCapital, true, `${p.id} capital has isCapital=true`);
    assertEq(cap.unitOwnerId, null, `${p.id} unitOwnerId starts null on empty capital`);
    assertEq(getTotalUnits(cap.units), 0, `${p.id} capital starts with 0 total units`);
    assertEq(cap.units.infantry, 0, `${p.id} starts with 0 infantry`);
    assertEq(cap.units.archers, 0, `${p.id} starts with 0 archers`);
    assertEq(cap.units.cavalry, 0, `${p.id} starts with 0 cavalry`);
    assertEq(cap.units.siege, 0, `${p.id} starts with 0 siege`);

    for (let j = i + 1; j < capitals.length; j++) {
      const dist = hexDistance(capitals[i], capitals[j]);
      assert(
        dist >= 2,
        `Capitals ${capitals[i].id} and ${capitals[j].id} violated >=2 spacing (dist=${dist})`
      );
    }
  }

  // Verify private draftResultNote contains own capital label and never leaks rival coordinates
  for (let i = 0; i < state.players.length; i++) {
    const p = state.players[i];
    const ownLabel = capitals[i].label;
    assert(typeof p.draftResultNote === 'string' && p.draftResultNote.length > 0, `${p.id} has draftResultNote`);
    assert(p.draftResultNote.includes(ownLabel), `${p.id} note mentions own capital ${ownLabel}`);
    for (let j = 0; j < state.players.length; j++) {
      if (i === j) continue;
      const rivalLabel = capitals[j].label;
      assert(
        !p.draftResultNote.includes(rivalLabel),
        `${p.id} draftResultNote leaked rival label ${rivalLabel}: "${p.draftResultNote}"`
      );
    }
  }
});

// ---------------------------------------------------------------------------
// Deterministic Helpers for Active-Play Tests
// ---------------------------------------------------------------------------

function withMockedRandom(sequence, fn) {
  const orig = Math.random;
  let idx = 0;
  Math.random = () => {
    const val = sequence[Math.min(idx, sequence.length - 1)];
    idx += 1;
    return val;
  };
  try {
    return fn();
  } finally {
    Math.random = orig;
  }
}

function createPlayingState(playerCount = 2, capitalCoords = [hexKey(-2, 0), hexKey(2, 0)]) {
  const state = createInitialState(playerCount);
  state.phase = 'playing';
  state.activePlayerIndex = 0;

  for (let i = 0; i < playerCount; i++) {
    const p = state.players[i];
    const capId = capitalCoords[i];
    const capTile = state.tiles[capId];
    capTile.relic = null;
    capTile.resource = 'food';
    capTile.diceNumber = 7;
    capTile.ownerId = p.id;
    capTile.building = 'outpost';
    capTile.isCapital = true;
    capTile.unitOwnerId = null;
    capTile.units = { infantry: 0, archers: 0, cavalry: 0, siege: 0 };
    p.capitalHexId = capId;
    p.intelCards[capId] = createIntelSnapshot(capTile, state.year);
  }
  return state;
}

// ---------------------------------------------------------------------------
// 5. Economy & Settlements Tests
// ---------------------------------------------------------------------------

test('Economy: Annual Capital Tithe and 3:1 Royal Merchant exchange', () => {
  const state = createPlayingState(2);
  const p1 = state.players[0];

  // Tithe: +1 chosen resource once per year
  const beforeStone = p1.resources.stone;
  assertEq(claimCapitalTithe(state, p1.id, 'stone').ok, true, 'claim stone tithe');
  assertEq(p1.resources.stone, beforeStone + 1, 'stone incremented by 1');
  assertEq(p1.tithePending, false, 'tithePending cleared');
  assertEq(claimCapitalTithe(state, p1.id, 'food').ok, false, 'cannot claim tithe twice in same year');
  assertEq(claimCapitalTithe(state, p1.id, 'gold').ok, false, 'invalid resource rejected');

  // Advance full round so Year wraps and tithePending resets
  assertEq(endPlayerTurn(state).wrappedYear, false, 'p1 -> p2 does not wrap year');
  assertEq(endPlayerTurn(state).wrappedYear, true, 'p2 -> p1 wraps year');
  assertEq(state.year, START_YEAR + 1, 'year incremented');
  assertEq(p1.tithePending, true, 'tithePending reset on new year');

  // Royal Merchant 3:1 exchange
  p1.resources = { food: 4, wood: 2, stone: 0 };
  assertEq(merchantExchange(state, p1.id, 'food', 'food').ok, false, 'same resource rejected');
  assertEq(merchantExchange(state, p1.id, 'wood', 'stone').ok, false, '<3 wood rejected');
  assertEq(merchantExchange(state, p1.id, 'food', 'stone').ok, true, '3 food -> 1 stone');
  assertEq(p1.resources.food, 1, 'food deducted by 3');
  assertEq(p1.resources.stone, 1, 'stone gained 1');
});

test('Economy & Settlements: Outpost (+1) vs City (+2), Capital upgrade, and disconnected bird-scout block', () => {
  const state = createPlayingState(2);
  const p1 = state.players[0];
  const capId = p1.capitalHexId;
  const capTile = state.tiles[capId];
  const adjId = hexKey(-1, 0);
  const adjTile = state.tiles[adjId];
  adjTile.resource = 'wood';
  adjTile.diceNumber = 7;

  // Give P1 an IntelCard for adjId and build an Outpost there
  p1.intelCards[adjId] = createIntelSnapshot(adjTile, state.year);
  p1.resources = { food: 5, wood: 5, stone: 5 };
  assertEq(buildOutpost(state, p1.id, adjId).ok, true, 'build adjacent outpost');
  assertEq(adjTile.ownerId, p1.id, 'outpost owner set');
  assertEq(adjTile.building, 'outpost', 'outpost building set');

  // Roll 7 (d1=3, d2=4 -> random 0.4, 0.55 => floor(2.4)+1=3, floor(3.3)+1=4 => sum 7)
  const foodBefore = p1.resources.food;
  const woodBefore = p1.resources.wood;
  withMockedRandom([0.4, 0.55], () => {
    const res = startYearRollAndHarvest(state);
    assertEq(res.roll.sum, 7, 'mocked roll is 7');
  });
  assertEq(p1.resources.food, foodBefore + 1, 'Capital Outpost yields +1 food');
  assertEq(p1.resources.wood, woodBefore + 1, 'Outpost yields +1 wood');

  // Upgrade Capital from Outpost -> City (requires Construction T2)
  assertEq(buildCity(state, p1.id, capId).ok, false, 'cannot upgrade to City without Construction T2');
  p1.skills.construction = 2;
  p1.resources = { food: 2, wood: 4, stone: 4 };
  assertEq(buildCity(state, p1.id, capId).ok, true, 'upgrade Capital to City');
  assertEq(capTile.building, 'city', 'Capital building is now city');
  assertEq(capTile.isCapital, true, 'Capital retains isCapital=true');
  assertEq(buildCity(state, p1.id, adjId).ok, true, 'upgrade adjacent Outpost to City');
  assertEq(adjTile.building, 'city', 'adjacent building is now city');

  // Roll 7 again: both Cities yield +2
  const foodBeforeCity = p1.resources.food;
  const woodBeforeCity = p1.resources.wood;
  withMockedRandom([0.4, 0.55], () => {
    const res = startYearRollAndHarvest(state);
    assertEq(res.roll.sum, 7, 'mocked roll is 7');
  });
  assertEq(p1.resources.food, foodBeforeCity + 2, 'Capital City yields +2 food');
  assertEq(p1.resources.wood, woodBeforeCity + 2, 'Outpost->City yields +2 wood');

  // Disconnected Bird-Scouted hex cannot build an Outpost
  const distantId = hexKey(0, 2);
  p1.skills.scouting = 1;
  p1.resources = { food: 10, wood: 10, stone: 10 };
  assertEq(sendScoutBird(state, p1.id, distantId).ok, true, 'bird scout distant hex');
  assert(Boolean(p1.intelCards[distantId]), 'intel card received for distant hex');
  const buildDisconnected = buildOutpost(state, p1.id, distantId);
  assertEq(buildDisconnected.ok, false, 'cannot build Outpost on disconnected bird-scouted hex');
});

// ---------------------------------------------------------------------------
// 6. 3x3 Scouting & Vision Tests
// ---------------------------------------------------------------------------

test('Scouting & Vision: On-Foot (T0), Scout Bird (T1), Wide Sweep triangle (T2), Live Spy (T3), and Watchtowers (Construction T3)', () => {
  const state = createPlayingState(2, [hexKey(-2, 0), hexKey(2, 0)]);
  const p1 = state.players[0];
  const p2 = state.players[1];
  p1.resources = { food: 20, wood: 20, stone: 20 };

  // Turn 1 On-Foot adjacent scouting (distance 1 -> 1 Food)
  const adjHex = hexKey(-1, 0);
  const footCheck = canScoutHex(state, p1.id, adjHex);
  assertEq(footCheck.ok, true, 'can scout adjacent hex on foot');
  assertEq(footCheck.mode, 'foot', 'adjacent scout mode is foot');
  assertEq(footCheck.cost, 1, 'adjacent scout costs 1 food');
  const footRes = sendScoutBird(state, p1.id, adjHex);
  assertEq(footRes.ok, true, 'on-foot scout succeeds');
  assertEq(footRes.revealedIds.length, 1, 'on-foot reveals 1 hex');
  assertEq(p1.intelCards[adjHex].observedYear, state.year, 'intel card year stamped');

  // Distance > 1 blocked without Scouting T1
  const dist2Hex = hexKey(0, 0);
  assertEq(canScoutHex(state, p1.id, dist2Hex).ok, false, 'distance 2 blocked without Scouting T1');

  // Unlock Scouting T1 -> Bird Scouting works for distance > 1 (cost = 1 + (dist - 1) = dist)
  assertEq(unlockSkillTier(state, p1.id, 'scouting').ok, true, 'unlock Scouting T1');
  const birdCheck = canScoutHex(state, p1.id, dist2Hex);
  assertEq(birdCheck.ok, true, 'bird scout allowed at dist 2');
  assertEq(birdCheck.mode, 'bird', 'mode is bird');
  assertEq(birdCheck.cost, 2, 'dist 2 costs 2 food');
  const birdRes = sendScoutBird(state, p1.id, dist2Hex);
  assertEq(birdRes.ok, true, 'bird scout succeeds');
  assertEq(birdRes.revealedIds.length, 1, 'T1 bird scout reveals 1 hex');

  // Unlock Scouting T2 -> Wide Sweep reveals 3-hex vertex triangle
  assertEq(unlockSkillTier(state, p1.id, 'scouting').ok, true, 'unlock Scouting T2');
  const sweepTarget = hexKey(1, -1);
  const sweepRes = sendScoutBird(state, p1.id, sweepTarget);
  assertEq(sweepRes.ok, true, 'Wide Sweep succeeds');
  assertEq(sweepRes.revealedIds.length, 3, 'Wide Sweep reveals 3 hexes');
  const [tA, tB, tC] = sweepRes.revealedIds.map((id) => state.tiles[id]);
  assertEq(hexDistance(tA, tB), 1, 'Wide Sweep A-B adjacent');
  assertEq(hexDistance(tA, tC), 1, 'Wide Sweep A-C adjacent');
  assertEq(hexDistance(tB, tC), 1, 'Wide Sweep B-C adjacent');
  for (const id of sweepRes.revealedIds) {
    assertEq(p1.intelCards[id].observedYear, state.year, `Wide Sweep stamped ${id}`);
  }

  // Unlock Scouting T3 -> Live Spy grants live vision + auto-refreshes each Year
  const p2CapId = p2.capitalHexId;
  assertEq(setLiveSpy(state, p1.id, p2CapId).ok, false, 'Live Spy blocked before Scouting T3');
  assertEq(unlockSkillTier(state, p1.id, 'scouting').ok, true, 'unlock Scouting T3');
  assertEq(setLiveSpy(state, p1.id, p2CapId).ok, true, 'set Live Spy on enemy Capital');
  assertEq(hasLiveVision(state, p1.id, p2CapId), true, 'Live Spy provides live vision');

  // Enemy recruits a unit on their Capital, then Year wraps -> Live Spy intel auto-refreshes!
  p2.resources.food = 10;
  assertEq(recruitUnit(state, p2.id, p2CapId, 'infantry').ok, true, 'p2 recruits infantry');
  endPlayerTurn(state);
  endPlayerTurn(state);
  assertEq(state.year, START_YEAR + 1, 'year advanced');
  assertEq(p1.intelCards[p2CapId].observedYear, START_YEAR + 1, 'Live Spy auto-refreshed observedYear');
  assertEq(p1.intelCards[p2CapId].units.infantry, 1, 'Live Spy sees updated enemy garrison');

  // Construction T3 Watchtowers: grants live vision & auto-refreshes all hexes adjacent to owned tiles
  const watchTarget = hexKey(-2, 1); // adjacent to p1 capital (-2, 0)
  assertEq(hasLiveVision(state, p1.id, watchTarget), false, 'no live vision before Watchtowers');
  p1.resources = { food: 20, wood: 20, stone: 20 };
  assertEq(unlockSkillTier(state, p1.id, 'construction').ok, true, 'unlock Construction T1');
  assertEq(unlockSkillTier(state, p1.id, 'construction').ok, true, 'unlock Construction T2');
  assertEq(unlockSkillTier(state, p1.id, 'construction').ok, true, 'unlock Construction T3 Watchtowers');
  assertEq(hasLiveVision(state, p1.id, watchTarget), true, 'Watchtowers grants live vision on adjacent hex');
  assertEq(p1.intelCards[watchTarget].observedYear, state.year, 'Watchtowers immediately refreshed adjacent intel');
});

// ---------------------------------------------------------------------------
// 7. No Auto-Claim, Hard-Block 6-Side Walls, Archers & Siege Tests
// ---------------------------------------------------------------------------

test('Combat & Movement: marching into neutral hex occupies WITHOUT auto-claiming or harvesting', () => {
  const state = createPlayingState(2, [hexKey(-2, 0), hexKey(2, 0)]);
  const p1 = state.players[0];
  const neutralId = hexKey(-1, 0);
  const neutralTile = state.tiles[neutralId];
  neutralTile.resource = 'stone';
  neutralTile.diceNumber = 7;

  state.tiles[p1.capitalHexId].unitOwnerId = p1.id;
  state.tiles[p1.capitalHexId].units.infantry = 2;

  const marchRes = marchArmy(state, p1.id, p1.capitalHexId, neutralId);
  assertEq(marchRes.ok, true, 'march into neutral hex succeeds');
  assertEq(marchRes.outcome, 'occupy', 'outcome is occupy');
  assertEq(neutralTile.unitOwnerId, p1.id, 'unitOwnerId set to p1');
  assertEq(neutralTile.units.infantry, 2, 'infantry moved to neutral hex');
  assertEq(neutralTile.ownerId, null, 'neutral hex ownerId remains null (no auto-claim)');
  assertEq(neutralTile.building, null, 'neutral hex building remains null');

  // Verify occupied neutral hex does NOT harvest on matching dice roll
  const stoneBefore = p1.resources.stone;
  withMockedRandom([0.4, 0.55], () => {
    const res = startYearRollAndHarvest(state);
    assertEq(res.roll.sum, 7, 'mocked roll is 7');
  });
  assertEq(p1.resources.stone, stoneBefore, 'occupied neutral hex without Outpost yields 0 stone');
});

test('Combat & Walls: 6-side Stone Wall hard-blocks Infantry & Cavalry (1-hex and 2-hex), while Archers bombard over walls and Siege breaches', () => {
  // Place P1 Capital at (-1, 0) and P2 Capital at (1, 0), with neutral (0, 0) between them
  const state = createPlayingState(2, [hexKey(-1, 0), hexKey(1, 0)]);
  const p1 = state.players[0];
  const p2 = state.players[1];
  const p1CapId = hexKey(-1, 0);
  const midId = hexKey(0, 0);
  const p2CapId = hexKey(1, 0);
  const p2Cap = state.tiles[p2CapId];

  // Seed starting garrisons on both Capitals for combat & wall tests
  state.tiles[p1CapId].unitOwnerId = p1.id;
  state.tiles[p1CapId].units.infantry = 2;
  p2Cap.unitOwnerId = p2.id;
  p2Cap.units.infantry = 2;

  // Give P2 Construction T1 and build a West wall (dir index 3: W, facing (0,0)) on P2's Capital
  p2.skills.construction = 1;
  p2.resources.stone = 5;
  const dirMidToP2 = getDirectionIndex(state.tiles[midId], p2Cap);
  const oppWallEdge = oppositeDirection(dirMidToP2); // W edge on P2 Capital
  assertEq(buildEdgeWall(state, p2.id, p2CapId, oppWallEdge).ok, true, 'build W wall on P2 Capital');
  assertEq(p2Cap.walls[oppWallEdge], true, 'W wall is active');

  // 1) Cavalry 2-hex march from (-1, 0) through (0, 0) into walled (1, 0) is hard-blocked!
  p1.skills.warfare = 3;
  p1.resources = { food: 20, wood: 20, stone: 20 };
  assertEq(recruitUnit(state, p1.id, p1CapId, 'cavalry').ok, true, 'recruit Cavalry');

  const targetsFromCap = getValidMarchTargets(state, p1.id, p1CapId);
  assert(!targetsFromCap.moveTargets.includes(p2CapId), '2-hex Cavalry target excludes walled P2 Capital');
  assertEq(marchArmy(state, p1.id, p1CapId, p2CapId).ok, false, '2-hex Cavalry march hard-blocked by wall');

  // Confirm Cavalry 2-hex march DOES work to an unwalled hex 2 steps away (e.g. (1, -1))
  const unwalledDist2 = hexKey(1, -1);
  assert(targetsFromCap.moveTargets.includes(unwalledDist2), '2-hex Cavalry can reach unwalled hex');

  // 2) Move Infantry + Cavalry + Archers onto adjacent hex (0, 0)
  assertEq(recruitUnit(state, p1.id, p1CapId, 'archers').ok, true, 'recruit Archer');
  assertEq(recruitUnit(state, p1.id, p1CapId, 'archers').ok, true, 'recruit 2nd Archer');
  assertEq(marchArmy(state, p1.id, p1CapId, midId).ok, true, 'march army to adjacent mid hex');
  state.tiles[midId].movedThisYear = false; // reset move flag to test 1-hex assault against wall

  const targetsFromMid = getValidMarchTargets(state, p1.id, midId);
  assert(!targetsFromMid.moveTargets.includes(p2CapId), '1-hex Infantry/Cavalry hard-blocked by wall');
  assertEq(marchArmy(state, p1.id, midId, p2CapId).ok, false, '1-hex march without Siege blocked by wall');

  // 3) Archers bombard OVER the Stone Wall from 1 hex away!
  assert(targetsFromMid.bombardTargets.includes(p2CapId), 'Archers can bombard walled P2 Capital');
  const defBeforeBombard = getTotalUnits(p2Cap.units);
  // Attacker rolls 6+6=12 (+4 archers = 16), Defender rolls 1+1=2 (+2 garrison = 4) -> hit for 2 losses
  const bombardRes = withMockedRandom([0.99, 0.99, 0.0, 0.0], () =>
    bombardHex(state, p1.id, midId, p2CapId)
  );
  assertEq(bombardRes.ok, true, 'Archer bombardment succeeds over wall');
  assertEq(bombardRes.hit, true, 'Archer volley hit');
  assert(bombardRes.losses > 0, 'Archer volley dealt unit losses');
  assert(getTotalUnits(p2Cap.units) < defBeforeBombard, 'Defender garrison reduced');
  assertEq(p2Cap.walls[oppWallEdge], true, 'Wall itself stays intact after archery');

  // 4) Siege Machine assaults through the walled edge and destroys the wall!
  state.tiles[midId].units.siege = 1;
  p2Cap.units = { infantry: 1, archers: 0, cavalry: 0, siege: 0 };
  p2Cap.unitOwnerId = p2.id;

  const targetsWithSiege = getValidMarchTargets(state, p1.id, midId);
  assert(targetsWithSiege.moveTargets.includes(p2CapId), 'Siege unlocks marching into walled P2 Capital');

  // Attacker rolls 6+6=12, Defender rolls 1+1=2 -> decisive breach & victory
  const siegeRes = withMockedRandom([0.99, 0.99, 0.0, 0.0], () =>
    marchArmy(state, p1.id, midId, p2CapId)
  );
  assertEq(siegeRes.ok, true, 'Siege assault succeeds');
  assertEq(siegeRes.wallBreached, true, 'Siege reports wallBreached=true');
  assertEq(p2Cap.walls[oppWallEdge], false, 'Stone Wall edge was destroyed');
});

// ---------------------------------------------------------------------------
// 8. Truthful Intel Trading & Capital Capture Elimination Tests
// ---------------------------------------------------------------------------

test('Trade: proposeTrade + respondToTrade atomically transfers resources & deep-cloned IntelCards', () => {
  const state = createPlayingState(2, [hexKey(-2, 0), hexKey(2, 0)]);
  const p1 = state.players[0];
  const p2 = state.players[1];

  const targetHexId = hexKey(0, 0);
  const targetTile = state.tiles[targetHexId];
  targetTile.walls = [true, false, false, false, false, false];
  targetTile.units = { infantry: 2, archers: 1, cavalry: 0, siege: 0 };
  targetTile.unitOwnerId = p1.id;

  p1.intelCards[targetHexId] = createIntelSnapshot(targetTile, state.year);
  p1.resources = { food: 5, wood: 2, stone: 1 };
  p2.resources = { food: 1, wood: 4, stone: 3 };

  // Decline flow leaves everything untouched
  const declProposal = proposeTrade(state, {
    fromPlayerId: p1.id,
    toPlayerId: p2.id,
    offerIntelIds: [targetHexId],
    offerResources: { food: 2, wood: 0, stone: 0 },
    requestIntelIds: [],
    requestResources: { food: 0, wood: 2, stone: 0 },
  });
  assertEq(declProposal.ok, true, 'propose trade for decline');
  assertEq(respondToTrade(state, declProposal.trade.id, false).accepted, false, 'decline trade');
  assertEq(p1.resources.food, 5, 'p1 food unchanged on decline');
  assertEq(p2.intelCards[targetHexId], undefined, 'p2 did not receive intel on decline');

  // Accept flow transfers resources + deep-cloned IntelCard snapshot
  const accProposal = proposeTrade(state, {
    fromPlayerId: p1.id,
    toPlayerId: p2.id,
    offerIntelIds: [targetHexId],
    offerResources: { food: 2, wood: 0, stone: 0 },
    requestIntelIds: [],
    requestResources: { food: 0, wood: 2, stone: 1 },
  });
  assertEq(accProposal.ok, true, 'propose trade for accept');
  const accRes = respondToTrade(state, accProposal.trade.id, true);
  assertEq(accRes.ok, true, 'accept trade ok');
  assertEq(accRes.accepted, true, 'accept trade accepted');

  assertEq(p1.resources.food, 3, 'p1 gave 2 food');
  assertEq(p1.resources.wood, 4, 'p1 received 2 wood');
  assertEq(p1.resources.stone, 2, 'p1 received 1 stone');
  assertEq(p2.resources.food, 3, 'p2 received 2 food');
  assertEq(p2.resources.wood, 2, 'p2 gave 2 wood');
  assertEq(p2.resources.stone, 2, 'p2 gave 1 stone');

  const receivedCard = p2.intelCards[targetHexId];
  assert(Boolean(receivedCard), 'p2 received IntelCard');
  assertEq(receivedCard.walls[0], true, 'received walls snapshot matches');
  assertEq(receivedCard.units.infantry, 2, 'received units.infantry matches');
  assertEq(receivedCard.units.archers, 1, 'received units.archers matches');

  // Deep-clone check: mutating live tile and sender's IntelCard must NOT mutate receiver's static snapshot!
  targetTile.walls[0] = false;
  targetTile.units.infantry = 9;
  p1.intelCards[targetHexId].walls[0] = false;
  p1.intelCards[targetHexId].units.infantry = 7;

  assertEq(receivedCard.walls[0], true, 'receiver walls snapshot isolated from live/sender mutation');
  assertEq(receivedCard.units.infantry, 2, 'receiver units snapshot isolated from live/sender mutation');
});

test('Victory & Elimination: capturing enemy Capital eliminates that House and triggers gameover', () => {
  // Place P1 Capital at (0, 0) and P2 Capital directly adjacent at (1, 0)
  const state = createPlayingState(2, [hexKey(0, 0), hexKey(1, 0)]);
  const p1 = state.players[0];
  const p2 = state.players[1];
  const p1CapId = hexKey(0, 0);
  const p2CapId = hexKey(1, 0);

  // Give P2 a secondary Outpost and a pending trade to verify cleanup on elimination
  const p2OutpostId = hexKey(2, 0);
  state.tiles[p2OutpostId].ownerId = p2.id;
  state.tiles[p2OutpostId].building = 'outpost';
  state.tiles[p2OutpostId].unitOwnerId = p2.id;
  state.tiles[p2OutpostId].units.infantry = 1;
  p1.resources.food = 1;
  p2.resources.wood = 1;
  proposeTrade(state, {
    fromPlayerId: p1.id,
    toPlayerId: p2.id,
    offerResources: { food: 1, wood: 0, stone: 0 },
    requestResources: { food: 0, wood: 1, stone: 0 },
  });
  assertEq(state.pendingTrades.length, 1, '1 pending trade before elimination');

  // Give P1 overwhelming force and march onto P2's Capital
  state.tiles[p1CapId].unitOwnerId = p1.id;
  state.tiles[p1CapId].units.infantry = 6;
  state.tiles[p2CapId].unitOwnerId = p2.id;
  state.tiles[p2CapId].units.infantry = 2;
  const res = withMockedRandom([0.99, 0.99, 0.0, 0.0], () =>
    marchArmy(state, p1.id, p1CapId, p2CapId)
  );
  assertEq(res.ok, true, 'capital assault ok');
  assertEq(res.outcome, 'victory', 'capital assault victory');

  assertEq(p2.eliminated, true, 'p2 eliminated');
  assertEq(p2.capitalHexId, null, 'p2 capitalHexId cleared');
  assertEq(state.tiles[p2CapId].ownerId, p1.id, 'p1 captured former enemy Capital hex');
  assertEq(state.tiles[p2CapId].isCapital, false, 'captured Capital is no longer a Capital');
  assertEq(state.tiles[p2OutpostId].ownerId, null, 'eliminated house remaining outpost neutralized');
  assertEq(state.tiles[p2OutpostId].unitOwnerId, null, 'eliminated house remaining units cleared');
  assertEq(state.pendingTrades.length, 0, 'pending trades involving eliminated house cancelled');
  assertEq(state.phase, 'gameover', 'Last One Standing triggers gameover');
  assertEq(state.winnerId, p1.id, 'p1 declared winner');
});

// ---------------------------------------------------------------------------
// 9. Simultaneous WEGO Planning & Resolution Tests (T-026A)
// ---------------------------------------------------------------------------

test('WEGO Queueing: order queueing reserves resources, replaces march/bombard from same hex, and cancelQueuedOrder refunds fully', () => {
  const state = createPlayingState(2, [hexKey(-1, 0), hexKey(1, 0)]);
  const p1 = state.players[0];
  const p1CapId = hexKey(-1, 0);
  const midId = hexKey(0, 0);
  const altAdjId = hexKey(-1, 1);

  p1.skills.construction = 1;
  p1.resources = { food: 2, wood: 2, stone: 2 };
  p1.intelCards[midId] = createIntelSnapshot(state.tiles[midId], state.year);
  state.tiles[p1CapId].unitOwnerId = p1.id;
  state.tiles[p1CapId].units.infantry = 2;

  // Queue Wall (reserves 1 Stone)
  const wallRes = queueBuildEdgeWall(state, p1.id, p1CapId, 0);
  assertEq(wallRes.ok, true, 'queue wall ok');
  assertEq(p1.resources.stone, 1, 'stone deducted immediately on queue');
  assertEq(state.tiles[p1CapId].walls[0], false, 'wall not built until Phase A resolution');
  assertEq(queueBuildEdgeWall(state, p1.id, p1CapId, 0).ok, false, 'duplicate wall order rejected');

  // Queue Outpost (reserves 1 Food, 1 Wood)
  const outRes = queueBuildOutpost(state, p1.id, midId);
  assertEq(outRes.ok, true, 'queue outpost ok');
  assertEq(p1.resources.food, 1, 'food deducted immediately on queue');
  assertEq(p1.resources.wood, 1, 'wood deducted immediately on queue');
  assertEq(state.tiles[midId].ownerId, null, 'outpost not built until Phase A resolution');
  assertEq(queueBuildOutpost(state, p1.id, midId).ok, false, 'duplicate outpost order rejected');

  // Queue March twice from same hex -> second replaces first
  const march1 = queueMarch(state, p1.id, p1CapId, midId);
  assertEq(march1.ok, true, 'queue first march ok');
  const march2 = queueMarch(state, p1.id, p1CapId, altAdjId);
  assertEq(march2.ok, true, 'queue replacement march ok');
  const marchOrders = p1.queuedOrders.filter((o) => o.type === 'march');
  assertEq(marchOrders.length, 1, 'only 1 march order from same hex');
  assertEq(marchOrders[0].toHexId, altAdjId, 'march order replaced with new destination');

  // Cancel Wall & Outpost -> full resource refund!
  assertEq(cancelQueuedOrder(state, p1.id, wallRes.order.id).ok, true, 'cancel wall order');
  assertEq(p1.resources.stone, 2, 'stone fully refunded');
  assertEq(cancelQueuedOrder(state, p1.id, outRes.order.id).ok, true, 'cancel outpost order');
  assertEq(p1.resources.food, 2, 'food fully refunded');
  assertEq(p1.resources.wood, 2, 'wood fully refunded');
  assertEq(p1.queuedOrders.length, 1, 'only march order remains');
});

test('WEGO Phase A vs Phase C: newly raised Stone Wall blocks enemy Infantry March and reveals wall on Intel Card', () => {
  // P1 at (0, 0), P2 at (1, 0) — directly adjacent
  const state = createPlayingState(2, [hexKey(0, 0), hexKey(1, 0)]);
  const p1 = state.players[0];
  const p2 = state.players[1];
  const p1CapId = hexKey(0, 0);
  const p2CapId = hexKey(1, 0);
  const p1Cap = state.tiles[p1CapId];
  const p2Cap = state.tiles[p2CapId];

  // Edge on P2's Capital facing P1 (0,0)
  const dirP1ToP2 = getDirectionIndex(p1Cap, p2Cap);
  const wallEdgeOnP2 = oppositeDirection(dirP1ToP2);

  // P2 queues Stone Wall on that edge; P1 simultaneously queues Infantry March across it
  p1Cap.unitOwnerId = p1.id;
  p1Cap.units.infantry = 2;
  p2.skills.construction = 1;
  p2.resources.stone = 2;
  assertEq(queueBuildEdgeWall(state, p2.id, p2CapId, wallEdgeOnP2).ok, true, 'p2 queues wall');
  assertEq(queueMarch(state, p1.id, p1CapId, p2CapId).ok, true, 'p1 queues march into unwalled p2 capital');

  const res = resolveSimultaneousYear(state);
  assertEq(res.ok, true, 'year resolves cleanly');

  // Wall completed in Phase A
  assertEq(p2Cap.walls[wallEdgeOnP2], true, 'Stone Wall raised in Phase A');

  // P1 Infantry bounced safely back to origin with 0 losses
  assertEq(p1Cap.unitOwnerId, p1.id, 'p1 units stayed on origin hex');
  assertEq(p1Cap.units.infantry, 2, 'p1 infantry bounced safely with 0 losses');
  assertEq(p2Cap.ownerId, p2.id, 'p2 still owns capital');

  // P1 received fresh Intel Card showing the newly built wall!
  const intel = p1.intelCards[p2CapId];
  assert(Boolean(intel), 'p1 received Intel Card for blocked target');
  assertEq(intel.walls[wallEdgeOnP2], true, 'Intel Card reveals the newly raised wall');
});

test('WEGO Phase A: Contested Neutral Outpost bounces both Houses and refunds 1 Food + 1 Wood to each', () => {
  const state = createPlayingState(2, [hexKey(-1, 0), hexKey(1, 0)]);
  const p1 = state.players[0];
  const p2 = state.players[1];
  const midId = hexKey(0, 0);
  const midTile = state.tiles[midId];
  midTile.resource = 'wood';
  midTile.diceNumber = 6;

  // Give both Houses Intel Cards for (0,0) and exact 1 Food + 1 Wood
  p1.intelCards[midId] = createIntelSnapshot(midTile, state.year);
  p2.intelCards[midId] = createIntelSnapshot(midTile, state.year);
  p1.resources = { food: 1, wood: 1, stone: 0 };
  p2.resources = { food: 1, wood: 1, stone: 0 };

  assertEq(queueBuildOutpost(state, p1.id, midId).ok, true, 'p1 queues contested outpost');
  assertEq(queueBuildOutpost(state, p2.id, midId).ok, true, 'p2 queues contested outpost');
  assertEq(p1.resources.food, 0, 'p1 food reserved');
  assertEq(p2.resources.food, 0, 'p2 food reserved');

  // Mock year roll to 2 (does not match Capital diceNumber 7) so harvest doesn't alter resources
  withMockedRandom([0.0, 0.0], () => {
    const res = resolveSimultaneousYear(state);
    assertEq(res.ok, true, 'resolveSimultaneousYear ok');
  });

  assertEq(midTile.ownerId, null, 'contested hex remains neutral');
  assertEq(midTile.building, null, 'no outpost built on contested hex');
  assertEq(p1.resources.food, 1, 'p1 food refunded');
  assertEq(p1.resources.wood, 1, 'p1 wood refunded');
  assertEq(p2.resources.food, 1, 'p2 food refunded');
  assertEq(p2.resources.wood, 1, 'p2 wood refunded');
});

test('WEGO Phase C: Head-On Crossing (A <-> B) intercepts on border and winner advances into loser hex', () => {
  // P1 at (-2,0) with garrison on (-1,0); P2 at (2,0) with garrison on (0,0) -> adjacent neutral hexes (-1,0) and (0,0)
  const state = createPlayingState(2, [hexKey(-2, 0), hexKey(2, 0)]);
  const p1 = state.players[0];
  const p2 = state.players[1];
  const hexA = hexKey(-1, 0);
  const hexB = hexKey(0, 0);

  state.tiles[hexA].unitOwnerId = p1.id;
  state.tiles[hexA].units = { infantry: 3, archers: 0, cavalry: 0, siege: 0 };
  state.tiles[hexB].unitOwnerId = p2.id;
  state.tiles[hexB].units = { infantry: 2, archers: 0, cavalry: 0, siege: 0 };

  assertEq(queueMarch(state, p1.id, hexA, hexB).ok, true, 'p1 queues A -> B');
  assertEq(queueMarch(state, p2.id, hexB, hexA).ok, true, 'p2 queues B -> A');

  // Mock rolls: p1 rolls 6+6=12 (+3 = 15), p2 rolls 1+1=2 (+2 = 4), then year roll 1+1=2
  withMockedRandom([0.99, 0.99, 0.0, 0.0, 0.0, 0.0], () => {
    const res = resolveSimultaneousYear(state);
    assertEq(res.ok, true, 'resolveSimultaneousYear ok');
  });

  // P1 won decisively (margin 11 >= 4 -> 0 losses) and advanced into hexB; hexA is now empty
  assertEq(state.tiles[hexB].unitOwnerId, p1.id, 'winner p1 advanced into hexB');
  assertEq(state.tiles[hexB].units.infantry, 3, 'winner p1 survived with 3 infantry');
  assertEq(state.tiles[hexA].unitOwnerId, null, 'origin hexA vacated by winner');
  assert(
    state.log.some((entry) => entry.text.includes('Head-on border battle')),
    'battle log recorded head-on border battle'
  );
});

test('WEGO Phase C: Shared Destination (A -> C <- B) triggers converging clash and winner occupies C', () => {
  // P1 at (-1, 0) and P2 at (1, 0) both march into neutral (0, 0)
  const state = createPlayingState(2, [hexKey(-1, 0), hexKey(1, 0)]);
  const p1 = state.players[0];
  const p2 = state.players[1];
  const hexA = hexKey(-1, 0);
  const hexB = hexKey(1, 0);
  const hexC = hexKey(0, 0);
  state.tiles[hexA].unitOwnerId = p1.id;
  state.tiles[hexA].units = { infantry: 3, archers: 0, cavalry: 0, siege: 0 };
  state.tiles[hexB].unitOwnerId = p2.id;
  state.tiles[hexB].units = { infantry: 2, archers: 0, cavalry: 0, siege: 0 };

  assertEq(queueMarch(state, p1.id, hexA, hexC).ok, true, 'p1 queues A -> C');
  assertEq(queueMarch(state, p2.id, hexB, hexC).ok, true, 'p2 queues B -> C');

  // Mock rolls: p1 rolls 6+6=12 (+3=15), p2 rolls 1+1=2 (+2=4), then year roll 1+1=2
  withMockedRandom([0.99, 0.99, 0.0, 0.0, 0.0, 0.0], () => {
    const res = resolveSimultaneousYear(state);
    assertEq(res.ok, true, 'resolveSimultaneousYear ok');
  });

  // P1 won the clash and occupies neutral C (without auto-claiming ownerId); P2 bounced back to hexB with losses
  assertEq(state.tiles[hexC].unitOwnerId, p1.id, 'winner p1 occupies C');
  assertEq(state.tiles[hexC].units.infantry, 3, 'winner p1 occupies C with surviving troops');
  assertEq(state.tiles[hexC].ownerId, null, 'neutral C not auto-claimed');
  assertEq(state.tiles[hexB].unitOwnerId, p2.id, 'loser p2 bounced back to origin B');
  assert(state.tiles[hexB].units.infantry < 2, 'loser p2 suffered clash losses');
  assert(Boolean(p2.intelCards[hexC]), 'loser p2 received updated Intel Card for C');
  assertEq(p2.intelCards[hexC].unitOwnerId, p1.id, 'p2 Intel Card shows p1 occupying C');
});

test('WEGO Lock-In Cycle: lockInYearOrders advances through surviving Houses, resolves Year on final lock-in, and resets queues', () => {
  const state = createPlayingState(3, [hexKey(-2, 0), hexKey(2, 0), hexKey(0, 2)]);
  const [p1, p2, p3] = state.players;
  const startYear = state.year;

  // Queue a march for p1 to confirm queues clear on resolution
  state.tiles[hexKey(-2, 0)].unitOwnerId = p1.id;
  state.tiles[hexKey(-2, 0)].units.infantry = 2;
  assertEq(queueMarch(state, p1.id, hexKey(-2, 0), hexKey(-1, 0)).ok, true, 'p1 queues march');

  assertEq(getLockedInProgress(state).lockedCount, 0, '0 locked initially');
  assertEq(getLockedInProgress(state).totalSurvivors, 3, '3 survivors');

  // P1 locks in -> advances to P2, does not resolve yet
  const r1 = lockInYearOrders(state, p1.id);
  assertEq(r1.ok, true, 'p1 lock-in ok');
  assertEq(r1.resolvedYear, false, 'year not resolved after p1');
  assertEq(p1.lockedInYear, true, 'p1 marked locked');
  assertEq(state.activePlayerIndex, 1, 'advanced to p2');
  assertEq(state.awaitingHandoff, true, 'privacy handoff set');
  assertEq(getLockedInProgress(state).lockedCount, 1, '1 locked after p1');

  // P2 locks in -> advances to P3, does not resolve yet
  const r2 = lockInYearOrders(state, p2.id);
  assertEq(r2.ok, true, 'p2 lock-in ok');
  assertEq(r2.resolvedYear, false, 'year not resolved after p2');
  assertEq(state.activePlayerIndex, 2, 'advanced to p3');
  assertEq(getLockedInProgress(state).lockedCount, 2, '2 locked after p2');

  // P3 (final House) locks in -> resolves simultaneous Year, increments year, resets queues & locks
  const r3 = lockInYearOrders(state, p3.id);
  assertEq(r3.ok, true, 'p3 lock-in ok');
  assertEq(r3.resolvedYear, true, 'year resolved on final House lock-in');
  assertEq(state.year, startYear + 1, 'state.year incremented');
  assertEq(state.activePlayerIndex, 0, 'activePlayerIndex reset to first surviving House');
  assertEq(state.awaitingHandoff, true, 'privacy handoff set for new year');
  assertEq(state.tiles[hexKey(-1, 0)].unitOwnerId, p1.id, 'p1 queued march executed during resolution');

  for (const p of state.players) {
    assertEq(p.queuedOrders.length, 0, `${p.id} queuedOrders reset`);
    assertEq(p.lockedInYear, false, `${p.id} lockedInYear reset`);
  }
  assertEq(getLockedInProgress(state).lockedCount, 0, '0 locked at start of new year');
});

test('WEGO Undo Lock-In & Year Intel Refresh: unlockYearOrders unlocks before resolution and live-vision Intel Cards refresh 1459 -> 1460', () => {
  const state = createPlayingState(2, [hexKey(-2, 0), hexKey(2, 0)]);
  const [p1, p2] = state.players;
  const p1CapId = p1.capitalHexId;
  const p1OutpostId = hexKey(-1, 0);
  const distantScoutId = hexKey(0, 2);

  // Give p1 an Outpost and a distant non-live scouted hex in Year 1459
  p1.resources = { food: 10, wood: 10, stone: 10 };
  p1.intelCards[p1OutpostId] = createIntelSnapshot(state.tiles[p1OutpostId], START_YEAR);
  assertEq(buildOutpost(state, p1.id, p1OutpostId).ok, true, 'p1 builds outpost in 1459');
  p1.intelCards[distantScoutId] = createIntelSnapshot(state.tiles[distantScoutId], START_YEAR);
  assertEq(hasLiveVision(state, p1.id, distantScoutId), false, 'distant scouted hex has no live vision');

  assertEq(p1.intelCards[p1CapId].observedYear, START_YEAR, 'capital intel starts at 1459');
  assertEq(p1.intelCards[p1OutpostId].observedYear, START_YEAR, 'outpost intel starts at 1459');
  assertEq(p1.intelCards[distantScoutId].observedYear, START_YEAR, 'distant intel starts at 1459');

  // Cannot unlock when not locked in
  assertEq(unlockYearOrders(state, p1.id).ok, false, 'unlockYearOrders rejected when not locked in');

  // P1 locks in, then unlocks before P2 locks in
  assertEq(lockInYearOrders(state, p1.id).ok, true, 'p1 locks in');
  assertEq(p1.lockedInYear, true, 'p1 is locked in');
  assertEq(getLockedInProgress(state).lockedCount, 1, '1 locked after p1 lock-in');

  const unlockRes = unlockYearOrders(state, p1.id);
  assertEq(unlockRes.ok, true, 'p1 unlocks year orders');
  assertEq(p1.lockedInYear, false, 'p1 lockedInYear cleared');
  assertEq(getLockedInProgress(state).lockedCount, 0, '0 locked after unlock');

  // P1 can queue a new order after unlocking, then re-lock
  state.tiles[p1CapId].unitOwnerId = p1.id;
  state.tiles[p1CapId].units.infantry = 1;
  assertEq(queueMarch(state, p1.id, p1CapId, p1OutpostId).ok, true, 'p1 queues march after unlocking');
  assertEq(lockInYearOrders(state, p1.id).resolvedYear, false, 'p1 re-locks in');

  // P2 locks in -> Year resolves 1459 -> 1460
  const r2 = lockInYearOrders(state, p2.id);
  assertEq(r2.ok, true, 'p2 locks in');
  assertEq(r2.resolvedYear, true, 'year resolves on p2 lock-in');
  assertEq(state.year, START_YEAR + 1, 'year advanced to 1460');
  assertEq(state.tiles[p1OutpostId].unitOwnerId, p1.id, 'p1 post-unlock march resolved');

  // Owned Capital & Outpost Intel Cards auto-refreshed to 1460; distant non-live hex remains at 1459
  assertEq(p1.intelCards[p1CapId].observedYear, START_YEAR + 1, 'capital intel refreshed to 1460');
  assertEq(p1.intelCards[p1OutpostId].observedYear, START_YEAR + 1, 'outpost intel refreshed to 1460');
  assertEq(p1.intelCards[distantScoutId].observedYear, START_YEAR, 'distant non-live scouted hex stays at 1459');
});

// ---------------------------------------------------------------------------
// Summary & Exit Status
// ---------------------------------------------------------------------------

const passed = results.filter((r) => r.ok).length;
const failed = results.filter((r) => !r.ok).length;
log(`\nSummary: ${passed} passed, ${failed} failed (${results.length} total)`);

if (failed > 0) {
  if (typeof process !== 'undefined' && typeof process.exit === 'function') {
    process.exit(1);
  }
  throw new Error(`${failed} test(s) failed`);
}
