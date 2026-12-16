import {
  getActivePlayer,
  getPlayerById,
  getTotalUnits,
  getWallCount,
} from '../engine/gameEngine.js';

const RESOURCE_META = {
  food: { icon: '🌾', label: 'Food' },
  wood: { icon: '🪵', label: 'Wood' },
  stone: { icon: '🪨', label: 'Stone' },
};

const BUILDING_LABEL = {
  city: 'City',
  outpost: 'Outpost',
};

const RUIN_META = {
  scouting: { emblem: '🦅', label: 'Hawk', color: '#2c7a7b' },
  construction: { emblem: '🏗', label: 'Mason', color: '#9c6615' },
  warfare: { emblem: '⚔', label: 'Mars', color: '#9b2226' },
};

const SORT_OPTIONS = [
  { mode: 'newest', label: 'Newest' },
  { mode: 'coord', label: 'Coord' },
  { mode: 'value', label: 'Ruins/Odds' },
];

function compareCoords(a, b) {
  return (a.label || a.hexId).localeCompare(b.label || b.hexId, undefined, {
    numeric: true,
    sensitivity: 'base',
  });
}

function getCardValueScore(card) {
  let score = 0;
  if (card.relic && !card.relic.claimed) score += 1000;
  if (card.resource && card.resource !== 'none' && typeof card.diceNumber === 'number') {
    // 2d6 frequency: 7 > 6/8 > 5/9 > 4/10 > 3/11 > 2/12 > barren
    const rollFreq = Math.max(1, 6 - Math.abs(7 - card.diceNumber));
    score += rollFreq * 100;
  }
  return score;
}

function sortCards(cards, sortMode) {
  const sorted = [...cards];
  if (sortMode === 'coord') {
    sorted.sort(compareCoords);
  } else if (sortMode === 'value') {
    sorted.sort((a, b) => {
      const diff = getCardValueScore(b) - getCardValueScore(a);
      if (diff !== 0) return diff;
      const yearDiff = (b.observedYear || 0) - (a.observedYear || 0);
      if (yearDiff !== 0) return yearDiff;
      return compareCoords(a, b);
    });
  } else {
    // Default: 'newest'
    sorted.sort((a, b) => {
      const yearDiff = (b.observedYear || 0) - (a.observedYear || 0);
      if (yearDiff !== 0) return yearDiff;
      return compareCoords(a, b);
    });
  }
  return sorted;
}

function formatResourceText(card) {
  if (!card.resource || card.resource === 'none') {
    return '—';
  }
  const meta = RESOURCE_META[card.resource];
  return meta ? meta.icon : '—';
}

function formatCompactUnits(units) {
  if (!units) return '';
  const parts = [];
  if (units.infantry > 0) parts.push(`🛡${units.infantry}`);
  if (units.archers > 0) parts.push(`🏹${units.archers}`);
  if (units.cavalry > 0) parts.push(`🐎${units.cavalry}`);
  if (units.siege > 0) parts.push(`⚙${units.siege}`);
  return parts.join(' ');
}

function getCardBadge(card) {
  const totalUnits = getTotalUnits(card.units);
  const wallCount = getWallCount(card.walls);

  if (card.relic && !card.relic.claimed) {
    const ruinMeta = RUIN_META[card.relic.branchId];
    if (ruinMeta) {
      return {
        text: `${ruinMeta.emblem} ${ruinMeta.label}`,
        color: ruinMeta.color,
        isRuin: true,
      };
    }
    return { text: '✦ Ruin', color: 'var(--relic-purple)', isRuin: true };
  }
  if (card.isCapital) {
    const icon = card.building === 'city' ? '👑🏰' : '👑';
    const suffix = wallCount > 0 ? ` 🧱×${wallCount}` : totalUnits > 0 ? ` ⚔${totalUnits}` : '';
    return { text: `${icon}${suffix}`, color: 'var(--wax-red)' };
  }
  if (card.building === 'city') {
    const suffix = wallCount > 0 ? ` 🧱×${wallCount}` : totalUnits > 0 ? ` ⚔${totalUnits}` : '';
    return { text: `🏰${suffix}`, color: 'var(--ink-dark)' };
  }
  if (card.building === 'outpost') {
    const suffix = wallCount > 0 ? ` 🧱×${wallCount}` : totalUnits > 0 ? ` ⚔${totalUnits}` : '';
    return { text: `🏠${suffix}`, color: 'var(--ink-dark)' };
  }
  if (totalUnits > 0) {
    return { text: formatCompactUnits(card.units), color: 'var(--wax-red)' };
  }
  if (wallCount > 0) {
    return { text: `🧱×${wallCount}`, color: 'var(--ink-dark)' };
  }
  return null;
}

function getShortHouseName(name) {
  if (!name) return '';
  const trimmed = String(name).trim();
  const stripped = trimmed.replace(/^House\s+/i, '');
  return stripped || trimmed;
}

function buildCardTooltip(card, currentYear, owner = null, unitOwner = null) {
  const parts = [`${card.label} (Observed Yr ${card.observedYear})`];
  if (card.observedYear < currentYear) {
    parts.push('Stale intel');
  }
  if (card.resource && card.resource !== 'none') {
    const resName = RESOURCE_META[card.resource]?.label || card.resource;
    parts.push(`${resName} (Roll ${card.diceNumber ?? '—'})`);
  } else {
    parts.push('Barren (Roll —)');
  }
  if (owner) {
    const bldgRole = card.isCapital
      ? card.building === 'city'
        ? 'Capital City'
        : 'Capital'
      : card.building && BUILDING_LABEL[card.building]
      ? BUILDING_LABEL[card.building]
      : 'Territory';
    parts.push(`Owner: ${owner.name} (${bldgRole})`);
  } else if (card.isCapital) {
    parts.push(
      card.building === 'city'
        ? 'Building: Capital City (+2 yield)'
        : 'Building: Capital (+1 yield)'
    );
  } else if (card.building && BUILDING_LABEL[card.building]) {
    parts.push(`Building: ${BUILDING_LABEL[card.building]}`);
  }
  if (card.relic && !card.relic.claimed) {
    parts.push(`Unclaimed Ruin: ${card.relic.name}`);
  }
  const totalUnits = getTotalUnits(card.units);
  if (totalUnits > 0) {
    const u = card.units;
    const unitParts = [];
    if (u.infantry > 0) unitParts.push(`Infantry ${u.infantry}`);
    if (u.archers > 0) unitParts.push(`Archers ${u.archers}`);
    if (u.cavalry > 0) unitParts.push(`Cavalry ${u.cavalry}`);
    if (u.siege > 0) unitParts.push(`Siege ${u.siege}`);
    if (unitOwner) {
      parts.push(`Troops: ${unitOwner.name} (${unitParts.join(', ')})`);
    } else {
      parts.push(`Troops: ${unitParts.join(', ')}`);
    }
  }
  const wallCount = getWallCount(card.walls);
  if (wallCount > 0) {
    parts.push(`Walls: ${wallCount}/6 edges walled`);
  }
  return parts.join(' • ');
}

/**
 * Renders the bottom resource stockpile bar and tactile Hexagon Intel Card hand.
 *
 * @param {HTMLElement} container
 * @param {object} state
 * @param {{ viewerPlayerId?: string, selectedHexId?: string|null, hoveredHexId?: string|null, sortMode?: 'newest'|'coord'|'value' }} viewOptions
 * @param {{ onSelectHex?: (hexId: string) => void, onHoverCard?: (hexId: string|null) => void, onChangeSort?: (sortMode: string) => void }} callbacks
 */
export function renderBottomHand(container, state, viewOptions = {}, callbacks = {}) {
  if (!container || !state) return;

  const {
    viewerPlayerId,
    selectedHexId = null,
    hoveredHexId = null,
    sortMode = 'newest',
  } = viewOptions;

  const {
    onSelectHex = () => {},
    onHoverCard = () => {},
    onChangeSort = () => {},
  } = callbacks;

  const viewer =
    (viewerPlayerId ? getPlayerById(state, viewerPlayerId) : null) ||
    getActivePlayer(state);

  if (!viewer) {
    container.innerHTML = '';
    return;
  }

  // Preserve horizontal scroll position across re-renders
  const existingTray = container.querySelector('.intel-tray');
  const prevScrollLeft = existingTray ? existingTray.scrollLeft : 0;

  container.innerHTML = '';

  // -------- Left Section: Active Player Crest & Resource Stockpiles --------
  const resourcesBox = document.createElement('div');
  resourcesBox.className = 'resources-box';

  const resTitle = document.createElement('div');
  resTitle.className = 'resources-title';
  resTitle.style.display = 'flex';
  resTitle.style.alignItems = 'center';
  resTitle.style.gap = '6px';

  const crestDot = document.createElement('span');
  crestDot.className = 'player-dot';
  crestDot.style.background = viewer.color;
  crestDot.style.marginRight = '0';
  crestDot.style.flexShrink = '0';

  const playerNameSpan = document.createElement('span');
  playerNameSpan.textContent = `${viewer.name} Treasury`;

  resTitle.appendChild(crestDot);
  resTitle.appendChild(playerNameSpan);
  resourcesBox.appendChild(resTitle);

  const pillsWrap = document.createElement('div');
  pillsWrap.className = 'resource-pills';

  for (const key of ['food', 'wood', 'stone']) {
    const meta = RESOURCE_META[key];
    const pill = document.createElement('div');
    pill.className = 'resource-pill';

    const iconEl = document.createElement('span');
    iconEl.className = 'res-icon';
    iconEl.textContent = meta.icon;

    const valEl = document.createElement('div');
    valEl.className = 'res-val';
    valEl.textContent = String(viewer.resources?.[key] ?? 0);

    const nameEl = document.createElement('div');
    nameEl.className = 'res-name';
    nameEl.textContent = meta.label;

    pill.appendChild(iconEl);
    pill.appendChild(valEl);
    pill.appendChild(nameEl);
    pillsWrap.appendChild(pill);
  }

  resourcesBox.appendChild(pillsWrap);
  container.appendChild(resourcesBox);

  // -------- Right Section: Hexagon Intel Card Hand --------
  const trayWrap = document.createElement('div');
  trayWrap.className = 'intel-tray-wrap';

  const cards = sortCards(Object.values(viewer.intelCards || {}), sortMode);

  const header = document.createElement('div');
  header.className = 'intel-tray-header';

  const titleEl = document.createElement('div');
  titleEl.className = 'resources-title';
  titleEl.textContent = `Hexagon Intel Cards (${cards.length})`;

  const sortControls = document.createElement('div');
  sortControls.style.display = 'flex';
  sortControls.style.alignItems = 'center';
  sortControls.style.gap = '6px';

  for (const opt of SORT_OPTIONS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `btn btn-sm btn-dark${sortMode === opt.mode ? ' btn-active' : ''}`;
    btn.textContent = opt.label;
    btn.addEventListener('click', () => {
      if (sortMode !== opt.mode) {
        onChangeSort(opt.mode);
      }
    });
    sortControls.appendChild(btn);
  }

  header.appendChild(titleEl);
  header.appendChild(sortControls);
  trayWrap.appendChild(header);

  const tray = document.createElement('div');
  tray.className = 'intel-tray';

  if (cards.length === 0) {
    const hint = document.createElement('div');
    hint.style.background = 'rgba(248, 242, 228, 0.1)';
    hint.style.border = '1px dashed rgba(224, 176, 67, 0.45)';
    hint.style.borderRadius = '6px';
    hint.style.padding = '12px 18px';
    hint.style.color = '#f6e7c8';
    hint.style.fontSize = '0.92rem';
    hint.style.fontStyle = 'italic';
    hint.textContent =
      'Click 5 shrouded hexes on the map to chart your opening Intel Cards.';
    tray.appendChild(hint);
  } else {
    for (const card of cards) {
      const owner = card.ownerId ? getPlayerById(state, card.ownerId) : null;
      const unitOwner = card.unitOwnerId ? getPlayerById(state, card.unitOwnerId) : null;
      const presentPlayer = owner || unitOwner;
      const isRivalPresence = Boolean(presentPlayer && presentPlayer.id !== viewer.id);

      const cardEl = document.createElement('div');
      cardEl.className = 'hex-intel-card';
      cardEl.dataset.hexId = card.hexId;
      cardEl.title = buildCardTooltip(card, state.year, owner, unitOwner);

      const isStale = card.observedYear < state.year;
      const hasUnclaimedRelic = Boolean(card.relic && !card.relic.claimed);
      const isActive = card.hexId === selectedHexId || card.hexId === hoveredHexId;
      const resKey = card.resource && RESOURCE_META[card.resource] ? card.resource : 'none';

      cardEl.classList.add(`res-${resKey}`);
      if (isStale) cardEl.classList.add('stale');
      if (hasUnclaimedRelic) {
        cardEl.classList.add('relic-card');
        if (card.relic.branchId) {
          cardEl.classList.add(`relic-${card.relic.branchId}`);
        }
      }
      if (presentPlayer) {
        cardEl.classList.add('has-owner');
        cardEl.style.setProperty('--presence-color', presentPlayer.color);
        if (isRivalPresence) {
          cardEl.classList.add('rival-presence');
        } else {
          cardEl.classList.add('own-presence');
        }
      }
      if (isActive) cardEl.classList.add('active-card');

      const coordEl = document.createElement('div');
      coordEl.className = 'card-coord';
      coordEl.textContent = card.label;

      const yearEl = document.createElement('div');
      yearEl.className = 'card-year';
      yearEl.textContent = `Yr ${card.observedYear}`;

      const resEl = document.createElement('div');
      resEl.className = 'card-res';
      resEl.textContent = formatResourceText(card);

      const rollEl = document.createElement('div');
      rollEl.className = 'card-roll';
      if (typeof card.diceNumber === 'number') {
        rollEl.textContent = `Roll ${card.diceNumber}`;
        if (card.diceNumber === 7) {
          rollEl.style.background = 'var(--wax-red)';
          rollEl.style.color = '#f6dfaa';
          rollEl.style.fontWeight = '800';
          rollEl.style.border = '1px solid var(--gold-bright)';
        }
      } else {
        rollEl.textContent = '—';
      }

      cardEl.appendChild(coordEl);
      cardEl.appendChild(yearEl);
      cardEl.appendChild(resEl);
      cardEl.appendChild(rollEl);

      if (presentPlayer) {
        const ownerTag = document.createElement('span');
        ownerTag.className = isRivalPresence
          ? 'card-owner-tag is-rival'
          : 'card-owner-tag is-own';

        const dotEl = document.createElement('span');
        dotEl.className = 'card-owner-dot';
        dotEl.style.background = presentPlayer.color;

        const nameEl = document.createElement('span');
        nameEl.className = 'card-owner-name';
        nameEl.textContent = getShortHouseName(presentPlayer.name);

        ownerTag.appendChild(dotEl);
        ownerTag.appendChild(nameEl);
        cardEl.appendChild(ownerTag);
      }

      const badge = getCardBadge(card);
      if (badge) {
        const badgeEl = document.createElement('div');
        badgeEl.className = badge.isRuin ? 'card-badge ruin-badge' : 'card-badge';
        badgeEl.textContent = badge.text;
        badgeEl.style.color = badge.color;
        if (badge.isRuin) {
          badgeEl.style.borderColor = badge.color;
        }
        cardEl.appendChild(badgeEl);
      }

      cardEl.addEventListener('mouseenter', () => onHoverCard(card.hexId));
      cardEl.addEventListener('mouseleave', () => onHoverCard(null));
      cardEl.addEventListener('click', () => onSelectHex(card.hexId));

      tray.appendChild(cardEl);
    }
  }

  trayWrap.appendChild(tray);
  container.appendChild(trayWrap);

  // Restore scroll position after DOM attach
  if (prevScrollLeft > 0) {
    tray.scrollLeft = prevScrollLeft;
  }
}
