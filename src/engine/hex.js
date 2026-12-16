/**
 * 61-Hex (radius 4) axial coordinate math and labeling.
 * Pointy-top hex orientation.
 */

export const MAP_RADIUS = 4;

const ROW_LETTERS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I'];

/** @type {import('./types.d.ts').AxialDir[]} */
export const AXIAL_DIRS = [
  { q: 1, r: 0, name: 'E' },
  { q: 1, r: -1, name: 'NE' },
  { q: 0, r: -1, name: 'NW' },
  { q: -1, r: 0, name: 'W' },
  { q: -1, r: 1, name: 'SW' },
  { q: 0, r: 1, name: 'SE' },
];

/**
 * @param {{ q: number; r: number } | null | undefined} fromTile
 * @param {{ q: number; r: number } | null | undefined} toTile
 * @returns {number}
 */
export function getDirectionIndex(fromTile, toTile) {
  if (!fromTile || !toTile) return -1;
  const dq = toTile.q - fromTile.q;
  const dr = toTile.r - fromTile.r;
  return AXIAL_DIRS.findIndex((d) => d.q === dq && d.r === dr);
}

/**
 * @param {number} dirIdx
 * @returns {number}
 */
export function oppositeDirection(dirIdx) {
  if (dirIdx < 0 || dirIdx > 5) return -1;
  return (dirIdx + 3) % 6;
}

/**
 * @param {number} q
 * @param {number} r
 * @returns {string}
 */
export function hexKey(q, r) {
  return `${q},${r}`;
}

/**
 * @param {{ q: number; r: number }} a
 * @param {{ q: number; r: number }} b
 * @returns {number}
 */
export function hexDistance(a, b) {
  const dq = a.q - b.q;
  const dr = a.r - b.r;
  const ds = -a.q - a.r - (-b.q - b.r);
  return Math.max(Math.abs(dq), Math.abs(dr), Math.abs(ds));
}

/**
 * @param {number} [radius]
 * @returns {import('./types.d.ts').HexCoord[]}
 */
export function generateHexCoords(radius = MAP_RADIUS) {
  const coords = [];
  for (let r = -radius; r <= radius; r++) {
    const qMin = Math.max(-radius, -r - radius);
    const qMax = Math.min(radius, -r + radius);
    let col = 1;
    const rowLetter = ROW_LETTERS[r + radius] || String(r + radius + 1);
    for (let q = qMin; q <= qMax; q++) {
      coords.push({
        id: hexKey(q, r),
        label: `${rowLetter}${col}`,
        q,
        r,
      });
      col++;
    }
  }
  return coords;
}

/**
 * @param {number} q
 * @param {number} r
 * @param {Record<string, import('./types.d.ts').HexTile>} tilesById
 * @returns {string[]}
 */
export function getNeighborIds(q, r, tilesById) {
  const neighbors = [];
  for (const d of AXIAL_DIRS) {
    const id = hexKey(q + d.q, r + d.r);
    if (tilesById[id]) {
      neighbors.push(id);
    }
  }
  return neighbors;
}

/**
 * @param {number} q
 * @param {number} r
 * @param {number} size
 * @returns {{ x: number; y: number }}
 */
export function axialToPixel(q, r, size) {
  const x = size * Math.sqrt(3) * (q + r / 2);
  const y = size * (3 / 2) * r;
  return { x, y };
}

/**
 * @param {number} cx
 * @param {number} cy
 * @param {number} size
 * @returns {string}
 */
export function hexPolygonPoints(cx, cy, size) {
  const pts = [];
  for (let i = 0; i < 6; i++) {
    const angle = (Math.PI / 180) * (60 * i - 30);
    pts.push(`${(cx + size * Math.cos(angle)).toFixed(2)},${(cy + size * Math.sin(angle)).toFixed(2)}`);
  }
  return pts.join(' ');
}

/**
 * Returns the exact SVG edge segment { x1, y1, x2, y2 } on a pointy-top hex
 * facing neighbor direction dirIdx (0=E, 1=NE, 2=NW, 3=W, 4=SW, 5=SE).
 * Pointy-top vertices i=0..5 sit at angles (60*i - 30) degrees:
 *   0:-30°(NE-right), 1:30°(SE-right), 2:90°(bottom),
 *   3:150°(SW-left), 4:210°(NW-left), 5:270°(top).
 * @param {number} cx
 * @param {number} cy
 * @param {number} size
 * @param {number} dirIdx
 * @returns {{ x1: number; y1: number; x2: number; y2: number }}
 */
export function hexEdgeSegment(cx, cy, size, dirIdx) {
  const v1 = (6 - dirIdx) % 6;
  const v2 = (v1 + 1) % 6;
  const a1 = (Math.PI / 180) * (60 * v1 - 30);
  const a2 = (Math.PI / 180) * (60 * v2 - 30);
  return {
    x1: Number((cx + size * Math.cos(a1)).toFixed(2)),
    y1: Number((cy + size * Math.sin(a1)).toFixed(2)),
    x2: Number((cx + size * Math.cos(a2)).toFixed(2)),
    y2: Number((cy + size * Math.sin(a2)).toFixed(2)),
  };
}

/**
 * BFS up to maxSteps from startHexId.
 * Intermediate hexes (steps > 0) must satisfy canPassFn(tile) to continue expanding through them.
 * Returns array of reachable hexIds (excluding startHexId).
 * @param {string} startHexId
 * @param {number} maxSteps
 * @param {Record<string, import('./types.d.ts').HexTile>} tilesById
 * @param {(tile: import('./types.d.ts').HexTile) => boolean} [canPassFn]
 * @returns {string[]}
 */
export function getReachableHexIds(startHexId, maxSteps, tilesById, canPassFn = () => true) {
  const startTile = tilesById[startHexId];
  if (!startTile || maxSteps <= 0) return [];

  const visited = new Set([startHexId]);
  const reachable = [];
  const queue = [{ id: startHexId, steps: 0 }];

  while (queue.length > 0) {
    const { id, steps } = queue.shift();
    if (steps >= maxSteps) continue;

    const tile = tilesById[id];
    if (steps > 0 && !canPassFn(tile)) continue;

    const neighbors = getNeighborIds(tile.q, tile.r, tilesById);
    for (const nid of neighbors) {
      if (!visited.has(nid)) {
        visited.add(nid);
        reachable.push(nid);
        queue.push({ id: nid, steps: steps + 1 });
      }
    }
  }

  return reachable;
}

/**
 * Finds a 3-hex triangle sharing a single vertex around targetHexId.
 * Consecutive axial directions AXIAL_DIRS[i] and AXIAL_DIRS[(i + 1) % 6]
 * are always neighbors of targetHexId AND mutually adjacent to each other.
 * If preferFn(id) is provided, chooses the valid 3-hex triangle maximizing
 * the count of preferred hexes (e.g., unrevealed or stale hexes).
 * @param {string} targetHexId
 * @param {Record<string, import('./types.d.ts').HexTile>} tilesById
 * @param {((id: string) => boolean) | null} [preferFn]
 * @returns {string[]}
 */
export function getVertexTriangleHexIds(targetHexId, tilesById, preferFn = null) {
  const target = tilesById?.[targetHexId];
  if (!target) return [];

  const candidates = [];
  for (let i = 0; i < 6; i++) {
    const d1 = AXIAL_DIRS[i];
    const d2 = AXIAL_DIRS[(i + 1) % 6];
    const n1 = hexKey(target.q + d1.q, target.r + d1.r);
    const n2 = hexKey(target.q + d2.q, target.r + d2.r);
    if (tilesById[n1] && tilesById[n2]) {
      candidates.push([targetHexId, n1, n2]);
    }
  }

  if (candidates.length > 0) {
    if (typeof preferFn === 'function') {
      let best = candidates[0];
      let bestScore = -1;
      for (const tri of candidates) {
        let score = 0;
        for (const id of tri) {
          if (preferFn(id)) score += 1;
        }
        if (score > bestScore) {
          bestScore = score;
          best = tri;
        }
      }
      return best;
    }
    return candidates[0];
  }

  // Fallback for degenerate/tiny custom maps
  const neighbors = getNeighborIds(target.q, target.r, tilesById);
  return [targetHexId, ...neighbors.slice(0, 2)];
}
