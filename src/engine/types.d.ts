/**
 * Core TypeScript type definitions for the 1459 headless game engine.
 * Checked via `tsc --noEmit` (`checkJs: true`) without any build step.
 */

export type ResourceType = 'food' | 'wood' | 'stone';
export type TileResource = ResourceType | 'none';

export interface Resources {
  food: number;
  wood: number;
  stone: number;
}

export type UnitType = 'infantry' | 'archers' | 'cavalry' | 'siege';

export interface UnitRoster {
  infantry: number;
  archers: number;
  cavalry: number;
  siege: number;
}

export type BranchId = 'scouting' | 'construction' | 'warfare';

export interface SkillLevels {
  scouting: number;
  construction: number;
  warfare: number;
}

export interface SkillTierNode {
  tier: number;
  id: string;
  name: string;
  desc: string;
  cost: Resources;
}

export interface SkillBranch {
  id: BranchId;
  name: string;
  relicId: string;
  relicName: string;
  baseDesc: string;
  costTheme: string;
  tiers: SkillTierNode[];
}

export type BuildingType = 'outpost' | 'city';

export interface RelicInfo {
  branchId: BranchId;
  name: string;
  claimed: boolean;
}

export interface HexCoord {
  id: string;
  label: string;
  q: number;
  r: number;
}

export interface AxialDir {
  q: number;
  r: number;
  name: 'E' | 'NE' | 'NW' | 'W' | 'SW' | 'SE';
}

export interface HexTile {
  id: string;
  label: string;
  q: number;
  r: number;
  resource: TileResource;
  diceNumber: number | null;
  relic: RelicInfo | null;
  ownerId: string | null;
  building: BuildingType | null;
  isCapital: boolean;
  walls: boolean[];
  unitOwnerId: string | null;
  units: UnitRoster;
  movedThisYear: boolean;
  bombardedThisYear: boolean;
}

export interface ShroudedTile {
  id: string;
  label: string;
  q: number;
  r: number;
  shrouded: true;
}

export interface IntelCard {
  hexId: string;
  label: string;
  observedYear: number;
  resource: TileResource;
  diceNumber: number | null;
  relic: RelicInfo | null;
  ownerId: string | null;
  building: BuildingType | null;
  isCapital: boolean;
  unitOwnerId: string | null;
  walls: boolean[];
  units: UnitRoster;
}

export interface SanitizedIntelMeta {
  hexId: string;
  label: string;
  observedYear: number;
}

export type QueuedOrder =
  | { id: string; type: 'wall'; hexId: string; edgeIndex: number; cost?: Resources }
  | { id: string; type: 'outpost'; hexId: string; cost?: Resources }
  | { id: string; type: 'bombard'; fromHexId: string; toHexId: string; cost?: Resources }
  | { id: string; type: 'march'; fromHexId: string; toHexId: string; cost?: Resources };

export interface TradeOffer {
  id: string;
  fromPlayerId: string;
  toPlayerId: string;
  offerIntelMeta: SanitizedIntelMeta[];
  requestIntelMeta: SanitizedIntelMeta[];
  offerResources: Resources;
  requestResources: Resources;
  createdYear: number;
}

export interface TradeProposalInput {
  fromPlayerId: string;
  toPlayerId: string;
  offerIntelIds?: string[];
  requestIntelIds?: string[];
  offerResources?: Partial<Resources>;
  requestResources?: Partial<Resources>;
}

export interface PlayerState {
  id: string;
  name: string;
  color: string;
  eliminated: boolean;
  capitalHexId: string | null;
  liveSpyHexId: string | null;
  tithePending: boolean;
  resources: Resources;
  skills: SkillLevels;
  relicsClaimed: string[];
  draftScoutedIds: string[];
  draftRankedIds: string[];
  draftConfirmed?: boolean;
  draftResultNote: string | null;
  queuedOrders: QueuedOrder[];
  lockedInYear: boolean;
  intelCards: Record<string, IntelCard>;
}

export interface DiceRoll {
  d1: number;
  d2: number;
  sum: number;
}

export interface ChronicleEntry {
  year: number;
  text: string;
}

export type GamePhase = 'draft_scout' | 'draft_rank' | 'playing' | 'gameover';

export interface GameState {
  year: number;
  phase: GamePhase;
  players: PlayerState[];
  activePlayerIndex: number;
  awaitingHandoff: boolean;
  privacyCurtainEnabled: boolean;
  onlineSimultaneousDraft?: boolean;
  tiles: Record<string, HexTile>;
  lastRoll: DiceRoll | null;
  pendingTrades: TradeOffer[];
  winnerId: string | null;
  log: ChronicleEntry[];
}

export interface SelfPlayerView extends PlayerState {
  draftConfirmed: boolean;
  intelCardCount: number;
  ownedCount: number;
}

export interface RivalPlayerView {
  id: string;
  name: string;
  color: string;
  eliminated: boolean;
  capitalHexId: null;
  resources: Resources;
  skills: Partial<SkillLevels>;
  relicsClaimed: string[];
  draftScoutedIds: string[];
  draftRankedIds: string[];
  draftConfirmed: boolean;
  draftResultNote: null;
  tithePending: boolean;
  liveSpyHexId: null;
  queuedOrders: QueuedOrder[];
  lockedInYear: boolean;
  intelCards: Record<string, SanitizedIntelMeta>;
  intelCardMeta: SanitizedIntelMeta[];
  intelCardCount: number;
  ownedCount: number;
}

export interface PlayerView {
  year: number;
  phase: GamePhase;
  activePlayerIndex: number;
  awaitingHandoff: false;
  privacyCurtainEnabled: false;
  onlineSimultaneousDraft: boolean;
  lastRoll: DiceRoll | null;
  winnerId: string | null;
  log: ChronicleEntry[];
  viewerPlayerId: string;
  players: Array<SelfPlayerView | RivalPlayerView>;
  tiles: Record<string, HexTile | ShroudedTile>;
  pendingTrades: TradeOffer[];
}

export type GameAction =
  | { type: 'DRAFT_SCOUT'; hexId: string }
  | { type: 'TOGGLE_CAPITAL_RANK'; hexId: string }
  | { type: 'CONFIRM_CAPITAL_RANKS' }
  | { type: 'UNLOCK_YEAR' }
  | { type: 'CLAIM_TITHE'; resource: ResourceType }
  | { type: 'MERCHANT_EXCHANGE'; giveResource: ResourceType; getResource: ResourceType }
  | { type: 'SCOUT_HEX'; hexId: string }
  | { type: 'UNLOCK_SKILL'; branchId: BranchId }
  | { type: 'BUILD_CITY'; hexId: string }
  | { type: 'RECRUIT_UNIT'; hexId: string; unitType: UnitType }
  | { type: 'SET_LIVE_SPY'; hexId: string }
  | { type: 'QUEUE_OUTPOST'; hexId: string }
  | { type: 'QUEUE_WALL'; hexId: string; edgeIndex: number }
  | { type: 'QUEUE_BOMBARD'; fromHexId: string; toHexId: string }
  | { type: 'QUEUE_MARCH'; fromHexId: string; toHexId: string }
  | { type: 'CANCEL_ORDER'; orderId: string }
  | { type: 'PROPOSE_TRADE'; offer: Omit<TradeProposalInput, 'fromPlayerId'> & { fromPlayerId?: string } }
  | { type: 'RESPOND_TRADE'; tradeId: string; accept: boolean }
  | { type: 'LOCK_IN_YEAR' };

export type ActionResult<T = Record<string, any>> =
  | ({ ok: true } & T)
  | { ok: false; error: string };
