import {
  AXIAL_DIRS,
  axialToPixel,
  hexEdgeSegment,
} from '../engine/hex.js';
import { getPlayerById, getTotalUnits, hasLiveVision } from '../engine/gameEngine.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
const HEX_SIZE = 44;
const TILT_RAD = 0.66;
const CAMERA_DIST = 1150;
const EXTRUDE_DY = 10;
const MIN_ZOOM = 0.85;
const MAX_ZOOM = 3.0;

const camera = {
  zoom: 1,
  panX: 0,
  panY: 0,
  baseBox: null,
};

let activeSvg = null;

const RESOURCE_ICONS = {
  food: '🌾',
  wood: '🪵',
  stone: '🪨',
  none: '',
};

const RESOURCE_FILLS = {
  food: '#d9e3c4',
  wood: '#e5d1b2',
  stone: '#d4dadf',
  none: '#ede5d4',
};

const RUIN_STYLES = {
  scouting: {
    fill: '#e6fffa',
    stroke: '#2c7a7b',
    textColor: '#2c7a7b',
    emblem: '🦅',
  },
  construction: {
    fill: '#fef5e7',
    stroke: '#9c6615',
    textColor: '#9c6615',
    emblem: '🏗',
  },
  warfare: {
    fill: '#fde8e8',
    stroke: '#9b2226',
    textColor: '#9b2226',
    emblem: '⚔',
  },
};

const DEFAULT_RUIN_STYLE = {
  fill: '#f4e6ff',
  stroke: '#6b3b82',
  textColor: '#6b3b82',
  emblem: '✦',
};

const EXTRUDE_TONES = {
  food: { left: '#859c6b', center: '#64794d', right: '#a8bc8e' },
  wood: { left: '#9e7d54', center: '#785c39', right: '#be9e75' },
  stone: { left: '#828d96', center: '#626c75', right: '#a3adb6' },
  none: { left: '#aa987a', center: '#857458', right: '#c7b79a' },
  fog: { left: '#988360', center: '#746244', right: '#b4a07d' },
};

function projectPt(x, y, angled) {
  if (!angled) {
    return { x, y, scale: 1 };
  }
  const yTilted = y * Math.cos(TILT_RAD);
  const depth = y * Math.sin(TILT_RAD);
  const scale = CAMERA_DIST / (CAMERA_DIST - depth);
  return { x: x * scale, y: yTilted * scale, scale };
}

function clampZoom(zoom) {
  return Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, zoom));
}

function clampCameraPan() {
  if (!camera.baseBox) return;
  const maxPanX = camera.baseBox.width * 0.45;
  const maxPanY = camera.baseBox.height * 0.45;
  camera.panX = Math.max(-maxPanX, Math.min(maxPanX, camera.panX));
  camera.panY = Math.max(-maxPanY, Math.min(maxPanY, camera.panY));
}

function getCameraViewBox() {
  if (!camera.baseBox) return null;
  const { minX, minY, width, height } = camera.baseBox;
  const vw = width / camera.zoom;
  const vh = height / camera.zoom;
  clampCameraPan();
  const vx = minX + (width - vw) / 2 + camera.panX;
  const vy = minY + (height - vh) / 2 + camera.panY;
  return { vx, vy, vw, vh };
}

function applyCameraToSvg(svg = activeSvg) {
  if (!svg || !camera.baseBox) return;
  const box = getCameraViewBox();
  if (!box) return;
  svg.setAttribute(
    'viewBox',
    `${box.vx.toFixed(2)} ${box.vy.toFixed(2)} ${box.vw.toFixed(2)} ${box.vh.toFixed(2)}`
  );
}

function clientToSvgPoint(svg, clientX, clientY) {
  if (typeof svg.getScreenCTM === 'function') {
    const ctm = svg.getScreenCTM();
    if (ctm) {
      if (typeof DOMPoint === 'function') {
        const pt = new DOMPoint(clientX, clientY).matrixTransform(ctm.inverse());
        return { x: pt.x, y: pt.y };
      }
      if (typeof svg.createSVGPoint === 'function') {
        const pt = svg.createSVGPoint();
        pt.x = clientX;
        pt.y = clientY;
        const transformed = pt.matrixTransform(ctm.inverse());
        return { x: transformed.x, y: transformed.y };
      }
    }
  }
  const rect = svg.getBoundingClientRect();
  const box = getCameraViewBox();
  if (!rect.width || !rect.height || !box) return null;
  const scale = Math.min(rect.width / box.vw, rect.height / box.vh);
  if (!scale) return null;
  const renderW = box.vw * scale;
  const renderH = box.vh * scale;
  const offsetX = rect.left + (rect.width - renderW) / 2;
  const offsetY = rect.top + (rect.height - renderH) / 2;
  return {
    x: box.vx + (clientX - offsetX) / scale,
    y: box.vy + (clientY - offsetY) / scale,
  };
}

function attachCameraInteractions(svg) {
  let isDragging = false;
  let pointerId = null;
  let startX = 0;
  let startY = 0;
  let startPanX = 0;
  let startPanY = 0;
  let moved = false;
  let suppressNextClick = false;

  svg.addEventListener(
    'wheel',
    (e) => {
      if (!camera.baseBox) return;
      e.preventDefault();
      const prevZoom = camera.zoom;
      const factor = e.deltaY < 0 ? 1.12 : 1 / 1.12;
      const nextZoom = clampZoom(prevZoom * factor);
      if (Math.abs(nextZoom - prevZoom) < 1e-6) return;

      const prevBox = getCameraViewBox();
      const pt = clientToSvgPoint(svg, e.clientX, e.clientY);

      camera.zoom = nextZoom;

      if (prevBox && pt) {
        const fx = (pt.x - prevBox.vx) / prevBox.vw;
        const fy = (pt.y - prevBox.vy) / prevBox.vh;
        const { minX, minY, width, height } = camera.baseBox;
        const nextW = width / nextZoom;
        const nextH = height / nextZoom;
        const nextVx = pt.x - fx * nextW;
        const nextVy = pt.y - fy * nextH;
        camera.panX = nextVx - (minX + (width - nextW) / 2);
        camera.panY = nextVy - (minY + (height - nextH) / 2);
      }

      applyCameraToSvg(svg);
    },
    { passive: false }
  );

  svg.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    isDragging = true;
    pointerId = e.pointerId;
    startX = e.clientX;
    startY = e.clientY;
    startPanX = camera.panX;
    startPanY = camera.panY;
    moved = false;
  });

  svg.addEventListener('pointermove', (e) => {
    if (!isDragging || e.pointerId !== pointerId || !camera.baseBox) return;
    const dx = e.clientX - startX;
    const dy = e.clientY - startY;

    if (!moved) {
      if (Math.hypot(dx, dy) <= 6) return;
      moved = true;
      svg.style.cursor = 'grabbing';
      svg.classList.add('is-panning');
      if (typeof svg.setPointerCapture === 'function') {
        try {
          svg.setPointerCapture(e.pointerId);
        } catch {
          // Ignore if pointer capture is unavailable
        }
      }
    }

    const rect = svg.getBoundingClientRect();
    const box = getCameraViewBox();
    if (!rect.width || !rect.height || !box) return;
    const scale = Math.min(rect.width / box.vw, rect.height / box.vh);
    if (!scale) return;

    camera.panX = startPanX - dx / scale;
    camera.panY = startPanY - dy / scale;
    applyCameraToSvg(svg);
  });

  const endDrag = (e) => {
    if (!isDragging || e.pointerId !== pointerId) return;
    isDragging = false;
    pointerId = null;
    svg.style.cursor = '';
    svg.classList.remove('is-panning');
    if (typeof svg.hasPointerCapture === 'function' && svg.hasPointerCapture(e.pointerId)) {
      try {
        svg.releasePointerCapture(e.pointerId);
      } catch {
        // Ignore if pointer capture was already released
      }
    }
    if (moved) {
      suppressNextClick = true;
      setTimeout(() => {
        suppressNextClick = false;
      }, 0);
    }
  };

  svg.addEventListener('pointerup', endDrag);
  svg.addEventListener('pointercancel', endDrag);

  svg.addEventListener(
    'click',
    (e) => {
      if (suppressNextClick) {
        suppressNextClick = false;
        e.stopPropagation();
        e.preventDefault();
      }
    },
    { capture: true }
  );
}

/**
 * Zooms the board camera around its current view center by `factor`.
 */
export function zoomBoardBy(factor) {
  if (!camera.baseBox || !Number.isFinite(factor) || factor <= 0) return;
  camera.zoom = clampZoom(camera.zoom * factor);
  applyCameraToSvg();
}

/**
 * Resets the board camera back to full-map fit (zoom 1, zero pan).
 */
export function resetBoardCamera() {
  camera.zoom = 1;
  camera.panX = 0;
  camera.panY = 0;
  applyCameraToSvg();
}

function computeBoardPositions(tiles, isAngled) {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;

  const positioned = tiles.map((tile) => {
    const raw = axialToPixel(tile.q, tile.r, HEX_SIZE);
    const center = projectPt(raw.x, raw.y, isAngled);
    const verts = isoHexVertices(raw.x, raw.y, HEX_SIZE, isAngled);
    const extrudeBottom = isAngled ? EXTRUDE_DY * center.scale : 0;

    for (const v of verts) {
      if (v.x < minX) minX = v.x;
      if (v.x > maxX) maxX = v.x;
      if (v.y < minY) minY = v.y;
      if (v.y + extrudeBottom > maxY) maxY = v.y + extrudeBottom;
    }

    return {
      tile,
      rawX: raw.x,
      rawY: raw.y,
      cx: center.x,
      cy: center.y,
      scale: center.scale,
    };
  });

  const pad = 14;
  return {
    positioned,
    baseBox: {
      minX: minX - pad,
      minY: minY - pad,
      width: maxX - minX + pad * 2,
      height: maxY - minY + pad * 2,
    },
  };
}

/**
 * Centers the board camera on `hexId`, optionally enforcing at least `minZoom`.
 * When `minZoom` is 0 (or falsy), only pans if the camera is already zoomed in.
 */
export function focusBoardOnHex(hexId, state, angledView = true, minZoom = 1.6) {
  if (!hexId || !state?.tiles?.[hexId]) return;
  if (minZoom > 0) {
    camera.zoom = clampZoom(Math.max(camera.zoom, minZoom));
  } else if (camera.zoom <= 1.05) {
    return;
  }

  const isAngled = angledView !== false;
  if (!camera.baseBox) {
    camera.baseBox = computeBoardPositions(Object.values(state.tiles), isAngled).baseBox;
  }

  const tile = state.tiles[hexId];
  const raw = axialToPixel(tile.q, tile.r, HEX_SIZE);
  const center = projectPt(raw.x, raw.y, isAngled);
  const baseCenterX = camera.baseBox.minX + camera.baseBox.width / 2;
  const baseCenterY = camera.baseBox.minY + camera.baseBox.height / 2;

  camera.panX = center.x - baseCenterX;
  camera.panY = center.y - baseCenterY;
  clampCameraPan();
  applyCameraToSvg();
}

function isoHexVertices(rawX, rawY, size, angled) {
  const verts = [];
  for (let i = 0; i < 6; i++) {
    const angle = (Math.PI / 180) * (60 * i - 30);
    const vx = rawX + size * Math.cos(angle);
    const vy = rawY + size * Math.sin(angle);
    verts.push(projectPt(vx, vy, angled));
  }
  return verts;
}

function isoHexPolygonPoints(rawX, rawY, size, angled) {
  return isoHexVertices(rawX, rawY, size, angled)
    .map((v) => `${v.x.toFixed(2)},${v.y.toFixed(2)}`)
    .join(' ');
}

function isoHexEdgeSegment(rawX, rawY, size, dirIdx, angled) {
  const seg = hexEdgeSegment(rawX, rawY, size, dirIdx);
  const p1 = projectPt(seg.x1, seg.y1, angled);
  const p2 = projectPt(seg.x2, seg.y2, angled);
  return {
    x1: Number(p1.x.toFixed(2)),
    y1: Number(p1.y.toFixed(2)),
    x2: Number(p2.x.toFixed(2)),
    y2: Number(p2.y.toFixed(2)),
  };
}

function detailTransform(cx, cy, scale) {
  if (scale === 1) {
    return `translate(${cx.toFixed(2)}, ${cy.toFixed(2)})`;
  }
  return `translate(${cx.toFixed(2)}, ${cy.toFixed(2)}) scale(${scale.toFixed(4)})`;
}

function formatPolyPts(pts) {
  return pts.map((p) => `${p.x.toFixed(2)},${p.y.toFixed(2)}`).join(' ');
}

function getExtrudeTones(resource, isFog) {
  if (isFog) return EXTRUDE_TONES.fog;
  return EXTRUDE_TONES[resource] || EXTRUDE_TONES.none;
}

/**
 * Renders 3-tone extruded 3D tabletop thickness below a hex's bottom edges (SW, center bevel, SE).
 * Thickness scales smoothly with perspective depth so closer tiles feel thicker & heavier.
 */
function renderExtrudedFaces(parent, rawX, rawY, scale, resource, isFog) {
  const v = isoHexVertices(rawX, rawY, HEX_SIZE, true);
  // Pointy-top vertices: v[1]=SE-right, v[2]=bottom, v[3]=SW-left
  const sw = v[3];
  const bot = v[2];
  const se = v[1];
  const tones = getExtrudeTones(resource, isFog);
  const extrudeDy = EXTRUDE_DY * scale;
  const lipY = (EXTRUDE_DY - 3) * scale;

  // Left (SW) shadow side face
  parent.appendChild(
    svgEl('polygon', {
      class: 'hex-extrude-left',
      points: formatPolyPts([
        sw,
        bot,
        { x: bot.x, y: bot.y + lipY },
        { x: sw.x, y: sw.y + lipY },
      ]),
      fill: tones.left,
      stroke: '#5e4b35',
      'stroke-width': (0.7 * scale).toFixed(2),
      'stroke-linejoin': 'round',
    })
  );

  // Right (SE) highlight side face
  parent.appendChild(
    svgEl('polygon', {
      class: 'hex-extrude-right',
      points: formatPolyPts([
        bot,
        se,
        { x: se.x, y: se.y + lipY },
        { x: bot.x, y: bot.y + lipY },
      ]),
      fill: tones.right,
      stroke: '#5e4b35',
      'stroke-width': (0.7 * scale).toFixed(2),
      'stroke-linejoin': 'round',
    })
  );

  // Center/bottom bevel base lip across both lower edges
  parent.appendChild(
    svgEl('polygon', {
      class: 'hex-extrude-center',
      points: formatPolyPts([
        { x: sw.x, y: sw.y + lipY },
        { x: bot.x, y: bot.y + lipY },
        { x: se.x, y: se.y + lipY },
        { x: se.x, y: se.y + extrudeDy },
        { x: bot.x, y: bot.y + extrudeDy },
        { x: sw.x, y: sw.y + extrudeDy },
      ]),
      fill: tones.center,
      stroke: '#4a3a28',
      'stroke-width': (0.75 * scale).toFixed(2),
      'stroke-linejoin': 'round',
    })
  );
}

function svgEl(tag, attrs = {}, textContent = null) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v !== null && v !== undefined) {
      el.setAttribute(k, String(v));
    }
  }
  if (textContent !== null && textContent !== undefined) {
    el.textContent = String(textContent);
  }
  return el;
}

function getTerrainFill(resource) {
  return RESOURCE_FILLS[resource] || RESOURCE_FILLS.none;
}

function buildDefs() {
  const defs = svgEl('defs');

  // Textured parchment fog pattern for shrouded hexes
  const fogPattern = svgEl('pattern', {
    id: 'fog-parchment-pattern',
    width: 14,
    height: 14,
    patternUnits: 'userSpaceOnUse',
  });
  fogPattern.appendChild(
    svgEl('rect', { width: 14, height: 14, fill: '#dfd1b4' })
  );
  fogPattern.appendChild(
    svgEl('path', {
      d: 'M 0 14 L 14 0 M -3 3 L 3 -3 M 11 17 L 17 11',
      stroke: '#cbb996',
      'stroke-width': 0.9,
      opacity: 0.65,
    })
  );
  fogPattern.appendChild(
    svgEl('circle', { cx: 4, cy: 4, r: 0.7, fill: '#bca782', opacity: 0.5 })
  );
  fogPattern.appendChild(
    svgEl('circle', { cx: 10, cy: 10, r: 0.6, fill: '#bca782', opacity: 0.45 })
  );
  defs.appendChild(fogPattern);

  // Subtle aged/sepia pattern overlay for stale static intel cards
  const stalePattern = svgEl('pattern', {
    id: 'stale-sepia-pattern',
    width: 10,
    height: 10,
    patternUnits: 'userSpaceOnUse',
  });
  stalePattern.appendChild(
    svgEl('rect', { width: 10, height: 10, fill: '#9e743c', opacity: 0.16 })
  );
  stalePattern.appendChild(
    svgEl('path', {
      d: 'M 0 5 L 10 5',
      stroke: '#6e4c21',
      'stroke-width': 0.5,
      opacity: 0.18,
    })
  );
  defs.appendChild(stalePattern);

  // WEGO Queued Order arrowhead markers
  const marchMarker = svgEl('marker', {
    id: 'arrow-march',
    viewBox: '0 0 10 10',
    refX: 7.5,
    refY: 5,
    markerWidth: 6.5,
    markerHeight: 6.5,
    orient: 'auto-start-reverse',
    markerUnits: 'strokeWidth',
  });
  marchMarker.appendChild(
    svgEl('path', {
      d: 'M 0.5 1.2 L 8.8 5 L 0.5 8.8 L 2.4 5 Z',
      fill: '#2d7a47',
      stroke: '#f4e3b2',
      'stroke-width': 0.85,
      'stroke-linejoin': 'round',
    })
  );
  defs.appendChild(marchMarker);

  const bombardMarker = svgEl('marker', {
    id: 'arrow-bombard',
    viewBox: '0 0 10 10',
    refX: 7.5,
    refY: 5,
    markerWidth: 6.5,
    markerHeight: 6.5,
    orient: 'auto-start-reverse',
    markerUnits: 'strokeWidth',
  });
  bombardMarker.appendChild(
    svgEl('path', {
      d: 'M 0.5 1.2 L 8.8 5 L 0.5 8.8 L 2.4 5 Z',
      fill: '#b82920',
      stroke: '#fff3e6',
      'stroke-width': 0.8,
      'stroke-linejoin': 'round',
    })
  );
  defs.appendChild(bombardMarker);

  return defs;
}

/**
 * Formats non-zero unit counts into a compact icon string (e.g. "🛡2" or "🛡1🏹1🐎1⚙1").
 */
function formatUnitsBadge(units) {
  if (!units) return { text: '', partsCount: 0 };
  const parts = [];
  if ((units.infantry || 0) > 0) parts.push(`🛡${units.infantry}`);
  if ((units.archers || 0) > 0) parts.push(`🏹${units.archers}`);
  if ((units.cavalry || 0) > 0) parts.push(`🐎${units.cavalry}`);
  if ((units.siege || 0) > 0) parts.push(`⚙${units.siege}`);
  return { text: parts.join(''), partsCount: parts.length };
}

/**
 * Renders crenellated stone-parchment / dark-slate wall bars along any walled edges (0..5).
 */
function renderDirectionalWalls(group, rawX, rawY, scale, walls, isAngled) {
  if (!Array.isArray(walls)) return;

  for (let dirIdx = 0; dirIdx < 6; dirIdx++) {
    if (!walls[dirIdx]) continue;
    const seg = isoHexEdgeSegment(rawX, rawY, HEX_SIZE * 0.92, dirIdx, isAngled);

    const wallGroup = svgEl('g', {
      class: 'hex-wall-bar',
      'data-edge': dirIdx,
      'pointer-events': 'none',
    });

    // Dark-slate stone foundation bar
    wallGroup.appendChild(
      svgEl('line', {
        x1: seg.x1,
        y1: seg.y1,
        x2: seg.x2,
        y2: seg.y2,
        stroke: '#2c3238',
        'stroke-width': (6.4 * scale).toFixed(2),
        'stroke-linecap': 'butt',
      })
    );

    // Subtle dark outer trim for crisp separation
    wallGroup.appendChild(
      svgEl('line', {
        x1: seg.x1,
        y1: seg.y1,
        x2: seg.x2,
        y2: seg.y2,
        stroke: '#525b63',
        'stroke-width': (4.4 * scale).toFixed(2),
        'stroke-linecap': 'butt',
      })
    );

    // Crenellated stone-parchment merlons along the wall crest
    wallGroup.appendChild(
      svgEl('line', {
        x1: seg.x1,
        y1: seg.y1,
        x2: seg.x2,
        y2: seg.y2,
        stroke: '#e3dac8',
        'stroke-width': (3.1 * scale).toFixed(2),
        'stroke-dasharray': `${(4.5 * scale).toFixed(2)} ${(3 * scale).toFixed(2)}`,
        'stroke-linecap': 'butt',
      })
    );

    group.appendChild(wallGroup);
  }
}

/**
 * Renders interactive glowing edge pickers on all 6 edges of the hex currently in wall-edit mode.
 */
function renderWallEdgePickers(group, rawX, rawY, hexId, walls, callbacks, isAngled) {
  const safeWalls = Array.isArray(walls) ? walls : [false, false, false, false, false, false];

  for (let dirIdx = 0; dirIdx < 6; dirIdx++) {
    const seg = isoHexEdgeSegment(rawX, rawY, HEX_SIZE * 0.92, dirIdx, isAngled);
    const isBuilt = Boolean(safeWalls[dirIdx]);

    if (isBuilt) {
      // Built edge: subtle non-interactive marker so clicking doesn't accidentally deselect
      const builtHit = svgEl('line', {
        x1: seg.x1,
        y1: seg.y1,
        x2: seg.x2,
        y2: seg.y2,
        stroke: 'transparent',
        'stroke-width': 10,
        class: 'wall-edge-built',
      });
      builtHit.addEventListener('click', (e) => e.stopPropagation());
      group.appendChild(builtHit);
      continue;
    }

    const dirName = AXIAL_DIRS[dirIdx]?.name || String(dirIdx);
    const pickerGroup = svgEl('g', {
      class: 'wall-edge-picker',
      'data-hex-id': hexId,
      'data-edge': dirIdx,
      role: 'button',
      'aria-label': `Fortify ${dirName} edge`,
    });

    pickerGroup.appendChild(svgEl('title', {}, `Fortify ${dirName} edge (1 Stone)`));

    // Generous invisible click target
    pickerGroup.appendChild(
      svgEl('line', {
        x1: seg.x1,
        y1: seg.y1,
        x2: seg.x2,
        y2: seg.y2,
        stroke: 'transparent',
        'stroke-width': 14,
        'stroke-linecap': 'round',
      })
    );

    // Visible glowing amber/gold bar
    pickerGroup.appendChild(
      svgEl('line', {
        class: 'wall-edge-glow',
        x1: seg.x1,
        y1: seg.y1,
        x2: seg.x2,
        y2: seg.y2,
      })
    );

    pickerGroup.addEventListener('click', (e) => {
      e.stopPropagation();
      if (typeof callbacks.onSelectWallEdge === 'function') {
        callbacks.onSelectWallEdge(hexId, dirIdx);
      }
    });

    group.appendChild(pickerGroup);
  }
}

/**
 * Renders the shared terrain/intel details inside a revealed hex (either live owned tile or static IntelCard).
 * Strictly reads ONLY from the passed `data` object to enforce Fog of War.
 */
function renderRevealedDetails(group, pos, data, opts) {
  const { rawX, rawY, cx, cy, scale } = pos;
  const {
    state,
    isOwned,
    hasLiveVision,
    isStale,
    observedYear,
    ownerColor,
    unitOwnerColor,
    movedThisYear,
    isAngled,
  } = opts;

  const fill = getTerrainFill(data.resource);
  const isStaleStaticOwner = !hasLiveVision && isStale && Boolean(ownerColor);
  const stroke = isOwned
    ? ownerColor || '#4d3b2c'
    : isStaleStaticOwner
    ? '#8f7958'
    : ownerColor || '#8f7958';
  const strokeWidth =
    (isOwned ? 2.6 : !isStaleStaticOwner && ownerColor ? 2.5 : 1.25) * scale;

  // Base hex polygon
  group.appendChild(
    svgEl('polygon', {
      class: 'hex-poly',
      points: isoHexPolygonPoints(rawX, rawY, HEX_SIZE, isAngled),
      fill,
      stroke,
      'stroke-width': strokeWidth.toFixed(2),
      'stroke-linejoin': 'round',
    })
  );

  // Owner border & tint ring (solid for live/fresh observed House territory; subtly dashed for stale static intel)
  if (ownerColor) {
    if (isStaleStaticOwner) {
      group.appendChild(
        svgEl('polygon', {
          points: isoHexPolygonPoints(rawX, rawY, HEX_SIZE - 1.8, isAngled),
          fill: 'none',
          stroke: ownerColor,
          'stroke-width': (2.3 * scale).toFixed(2),
          'stroke-dasharray': `${(6 * scale).toFixed(2)} ${(3 * scale).toFixed(2)}`,
          'stroke-linejoin': 'round',
          opacity: 0.88,
          'pointer-events': 'none',
        })
      );
    } else {
      group.appendChild(
        svgEl('polygon', {
          points: isoHexPolygonPoints(rawX, rawY, HEX_SIZE - 2.6, isAngled),
          fill: 'none',
          stroke: ownerColor,
          'stroke-width': (1.1 * scale).toFixed(2),
          opacity: isOwned ? 0.45 : 0.55,
          'pointer-events': 'none',
        })
      );
    }
  }

  // Neutral-occupied troops: dashed border in occupying House's color (unclaimed hex with observed units)
  const hasUnits = getTotalUnits(data.units) > 0;
  if (!data.ownerId && data.unitOwnerId && unitOwnerColor && hasUnits) {
    group.appendChild(
      svgEl('polygon', {
        points: isoHexPolygonPoints(rawX, rawY, HEX_SIZE - 2.2, isAngled),
        fill: 'none',
        stroke: unitOwnerColor,
        'stroke-width': (2.2 * scale).toFixed(2),
        'stroke-dasharray': `${(5 * scale).toFixed(2)} ${(3 * scale).toFixed(2)}`,
        'stroke-linejoin': 'round',
        opacity: isStale ? 0.82 : 1,
        'pointer-events': 'none',
      })
    );
  }

  // Stale sepia overlay for aged intel snapshots
  if (isStale) {
    group.appendChild(
      svgEl('polygon', {
        points: isoHexPolygonPoints(rawX, rawY, HEX_SIZE - 1, isAngled),
        fill: 'url(#stale-sepia-pattern)',
        'pointer-events': 'none',
      })
    );
  }

  // 6-side directional walls (from live tile.walls or static card.walls)
  renderDirectionalWalls(group, rawX, rawY, scale, data.walls, isAngled);

  // Perspective-scaled inner tile details group centered at (cx, cy)
  const details = svgEl('g', {
    class: 'hex-details',
    transform: detailTransform(cx, cy, scale),
    'pointer-events': 'none',
  });

  // Top: subtle coordinate label (e.g. D4)
  const coordY = isAngled ? -18.5 : -28;
  details.appendChild(
    svgEl(
      'text',
      {
        x: 0,
        y: coordY,
        'text-anchor': 'middle',
        'dominant-baseline': 'central',
        'font-family': 'Cinzel, Georgia, serif',
        'font-size': isAngled ? 8.4 : 9,
        'font-weight': 700,
        fill: hasLiveVision ? '#251c15' : '#574331',
        opacity: hasLiveVision ? 0.92 : 0.82,
      },
      data.label
    )
  );

  // Building icon (Capital / Upgraded Capital City / City / Outpost) at upper-left
  const bldgX = isAngled ? -20 : -19;
  const bldgY = isAngled ? -10 : -14.5;
  if (data.isCapital) {
    if (data.building === 'city') {
      // Gold-ringed crown for a Capital upgraded into a City
      details.appendChild(
        svgEl('circle', {
          cx: bldgX,
          cy: bldgY,
          r: isAngled ? 7.6 : 9,
          fill: '#f9e49e',
          stroke: '#9c6615',
          'stroke-width': 1.5,
        })
      );
      details.appendChild(
        svgEl(
          'text',
          {
            x: bldgX,
            y: bldgY + 0.2,
            'text-anchor': 'middle',
            'dominant-baseline': 'central',
            'font-size': isAngled ? 10.5 : 12.2,
          },
          '👑'
        )
      );
    } else {
      details.appendChild(
        svgEl(
          'text',
          {
            x: bldgX,
            y: bldgY,
            'text-anchor': 'middle',
            'dominant-baseline': 'central',
            'font-size': isAngled ? 12 : 14,
          },
          '👑'
        )
      );
    }
  } else if (data.building === 'city' || data.building === 'outpost') {
    const icon = data.building === 'city' ? '🏰' : '🏠';
    details.appendChild(
      svgEl(
        'text',
        {
          x: bldgX,
          y: bldgY,
          'text-anchor': 'middle',
          'dominant-baseline': 'central',
          'font-size': isAngled
            ? data.building === 'city'
              ? 11.5
              : 10.5
            : data.building === 'city'
            ? 13
            : 12,
        },
        icon
      )
    );
  }

  // Distinct 3 Unclaimed Ruins at upper-right (clear of 2d6 roll token)
  if (data.relic && !data.relic.claimed) {
    const ruinStyle = RUIN_STYLES[data.relic.branchId] || DEFAULT_RUIN_STYLE;
    const ruinX = isAngled ? 23 : 21;
    const ruinY = isAngled ? -10.5 : -15;
    const ruinR = isAngled ? 6.8 : 7.8;

    details.appendChild(
      svgEl('circle', {
        cx: ruinX,
        cy: ruinY,
        r: ruinR,
        fill: ruinStyle.fill,
        stroke: ruinStyle.stroke,
        'stroke-width': 1.35,
      })
    );
    details.appendChild(
      svgEl(
        'text',
        {
          x: ruinX,
          y: ruinY + 0.3,
          'text-anchor': 'middle',
          'dominant-baseline': 'central',
          'font-size': isAngled ? 9.2 : 10.2,
          'font-weight': 800,
          fill: ruinStyle.textColor,
        },
        ruinStyle.emblem
      )
    );
  }

  // Center row: crisp resource icon slightly left + 2d6 roll token slightly right
  const centerY = isAngled ? 0 : -1;
  if (data.resource && data.resource !== 'none') {
    const iconChar = RESOURCE_ICONS[data.resource] || '';
    const hasDice = data.diceNumber !== null && data.diceNumber !== undefined;
    const iconX = hasDice ? -(isAngled ? 10.5 : 12) : 0;

    details.appendChild(
      svgEl(
        'text',
        {
          x: iconX,
          y: centerY,
          'text-anchor': 'middle',
          'dominant-baseline': 'central',
          'font-size': isAngled ? 14.5 : 16,
        },
        iconChar
      )
    );

    // 2d6 Roll number token
    if (hasDice) {
      const isSeven = data.diceNumber === 7;
      const isHighProb = data.diceNumber === 6 || data.diceNumber === 8;
      const isCurrentRoll =
        isOwned && state.lastRoll && state.lastRoll.sum === data.diceNumber;

      const tokenX = isAngled ? 10 : 11.5;
      const tokenY = centerY;
      const tokenR = isAngled ? 8.8 : 9.8;

      details.appendChild(
        svgEl('circle', {
          cx: tokenX,
          cy: tokenY,
          r: tokenR,
          fill: isSeven ? '#e0b043' : '#f9f2e1',
          stroke: isCurrentRoll
            ? '#8c2620'
            : isSeven
            ? '#7d5610'
            : '#8a7352',
          'stroke-width': isCurrentRoll ? 2.1 : isSeven ? 1.65 : 1.15,
        })
      );

      details.appendChild(
        svgEl(
          'text',
          {
            x: tokenX,
            y: tokenY + 0.5,
            'text-anchor': 'middle',
            'dominant-baseline': 'central',
            'font-family': 'Cinzel, Georgia, serif',
            'font-size': isAngled ? 10 : 10.8,
            'font-weight': 800,
            fill: isSeven ? '#1f140b' : isHighProb ? '#8c2620' : '#251c15',
          },
          data.diceNumber
        )
      );
    }
  } else {
    // Barren / no-resource terrain: subtle rock dot only (no roll token)
    details.appendChild(
      svgEl('circle', {
        cx: 0,
        cy: centerY,
        r: 2.5,
        fill: '#9e8d74',
        opacity: 0.65,
      })
    );
  }

  // Units badge (compact bottom pill showing non-zero counts: 🛡2 or 🛡1🏹1🐎1⚙1)
  if (hasUnits) {
    const { text: unitText, partsCount } = formatUnitsBadge(data.units);
    const badgeY = isAngled ? 14 : 18;
    const badgeH = isAngled ? 11.8 : 13.5;
    const badgeFill = unitOwnerColor || ownerColor || '#3d2c20';
    const badgeWidth =
      partsCount === 1 ? 26 : partsCount === 2 ? 44 : partsCount === 3 ? 58 : 68;
    const fontSize = isAngled
      ? partsCount >= 4
        ? 6.8
        : partsCount === 3
        ? 7.5
        : 8.4
      : partsCount >= 4
      ? 7.4
      : partsCount === 3
      ? 8.2
      : 9.2;

    const unitGroup = svgEl('g', {
      opacity: movedThisYear ? 0.5 : 1,
    });

    unitGroup.appendChild(
      svgEl('rect', {
        x: -badgeWidth / 2,
        y: badgeY - badgeH / 2,
        width: badgeWidth,
        height: badgeH,
        rx: 5.5,
        ry: 5.5,
        fill: badgeFill,
        stroke: '#f8f2e4',
        'stroke-width': 1.1,
      })
    );

    unitGroup.appendChild(
      svgEl(
        'text',
        {
          x: 0,
          y: badgeY + 0.4,
          'text-anchor': 'middle',
          'dominant-baseline': 'central',
          'font-family': 'Cinzel, Georgia, serif',
          'font-size': fontSize,
          'font-weight': 800,
          fill: '#fff8ea',
        },
        unitText
      )
    );

    details.appendChild(unitGroup);
  }

  // Stale Intel year pill ONLY on non-live static intel from a past year (observedYear < state.year)
  if (!hasLiveVision && isStale && observedYear !== null && observedYear !== undefined) {
    const pillY = isAngled
      ? hasUnits
        ? 23
        : 15.5
      : hasUnits
      ? 29
      : 21;
    const pillW = 24;
    const pillH = isAngled ? 9.5 : 10.5;

    details.appendChild(
      svgEl('rect', {
        x: -pillW / 2,
        y: pillY - pillH / 2,
        width: pillW,
        height: pillH,
        rx: 4,
        ry: 4,
        fill: '#5c4124',
        stroke: '#d4a238',
        'stroke-width': 0.85,
      })
    );
    details.appendChild(
      svgEl(
        'text',
        {
          x: 0,
          y: pillY + 0.3,
          'text-anchor': 'middle',
          'dominant-baseline': 'central',
          'font-family': 'Cinzel, Georgia, serif',
          'font-size': isAngled ? 6.8 : 7.4,
          'font-weight': 700,
          fill: '#f5dfad',
        },
        observedYear
      )
    );
  }

  group.appendChild(details);
}

/**
 * Renders a shrouded fog hex showing ONLY coordinate label and subtle cartographic marks.
 */
function renderFogHex(group, pos, label, isAngled) {
  const { rawX, rawY, cx, cy, scale } = pos;
  const yScale = isAngled ? Math.cos(TILT_RAD) : 1;

  group.appendChild(
    svgEl('polygon', {
      class: 'hex-poly',
      points: isoHexPolygonPoints(rawX, rawY, HEX_SIZE, isAngled),
      fill: 'url(#fog-parchment-pattern)',
      stroke: '#b8a27b',
      'stroke-width': (1.2 * scale).toFixed(2),
      'stroke-linejoin': 'round',
    })
  );

  const details = svgEl('g', {
    class: 'hex-details',
    transform: detailTransform(cx, cy, scale),
    'pointer-events': 'none',
  });

  // Subtle cartographic mist lines
  details.appendChild(
    svgEl('path', {
      d: `M -14 ${(12 * yScale).toFixed(2)} Q -7 ${(9 * yScale).toFixed(2)} 0 ${(12 * yScale).toFixed(2)} T 14 ${(12 * yScale).toFixed(2)}`,
      fill: 'none',
      stroke: '#a8926d',
      'stroke-width': 1,
      opacity: 0.55,
    })
  );
  details.appendChild(
    svgEl('path', {
      d: `M -9 ${(-13 * yScale).toFixed(2)} Q 0 ${(-16 * yScale).toFixed(2)} 9 ${(-13 * yScale).toFixed(2)}`,
      fill: 'none',
      stroke: '#a8926d',
      'stroke-width': 0.9,
      opacity: 0.45,
    })
  );

  // Coordinate label only
  details.appendChild(
    svgEl(
      'text',
      {
        x: 0,
        y: 0,
        'text-anchor': 'middle',
        'dominant-baseline': 'central',
        'font-family': 'Cinzel, Georgia, serif',
        'font-size': 11,
        'font-weight': 700,
        fill: '#6f5b43',
        opacity: 0.9,
      },
      label
    )
  );

  group.appendChild(details);
}

/**
 * Renders the active viewer's own queued WEGO orders above the hex grid
 * (march arrows, bombard arcs, outpost previews, and wall edge previews).
 * Strictly reads ONLY `viewer.queuedOrders` — never rivals' orders.
 */
function renderQueuedOrdersLayer(viewer, posById, isAngled) {
  const orders = Array.isArray(viewer?.queuedOrders) ? viewer.queuedOrders : [];
  const layer = svgEl('g', {
    class: 'queued-orders-layer',
    'pointer-events': 'none',
  });

  if (orders.length === 0) return layer;

  for (const order of orders) {
    if (!order || !order.type) continue;

    if (order.type === 'march') {
      const from = posById.get(order.fromHexId);
      const to = posById.get(order.toHexId);
      if (!from || !to) continue;

      const dx = to.cx - from.cx;
      const dy = to.cy - from.cy;
      const dist = Math.hypot(dx, dy);
      if (dist < 4) continue;

      const ux = dx / dist;
      const uy = dy / dist;
      const startInset = Math.min(10 * from.scale, dist * 0.22);
      const endInset = Math.min(13 * to.scale, dist * 0.26);
      const sx = from.cx + ux * startInset;
      const sy = from.cy + uy * startInset;
      const ex = to.cx - ux * endInset;
      const ey = to.cy - uy * endInset;

      // Subtle curve so overlapping or adjacent arrows stay readable
      const nx = -uy;
      const ny = ux;
      const bend = Math.min(11, dist * 0.12);
      const mx = (sx + ex) / 2 + nx * bend;
      const my = (sy + ey) / 2 + ny * bend;
      const d = `M ${sx.toFixed(2)} ${sy.toFixed(2)} Q ${mx.toFixed(2)} ${my.toFixed(2)} ${ex.toFixed(2)} ${ey.toFixed(2)}`;

      const marchGroup = svgEl('g', { class: 'queued-order queued-order-march' });
      // Subtle parchment halo behind arrow for crisp contrast
      marchGroup.appendChild(
        svgEl('path', {
          d,
          fill: 'none',
          stroke: 'rgba(248, 242, 228, 0.85)',
          'stroke-width': 6,
          'stroke-linecap': 'round',
        })
      );
      marchGroup.appendChild(
        svgEl('path', {
          d,
          fill: 'none',
          stroke: '#2d7a47',
          'stroke-width': 3,
          'stroke-linecap': 'round',
          'marker-end': 'url(#arrow-march)',
        })
      );
      layer.appendChild(marchGroup);
    } else if (order.type === 'bombard') {
      const from = posById.get(order.fromHexId);
      const to = posById.get(order.toHexId);
      if (!from || !to) continue;

      const dx = to.cx - from.cx;
      const dy = to.cy - from.cy;
      const dist = Math.hypot(dx, dy);
      if (dist < 4) continue;

      const ux = dx / dist;
      const uy = dy / dist;
      const startInset = Math.min(9 * from.scale, dist * 0.2);
      const endInset = Math.min(13 * to.scale, dist * 0.25);
      const sx = from.cx + ux * startInset;
      const sy = from.cy + uy * startInset;
      const ex = to.cx - ux * endInset;
      const ey = to.cy - uy * endInset;

      // High ballistic arc lifted upward in screen Y
      const lift = Math.max(20, dist * 0.25);
      const mx = (sx + ex) / 2;
      const my = (sy + ey) / 2 - lift;
      const d = `M ${sx.toFixed(2)} ${sy.toFixed(2)} Q ${mx.toFixed(2)} ${my.toFixed(2)} ${ex.toFixed(2)} ${ey.toFixed(2)}`;

      // Midpoint of quadratic Bezier at t = 0.5
      const midX = 0.25 * sx + 0.5 * mx + 0.25 * ex;
      const midY = 0.25 * sy + 0.5 * my + 0.25 * ey;
      const avgScale = (from.scale + to.scale) / 2;

      const bombardGroup = svgEl('g', { class: 'queued-order queued-order-bombard' });
      bombardGroup.appendChild(
        svgEl('path', {
          d,
          fill: 'none',
          stroke: 'rgba(248, 242, 228, 0.8)',
          'stroke-width': 5.2,
          'stroke-linecap': 'round',
        })
      );
      bombardGroup.appendChild(
        svgEl('path', {
          d,
          fill: 'none',
          stroke: '#b82920',
          'stroke-width': 2.6,
          'stroke-dasharray': '5 3',
          'stroke-linecap': 'round',
          'marker-end': 'url(#arrow-bombard)',
        })
      );

      // Midpoint 🏹 dot badge
      const midBadge = svgEl('g', {
        transform: detailTransform(midX, midY, avgScale),
      });
      midBadge.appendChild(
        svgEl('circle', {
          cx: 0,
          cy: 0,
          r: 8.2,
          fill: '#fff5ec',
          stroke: '#b82920',
          'stroke-width': 1.4,
        })
      );
      midBadge.appendChild(
        svgEl(
          'text',
          {
            x: 0,
            y: 0.4,
            'text-anchor': 'middle',
            'dominant-baseline': 'central',
            'font-size': 9.2,
          },
          '🏹'
        )
      );
      bombardGroup.appendChild(midBadge);
      layer.appendChild(bombardGroup);
    } else if (order.type === 'outpost') {
      const target = posById.get(order.hexId);
      if (!target) continue;

      const outpostGroup = svgEl('g', { class: 'queued-order queued-order-outpost' });
      outpostGroup.appendChild(
        svgEl('polygon', {
          points: isoHexPolygonPoints(target.rawX, target.rawY, HEX_SIZE - 3.2, isAngled),
          fill: 'rgba(224, 176, 67, 0.14)',
          stroke: '#d4a238',
          'stroke-width': (2.4 * target.scale).toFixed(2),
          'stroke-dasharray': `${(5 * target.scale).toFixed(2)} ${(3 * target.scale).toFixed(2)}`,
          'stroke-linejoin': 'round',
        })
      );

      const badge = svgEl('g', {
        transform: detailTransform(target.cx, target.cy, target.scale),
      });
      const badgeX = -17;
      const badgeY = isAngled ? -10 : -14.5;
      badge.appendChild(
        svgEl('rect', {
          x: badgeX - 13,
          y: badgeY - 7.5,
          width: 26,
          height: 15,
          rx: 6.5,
          ry: 6.5,
          fill: '#fef3cf',
          stroke: '#b57f14',
          'stroke-width': 1.25,
        })
      );
      badge.appendChild(
        svgEl(
          'text',
          {
            x: badgeX,
            y: badgeY + 0.4,
            'text-anchor': 'middle',
            'dominant-baseline': 'central',
            'font-family': 'Cinzel, Georgia, serif',
            'font-size': 8.8,
            'font-weight': 800,
            fill: '#5c3b08',
          },
          '🏠?'
        )
      );
      outpostGroup.appendChild(badge);
      layer.appendChild(outpostGroup);
    } else if (order.type === 'wall') {
      const target = posById.get(order.hexId);
      if (
        !target ||
        !Number.isInteger(order.edgeIndex) ||
        order.edgeIndex < 0 ||
        order.edgeIndex > 5
      ) {
        continue;
      }

      const seg = isoHexEdgeSegment(
        target.rawX,
        target.rawY,
        HEX_SIZE * 0.92,
        order.edgeIndex,
        isAngled
      );

      const wallGroup = svgEl('g', {
        class: 'queued-order queued-order-wall',
        'data-edge': order.edgeIndex,
      });
      // Soft glowing amber halo
      wallGroup.appendChild(
        svgEl('line', {
          x1: seg.x1,
          y1: seg.y1,
          x2: seg.x2,
          y2: seg.y2,
          stroke: 'rgba(245, 176, 46, 0.5)',
          'stroke-width': (8.4 * target.scale).toFixed(2),
          'stroke-linecap': 'round',
        })
      );
      // Dashed glowing amber wall bar
      wallGroup.appendChild(
        svgEl('line', {
          x1: seg.x1,
          y1: seg.y1,
          x2: seg.x2,
          y2: seg.y2,
          stroke: '#e59a16',
          'stroke-width': (4.6 * target.scale).toFixed(2),
          'stroke-dasharray': `${(5 * target.scale).toFixed(2)} ${(3 * target.scale).toFixed(2)}`,
          'stroke-linecap': 'butt',
        })
      );
      // Crisp sunlit inner crest
      wallGroup.appendChild(
        svgEl('line', {
          x1: seg.x1,
          y1: seg.y1,
          x2: seg.x2,
          y2: seg.y2,
          stroke: '#fff4cf',
          'stroke-width': (1.7 * target.scale).toFixed(2),
          'stroke-dasharray': `${(5 * target.scale).toFixed(2)} ${(3 * target.scale).toFixed(2)}`,
          'stroke-linecap': 'butt',
        })
      );
      layer.appendChild(wallGroup);
    }
  }

  return layer;
}

/**
 * Renders the interactive 61-hex cartographer SVG board with strict per-player Fog of War,
 * angled 2.5D tabletop perspective, decluttered tiles, and 6-side directional walls.
 *
 * @param {HTMLElement} container
 * @param {object} state - Game state from gameEngine.js
 * @param {object} viewOptions - { viewerPlayerId, selectedHexId, hoveredHexId, marchTargetIds, bombardTargetIds, outpostTargetIds, wallEditHexId, scoutMode, angledView }
 * @param {object} callbacks - { onSelectHex(hexId), onSelectWallEdge(hexId, edgeIndex) }
 */
export function renderHexBoard(container, state, viewOptions = {}, callbacks = {}) {
  if (!container || !state || !state.tiles) return;

  const {
    viewerPlayerId = null,
    selectedHexId = null,
    hoveredHexId = null,
    marchTargetIds = [],
    bombardTargetIds = [],
    outpostTargetIds = [],
    wallEditHexId = null,
    scoutMode = false,
    angledView = true,
  } = viewOptions;

  const isAngled = angledView !== false;
  container.classList.toggle('angled-view', isAngled);

  const marchTargetSet =
    marchTargetIds instanceof Set ? marchTargetIds : new Set(marchTargetIds || []);
  const bombardTargetSet =
    bombardTargetIds instanceof Set ? bombardTargetIds : new Set(bombardTargetIds || []);
  const outpostTargetSet =
    outpostTargetIds instanceof Set ? outpostTargetIds : new Set(outpostTargetIds || []);

  const viewer = viewerPlayerId ? getPlayerById(state, viewerPlayerId) : null;
  const tiles = Object.values(state.tiles);

  // Compute tight, centered viewBox from all projected hex vertices (including scaled extrusion)
  const { positioned, baseBox } = computeBoardPositions(tiles, isAngled);
  camera.baseBox = baseBox;
  const viewBox = getCameraViewBox();

  const svgClasses = ['hex-svg'];
  if (scoutMode) svgClasses.push('scout-mode');
  if (isAngled) svgClasses.push('angled-view');

  const svg = svgEl('svg', {
    class: svgClasses.join(' '),
    viewBox: `${viewBox.vx.toFixed(2)} ${viewBox.vy.toFixed(2)} ${viewBox.vw.toFixed(2)} ${viewBox.vh.toFixed(2)}`,
    role: 'img',
    'aria-label': '61-Hex Cartographer Board',
  });

  activeSvg = svg;
  attachCameraInteractions(svg);

  svg.appendChild(buildDefs());

  // Extruded 3D hex side faces (left shadow, right highlight, center bevel) behind tile faces
  if (isAngled) {
    const bevelsGroup = svgEl('g', {
      class: 'hex-bevels',
      'pointer-events': 'none',
    });

    const depthOrdered = [...positioned].sort((a, b) => a.cy - b.cy);
    for (const { tile, rawX, rawY, scale } of depthOrdered) {
      const liveVision = Boolean(viewer && hasLiveVision(state, viewer.id, tile.id));
      const intelCard =
        !liveVision && viewer && viewer.intelCards ? viewer.intelCards[tile.id] : null;
      const isFog = !liveVision && !intelCard;
      const resource = liveVision
        ? tile.resource
        : intelCard
        ? intelCard.resource
        : 'none';

      renderExtrudedFaces(bevelsGroup, rawX, rawY, scale, resource, isFog);
    }

    svg.appendChild(bevelsGroup);
  }

  const gridGroup = svgEl('g', { class: 'hex-grid' });

  // Render normal hexes first, then targets/hovered/selected/wall-edit on top so borders & edge pickers never clip
  const sorted = [...positioned].sort((a, b) => {
    const score = (id) =>
      (id === wallEditHexId ? 16 : 0) +
      (id === selectedHexId ? 8 : 0) +
      (id === hoveredHexId ? 4 : 0) +
      (bombardTargetSet.has(id) ? 2 : 0) +
      (marchTargetSet.has(id) || outpostTargetSet.has(id) ? 1 : 0);
    return score(a.tile.id) - score(b.tile.id);
  });

  for (const pos of sorted) {
    const { tile, rawX, rawY, cx, cy, scale } = pos;
    const isMarchTarget = marchTargetSet.has(tile.id);
    const isBombardTarget = bombardTargetSet.has(tile.id);
    const isOutpostTarget = outpostTargetSet.has(tile.id);

    const classes = ['hex-cell'];
    if (tile.id === selectedHexId) classes.push('selected');
    if (tile.id === hoveredHexId) classes.push('highlighted');
    if (isMarchTarget) classes.push('march-target');
    if (isBombardTarget) classes.push('bombard-target');
    if (isOutpostTarget) classes.push('outpost-target');
    if (tile.id === wallEditHexId) classes.push('wall-edit-active');

    const group = svgEl('g', {
      class: classes.join(' '),
      'data-hex-id': tile.id,
      'data-label': tile.label,
    });

    const isOwned = Boolean(viewer && tile.ownerId === viewer.id);
    const liveVision = Boolean(viewer && hasLiveVision(state, viewer.id, tile.id));
    const intelCard =
      !liveVision && viewer && viewer.intelCards ? viewer.intelCards[tile.id] : null;

    if (liveVision) {
      // Live vision: owned, troop-occupied, Live Spy, or Watchtower-adjacent hex renders live tile state
      const liveOwner = tile.ownerId ? getPlayerById(state, tile.ownerId) : null;
      const liveUnitOwner = tile.unitOwnerId ? getPlayerById(state, tile.unitOwnerId) : null;
      renderRevealedDetails(group, pos, tile, {
        state,
        isOwned,
        hasLiveVision: true,
        isStale: false,
        observedYear: state.year,
        ownerColor: liveOwner ? liveOwner.color : null,
        unitOwnerColor: liveUnitOwner ? liveUnitOwner.color : null,
        movedThisYear: Boolean(tile.movedThisYear && tile.unitOwnerId === viewer.id),
        isAngled,
      });

      const isLiveSpy = Boolean(viewer && viewer.liveSpyHexId === tile.id);
      const isWatchtowerOnly =
        !isOwned && tile.unitOwnerId !== viewer.id && !isLiveSpy;

      if (isLiveSpy) {
        // Subtle teal ring indicating active Live Spy surveillance
        group.appendChild(
          svgEl('polygon', {
            points: isoHexPolygonPoints(rawX, rawY, HEX_SIZE - 2.4, isAngled),
            fill: 'none',
            stroke: '#2c7a7b',
            'stroke-width': (2.1 * scale).toFixed(2),
            'stroke-dasharray': `${(6 * scale).toFixed(2)} ${(3 * scale).toFixed(2)}`,
            'stroke-linejoin': 'round',
            opacity: 0.9,
            'pointer-events': 'none',
          })
        );
        // Crisp Live Spy badge in bottom-right corner
        const spyBadge = svgEl('g', {
          transform: detailTransform(cx, cy, scale),
          'pointer-events': 'none',
        });
        const spyY = isAngled ? 12 : 20;
        spyBadge.appendChild(
          svgEl('circle', {
            cx: 18,
            cy: spyY,
            r: 7.4,
            fill: '#e6fffa',
            stroke: '#2c7a7b',
            'stroke-width': 1.4,
          })
        );
        spyBadge.appendChild(
          svgEl(
            'text',
            {
              x: 18,
              y: spyY + 0.4,
              'text-anchor': 'middle',
              'dominant-baseline': 'central',
              'font-size': 9,
            },
            '👁'
          )
        );
        group.appendChild(spyBadge);
      } else if (isWatchtowerOnly) {
        // Subtle muted Watchtower border-vision badge in bottom-right corner
        const wtBadge = svgEl('g', {
          transform: detailTransform(cx, cy, scale),
          'pointer-events': 'none',
        });
        const wtY = isAngled ? 12 : 20;
        wtBadge.appendChild(
          svgEl('circle', {
            cx: 18,
            cy: wtY,
            r: 6.8,
            fill: 'rgba(246, 239, 224, 0.88)',
            stroke: '#78634d',
            'stroke-width': 1.1,
            opacity: 0.9,
          })
        );
        wtBadge.appendChild(
          svgEl(
            'text',
            {
              x: 18,
              y: wtY + 0.4,
              'text-anchor': 'middle',
              'dominant-baseline': 'central',
              'font-size': 8.2,
              opacity: 0.85,
            },
            '🔭'
          )
        );
        group.appendChild(wtBadge);
      }
    } else if (intelCard) {
      // Static Intel: strictly render ONLY from viewer.intelCards[tile.id]
      const snapshotOwner = intelCard.ownerId
        ? getPlayerById(state, intelCard.ownerId)
        : null;
      const snapshotUnitOwner = intelCard.unitOwnerId
        ? getPlayerById(state, intelCard.unitOwnerId)
        : null;
      const isStale = intelCard.observedYear < state.year;

      renderRevealedDetails(group, pos, intelCard, {
        state,
        isOwned: false,
        hasLiveVision: false,
        isStale,
        observedYear: intelCard.observedYear,
        ownerColor: snapshotOwner ? snapshotOwner.color : null,
        unitOwnerColor: snapshotUnitOwner ? snapshotUnitOwner.color : null,
        movedThisYear: false,
        isAngled,
      });
    } else {
      // Shrouded Fog: coordinate label + subtle cartographic marks ONLY
      renderFogHex(group, pos, tile.label, isAngled);
    }

    // Secondary inner dashed ring if a hex is simultaneously a march target and bombard target
    if (isMarchTarget && isBombardTarget) {
      group.appendChild(
        svgEl('polygon', {
          points: isoHexPolygonPoints(rawX, rawY, HEX_SIZE - 4.2, isAngled),
          fill: 'none',
          stroke: '#2e7d32',
          'stroke-width': (2.2 * scale).toFixed(2),
          'stroke-dasharray': `${(4 * scale).toFixed(2)} ${(3 * scale).toFixed(2)}`,
          'stroke-linejoin': 'round',
          'pointer-events': 'none',
        })
      );
    }

    // Draft Rank phase overlays on the viewer's 5 scouted hexes
    if (
      state.phase === 'draft_rank' &&
      viewer &&
      viewer.draftScoutedIds &&
      viewer.draftScoutedIds.includes(tile.id)
    ) {
      const rankIdx = Array.isArray(viewer.draftRankedIds)
        ? viewer.draftRankedIds.indexOf(tile.id)
        : -1;

      if (rankIdx !== -1) {
        const rankStyles = [
          { label: '1st', color: '#d4a238', textColor: '#1f140b' },
          { label: '2nd', color: '#a8b2bd', textColor: '#1a2026' },
          { label: '3rd', color: '#b57a4a', textColor: '#fff8ea' },
        ];
        const style = rankStyles[rankIdx] || rankStyles[2];

        // Highlight border for ranked hex
        group.appendChild(
          svgEl('polygon', {
            points: isoHexPolygonPoints(rawX, rawY, HEX_SIZE - 2.2, isAngled),
            fill: 'none',
            stroke: style.color,
            'stroke-width': (3.4 * scale).toFixed(2),
            'stroke-linejoin': 'round',
            'pointer-events': 'none',
          })
        );

        // Crisp rank badge pill at upper-left (clear of coordinate label & Relic star)
        const rankBadge = svgEl('g', {
          transform: detailTransform(cx, cy, scale),
          'pointer-events': 'none',
        });
        const badgeX = -18;
        const badgeY = isAngled ? -10 : -15;
        rankBadge.appendChild(
          svgEl('rect', {
            x: badgeX - 13,
            y: badgeY - 8,
            width: 26,
            height: 16,
            rx: 8,
            ry: 8,
            fill: style.color,
            stroke: '#251c15',
            'stroke-width': 1.2,
          })
        );
        rankBadge.appendChild(
          svgEl(
            'text',
            {
              x: badgeX,
              y: badgeY + 0.5,
              'text-anchor': 'middle',
              'dominant-baseline': 'central',
              'font-family': 'Cinzel, Georgia, serif',
              'font-size': 9.2,
              'font-weight': 800,
              fill: style.textColor,
            },
            style.label
          )
        );
        group.appendChild(rankBadge);
      } else {
        // Subtle dashed gold outline for eligible unranked scouted hexes
        group.appendChild(
          svgEl('polygon', {
            points: isoHexPolygonPoints(rawX, rawY, HEX_SIZE - 2.5, isAngled),
            fill: 'rgba(224, 176, 67, 0.08)',
            stroke: '#d4a238',
            'stroke-width': (2.2 * scale).toFixed(2),
            'stroke-dasharray': `${(5 * scale).toFixed(2)} ${(3 * scale).toFixed(2)}`,
            'stroke-linejoin': 'round',
            'pointer-events': 'none',
          })
        );
      }
    }

    // Interactive 6-side wall edge pickers when fortifying this hex
    if (wallEditHexId === tile.id && isOwned) {
      renderWallEdgePickers(group, rawX, rawY, tile.id, tile.walls, callbacks, isAngled);
    }

    // Click handler
    group.addEventListener('click', () => {
      if (typeof callbacks.onSelectHex === 'function') {
        callbacks.onSelectHex(tile.id);
      }
    });

    gridGroup.appendChild(group);
  }

  svg.appendChild(gridGroup);

  const posById = new Map(positioned.map((p) => [p.tile.id, p]));
  svg.appendChild(renderQueuedOrdersLayer(viewer, posById, isAngled));

  container.innerHTML = '';
  container.appendChild(svg);
}
