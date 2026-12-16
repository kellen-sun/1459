import { axialToPixel, hexPolygonPoints } from '../engine/hex.js';
import { getPlayerById } from '../engine/gameEngine.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
const HEX_SIZE = 44;

const RESOURCE_ICONS = {
  food: '🌾',
  wood: '🪵',
  stone: '🪨',
  none: '·',
};

const RESOURCE_FILLS = {
  food: {
    rich: '#cfe0b8',
    standard: '#dde6ca',
    barren: '#e6ead9',
  },
  wood: {
    rich: '#dfc49f',
    standard: '#e7d4b6',
    barren: '#ede0ca',
  },
  stone: {
    rich: '#c8cfd6',
    standard: '#d8dde0',
    barren: '#e2e5e6',
  },
  none: {
    rich: '#ece4d2',
    standard: '#ece4d2',
    barren: '#ede5d4',
  },
};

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

function getTerrainFill(resource, richness) {
  const palette = RESOURCE_FILLS[resource] || RESOURCE_FILLS.none;
  return palette[richness] || palette.standard;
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

  return defs;
}

/**
 * Renders the shared terrain/intel details inside a revealed hex (either live owned tile or static IntelCard).
 * Strictly reads ONLY from the passed `data` object to enforce Fog of War.
 */
function renderRevealedDetails(group, cx, cy, data, opts) {
  const {
    state,
    isOwned,
    isStale,
    observedYear,
    ownerColor,
    armyMoved,
  } = opts;

  const fill = getTerrainFill(data.resource, data.richness);
  const stroke = isOwned
    ? ownerColor || '#4d3b2c'
    : ownerColor || '#8f7958';
  const strokeWidth = isOwned ? 2.8 : ownerColor ? 2.0 : 1.25;

  // Base hex polygon
  group.appendChild(
    svgEl('polygon', {
      class: 'hex-poly',
      points: hexPolygonPoints(cx, cy, HEX_SIZE),
      fill,
      stroke,
      'stroke-width': strokeWidth,
      'stroke-linejoin': 'round',
    })
  );

  // Subtle owner tint ring for owned hexes
  if (isOwned && ownerColor) {
    group.appendChild(
      svgEl('polygon', {
        points: hexPolygonPoints(cx, cy, HEX_SIZE - 2.6),
        fill: 'none',
        stroke: ownerColor,
        'stroke-width': 1.1,
        opacity: 0.45,
        'pointer-events': 'none',
      })
    );
  }

  // Fortified inner hex border if walled
  if (data.hasWall) {
    group.appendChild(
      svgEl('polygon', {
        points: hexPolygonPoints(cx, cy, HEX_SIZE - 5.5),
        fill: 'none',
        stroke: '#4a5058',
        'stroke-width': 2.3,
        'stroke-dasharray': '5 2.5',
        'stroke-linejoin': 'round',
        'pointer-events': 'none',
      })
    );
    group.appendChild(
      svgEl(
        'text',
        {
          x: cx - 22,
          y: cy + 16,
          'text-anchor': 'middle',
          'dominant-baseline': 'central',
          'font-size': 10,
          'pointer-events': 'none',
        },
        '🧱'
      )
    );
  }

  // Stale sepia overlay for aged intel snapshots
  if (isStale) {
    group.appendChild(
      svgEl('polygon', {
        points: hexPolygonPoints(cx, cy, HEX_SIZE - 1),
        fill: 'url(#stale-sepia-pattern)',
        'pointer-events': 'none',
      })
    );
  }

  // Coordinate label at top
  group.appendChild(
    svgEl(
      'text',
      {
        x: cx,
        y: cy - 27,
        'text-anchor': 'middle',
        'dominant-baseline': 'central',
        'font-family': 'Cinzel, Georgia, serif',
        'font-size': 9.5,
        'font-weight': 700,
        fill: isOwned ? '#251c15' : '#4d3b2c',
        'pointer-events': 'none',
      },
      data.label
    )
  );

  // Building icon (Capital / City) at upper-left
  if (data.building === 'capital' || data.building === 'city') {
    const icon = data.building === 'capital' ? '👑' : '🏰';
    group.appendChild(
      svgEl(
        'text',
        {
          x: cx - 19,
          y: cy - 14,
          'text-anchor': 'middle',
          'dominant-baseline': 'central',
          'font-size': data.building === 'capital' ? 14 : 13,
          'pointer-events': 'none',
        },
        icon
      )
    );
  }

  // Unclaimed Relic star at upper-right
  if (data.relic && !data.relic.claimed) {
    group.appendChild(
      svgEl('circle', {
        cx: cx + 19,
        cy: cy - 14,
        r: 8.5,
        fill: '#f4e6ff',
        stroke: '#6b3b82',
        'stroke-width': 1.2,
        'pointer-events': 'none',
      })
    );
    group.appendChild(
      svgEl(
        'text',
        {
          x: cx + 19,
          y: cy - 13.5,
          'text-anchor': 'middle',
          'dominant-baseline': 'central',
          'font-size': 12.5,
          'font-weight': 800,
          fill: '#6b3b82',
          'pointer-events': 'none',
        },
        '✦'
      )
    );
  }

  // Resource icon & richness indicator + 2d6 roll number token
  if (data.resource && data.resource !== 'none') {
    const iconX = data.diceNumber ? cx - 13 : cx;
    group.appendChild(
      svgEl(
        'text',
        {
          x: iconX,
          y: cy - 1,
          'text-anchor': 'middle',
          'dominant-baseline': 'central',
          'font-size': 15.5,
          'pointer-events': 'none',
        },
        RESOURCE_ICONS[data.resource] || ''
      )
    );

    // Richness indicator
    if (data.richness === 'rich') {
      group.appendChild(
        svgEl(
          'text',
          {
            x: iconX,
            y: cy + 9.5,
            'text-anchor': 'middle',
            'dominant-baseline': 'central',
            'font-family': 'Cinzel, Georgia, serif',
            'font-size': 7.5,
            'font-weight': 800,
            fill: '#9a6b14',
            'pointer-events': 'none',
          },
          '★ RICH'
        )
      );
    } else if (data.richness === 'barren') {
      group.appendChild(
        svgEl(
          'text',
          {
            x: iconX,
            y: cy + 9.5,
            'text-anchor': 'middle',
            'dominant-baseline': 'central',
            'font-family': 'Crimson Pro, Georgia, serif',
            'font-size': 7.5,
            'font-weight': 600,
            fill: '#78634d',
            'pointer-events': 'none',
          },
          'sparse'
        )
      );
    }

    // 2d6 Roll number token
    if (data.diceNumber !== null && data.diceNumber !== undefined) {
      const isSeven = data.diceNumber === 7;
      const isHighProb = data.diceNumber === 6 || data.diceNumber === 8;
      const isCurrentRoll =
        isOwned && state.lastRoll && state.lastRoll.sum === data.diceNumber;

      const tokenX = cx + 13;
      const tokenY = cy - 1;

      group.appendChild(
        svgEl('circle', {
          cx: tokenX,
          cy: tokenY,
          r: 10.5,
          fill: isSeven ? '#e0b043' : '#f9f2e1',
          stroke: isCurrentRoll
            ? '#8c2620'
            : isSeven
            ? '#7d5610'
            : '#8a7352',
          'stroke-width': isCurrentRoll ? 2.1 : isSeven ? 1.7 : 1.15,
          'pointer-events': 'none',
        })
      );

      group.appendChild(
        svgEl(
          'text',
          {
            x: tokenX,
            y: tokenY + 0.5,
            'text-anchor': 'middle',
            'dominant-baseline': 'central',
            'font-family': 'Cinzel, Georgia, serif',
            'font-size': 11,
            'font-weight': 800,
            fill: isSeven ? '#1f140b' : isHighProb ? '#8c2620' : '#251c15',
            'pointer-events': 'none',
          },
          data.diceNumber
        )
      );
    }
  } else {
    // Barren / no resource terrain
    group.appendChild(
      svgEl(
        'text',
        {
          x: cx,
          y: cy - 1,
          'text-anchor': 'middle',
          'dominant-baseline': 'central',
          'font-family': 'Crimson Pro, Georgia, serif',
          'font-size': 9.5,
          'font-style': 'italic',
          fill: '#8a765c',
          'pointer-events': 'none',
        },
        'Barren'
      )
    );
  }

  // Army strength shield badge
  if (data.army && data.army > 0) {
    const badgeY = isOwned ? cy + 20 : cy + 16;
    const badgeFill = ownerColor || '#3d2c20';
    const armyGroup = svgEl('g', {
      opacity: armyMoved ? 0.52 : 1,
      'pointer-events': 'none',
    });

    armyGroup.appendChild(
      svgEl('rect', {
        x: cx - 15,
        y: badgeY - 7,
        width: 30,
        height: 14,
        rx: 6,
        ry: 6,
        fill: badgeFill,
        stroke: '#f8f2e4',
        'stroke-width': 1.2,
      })
    );

    armyGroup.appendChild(
      svgEl(
        'text',
        {
          x: cx,
          y: badgeY + 0.5,
          'text-anchor': 'middle',
          'dominant-baseline': 'central',
          'font-family': 'Cinzel, Georgia, serif',
          'font-size': 9.5,
          'font-weight': 800,
          fill: '#fff8ea',
        },
        `⚔${data.army}`
      )
    );

    group.appendChild(armyGroup);
  }

  // Static Intel year badge (e.g. 1426)
  if (!isOwned && observedYear !== null && observedYear !== undefined) {
    const pillY = cy + 29;
    group.appendChild(
      svgEl('rect', {
        x: cx - 15,
        y: pillY - 5.5,
        width: 30,
        height: 11,
        rx: 4,
        ry: 4,
        fill: isStale ? '#59422a' : '#2f2217',
        stroke: isStale ? '#b59467' : '#c99b3b',
        'stroke-width': 0.85,
        'pointer-events': 'none',
      })
    );
    group.appendChild(
      svgEl(
        'text',
        {
          x: cx,
          y: pillY + 0.3,
          'text-anchor': 'middle',
          'dominant-baseline': 'central',
          'font-family': 'Cinzel, Georgia, serif',
          'font-size': 7.8,
          'font-weight': 700,
          fill: isStale ? '#e8d5b3' : '#f7e4b5',
          'pointer-events': 'none',
        },
        observedYear
      )
    );
  }
}

/**
 * Renders a shrouded fog hex showing ONLY coordinate label and subtle cartographic marks.
 */
function renderFogHex(group, cx, cy, label) {
  group.appendChild(
    svgEl('polygon', {
      class: 'hex-poly',
      points: hexPolygonPoints(cx, cy, HEX_SIZE),
      fill: 'url(#fog-parchment-pattern)',
      stroke: '#b8a27b',
      'stroke-width': 1.2,
      'stroke-linejoin': 'round',
    })
  );

  // Subtle cartographic mist lines
  group.appendChild(
    svgEl('path', {
      d: `M ${cx - 14} ${cy + 12} Q ${cx - 7} ${cy + 9} ${cx} ${cy + 12} T ${cx + 14} ${cy + 12}`,
      fill: 'none',
      stroke: '#a8926d',
      'stroke-width': 1,
      opacity: 0.55,
      'pointer-events': 'none',
    })
  );
  group.appendChild(
    svgEl('path', {
      d: `M ${cx - 9} ${cy - 13} Q ${cx} ${cy - 16} ${cx + 9} ${cy - 13}`,
      fill: 'none',
      stroke: '#a8926d',
      'stroke-width': 0.9,
      opacity: 0.45,
      'pointer-events': 'none',
    })
  );

  // Coordinate label only
  group.appendChild(
    svgEl(
      'text',
      {
        x: cx,
        y: cy,
        'text-anchor': 'middle',
        'dominant-baseline': 'central',
        'font-family': 'Cinzel, Georgia, serif',
        'font-size': 11,
        'font-weight': 700,
        fill: '#6f5b43',
        opacity: 0.9,
        'pointer-events': 'none',
      },
      label
    )
  );
}

/**
 * Renders the interactive 61-hex cartographer SVG board with strict per-player Fog of War.
 *
 * @param {HTMLElement} container
 * @param {object} state - Game state from gameEngine.js
 * @param {object} viewOptions - { viewerPlayerId, selectedHexId, hoveredHexId, marchTargetIds, scoutMode }
 * @param {object} callbacks - { onSelectHex(hexId) }
 */
export function renderHexBoard(container, state, viewOptions = {}, callbacks = {}) {
  if (!container || !state || !state.tiles) return;

  const {
    viewerPlayerId = null,
    selectedHexId = null,
    hoveredHexId = null,
    marchTargetIds = [],
    scoutMode = false,
  } = viewOptions;

  const marchTargetSet =
    marchTargetIds instanceof Set ? marchTargetIds : new Set(marchTargetIds || []);

  const viewer = viewerPlayerId ? getPlayerById(state, viewerPlayerId) : null;
  const tiles = Object.values(state.tiles);

  // Compute tight, centered viewBox around all 61 hexes
  const halfW = (Math.sqrt(3) / 2) * HEX_SIZE;
  const halfH = HEX_SIZE;
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;

  const positioned = tiles.map((tile) => {
    const { x, y } = axialToPixel(tile.q, tile.r, HEX_SIZE);
    if (x - halfW < minX) minX = x - halfW;
    if (x + halfW > maxX) maxX = x + halfW;
    if (y - halfH < minY) minY = y - halfH;
    if (y + halfH > maxY) maxY = y + halfH;
    return { tile, cx: x, cy: y };
  });

  const pad = 16;
  const vbX = (minX - pad).toFixed(2);
  const vbY = (minY - pad).toFixed(2);
  const vbW = (maxX - minX + pad * 2).toFixed(2);
  const vbH = (maxY - minY + pad * 2).toFixed(2);

  const svg = svgEl('svg', {
    class: scoutMode ? 'hex-svg scout-mode' : 'hex-svg',
    viewBox: `${vbX} ${vbY} ${vbW} ${vbH}`,
    role: 'img',
    'aria-label': '61-Hex Cartographer Board',
  });

  svg.appendChild(buildDefs());

  const gridGroup = svgEl('g', { class: 'hex-grid' });

  // Render normal hexes first, then highlighted/selected on top so borders never clip
  const sorted = [...positioned].sort((a, b) => {
    const score = (id) =>
      (id === selectedHexId ? 4 : 0) +
      (id === hoveredHexId ? 2 : 0) +
      (marchTargetSet.has(id) ? 1 : 0);
    return score(a.tile.id) - score(b.tile.id);
  });

  for (const { tile, cx, cy } of sorted) {
    const classes = ['hex-cell'];
    if (tile.id === selectedHexId) classes.push('selected');
    if (tile.id === hoveredHexId) classes.push('highlighted');
    if (marchTargetSet.has(tile.id)) classes.push('march-target');

    const group = svgEl('g', {
      class: classes.join(' '),
      'data-hex-id': tile.id,
      'data-label': tile.label,
    });

    const isOwned = Boolean(viewer && tile.ownerId === viewer.id);
    const intelCard =
      !isOwned && viewer && viewer.intelCards ? viewer.intelCards[tile.id] : null;

    if (isOwned) {
      // Live vision: owned hex renders live tile state
      renderRevealedDetails(group, cx, cy, tile, {
        state,
        isOwned: true,
        isStale: false,
        observedYear: state.year,
        ownerColor: viewer.color,
        armyMoved: Boolean(tile.armyMovedThisYear),
      });
    } else if (intelCard) {
      // Static Intel: strictly render ONLY from viewer.intelCards[tile.id]
      const snapshotOwner = intelCard.ownerId
        ? getPlayerById(state, intelCard.ownerId)
        : null;
      const isStale = intelCard.observedYear < state.year;

      renderRevealedDetails(group, cx, cy, intelCard, {
        state,
        isOwned: false,
        isStale,
        observedYear: intelCard.observedYear,
        ownerColor: snapshotOwner ? snapshotOwner.color : null,
        armyMoved: false,
      });
    } else {
      // Shrouded Fog: coordinate label + subtle cartographic marks ONLY
      renderFogHex(group, cx, cy, tile.label);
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
            points: hexPolygonPoints(cx, cy, HEX_SIZE - 2.2),
            fill: 'none',
            stroke: style.color,
            'stroke-width': 3.4,
            'stroke-linejoin': 'round',
            'pointer-events': 'none',
          })
        );

        // Crisp rank badge pill at upper-left (clear of coordinate label & Relic star)
        const badgeX = cx - 18;
        const badgeY = cy - 15;
        group.appendChild(
          svgEl('rect', {
            x: badgeX - 13,
            y: badgeY - 8.5,
            width: 26,
            height: 17,
            rx: 8,
            ry: 8,
            fill: style.color,
            stroke: '#251c15',
            'stroke-width': 1.2,
            'pointer-events': 'none',
          })
        );
        group.appendChild(
          svgEl(
            'text',
            {
              x: badgeX,
              y: badgeY + 0.5,
              'text-anchor': 'middle',
              'dominant-baseline': 'central',
              'font-family': 'Cinzel, Georgia, serif',
              'font-size': 9.5,
              'font-weight': 800,
              fill: style.textColor,
              'pointer-events': 'none',
            },
            style.label
          )
        );
      } else {
        // Subtle dashed gold outline for eligible unranked scouted hexes
        group.appendChild(
          svgEl('polygon', {
            points: hexPolygonPoints(cx, cy, HEX_SIZE - 2.5),
            fill: 'rgba(224, 176, 67, 0.08)',
            stroke: '#d4a238',
            'stroke-width': 2.2,
            'stroke-dasharray': '5 3',
            'stroke-linejoin': 'round',
            'pointer-events': 'none',
          })
        );
      }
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

  container.innerHTML = '';
  container.appendChild(svg);
}
