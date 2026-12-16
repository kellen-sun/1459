/**
 * 3-Branch Balanced 3x3 Skill Tree (Scouting, Construction, Warfare — 3 tiers each)
 * + 3 Ancient Ruins that unlock an entire branch for free when claimed.
 */

/** @type {Record<import('./types.d.ts').BranchId, import('./types.d.ts').SkillBranch>} */
export const SKILL_BRANCHES = {
  scouting: {
    id: 'scouting',
    name: 'Scouting',
    relicId: 'relic_scouting',
    relicName: 'Ruin of the Hawk',
    baseDesc: 'On-Foot Scout (adjacent hexes)',
    costTheme: 'Food & Stone',
    tiers: [
      {
        tier: 1,
        id: 'scout_1',
        name: 'Scout Bird',
        desc: 'Send a flying bird anywhere on the map for 1 fresh Intel Card (cannot build unless connected).',
        cost: { food: 2, wood: 0, stone: 2 },
      },
      {
        tier: 2,
        id: 'scout_2',
        name: 'Wide Sweep',
        desc: 'Scout Birds reveal a 3-hex triangle sharing a vertex (target + 2 mutually adjacent hexes).',
        cost: { food: 3, wood: 0, stone: 3 },
      },
      {
        tier: 3,
        id: 'scout_3',
        name: 'Live Spy',
        desc: 'Designate 1 distant hex to stay Live Vision (auto-refreshes its Intel Card every Year).',
        cost: { food: 4, wood: 0, stone: 4 },
      },
    ],
  },
  construction: {
    id: 'construction',
    name: 'Construction',
    relicId: 'relic_construction',
    relicName: 'Ruin of the Mason',
    baseDesc: 'Outpost (+1 yield, incl. Capital)',
    costTheme: 'Food, Wood & Stone',
    tiers: [
      {
        tier: 1,
        id: 'const_1',
        name: 'Stone Walls',
        desc: 'Build cheap directional hard-block Wall segments (1 Stone per hex side).',
        cost: { food: 2, wood: 2, stone: 0 },
      },
      {
        tier: 2,
        id: 'const_2',
        name: 'Cities',
        desc: 'Upgrade Outposts and your Capital into Cities (+2 yield on roll).',
        cost: { food: 0, wood: 3, stone: 3 },
      },
      {
        tier: 3,
        id: 'const_3',
        name: 'Watchtowers',
        desc: 'Your owned/walled border hexes automatically grant Live Vision of adjacent hexes.',
        cost: { food: 4, wood: 4, stone: 0 },
      },
    ],
  },
  warfare: {
    id: 'warfare',
    name: 'Warfare',
    relicId: 'relic_warfare',
    relicName: 'Ruin of Mars',
    baseDesc: 'Infantry (2 Food, 1 hex/yr)',
    costTheme: 'Wood, Stone & Food',
    tiers: [
      {
        tier: 1,
        id: 'war_1',
        name: 'Archers',
        desc: 'Unlock recruiting Archers (1 Food, 1 Wood). Shoot over walls from 1 hex away!',
        cost: { food: 0, wood: 2, stone: 2 },
      },
      {
        tier: 2,
        id: 'war_2',
        name: 'Cavalry',
        desc: 'Unlock recruiting Cavalry (2 Food, 1 Wood). Move 2 hexes per year!',
        cost: { food: 3, wood: 0, stone: 3 },
      },
      {
        tier: 3,
        id: 'war_3',
        name: 'Siege Machine',
        desc: 'Unlock recruiting Siege Machines (2 Wood, 2 Stone) to smash through hard-block walls!',
        cost: { food: 0, wood: 4, stone: 4 },
      },
    ],
  },
};

/** @type {import('./types.d.ts').SkillBranch[]} */
export const BRANCH_LIST = Object.values(SKILL_BRANCHES);

/**
 * @param {import('./types.d.ts').BranchId} branchId
 * @returns {number}
 */
export function getBranchMaxTier(branchId) {
  const branch = SKILL_BRANCHES[branchId];
  return branch ? branch.tiers.length : 0;
}

/**
 * @param {import('./types.d.ts').PlayerState | null | undefined} player
 * @param {import('./types.d.ts').BranchId} branchId
 * @param {number} tier
 * @returns {boolean}
 */
export function hasSkill(player, branchId, tier) {
  return (player?.skills?.[branchId] || 0) >= tier;
}

/**
 * @param {import('./types.d.ts').PlayerState | null | undefined} player
 * @param {import('./types.d.ts').BranchId} branchId
 * @returns {import('./types.d.ts').SkillTierNode | null}
 */
export function getNextTierNode(player, branchId) {
  if (!player) return null;
  const current = player.skills[branchId] || 0;
  const branch = SKILL_BRANCHES[branchId];
  if (!branch || current >= branch.tiers.length) return null;
  return branch.tiers[current];
}

/**
 * @param {import('./types.d.ts').Resources} resources
 * @param {Partial<import('./types.d.ts').Resources>} cost
 * @returns {boolean}
 */
export function canAfford(resources, cost) {
  return (
    resources.food >= (cost.food || 0) &&
    resources.wood >= (cost.wood || 0) &&
    resources.stone >= (cost.stone || 0)
  );
}

/**
 * @param {import('./types.d.ts').Resources} resources
 * @param {Partial<import('./types.d.ts').Resources>} cost
 */
export function deductCost(resources, cost) {
  resources.food -= cost.food || 0;
  resources.wood -= cost.wood || 0;
  resources.stone -= cost.stone || 0;
}
