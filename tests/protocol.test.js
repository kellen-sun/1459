/**
 * Automated Protocol & Fog-of-War Security Verification Suite for 1459 (`T-014A`)
 * Zero-dependency ES module test suite runnable via:
 *   /System/Library/Frameworks/JavaScriptCore.framework/Versions/A/Helpers/jsc -m tests/protocol.test.js
 *   node tests/protocol.test.js
 */

import { hexDistance, hexKey } from '../src/engine/hex.js';
import {
  START_YEAR,
  createInitialState,
  createIntelSnapshot,
  hasLiveVision,
  proposeTrade,
  queueBuildOutpost,
  queueMarch,
} from '../src/engine/gameEngine.js';
import { applyAction, getPlayerView } from '../src/engine/protocol.js';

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
// Helpers
// ---------------------------------------------------------------------------

function createPlayingState(playerCount = 3, capitalCoords = [hexKey(-2, 0), hexKey(2, 0), hexKey(0, 2)]) {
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
// 1. Fog-of-War Tile Sanitization Tests
// ---------------------------------------------------------------------------

test('getPlayerView: strips all secret tile fields on non-live-vision hexes and clones live-vision hexes', () => {
  const state = createPlayingState(3);
  const p1 = state.players[0];
  const p2 = state.players[1];

  // Give P2 a fortified capital with units and walls
  const p2Cap = state.tiles[p2.capitalHexId];
  p2Cap.walls = [true, false, true, false, false, false];
  p2Cap.unitOwnerId = p2.id;
  p2Cap.units = { infantry: 3, archers: 1, cavalry: 0, siege: 0 };

  // Give P1 an old static IntelCard for a distant hex (0, -2) — still NOT live vision!
  const scoutedOnlyId = hexKey(0, -2);
  p1.intelCards[scoutedOnlyId] = createIntelSnapshot(state.tiles[scoutedOnlyId], state.year);
  assertEq(hasLiveVision(state, p1.id, scoutedOnlyId), false, 'scouted-only hex has no live vision');

  const view = getPlayerView(state, p1.id);
  assertEq(view.viewerPlayerId, p1.id, 'viewerPlayerId set');
  assertEq(view.awaitingHandoff, false, 'awaitingHandoff always false in view');
  assertEq(view.privacyCurtainEnabled, false, 'privacyCurtainEnabled always false in view');

  const FORBIDDEN_TILE_KEYS = [
    'resource',
    'diceNumber',
    'relic',
    'ownerId',
    'building',
    'isCapital',
    'walls',
    'unitOwnerId',
    'units',
    'movedThisYear',
    'bombardedThisYear',
  ];

  let liveCount = 0;
  let shroudedCount = 0;

  for (const [hexId, tileView] of Object.entries(view.tiles)) {
    const live = hasLiveVision(state, p1.id, hexId);
    if (live) {
      liveCount += 1;
      assertEq(tileView.shrouded, undefined, `live hex ${hexId} is not shrouded`);
      assertEq(tileView.ownerId, state.tiles[hexId].ownerId, `live hex ${hexId} ownerId preserved`);
      assertEq(tileView.resource, state.tiles[hexId].resource, `live hex ${hexId} resource preserved`);
    } else {
      shroudedCount += 1;
      assertEq(tileView.shrouded, true, `hidden hex ${hexId} marked shrouded`);
      assertEq(tileView.id, state.tiles[hexId].id, `hidden hex ${hexId} id`);
      assertEq(tileView.label, state.tiles[hexId].label, `hidden hex ${hexId} label`);
      assertEq(tileView.q, state.tiles[hexId].q, `hidden hex ${hexId} q`);
      assertEq(tileView.r, state.tiles[hexId].r, `hidden hex ${hexId} r`);
      for (const forbidden of FORBIDDEN_TILE_KEYS) {
        assert(
          !(forbidden in tileView),
          `Fog-of-War LEAK: hidden hex ${hexId} exposed "${forbidden}"`
        );
      }
    }
  }

  assertEq(liveCount, 1, 'P1 has live vision only on own capital initially');
  assertEq(shroudedCount, 60, '60 other hexes are strictly shrouded');

  // Verify deep clone isolation: mutating live tile in view does NOT mutate authoritative state
  view.tiles[p1.capitalHexId].units.infantry = 99;
  assertEq(state.tiles[p1.capitalHexId].units.infantry, 0, 'view tile mutation did not affect state');
});

// ---------------------------------------------------------------------------
// 2. Rival Player Data & Intel Card Sanitization Tests
// ---------------------------------------------------------------------------

test('getPlayerView: strips rival secrets while preserving public counts and truthful trade intel metadata', () => {
  const state = createPlayingState(3);
  const p1 = state.players[0];
  const p2 = state.players[1];

  // Populate sensitive data on P2
  p2.resources = { food: 12, wood: 8, stone: 7 };
  p2.skills = { scouting: 3, construction: 2, warfare: 1 };
  p2.relicsClaimed = ['Ruin of the Hawk'];
  p2.liveSpyHexId = p1.capitalHexId;
  p2.draftScoutedIds = [hexKey(2, 0), hexKey(1, 0), hexKey(0, 0), hexKey(2, -1), hexKey(1, 1)];
  p2.draftRankedIds = [hexKey(2, 0), hexKey(1, 0), hexKey(0, 0)];
  p2.draftResultNote = 'Secret note mentioning capital';
  p2.tithePending = true;

  const p2AdjId = hexKey(1, 0);
  const p2AdjTile = state.tiles[p2AdjId];
  p2AdjTile.resource = 'stone';
  p2AdjTile.diceNumber = 8;
  p2AdjTile.walls = [false, true, false, false, false, false];
  p2AdjTile.units = { infantry: 2, archers: 0, cavalry: 1, siege: 0 };
  p2AdjTile.unitOwnerId = p2.id;
  p2.intelCards[p2AdjId] = createIntelSnapshot(p2AdjTile, state.year);

  // Queue a secret WEGO order for P2
  const p2OutpostHex = hexKey(2, -1);
  p2.intelCards[p2OutpostHex] = createIntelSnapshot(state.tiles[p2OutpostHex], state.year);
  assertEq(queueBuildOutpost(state, p2.id, p2OutpostHex).ok, true, 'p2 queues secret outpost');
  assertEq(queueMarch(state, p2.id, p2AdjId, hexKey(0, 0)).ok, true, 'p2 queues secret march');

  const view = getPlayerView(state, p1.id);
  const vP1 = view.players.find((p) => p.id === p1.id);
  const vP2 = view.players.find((p) => p.id === p2.id);

  // Viewer retains full own data
  assertEq(vP1.capitalHexId, p1.capitalHexId, 'viewer retains own capitalHexId');
  assertEq(vP1.ownedCount, 1, 'viewer ownedCount');
  assertEq(vP1.intelCardCount, Object.keys(p1.intelCards).length, 'viewer intelCardCount');

  // Rival secrets are completely stripped
  assertEq(vP2.capitalHexId, null, 'rival capitalHexId stripped');
  assertEq(vP2.resources.food, 0, 'rival food stripped');
  assertEq(vP2.resources.wood, 0, 'rival wood stripped');
  assertEq(vP2.resources.stone, 0, 'rival stone stripped');
  assertEq(Object.keys(vP2.skills).length, 0, 'rival skills stripped');
  assertEq(vP2.queuedOrders.length, 0, 'rival queuedOrders stripped');
  assertEq(vP2.draftScoutedIds.length, 0, 'rival draftScoutedIds stripped');
  assertEq(vP2.draftRankedIds.length, 0, 'rival draftRankedIds stripped');
  assertEq(vP2.draftResultNote, null, 'rival draftResultNote stripped');
  assertEq(vP2.liveSpyHexId, null, 'rival liveSpyHexId stripped');
  assertEq(vP2.tithePending, false, 'rival tithePending stripped');

  // Public metadata preserved accurately
  assertEq(vP2.ownedCount, 1, 'rival ownedCount accurate');
  assertEq(vP2.relicsClaimed.length, 1, 'rival relicsClaimed preserved');
  assertEq(vP2.relicsClaimed[0], 'Ruin of the Hawk', 'rival relic name preserved');
  assertEq(vP2.intelCardCount, Object.keys(p2.intelCards).length, 'rival intelCardCount accurate');

  // Rival intelCards expose ONLY { hexId, label, observedYear }
  const vP2Card = vP2.intelCards[p2AdjId];
  assert(Boolean(vP2Card), 'rival intelCard metadata present for trade UI');
  const keys = Object.keys(vP2Card).sort();
  assertEq(keys.join(','), 'hexId,label,observedYear', 'rival intelCard has ONLY hexId, label, observedYear');
  assertEq(vP2Card.hexId, p2AdjId, 'rival intelCard hexId');
  assertEq(vP2Card.label, p2AdjTile.label, 'rival intelCard label');
  assertEq(vP2Card.observedYear, state.year, 'rival intelCard observedYear');
});

// ---------------------------------------------------------------------------
// 3. Private Diplomatic Dispatches Filtering Tests
// ---------------------------------------------------------------------------

test('getPlayerView: hides private pendingTrades between two other rivals (p2 <-> p3) from p1', () => {
  const state = createPlayingState(3);
  const [p1, p2, p3] = state.players;
  p1.resources = { food: 5, wood: 5, stone: 5 };
  p2.resources = { food: 5, wood: 5, stone: 5 };
  p3.resources = { food: 5, wood: 5, stone: 5 };

  const privateRivalTrade = proposeTrade(state, {
    fromPlayerId: p2.id,
    toPlayerId: p3.id,
    offerResources: { food: 2, wood: 0, stone: 0 },
    requestResources: { food: 0, wood: 2, stone: 0 },
    offerIntelIds: [],
    requestIntelIds: [],
  });
  assertEq(privateRivalTrade.ok, true, 'p2 -> p3 trade created');

  const p1OutgoingTrade = proposeTrade(state, {
    fromPlayerId: p1.id,
    toPlayerId: p2.id,
    offerResources: { food: 1, wood: 0, stone: 0 },
    requestResources: { food: 0, wood: 1, stone: 0 },
    offerIntelIds: [],
    requestIntelIds: [],
  });
  assertEq(p1OutgoingTrade.ok, true, 'p1 -> p2 trade created');

  const p1IncomingTrade = proposeTrade(state, {
    fromPlayerId: p3.id,
    toPlayerId: p1.id,
    offerResources: { food: 0, wood: 0, stone: 1 },
    requestResources: { food: 1, wood: 0, stone: 0 },
    offerIntelIds: [],
    requestIntelIds: [],
  });
  assertEq(p1IncomingTrade.ok, true, 'p3 -> p1 trade created');

  const viewP1 = getPlayerView(state, p1.id);
  assertEq(viewP1.pendingTrades.length, 2, 'p1 sees only its 2 trades');
  assert(
    !viewP1.pendingTrades.some((t) => t.id === privateRivalTrade.trade.id),
    'p1 cannot see private p2 <-> p3 trade'
  );

  const viewP3 = getPlayerView(state, p3.id);
  assertEq(viewP3.pendingTrades.length, 2, 'p3 sees p2->p3 and p3->p1');
  assert(
    !viewP3.pendingTrades.some((t) => t.id === p1OutgoingTrade.trade.id),
    'p3 cannot see private p1 <-> p2 trade'
  );
});

// ---------------------------------------------------------------------------
// 4. applyAction: Simultaneous Online Turn 0 Draft + Full Playing & WEGO Flow
// ---------------------------------------------------------------------------

test('applyAction: simultaneous online Turn 0 Draft (interleaved p1 & p2) resolves Capitals and enters Year 1459', () => {
  const state = createInitialState(2);
  state.onlineSimultaneousDraft = true;
  state.privacyCurtainEnabled = false;

  const p1Picks = [hexKey(-2, 0), hexKey(-3, 1), hexKey(-1, -2), hexKey(0, -3), hexKey(-2, 2)];
  const p2Picks = [hexKey(-2, 0), hexKey(2, 0), hexKey(3, -1), hexKey(1, 2), hexKey(0, 3)];

  // Interleave scouting between P1 and P2 in arbitrary order
  for (let i = 0; i < 5; i++) {
    assertEq(applyAction(state, 'p2', { type: 'DRAFT_SCOUT', hexId: p2Picks[i] }).ok, true, `p2 scout ${i + 1}`);
    assertEq(applyAction(state, 'p1', { type: 'DRAFT_SCOUT', hexId: p1Picks[i] }).ok, true, `p1 scout ${i + 1}`);
  }

  // Duplicate or 6th scout rejected
  assertEq(applyAction(state, 'p1', { type: 'DRAFT_SCOUT', hexId: hexKey(0, 0) }).ok, false, '6th scout rejected');

  // P2 ranks 3 and confirms BEFORE P1 finishes ranking
  assertEq(applyAction(state, 'p2', { type: 'TOGGLE_CAPITAL_RANK', hexId: p2Picks[0] }).ok, true, 'p2 rank 1');
  assertEq(applyAction(state, 'p2', { type: 'TOGGLE_CAPITAL_RANK', hexId: p2Picks[1] }).ok, true, 'p2 rank 2');
  assertEq(applyAction(state, 'p2', { type: 'CONFIRM_CAPITAL_RANKS' }).ok, false, 'p2 cannot confirm with 2 ranks');
  assertEq(applyAction(state, 'p2', { type: 'TOGGLE_CAPITAL_RANK', hexId: p2Picks[2] }).ok, true, 'p2 rank 3');

  const p2Confirm = applyAction(state, 'p2', { type: 'CONFIRM_CAPITAL_RANKS' });
  assertEq(p2Confirm.ok, true, 'p2 confirms ranks');
  assertEq(p2Confirm.allConfirmed, false, 'waiting on p1');
  assertEq(state.phase, 'draft_scout', 'still in draft until all confirm');

  // P2 cannot modify ranks after confirming
  assertEq(applyAction(state, 'p2', { type: 'TOGGLE_CAPITAL_RANK', hexId: p2Picks[0] }).ok, false, 'p2 locked after confirm');

  // Now P1 ranks 3 and confirms -> resolves simultaneously and starts Year 1459!
  assertEq(applyAction(state, 'p1', { type: 'TOGGLE_CAPITAL_RANK', hexId: p1Picks[0] }).ok, true, 'p1 rank 1');
  assertEq(applyAction(state, 'p1', { type: 'TOGGLE_CAPITAL_RANK', hexId: p1Picks[1] }).ok, true, 'p1 rank 2');
  assertEq(applyAction(state, 'p1', { type: 'TOGGLE_CAPITAL_RANK', hexId: p1Picks[2] }).ok, true, 'p1 rank 3');

  const p1Confirm = applyAction(state, 'p1', { type: 'CONFIRM_CAPITAL_RANKS' });
  assertEq(p1Confirm.ok, true, 'p1 confirms ranks');
  assertEq(p1Confirm.allConfirmed, true, 'all confirmed triggers resolution');
  assertEq(state.phase, 'playing', 'entered playing phase');
  assertEq(state.year, START_YEAR, 'Year 1459');
  assert(state.lastRoll !== null, 'initial Year 1459 roll occurred');

  const cap1 = state.tiles[state.players[0].capitalHexId];
  const cap2 = state.tiles[state.players[1].capitalHexId];
  assert(Boolean(cap1) && Boolean(cap2), 'both Capitals placed');
  assert(hexDistance(cap1, cap2) >= 2, 'Capitals respect >= 2 spacing');
});

test('applyAction: playing phase actions, RESPOND_TRADE recipient guard, LOCK_IN_YEAR guard, and Year 1459 -> 1460 resolution', () => {
  const state = createPlayingState(2, [hexKey(-2, 0), hexKey(2, 0)]);
  const p1 = state.players[0];
  const p2 = state.players[1];

  // 1. Tithe
  const titheRes = applyAction(state, 'p1', { type: 'CLAIM_TITHE', resource: 'food' });
  assertEq(titheRes.ok, true, 'p1 claims food tithe');
  assertEq(p1.resources.food, 1, 'p1 has 1 food');

  // 2. On-Foot Scout adjacent hex
  const p1AdjId = hexKey(-1, 0);
  const scoutRes = applyAction(state, 'p1', { type: 'SCOUT_HEX', hexId: p1AdjId });
  assertEq(scoutRes.ok, true, 'p1 scouts adjacent hex');
  assert(Boolean(p1.intelCards[p1AdjId]), 'p1 received intel card');

  // 3. Recruit & Queue WEGO Orders (Outpost + March + Cancel)
  p1.resources = { food: 10, wood: 10, stone: 10 };
  p2.resources = { food: 10, wood: 10, stone: 10 };
  assertEq(applyAction(state, 'p1', { type: 'RECRUIT_UNIT', hexId: p1.capitalHexId, unitType: 'infantry' }).ok, true, 'p1 recruits infantry');
  const qOutpost = applyAction(state, 'p1', { type: 'QUEUE_OUTPOST', hexId: p1AdjId });
  assertEq(qOutpost.ok, true, 'p1 queues outpost');
  const qMarch = applyAction(state, 'p1', { type: 'QUEUE_MARCH', fromHexId: p1.capitalHexId, toHexId: p1AdjId });
  assertEq(qMarch.ok, true, 'p1 queues march');

  // Cancel and re-queue march to test CANCEL_ORDER
  assertEq(applyAction(state, 'p1', { type: 'CANCEL_ORDER', orderId: qMarch.order.id }).ok, true, 'p1 cancels march');
  assertEq(applyAction(state, 'p1', { type: 'QUEUE_MARCH', fromHexId: p1.capitalHexId, toHexId: p1AdjId }).ok, true, 'p1 re-queues march');

  // 4. Trade proposal & recipient authorization check
  const tradeRes = applyAction(state, 'p1', {
    type: 'PROPOSE_TRADE',
    offer: {
      toPlayerId: 'p2',
      offerResources: { food: 1, wood: 0, stone: 0 },
      requestResources: { food: 0, wood: 1, stone: 0 },
      offerIntelIds: [],
      requestIntelIds: [],
    },
  });
  assertEq(tradeRes.ok, true, 'p1 proposes trade to p2');
  // P1 cannot accept their own trade!
  assertEq(
    applyAction(state, 'p1', { type: 'RESPOND_TRADE', tradeId: tradeRes.trade.id, accept: true }).ok,
    false,
    'sender cannot respond to own trade'
  );
  // P2 can accept
  assertEq(
    applyAction(state, 'p2', { type: 'RESPOND_TRADE', tradeId: tradeRes.trade.id, accept: true }).ok,
    true,
    'recipient p2 accepts trade'
  );

  // 5. P1 locks in -> subsequent actions from P1 are rejected!
  const lock1 = applyAction(state, 'p1', { type: 'LOCK_IN_YEAR' });
  assertEq(lock1.ok, true, 'p1 locks in year');
  assertEq(lock1.resolvedYear, false, 'year waits for p2');
  assertEq(state.year, START_YEAR, 'still Year 1459');

  assertEq(
    applyAction(state, 'p1', { type: 'RECRUIT_UNIT', hexId: p1.capitalHexId, unitType: 'infantry' }).ok,
    false,
    'p1 recruit rejected after LOCK_IN_YEAR'
  );
  assertEq(
    applyAction(state, 'p1', { type: 'CANCEL_ORDER', orderId: qOutpost.order.id }).ok,
    false,
    'p1 cancel rejected after LOCK_IN_YEAR'
  );

  // P2 can still act before locking in
  assertEq(applyAction(state, 'p2', { type: 'CLAIM_TITHE', resource: 'stone' }).ok, true, 'p2 claims tithe while p1 locked');

  // 6. P2 locks in -> Year resolves 1459 -> 1460!
  const lock2 = applyAction(state, 'p2', { type: 'LOCK_IN_YEAR' });
  assertEq(lock2.ok, true, 'p2 locks in year');
  assertEq(lock2.resolvedYear, true, 'year resolves on final player lock-in');
  assertEq(state.year, START_YEAR + 1, 'Year advanced 1459 -> 1460');
  assertEq(state.tiles[p1AdjId].ownerId, 'p1', 'p1 queued outpost built during resolution');
  assertEq(state.tiles[p1AdjId].unitOwnerId, 'p1', 'p1 queued march executed during resolution');
  assertEq(p1.lockedInYear, false, 'p1 lock reset for new year');
  assertEq(p2.lockedInYear, false, 'p2 lock reset for new year');
});

test('applyAction: preserves sequential local hotseat draft when onlineSimultaneousDraft is falsy', () => {
  const state = createInitialState(2);
  const ids = Object.keys(state.tiles);

  // Out-of-turn p2 draft scout rejected in local hotseat mode
  assertEq(applyAction(state, 'p2', { type: 'DRAFT_SCOUT', hexId: ids[0] }).ok, false, 'p2 rejected out of turn');

  // P1 drafts 5, ranks 3, confirms
  for (let i = 0; i < 5; i++) {
    assertEq(applyAction(state, 'p1', { type: 'DRAFT_SCOUT', hexId: ids[i] }).ok, true, `hotseat p1 scout ${i + 1}`);
  }
  assertEq(state.phase, 'draft_rank', 'hotseat transitions to draft_rank');
  for (let i = 0; i < 3; i++) {
    assertEq(applyAction(state, 'p1', { type: 'TOGGLE_CAPITAL_RANK', hexId: ids[i] }).ok, true, `hotseat p1 rank ${i + 1}`);
  }
  assertEq(applyAction(state, 'p1', { type: 'CONFIRM_CAPITAL_RANKS' }).ok, true, 'hotseat p1 confirm');
  assertEq(state.activePlayerIndex, 1, 'hotseat advances to p2');
  assertEq(state.phase, 'draft_scout', 'hotseat resets to draft_scout for p2');
});

test('applyAction: UNLOCK_YEAR bypasses lockedInYear guard, allows editing/queueing, and refreshes owned Intel Cards on Year 1459 -> 1460', () => {
  const state = createPlayingState(2, [hexKey(-2, 0), hexKey(2, 0)]);
  const [p1, p2] = state.players;
  const p1CapId = p1.capitalHexId;
  const p1AdjId = hexKey(-1, 0);
  const distantScoutId = hexKey(0, 2);

  p1.resources = { food: 10, wood: 10, stone: 10 };
  p1.intelCards[p1AdjId] = createIntelSnapshot(state.tiles[p1AdjId], START_YEAR);
  p1.intelCards[distantScoutId] = createIntelSnapshot(state.tiles[distantScoutId], START_YEAR);

  // UNLOCK_YEAR fails if not yet locked in
  assertEq(applyAction(state, 'p1', { type: 'UNLOCK_YEAR' }).ok, false, 'UNLOCK_YEAR rejected before lock-in');

  // P1 locks in -> normal actions rejected, but UNLOCK_YEAR succeeds!
  assertEq(applyAction(state, 'p1', { type: 'LOCK_IN_YEAR' }).ok, true, 'p1 locks in');
  assertEq(
    applyAction(state, 'p1', { type: 'QUEUE_OUTPOST', hexId: p1AdjId }).ok,
    false,
    'QUEUE_OUTPOST rejected while locked in'
  );

  const unlockRes = applyAction(state, 'p1', { type: 'UNLOCK_YEAR' });
  assertEq(unlockRes.ok, true, 'UNLOCK_YEAR succeeds while locked in');
  assertEq(p1.lockedInYear, false, 'p1 unlocked');

  // P1 can now edit/queue orders again and re-lock in
  const qOutpost = applyAction(state, 'p1', { type: 'QUEUE_OUTPOST', hexId: p1AdjId });
  assertEq(qOutpost.ok, true, 'p1 queues outpost after UNLOCK_YEAR');
  assertEq(applyAction(state, 'p1', { type: 'LOCK_IN_YEAR' }).resolvedYear, false, 'p1 re-locks in');

  // P2 locks in -> Year resolves 1459 -> 1460
  const lock2 = applyAction(state, 'p2', { type: 'LOCK_IN_YEAR' });
  assertEq(lock2.ok, true, 'p2 locks in');
  assertEq(lock2.resolvedYear, true, 'year resolves on final lock-in');
  assertEq(state.year, START_YEAR + 1, 'year advanced 1459 -> 1460');

  // Verify via sanitized getPlayerView that Capital & new Outpost Intel Cards refreshed to 1460,
  // while distant non-live scouted hex remains at 1459
  const viewP1 = getPlayerView(state, 'p1');
  const vP1 = viewP1.players.find((p) => p.id === 'p1');
  assertEq(vP1.intelCards[p1CapId].observedYear, START_YEAR + 1, 'view Capital Intel Card updated to 1460');
  assertEq(vP1.intelCards[p1AdjId].observedYear, START_YEAR + 1, 'view Outpost Intel Card updated to 1460');
  assertEq(vP1.intelCards[distantScoutId].observedYear, START_YEAR, 'view distant non-live Intel Card stayed 1459');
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
