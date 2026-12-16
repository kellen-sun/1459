import { generateHexCoords, hexDistance, MAP_RADIUS } from './hex.js';
import { BRANCH_LIST } from './skillTree.js';

const RESOURCES = ['food', 'wood', 'stone'];

function randInt(min, max) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

function pick(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}

/**
 * Generates a high-variance 61-hex map with:
 * - Rich resource clusters (frequent 2d6 numbers: 6, 7, 8, higher base yield)
 * - Barren wasteland clusters (low/no yield or rare numbers: 2, 3, 11, 12)
 * - Standard balanced hexes (4, 5, 9, 10)
 * - 4 Branch Relics spaced across the map
 */
export function generateMap() {
  const coords = generateHexCoords(MAP_RADIUS);
  const tiles = {};

  // Pick 3 Rich cluster centers (one per resource) and 2 Barren centers
  const shuffled = [...coords].sort(() => Math.random() - 0.5);
  const richCenters = [];
  for (const c of shuffled) {
    if (richCenters.length < 3 && richCenters.every((rc) => hexDistance(rc, c) >= 3)) {
      richCenters.push({ coord: c, resource: RESOURCES[richCenters.length] });
    }
  }

  const barrenCenters = [];
  for (const c of shuffled) {
    if (
      barrenCenters.length < 2 &&
      richCenters.every((rc) => hexDistance(rc.coord, c) >= 3) &&
      barrenCenters.every((bc) => hexDistance(bc, c) >= 3)
    ) {
      barrenCenters.push(c);
    }
  }

  // Assign terrain, resource, richness, and 2d6 dice number
  for (const c of coords) {
    let richness = 'standard'; // 'rich' | 'standard' | 'barren'
    let resource = pick(RESOURCES);
    let diceNumber = pick([4, 5, 6, 8, 9, 10]);
    let baseYield = 1;

    // Check rich cluster proximity
    const nearRich = richCenters.find((rc) => hexDistance(rc.coord, c) <= 1);
    const nearBarren = barrenCenters.find((bc) => hexDistance(bc, c) <= 1);

    if (nearRich) {
      richness = 'rich';
      resource = nearRich.resource;
      diceNumber = hexDistance(nearRich.coord, c) === 0 ? 7 : pick([6, 7, 8]);
      baseYield = 2;
    } else if (nearBarren) {
      richness = 'barren';
      resource = Math.random() < 0.45 ? 'none' : pick(RESOURCES);
      diceNumber = resource === 'none' ? null : pick([2, 3, 11, 12]);
      baseYield = resource === 'none' ? 0 : 1;
    } else {
      // Small chance of isolated rich 7-tile or barren scrub
      const roll = Math.random();
      if (roll < 0.12) {
        richness = 'rich';
        diceNumber = pick([6, 7, 8]);
        baseYield = 2;
      } else if (roll > 0.86) {
        richness = 'barren';
        resource = 'none';
        diceNumber = null;
        baseYield = 0;
      }
    }

    tiles[c.id] = {
      id: c.id,
      label: c.label,
      q: c.q,
      r: c.r,
      resource, // 'food' | 'wood' | 'stone' | 'none'
      richness, // 'rich' | 'standard' | 'barren'
      diceNumber, // 2..12 or null
      baseYield, // 0, 1, or 2
      relic: null, // { branchId, name, claimed: false }
      ownerId: null,
      building: null, // null | 'outpost' | 'city' | 'capital'
      walls: [false, false, false, false, false, false],
      units: { infantry: 0, archers: 0, cavalry: 0 },
      movedThisYear: false,
      bombardedThisYear: false,
    };
  }

  // Place 4 Branch Relics well-spaced (at least distance 3 apart, not on very edge if possible)
  const relicCandidates = coords
    .filter((c) => hexDistance(c, { q: 0, r: 0 }) >= 1 && hexDistance(c, { q: 0, r: 0 }) <= 3)
    .sort(() => Math.random() - 0.5);

  const chosenRelicCoords = [];
  for (const c of relicCandidates) {
    if (
      chosenRelicCoords.length < BRANCH_LIST.length &&
      chosenRelicCoords.every((rc) => hexDistance(rc, c) >= 3)
    ) {
      chosenRelicCoords.push(c);
    }
  }

  // Fallback if spacing was too strict
  for (const c of relicCandidates) {
    if (chosenRelicCoords.length >= BRANCH_LIST.length) break;
    if (!chosenRelicCoords.includes(c)) chosenRelicCoords.push(c);
  }

  BRANCH_LIST.forEach((branch, idx) => {
    const c = chosenRelicCoords[idx];
    if (c && tiles[c.id]) {
      tiles[c.id].relic = {
        branchId: branch.id,
        name: branch.relicName,
        claimed: false,
      };
      // Ensure relic hexes are never empty wasteland — give them an intriguing yield too
      if (tiles[c.id].resource === 'none') {
        tiles[c.id].resource = pick(RESOURCES);
        tiles[c.id].richness = 'standard';
        tiles[c.id].diceNumber = pick([5, 6, 8, 9]);
        tiles[c.id].baseYield = 1;
      }
    }
  });

  return tiles;
}
