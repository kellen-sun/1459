/**
 * Cheat-Proof Fog-of-War View Filter & Uniform Action Dispatcher (`T-014A`)
 * Pure headless ES module — zero DOM/browser dependencies.
 */

import {
  buildCity,
  cancelQueuedOrder,
  claimCapitalTithe,
  confirmCapitalRanks,
  createIntelSnapshot,
  draftScoutHex,
  getActivePlayer,
  getPlayerById,
  hasLiveVision,
  lockInYearOrders,
  merchantExchange,
  proposeTrade,
  queueBombard,
  queueBuildEdgeWall,
  queueBuildOutpost,
  queueMarch,
  recruitUnit,
  resolveSimultaneousCapitals,
  respondToTrade,
  scoutHex,
  setLiveSpy,
  startYearRollAndHarvest,
  toggleCapitalRank,
  unlockSkillTier,
  unlockYearOrders,
} from './gameEngine.js';

/**
 * @param {Partial<import('./types.d.ts').UnitRoster> | null | undefined} units
 * @returns {import('./types.d.ts').UnitRoster}
 */
function cloneUnits(units) {
  return {
    infantry: units?.infantry || 0,
    archers: units?.archers || 0,
    cavalry: units?.cavalry || 0,
    siege: units?.siege || 0,
  };
}

/**
 * @param {boolean[] | null | undefined} walls
 * @returns {boolean[]}
 */
function cloneWalls(walls) {
  if (!Array.isArray(walls)) return [false, false, false, false, false, false];
  return [
    Boolean(walls[0]),
    Boolean(walls[1]),
    Boolean(walls[2]),
    Boolean(walls[3]),
    Boolean(walls[4]),
    Boolean(walls[5]),
  ];
}

/**
 * @param {import('./types.d.ts').IntelCard} card
 * @returns {import('./types.d.ts').IntelCard}
 */
function cloneIntelCard(card) {
  return {
    hexId: card.hexId,
    label: card.label,
    observedYear: card.observedYear,
    resource: card.resource,
    diceNumber: card.diceNumber ?? null,
    relic: card.relic ? { ...card.relic } : null,
    ownerId: card.ownerId ?? null,
    building: card.building ?? null,
    isCapital: Boolean(card.isCapital),
    unitOwnerId: card.unitOwnerId ?? null,
    walls: cloneWalls(card.walls),
    units: cloneUnits(card.units),
  };
}

/**
 * @param {import('./types.d.ts').HexTile} tile
 * @returns {import('./types.d.ts').HexTile}
 */
function cloneTileLive(tile) {
  return {
    id: tile.id,
    label: tile.label,
    q: tile.q,
    r: tile.r,
    resource: tile.resource,
    diceNumber: tile.diceNumber ?? null,
    relic: tile.relic ? { ...tile.relic } : null,
    ownerId: tile.ownerId ?? null,
    building: tile.building ?? null,
    isCapital: Boolean(tile.isCapital),
    walls: cloneWalls(tile.walls),
    unitOwnerId: tile.unitOwnerId ?? null,
    units: cloneUnits(tile.units),
    movedThisYear: Boolean(tile.movedThisYear),
    bombardedThisYear: Boolean(tile.bombardedThisYear),
  };
}

/**
 * @param {import('./types.d.ts').QueuedOrder} order
 * @returns {import('./types.d.ts').QueuedOrder}
 */
function cloneOrder(order) {
  return {
    ...order,
    cost: order.cost ? { ...order.cost } : undefined,
  };
}

/**
 * @param {import('./types.d.ts').TradeOffer} trade
 * @returns {import('./types.d.ts').TradeOffer}
 */
function cloneTrade(trade) {
  return {
    id: trade.id,
    fromPlayerId: trade.fromPlayerId,
    toPlayerId: trade.toPlayerId,
    offerIntelMeta: Array.isArray(trade.offerIntelMeta)
      ? trade.offerIntelMeta.map((m) => ({
          hexId: m.hexId,
          label: m.label,
          observedYear: m.observedYear,
        }))
      : [],
    requestIntelMeta: Array.isArray(trade.requestIntelMeta)
      ? trade.requestIntelMeta.map((m) => ({
          hexId: m.hexId,
          label: m.label,
          observedYear: m.observedYear,
        }))
      : [],
    offerResources: {
      food: trade.offerResources?.food || 0,
      wood: trade.offerResources?.wood || 0,
      stone: trade.offerResources?.stone || 0,
    },
    requestResources: {
      food: trade.requestResources?.food || 0,
      wood: trade.requestResources?.wood || 0,
      stone: trade.requestResources?.stone || 0,
    },
    createdYear: trade.createdYear,
  };
}

/**
 * Returns a cheat-proof, Fog-of-War sanitized clone of `state` safe to send
 * over WebSocket to `viewerPlayerId`'s browser client.
 * @param {import('./types.d.ts').GameState} state
 * @param {string} viewerPlayerId
 * @returns {import('./types.d.ts').PlayerView}
 */
export function getPlayerView(state, viewerPlayerId) {
  /** @type {Record<string, number>} */
  const ownedCounts = {};
  for (const tile of Object.values(state.tiles || {})) {
    if (tile.ownerId) {
      ownedCounts[tile.ownerId] = (ownedCounts[tile.ownerId] || 0) + 1;
    }
  }

  const players = (state.players || []).map((p) => {
    const ownedCount = ownedCounts[p.id] || 0;
    const rawIntel = p.intelCards || {};
    const intelCardCount = Object.keys(rawIntel).length;

    if (p.id === viewerPlayerId) {
      /** @type {Record<string, import('./types.d.ts').IntelCard>} */
      const intelCards = {};
      for (const [hexId, card] of Object.entries(rawIntel)) {
        intelCards[hexId] = cloneIntelCard(card);
      }

      return {
        id: p.id,
        name: p.name,
        color: p.color,
        eliminated: Boolean(p.eliminated),
        capitalHexId: p.capitalHexId ?? null,
        resources: {
          food: p.resources?.food || 0,
          wood: p.resources?.wood || 0,
          stone: p.resources?.stone || 0,
        },
        skills: {
          scouting: p.skills?.scouting || 0,
          construction: p.skills?.construction || 0,
          warfare: p.skills?.warfare || 0,
        },
        relicsClaimed: Array.isArray(p.relicsClaimed) ? [...p.relicsClaimed] : [],
        draftScoutedIds: Array.isArray(p.draftScoutedIds) ? [...p.draftScoutedIds] : [],
        draftRankedIds: Array.isArray(p.draftRankedIds) ? [...p.draftRankedIds] : [],
        draftConfirmed: Boolean(p.draftConfirmed),
        draftResultNote: p.draftResultNote ?? null,
        tithePending: Boolean(p.tithePending),
        liveSpyHexId: p.liveSpyHexId ?? null,
        queuedOrders: Array.isArray(p.queuedOrders) ? p.queuedOrders.map(cloneOrder) : [],
        lockedInYear: Boolean(p.lockedInYear),
        intelCards,
        intelCardCount,
        ownedCount,
      };
    }

    // Rival player: strip all private economy, draft, spy, skill, and intel snapshot secrets.
    // Expose only { hexId, label, observedYear } metadata for truthful trade requests.
    /** @type {Record<string, import('./types.d.ts').SanitizedIntelMeta>} */
    const sanitizedIntelCards = {};
    /** @type {import('./types.d.ts').SanitizedIntelMeta[]} */
    const intelCardMeta = [];
    for (const [hexId, card] of Object.entries(rawIntel)) {
      const meta = {
        hexId: card.hexId,
        label: card.label,
        observedYear: card.observedYear,
      };
      sanitizedIntelCards[hexId] = meta;
      intelCardMeta.push({ ...meta });
    }

    return {
      id: p.id,
      name: p.name,
      color: p.color,
      eliminated: Boolean(p.eliminated),
      capitalHexId: null,
      resources: { food: 0, wood: 0, stone: 0 },
      skills: {},
      relicsClaimed: Array.isArray(p.relicsClaimed) ? [...p.relicsClaimed] : [],
      draftScoutedIds: [],
      draftRankedIds: [],
      draftConfirmed: Boolean(p.draftConfirmed),
      draftResultNote: null,
      tithePending: false,
      liveSpyHexId: null,
      queuedOrders: [],
      lockedInYear: Boolean(p.lockedInYear),
      intelCards: sanitizedIntelCards,
      intelCardMeta,
      intelCardCount,
      ownedCount,
    };
  });

  /** @type {Record<string, import('./types.d.ts').HexTile | import('./types.d.ts').ShroudedTile>} */
  const tiles = {};
  for (const [hexId, tile] of Object.entries(state.tiles || {})) {
    if (hasLiveVision(state, viewerPlayerId, hexId)) {
      tiles[hexId] = cloneTileLive(tile);
    } else {
      tiles[hexId] = {
        id: tile.id,
        label: tile.label,
        q: tile.q,
        r: tile.r,
        shrouded: true,
      };
    }
  }

  const pendingTrades = (state.pendingTrades || [])
    .filter((t) => t.fromPlayerId === viewerPlayerId || t.toPlayerId === viewerPlayerId)
    .map(cloneTrade);

  return {
    year: state.year,
    phase: state.phase,
    activePlayerIndex: state.activePlayerIndex,
    awaitingHandoff: false,
    privacyCurtainEnabled: false,
    onlineSimultaneousDraft: Boolean(state.onlineSimultaneousDraft),
    lastRoll: state.lastRoll ? { ...state.lastRoll } : null,
    winnerId: state.winnerId ?? null,
    log: Array.isArray(state.log) ? state.log.map((entry) => ({ ...entry })) : [],
    viewerPlayerId,
    players,
    tiles,
    pendingTrades,
  };
}

// ---------------------------------------------------------------------------
// Simultaneous Online Draft Helpers
// ---------------------------------------------------------------------------

/**
 * @param {import('./types.d.ts').GamePhase} phase
 * @returns {boolean}
 */
function isDraftPhase(phase) {
  return phase === 'draft_scout' || phase === 'draft_rank';
}

/**
 * @param {import('./types.d.ts').GameState} state
 * @param {import('./types.d.ts').PlayerState} player
 * @param {string} hexId
 * @returns {import('./types.d.ts').ActionResult<{ scoutedCount: number }>}
 */
function handleSimultaneousDraftScout(state, player, hexId) {
  if (player.draftConfirmed) {
    return { ok: false, error: 'You have already confirmed your Capital picks.' };
  }
  const tile = state.tiles?.[hexId];
  if (!tile) {
    return { ok: false, error: 'Invalid hex.' };
  }
  if (player.draftScoutedIds.includes(hexId)) {
    return { ok: false, error: 'You already scouted this hex.' };
  }
  if (player.draftScoutedIds.length >= 5) {
    return { ok: false, error: 'You have already scouted 5 hexes.' };
  }

  player.draftScoutedIds.push(hexId);
  player.intelCards[hexId] = createIntelSnapshot(tile, state.year);
  return { ok: true, scoutedCount: player.draftScoutedIds.length };
}

/**
 * @param {import('./types.d.ts').GameState} state
 * @param {import('./types.d.ts').PlayerState} player
 * @param {string} hexId
 * @returns {import('./types.d.ts').ActionResult<{ rankedIds: string[] }>}
 */
function handleSimultaneousToggleRank(state, player, hexId) {
  if (player.draftConfirmed) {
    return { ok: false, error: 'You have already confirmed your Capital picks.' };
  }
  if (player.draftScoutedIds.length < 5) {
    return { ok: false, error: 'Scout 5 hexes before ranking your Capital choices.' };
  }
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
 * @param {import('./types.d.ts').GameState} state
 * @param {import('./types.d.ts').PlayerState} player
 * @returns {import('./types.d.ts').ActionResult<{ allConfirmed: boolean }>}
 */
function handleSimultaneousConfirmRanks(state, player) {
  if (player.draftConfirmed) {
    return { ok: false, error: 'You have already confirmed your Capital picks.' };
  }
  if (player.draftScoutedIds.length < 5) {
    return { ok: false, error: 'Scout 5 hexes before confirming.' };
  }
  if (player.draftRankedIds.length !== 3) {
    return { ok: false, error: 'Rank 3 of your 5 scouted hexes before confirming.' };
  }

  player.draftConfirmed = true;

  const allConfirmed = state.players.every((p) => p.eliminated || p.draftConfirmed === true);
  if (allConfirmed) {
    resolveSimultaneousCapitals(state);
    state.activePlayerIndex = 0;
    state.phase = 'playing';
    startYearRollAndHarvest(state);
    return { ok: true, allConfirmed: true };
  }

  return { ok: true, allConfirmed: false };
}

// ---------------------------------------------------------------------------
// Uniform Action Dispatcher
// ---------------------------------------------------------------------------

const DRAFT_ACTION_TYPES = new Set([
  'DRAFT_SCOUT',
  'TOGGLE_CAPITAL_RANK',
  'CONFIRM_CAPITAL_RANKS',
]);

/**
 * Uniformly validates and dispatches any player action against authoritative `state`.
 * Supports both simultaneous online Turn 0 Draft (`state.onlineSimultaneousDraft`)
 * and sequential local hotseat draft, plus all playing-phase & WEGO actions.
 * @param {import('./types.d.ts').GameState} state
 * @param {string} playerId
 * @param {import('./types.d.ts').GameAction} action
 * @returns {import('./types.d.ts').ActionResult}
 */
export function applyAction(state, playerId, action) {
  if (!state || typeof state !== 'object') {
    return { ok: false, error: 'Invalid game state.' };
  }
  if (!action || typeof action.type !== 'string') {
    return { ok: false, error: 'Invalid action payload.' };
  }

  const player = getPlayerById(state, playerId);
  if (!player) {
    return { ok: false, error: 'Unknown player.' };
  }
  if (player.eliminated) {
    return { ok: false, error: 'Eliminated players cannot perform actions.' };
  }

  // Turn 0 Draft actions
  if (DRAFT_ACTION_TYPES.has(action.type)) {
    if (!isDraftPhase(state.phase)) {
      return { ok: false, error: 'Not in draft phase.' };
    }

    if (state.onlineSimultaneousDraft) {
      if (action.type === 'DRAFT_SCOUT') {
        return handleSimultaneousDraftScout(state, player, action.hexId);
      }
      if (action.type === 'TOGGLE_CAPITAL_RANK') {
        return handleSimultaneousToggleRank(state, player, action.hexId);
      }
      if (action.type === 'CONFIRM_CAPITAL_RANKS') {
        return handleSimultaneousConfirmRanks(state, player);
      }
    }

    // Local sequential hotseat draft
    const active = getActivePlayer(state);
    if (!active || active.id !== playerId) {
      return { ok: false, error: 'It is not your turn to draft.' };
    }
    if (action.type === 'DRAFT_SCOUT') {
      return draftScoutHex(state, action.hexId);
    }
    if (action.type === 'TOGGLE_CAPITAL_RANK') {
      return toggleCapitalRank(state, action.hexId);
    }
    if (action.type === 'CONFIRM_CAPITAL_RANKS') {
      const res = confirmCapitalRanks(state);
      if (res.ok) {
        player.draftConfirmed = true;
      }
      return res;
    }
  }

  // Playing-phase actions
  if (state.phase !== 'playing') {
    return { ok: false, error: 'Game is not in active play.' };
  }
  if (action.type === 'UNLOCK_YEAR') {
    return unlockYearOrders(state, playerId);
  }
  if (player.lockedInYear) {
    return { ok: false, error: 'Orders are already locked in for this year.' };
  }

  switch (action.type) {
    case 'CLAIM_TITHE':
      return claimCapitalTithe(state, playerId, action.resource);

    case 'MERCHANT_EXCHANGE':
      return merchantExchange(state, playerId, action.giveResource, action.getResource);

    case 'SCOUT_HEX':
      return scoutHex(state, playerId, action.hexId);

    case 'UNLOCK_SKILL':
      return unlockSkillTier(state, playerId, action.branchId);

    case 'BUILD_CITY':
      return buildCity(state, playerId, action.hexId);

    case 'RECRUIT_UNIT':
      return recruitUnit(state, playerId, action.hexId, action.unitType);

    case 'SET_LIVE_SPY':
      return setLiveSpy(state, playerId, action.hexId);

    case 'QUEUE_OUTPOST':
      return queueBuildOutpost(state, playerId, action.hexId);

    case 'QUEUE_WALL':
      return queueBuildEdgeWall(state, playerId, action.hexId, action.edgeIndex);

    case 'QUEUE_BOMBARD':
      return queueBombard(state, playerId, action.fromHexId, action.toHexId);

    case 'QUEUE_MARCH':
      return queueMarch(state, playerId, action.fromHexId, action.toHexId);

    case 'CANCEL_ORDER':
      return cancelQueuedOrder(state, playerId, action.orderId);

    case 'PROPOSE_TRADE':
      if (!action.offer || typeof action.offer !== 'object') {
        return { ok: false, error: 'Invalid trade offer.' };
      }
      return proposeTrade(state, { ...action.offer, fromPlayerId: playerId });

    case 'RESPOND_TRADE': {
      const trade = (state.pendingTrades || []).find((t) => t.id === action.tradeId);
      if (!trade) {
        return { ok: false, error: 'Trade offer not found.' };
      }
      if (trade.toPlayerId !== playerId) {
        return { ok: false, error: 'Only the recipient can respond to this trade offer.' };
      }
      return respondToTrade(state, action.tradeId, Boolean(action.accept));
    }

    case 'LOCK_IN_YEAR':
      return lockInYearOrders(state, playerId);

    default:
      return { ok: false, error: `Unknown action type: ${action.type}` };
  }
}
