import { generateHexCoords, hexDistance, MAP_RADIUS } from './hex.js';
import { BRANCH_LIST } from './skillTree.js';

/** @type {import('./types.d.ts').ResourceType[]} */
const RESOURCES = ['food', 'wood', 'stone'];

// 49 resource hexes + 12 barren hexes = 61 total hexes (radius 4)
const BARREN_COUNT = 12;

// Natural 2d6 distribution across 49 resource hexes
const DICE_NUMBER_POOL = [
  2, 2,
  3, 3, 3,
  4, 4, 4, 4, 4,
  5, 5, 5, 5, 5,
  6, 6, 6, 6, 6, 6,
  7, 7, 7, 7, 7, 7, 7,
  8, 8, 8, 8, 8, 8,
  9, 9, 9, 9, 9,
  10, 10, 10, 10, 10,
  11, 11, 11,
  12, 12,
];

/**
 * @template T
 * @param {T[]} arr
 * @returns {T[]}
 */
function shuffle(arr) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

/**
 * Generates a clean 61-hex map with strictly 2 tile types:
 * 1. Resource Hexes (49 of 61): balanced food/wood/stone with organic 2d6 dice numbers (2..12)
 * 2. Barren Wasteland Hexes (12 of 61): resource 'none', diceNumber null
 * Plus 3 Ancient Ruins (1 per Skill Tree branch) spaced >= 3 hexes apart in rings 1..3.
 * @returns {Record<string, import('./types.d.ts').HexTile>}
 */
export function generateMap() {
  const coords = generateHexCoords(MAP_RADIUS);
  /** @type {Record<string, import('./types.d.ts').HexTile>} */
  const tiles = {};

  // 1. Choose 3 well-spaced Ruin coordinates in rings 1..3 (distance >= 3 apart)
  const origin = { q: 0, r: 0 };
  const ruinCandidates = shuffle(
    coords.filter((c) => {
      const d = hexDistance(c, origin);
      return d >= 1 && d <= 3;
    })
  );

  const chosenRuinCoords = [];
  for (const c of ruinCandidates) {
    if (
      chosenRuinCoords.length < BRANCH_LIST.length &&
      chosenRuinCoords.every((rc) => hexDistance(rc, c) >= 3)
    ) {
      chosenRuinCoords.push(c);
    }
  }
  for (const c of ruinCandidates) {
    if (chosenRuinCoords.length >= BRANCH_LIST.length) break;
    if (!chosenRuinCoords.includes(c)) chosenRuinCoords.push(c);
  }
  const ruinIdSet = new Set(chosenRuinCoords.map((c) => c.id));

  // 2. Pick 12 Barren Wasteland hexes from non-ruin coordinates
  const nonRuinCoords = shuffle(coords.filter((c) => !ruinIdSet.has(c.id)));
  const barrenIdSet = new Set(nonRuinCoords.slice(0, BARREN_COUNT).map((c) => c.id));

  // 3. Build balanced resource & dice number pools for the 49 resource hexes
  const resourceCoords = shuffle(coords.filter((c) => !barrenIdSet.has(c.id)));
  const resourcePool = [];
  const startOffset = Math.floor(Math.random() * RESOURCES.length);
  for (let i = 0; i < resourceCoords.length; i++) {
    resourcePool.push(RESOURCES[(i + startOffset) % RESOURCES.length]);
  }
  const shuffledResources = shuffle(resourcePool);
  const shuffledDice = shuffle(DICE_NUMBER_POOL);

  /** @type {Record<string, { resource: import('./types.d.ts').ResourceType; diceNumber: number }>} */
  const assignmentById = {};
  resourceCoords.forEach((c, idx) => {
    assignmentById[c.id] = {
      resource: shuffledResources[idx],
      diceNumber: shuffledDice[idx],
    };
  });

  // 4. Initialize all 61 tiles cleanly
  for (const c of coords) {
    const assigned = assignmentById[c.id];
    const resource = assigned ? assigned.resource : 'none';
    const diceNumber = assigned ? assigned.diceNumber : null;

    tiles[c.id] = {
      id: c.id,
      label: c.label,
      q: c.q,
      r: c.r,
      resource, // 'food' | 'wood' | 'stone' | 'none'
      diceNumber, // 2..12 | null
      relic: null, // { branchId, name, claimed: false }
      ownerId: null, // settlement owner (only set when Outpost/City/Capital is built or captured)
      building: null, // null | 'outpost' | 'city'
      isCapital: false, // true for a House's Capital (starts building: 'outpost', can upgrade to 'city')
      walls: [false, false, false, false, false, false],
      unitOwnerId: null, // who currently has troops stationed on this hex (no auto-claim!)
      units: { infantry: 0, archers: 0, cavalry: 0, siege: 0 },
      movedThisYear: false,
      bombardedThisYear: false,
    };
  }

  // 5. Place the 3 Branch Ruins
  BRANCH_LIST.forEach((branch, idx) => {
    const c = chosenRuinCoords[idx];
    if (c && tiles[c.id]) {
      tiles[c.id].relic = {
        branchId: branch.id,
        name: branch.relicName,
        claimed: false,
      };
    }
  });

  return tiles;
}
