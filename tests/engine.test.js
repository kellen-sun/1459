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
  confirmCapitalRanks,
  createInitialState,
  draftScoutHex,
  getActivePlayer,
  resolveSimultaneousCapitals,
  toggleCapitalRank,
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
    assertEq(cap.unitOwnerId, p.id, `${p.id} unitOwnerId on capital`);
    assertEq(cap.units.infantry, 2, `${p.id} starts with 2 infantry`);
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
