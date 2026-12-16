import { canAfford, deductCost } from './skillTree.js';
import { addLog, emptyUnits, getPlayerById } from './state.js';

let nextTradeId = 1;

/**
 * @param {import('./types.d.ts').IntelCard} card
 * @returns {import('./types.d.ts').IntelCard}
 */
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

/**
 * Propose a truthful trade offer between two players.
 * Offered Intel Cards are referenced by hexId + observedYear (contents stay hidden until accepted).
 * @param {import('./types.d.ts').GameState} state
 * @param {import('./types.d.ts').TradeProposalInput} offer
 * @returns {import('./types.d.ts').ActionResult<{ trade: import('./types.d.ts').TradeOffer }>}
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
 * @param {import('./types.d.ts').GameState} state
 * @param {string} tradeId
 * @param {boolean} accept
 * @returns {import('./types.d.ts').ActionResult<{ accepted: boolean }>}
 */
export function respondToTrade(state, tradeId, accept) {
  const idx = state.pendingTrades.findIndex((t) => t.id === tradeId);
  if (idx === -1) return { ok: false, error: 'Trade offer not found.' };
  const trade = state.pendingTrades[idx];
  const from = getPlayerById(state, trade.fromPlayerId);
  const to = getPlayerById(state, trade.toPlayerId);
  if (!from || !to) {
    state.pendingTrades.splice(idx, 1);
    return { ok: false, error: 'Trade participants not found.' };
  }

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
