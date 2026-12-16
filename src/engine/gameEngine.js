/**
 * 1459 Game Engine — Backward-Compatible Barrel Re-Export
 * Delegates to domain modules under src/engine/ with zero DOM imports.
 */

export {
  START_YEAR,
  HOUSE_PRESETS,
  UNIT_COSTS,
  BUILD_COSTS,
  getTotalUnits,
  getWallCount,
  roll2d6,
  createIntelSnapshot,
  createInitialState,
  getActivePlayer,
  getPlayerById,
  addLog,
  getOwnedTiles,
  getMinDistanceToTerritory,
  claimRelicIfPresent,
} from './state.js';

export {
  hasLiveVision,
  refreshPassiveVisionIntel,
  setLiveSpy,
  getScoutCost,
  canScoutHex,
  sendScoutBird,
  scoutHex,
} from './vision.js';

export {
  draftScoutHex,
  toggleCapitalRank,
  confirmCapitalRanks,
  resolveSimultaneousCapitals,
} from './draft.js';

export {
  startYearRollAndHarvest,
  claimCapitalTithe,
  merchantExchange,
  unlockSkillTier,
  buildOutpost,
  buildCity,
  buildEdgeWall,
  recruitUnit,
} from './economy.js';

export {
  isEdgeBlockedByEnemyWall,
  getValidMarchTargets,
  bombardHex,
  marchArmy,
  eliminatePlayer,
} from './combat.js';

export { proposeTrade, respondToTrade } from './trade.js';

export {
  endPlayerTurn,
  queueBuildEdgeWall,
  queueBuildOutpost,
  queueBombard,
  queueMarch,
  cancelQueuedOrder,
  getLockedInProgress,
  resolveSimultaneousYear,
  lockInYearOrders,
  unlockYearOrders,
} from './wego.js';
