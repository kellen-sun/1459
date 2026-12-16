/**
 * 4-Branch Complementary Skill Tree (Clash-of-Clans style cross-resource costs)
 * + 4 Branch Relics that unlock an entire branch for free when claimed.
 */

export const SKILL_BRANCHES = {
  economy: {
    id: 'economy',
    name: 'Agronomy & Cities',
    relicId: 'relic_economy',
    relicName: 'Relic of Plenty',
    costTheme: 'Stone & Wood',
    tiers: [
      {
        tier: 1,
        id: 'econ_1',
        name: 'Settlers Charter',
        desc: 'Upgrade Outposts into Cities (2 Wood, 2 Stone) for +2 yield on roll.',
        cost: { food: 0, wood: 2, stone: 2 },
      },
      {
        tier: 2,
        id: 'econ_2',
        name: 'Granary Network',
        desc: 'Cities & Capitals produce +1 bonus resource whenever they harvest.',
        cost: { food: 0, wood: 3, stone: 3 },
      },
      {
        tier: 3,
        id: 'econ_3',
        name: 'Grand Charter',
        desc: 'Cities & Capitals also harvest when the Year Roll is ±1 from their number.',
        cost: { food: 0, wood: 4, stone: 4 },
      },
    ],
  },
  fortification: {
    id: 'fortification',
    name: 'Fortification',
    relicId: 'relic_fortification',
    relicName: 'Relic of the Bastion',
    costTheme: 'Food & Wood',
    tiers: [
      {
        tier: 1,
        id: 'fort_1',
        name: 'Stone Walls',
        desc: 'Build cheap directional Wall segments (1 Stone per hex side, +2 Defense across that edge).',
        cost: { food: 2, wood: 2, stone: 0 },
      },
      {
        tier: 2,
        id: 'fort_2',
        name: 'Watchtowers',
        desc: 'Walled hexes grant +1 Defense to all adjacent friendly hexes.',
        cost: { food: 3, wood: 3, stone: 0 },
      },
      {
        tier: 3,
        id: 'fort_3',
        name: 'Citadel Keep',
        desc: 'Your Capital and all Cities gain an extra +3 base Defense.',
        cost: { food: 4, wood: 4, stone: 0 },
      },
    ],
  },
  warfare: {
    id: 'warfare',
    name: 'Warfare',
    relicId: 'relic_warfare',
    relicName: 'Relic of Mars',
    costTheme: 'Wood & Stone',
    tiers: [
      {
        tier: 1,
        id: 'war_1',
        name: 'Archery Ranges',
        desc: 'Unlock recruiting Archers (1 Food, 1 Wood). Archers shoot over walls from 1 hex away!',
        cost: { food: 0, wood: 2, stone: 2 },
      },
      {
        tier: 2,
        id: 'war_2',
        name: 'Cavalry Stables',
        desc: 'Unlock recruiting Cavalry (2 Food, 1 Wood). Cavalry move 2 hexes per year & excel at flanking.',
        cost: { food: 0, wood: 3, stone: 3 },
      },
      {
        tier: 3,
        id: 'war_3',
        name: 'Siegecraft',
        desc: 'Your attacking armies ignore 2 points of enemy Wall & Citadel defense.',
        cost: { food: 0, wood: 4, stone: 4 },
      },
    ],
  },
  falconry: {
    id: 'falconry',
    name: 'Falconry & Intel',
    relicId: 'relic_falconry',
    relicName: 'Relic of the Hawk',
    costTheme: 'Food & Stone',
    tiers: [
      {
        tier: 1,
        id: 'falc_1',
        name: 'Swift Birds',
        desc: 'Reduces Scout Bird distance cost penalty by 1 Food (min 1).',
        cost: { food: 2, wood: 0, stone: 2 },
      },
      {
        tier: 2,
        id: 'falc_2',
        name: 'Keen Eyes',
        desc: 'Sending a Scout Bird also reveals 1 random adjacent hex for free.',
        cost: { food: 3, wood: 0, stone: 3 },
      },
      {
        tier: 3,
        id: 'falc_3',
        name: 'Master Cartographer',
        desc: 'All Scout Bird expeditions cost 1 Food flat regardless of distance.',
        cost: { food: 4, wood: 0, stone: 4 },
      },
    ],
  },
};

export const BRANCH_LIST = Object.values(SKILL_BRANCHES);

export function hasSkill(player, branchId, tier) {
  return (player.skills[branchId] || 0) >= tier;
}

export function getNextTierNode(player, branchId) {
  const current = player.skills[branchId] || 0;
  const branch = SKILL_BRANCHES[branchId];
  if (!branch || current >= branch.tiers.length) return null;
  return branch.tiers[current];
}

export function canAfford(resources, cost) {
  return (
    resources.food >= (cost.food || 0) &&
    resources.wood >= (cost.wood || 0) &&
    resources.stone >= (cost.stone || 0)
  );
}

export function deductCost(resources, cost) {
  resources.food -= cost.food || 0;
  resources.wood -= cost.wood || 0;
  resources.stone -= cost.stone || 0;
}
