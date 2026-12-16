/**
 * Cheat-Proof Fog-of-War View Filter & Uniform Action Dispatcher (`T-014A`)
 * Pure headless ES module — zero DOM/browser dependencies.
 */

import { hasLiveVision } from './gameEngine.js';

function cloneUnits(units) {
  return {
    infantry: units?.infantry || 0,
    archers: units?.archers || 0,
    cavalry: units?.cavalry || 0,
    siege: units?.siege || 0,
  };
}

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

function cloneOrder(order) {
  return {
    ...order,
    cost: order.cost ? { ...order.cost } : undefined,
  };
}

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
 */
export function getPlayerView(state, viewerPlayerId) {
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
    const sanitizedIntelCards = {};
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
