/**
 * 61-Hex (radius 4) axial coordinate math and labeling.
 * Pointy-top hex orientation.
 */

export const MAP_RADIUS = 4;

const ROW_LETTERS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I'];

const AXIAL_DIRS = [
  { q: 1, r: 0 },
  { q: 1, r: -1 },
  { q: 0, r: -1 },
  { q: -1, r: 0 },
  { q: -1, r: 1 },
  { q: 0, r: 1 },
];

export function hexKey(q, r) {
  return `${q},${r}`;
}

export function hexDistance(a, b) {
  const dq = a.q - b.q;
  const dr = a.r - b.r;
  const ds = -a.q - a.r - (-b.q - b.r);
  return Math.max(Math.abs(dq), Math.abs(dr), Math.abs(ds));
}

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

export function axialToPixel(q, r, size) {
  const x = size * Math.sqrt(3) * (q + r / 2);
  const y = size * (3 / 2) * r;
  return { x, y };
}

export function hexPolygonPoints(cx, cy, size) {
  const pts = [];
  for (let i = 0; i < 6; i++) {
    const angle = (Math.PI / 180) * (60 * i - 30);
    pts.push(`${(cx + size * Math.cos(angle)).toFixed(2)},${(cy + size * Math.sin(angle)).toFixed(2)}`);
  }
  return pts.join(' ');
}
