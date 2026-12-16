import {
  START_YEAR,
  BUILD_COSTS,
  createInitialState,
  getActivePlayer,
  getPlayerById,
  getOwnedTiles,
  getScoutCost,
  draftScoutHex,
  toggleCapitalRank,
  confirmCapitalRanks,
  sendScoutBird,
  unlockSkillTier,
  buildCity,
  buildWall,
  recruitArmy,
  marchArmy,
  proposeTrade,
  respondToTrade,
  endPlayerTurn,
} from './engine/gameEngine.js';
import { getNeighborIds } from './engine/hex.js';
import { hasSkill, canAfford } from './engine/skillTree.js';
import { renderHexBoard } from './ui/hexBoard.js';
import { renderBottomHand } from './ui/bottomHand.js';
import { renderTradeModal } from './ui/tradeModal.js';
import { renderSkillTreeModal } from './ui/skillTreeModal.js';

const RESOURCE_INFO = {
  food: { icon: '🌾', label: 'Food' },
  wood: { icon: '🪵', label: 'Wood' },
  stone: { icon: '🪨', label: 'Stone' },
  none: { icon: '·', label: 'Barren' },
};

const RICHNESS_LABELS = {
  rich: 'Rich',
  standard: 'Standard',
  barren: 'Barren',
};

// ---------------- DOM Containers ----------------
const dom = {
  topBar: document.getElementById('top-bar'),
  phaseBanner: document.getElementById('phase-banner'),
  boardContainer: document.getElementById('board-container'),
  boardLegend: document.getElementById('board-legend'),
  playersPanel: document.getElementById('players-panel'),
  inspectorPanel: document.getElementById('inspector-panel'),
  chroniclePanel: document.getElementById('chronicle-panel'),
  bottomHand: document.getElementById('bottom-hand'),
  modalRoot: document.getElementById('modal-root'),
};

// ---------------- App State ----------------
let state = createInitialState(4);
let statusTimer = null;

const ui = {
  selectedHexId: null,
  hoveredHexId: null,
  sortMode: 'newest',
  scoutMode: false,
  marchFromHexId: null,
  activeModal: 'lobby', // 'lobby' | 'trade' | 'skill' | 'victory' | null
  statusMessage: null, // { text: string, isError: boolean } | null
  hasStartedMatch: false,
  lobbyPlayerCount: 4,
  lobbyPrivacyCurtain: true,
};

// ---------------- Helpers ----------------
function escapeHtml(text) {
  return String(text ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function setStatus(text, isError = false) {
  if (statusTimer) {
    clearTimeout(statusTimer);
    statusTimer = null;
  }
  if (!text) {
    ui.statusMessage = null;
    return;
  }
  ui.statusMessage = { text, isError };
  statusTimer = setTimeout(() => {
    ui.statusMessage = null;
    statusTimer = null;
    renderPhaseBanner();
  }, 5500);
}

function clearStatus() {
  setStatus(null);
}

function getMarchTargetIds() {
  if (state.phase !== 'playing' || !ui.marchFromHexId) return [];
  const fromTile = state.tiles[ui.marchFromHexId];
  const activePlayer = getActivePlayer(state);
  if (
    !fromTile ||
    !activePlayer ||
    fromTile.ownerId !== activePlayer.id ||
    fromTile.army <= 0 ||
    fromTile.armyMovedThisYear
  ) {
    return [];
  }
  return getNeighborIds(fromTile.q, fromTile.r, state.tiles);
}

function formatResourceSummary(resource, richness) {
  if (!resource || resource === 'none') return 'Barren';
  const info = RESOURCE_INFO[resource] || RESOURCE_INFO.none;
  const rich = RICHNESS_LABELS[richness] || richness || '';
  return `${info.icon} ${info.label}${rich ? ` (${rich})` : ''}`;
}

function formatBuildingLabel(building) {
  if (building === 'capital') return '👑 Capital';
  if (building === 'city') return '🏰 City';
  return 'None';
}

function startNewMatch(playerCount, privacyCurtainEnabled) {
  state = createInitialState(playerCount);
  state.privacyCurtainEnabled = Boolean(privacyCurtainEnabled);
  state.awaitingHandoff = false;

  ui.selectedHexId = null;
  ui.hoveredHexId = null;
  ui.sortMode = 'newest';
  ui.scoutMode = false;
  ui.marchFromHexId = null;
  ui.activeModal = null;
  ui.hasStartedMatch = true;
  clearStatus();
  renderAll();
}

function handleConfirmCapitalRanks() {
  const res = confirmCapitalRanks(state);
  if (!res.ok) {
    setStatus(res.error || 'Could not confirm Capital ranks.', true);
    renderPhaseBanner();
    return;
  }
  ui.selectedHexId = null;
  ui.hoveredHexId = null;
  clearStatus();
  renderAll();
}

// ---------------- Top Bar ----------------
function renderTopBar() {
  const activePlayer = getActivePlayer(state);
  const isPlaying = state.phase === 'playing';
  const isCurtained = Boolean(state.awaitingHandoff && ui.activeModal !== 'lobby');

  const incomingTradeCount =
    !isCurtained && activePlayer
      ? (state.pendingTrades || []).filter((t) => t.toPlayerId === activePlayer.id).length
      : 0;

  const diceHtml = state.lastRoll
    ? `
      <span class="die-pip">${state.lastRoll.d1}</span>
      <span class="die-pip">${state.lastRoll.d2}</span>
      <span class="dice-sum">= ${state.lastRoll.sum}</span>
    `
    : `<span class="dice-sum" style="margin-left:0;">Turn 0 Draft</span>`;

  const tradeBadgeHtml =
    incomingTradeCount > 0
      ? `<span class="btn-badge" aria-label="${incomingTradeCount} incoming trade offers">${incomingTradeCount}</span>`
      : '';

  dom.topBar.innerHTML = `
    <div class="brand-block">
      <span class="brand-title">1459</span>
      <span class="year-badge">Year ${state.year}</span>
    </div>

    <div class="dice-display" title="Annual 2d6 Harvest Roll">
      ${diceHtml}
    </div>

    <div class="top-actions">
      <button
        type="button"
        id="btn-scout-bird"
        class="btn btn-dark${ui.scoutMode ? ' btn-active' : ''}"
        ${!isPlaying || isCurtained ? 'disabled' : ''}
      >Scout Bird</button>

      <button
        type="button"
        id="btn-trade-ledger"
        class="btn btn-dark${ui.activeModal === 'trade' ? ' btn-active' : ''}"
        ${isCurtained || state.phase === 'gameover' ? 'disabled' : ''}
      >Trade Ledger${tradeBadgeHtml}</button>

      <button
        type="button"
        id="btn-skill-tree"
        class="btn btn-dark${ui.activeModal === 'skill' ? ' btn-active' : ''}"
        ${isCurtained ? 'disabled' : ''}
      >Skill Tree</button>

      <button
        type="button"
        id="btn-toggle-curtain"
        class="btn btn-dark btn-sm"
        title="Toggle Privacy Hand-Off Curtain between turns"
      >Curtain: ${state.privacyCurtainEnabled ? 'On' : 'Off'}</button>

      <button
        type="button"
        id="btn-end-turn"
        class="btn btn-wax"
        ${!isPlaying || isCurtained ? 'disabled' : ''}
      >End Turn</button>

      <button
        type="button"
        id="btn-new-match"
        class="btn btn-sm"
      >New Match</button>
    </div>
  `;

  dom.topBar.querySelector('#btn-scout-bird')?.addEventListener('click', () => {
    if (state.phase !== 'playing' || state.awaitingHandoff) return;
    ui.scoutMode = !ui.scoutMode;
    ui.marchFromHexId = null;
    clearStatus();
    renderTopBar();
    renderPhaseBanner();
    renderBoard();
    renderInspectorPanel();
  });

  dom.topBar.querySelector('#btn-trade-ledger')?.addEventListener('click', () => {
    if (state.awaitingHandoff || state.phase === 'gameover') return;
    ui.scoutMode = false;
    ui.marchFromHexId = null;
    ui.activeModal = ui.activeModal === 'trade' ? null : 'trade';
    renderTopBar();
    renderModal();
  });

  dom.topBar.querySelector('#btn-skill-tree')?.addEventListener('click', () => {
    if (state.awaitingHandoff) return;
    ui.scoutMode = false;
    ui.marchFromHexId = null;
    ui.activeModal = ui.activeModal === 'skill' ? null : 'skill';
    renderTopBar();
    renderModal();
  });

  dom.topBar.querySelector('#btn-toggle-curtain')?.addEventListener('click', () => {
    state.privacyCurtainEnabled = !state.privacyCurtainEnabled;
    if (!state.privacyCurtainEnabled && state.awaitingHandoff) {
      state.awaitingHandoff = false;
    }
    renderAll();
  });

  dom.topBar.querySelector('#btn-end-turn')?.addEventListener('click', () => {
    if (state.phase !== 'playing' || state.awaitingHandoff) return;
    const res = endPlayerTurn(state);
    if (!res.ok) {
      setStatus(res.error || 'Could not end turn.', true);
      renderPhaseBanner();
      return;
    }
    ui.selectedHexId = null;
    ui.hoveredHexId = null;
    ui.scoutMode = false;
    ui.marchFromHexId = null;
    ui.activeModal = null;
    clearStatus();
    renderAll();
  });

  dom.topBar.querySelector('#btn-new-match')?.addEventListener('click', () => {
    ui.lobbyPlayerCount = state.players.length;
    ui.lobbyPrivacyCurtain = state.privacyCurtainEnabled;
    ui.activeModal = 'lobby';
    renderModal();
  });
}

// ---------------- Phase Banner ----------------
function renderPhaseBanner() {
  const activePlayer = getActivePlayer(state);
  let text = '';

  let actionBtnHtml = '';
  if (state.awaitingHandoff && ui.activeModal !== 'lobby') {
    text = `Map Sealed — Pass to ${activePlayer ? activePlayer.name : 'Next House'}`;
  } else if (state.phase === 'draft_scout' && activePlayer) {
    const remaining = Math.max(0, 5 - activePlayer.draftScoutedIds.length);
    text = `${activePlayer.name} — Turn 0 Draft: Scout ${remaining} more hex${remaining === 1 ? '' : 'es'} on the map`;
  } else if (state.phase === 'draft_rank' && activePlayer) {
    const ranked = activePlayer.draftRankedIds || [];
    text = `${activePlayer.name} — Rank your top 3 Capital choices (${ranked.length}/3)`;
    actionBtnHtml = `<button type="button" id="btn-banner-confirm-ranks" class="btn btn-wax btn-sm" style="margin-left:10px;" ${ranked.length === 3 ? '' : 'disabled'}>Lock In 3 Ranks</button>`;
  } else if (state.phase === 'playing' && activePlayer) {
    if (ui.scoutMode) {
      text = `Scout Bird Mode: Click any hex to chart fresh ${state.year} Intel (costs Food by distance)`;
    } else if (ui.marchFromHexId) {
      const label = state.tiles[ui.marchFromHexId]?.label || ui.marchFromHexId;
      text = `March Mode: Click a highlighted adjacent hex to march from ${label}`;
    } else {
      text = `${activePlayer.name}'s Turn — Year ${state.year}`;
    }
  } else if (state.phase === 'gameover') {
    const winner = getPlayerById(state, state.winnerId);
    text = `🏆 ${winner ? winner.name : 'Victor'} is the Last House Standing!`;
  }

  let statusHtml = '';
  if (ui.statusMessage && !state.awaitingHandoff) {
    statusHtml = `<span class="phase-status${ui.statusMessage.isError ? ' is-error' : ''}">${escapeHtml(ui.statusMessage.text)}</span>`;
  }

  dom.phaseBanner.innerHTML = `<span>${escapeHtml(text)}</span>${actionBtnHtml}${statusHtml}`;
  dom.phaseBanner
    .querySelector('#btn-banner-confirm-ranks')
    ?.addEventListener('click', handleConfirmCapitalRanks);
}

// ---------------- Board Legend ----------------
function renderBoardLegend() {
  dom.boardLegend.innerHTML = `
    <span class="legend-item">🌾 Food</span>
    <span class="legend-item">🪵 Wood</span>
    <span class="legend-item">🪨 Stone</span>
    <span class="legend-item" style="color:var(--relic-purple);font-weight:700;">✦ Relic</span>
    <span class="legend-item" style="color:var(--gold-accent);font-weight:700;">★ Roll 7 Prime</span>
    <span class="legend-item" style="font-style:italic;">Aged = Stale Intel</span>
  `;
}

// ---------------- Board ----------------
function renderBoard() {
  const isCurtained = Boolean(state.awaitingHandoff && ui.activeModal !== 'lobby');
  if (isCurtained) {
    dom.boardContainer.innerHTML = `<div class="veiled-message">Cartographer's Map Sealed</div>`;
    return;
  }

  const activePlayer = getActivePlayer(state);
  renderHexBoard(
    dom.boardContainer,
    state,
    {
      viewerPlayerId: activePlayer ? activePlayer.id : null,
      selectedHexId: ui.selectedHexId,
      hoveredHexId: ui.hoveredHexId,
      marchTargetIds: getMarchTargetIds(),
      scoutMode: ui.scoutMode,
    },
    {
      onSelectHex: handleSelectHex,
    }
  );
}

// ---------------- Bottom Hand ----------------
function renderHand() {
  const isCurtained = Boolean(state.awaitingHandoff && ui.activeModal !== 'lobby');
  if (isCurtained) {
    dom.bottomHand.innerHTML = `<div class="veiled-message" style="grid-column:1 / -1;color:#d6c5a3;">Treasury &amp; Hexagon Intel Cards Sealed</div>`;
    return;
  }

  const activePlayer = getActivePlayer(state);
  renderBottomHand(
    dom.bottomHand,
    state,
    {
      viewerPlayerId: activePlayer ? activePlayer.id : null,
      selectedHexId: ui.selectedHexId,
      hoveredHexId: ui.hoveredHexId,
      sortMode: ui.sortMode,
    },
    {
      onSelectHex: handleSelectHex,
      onHoverCard: handleHoverCard,
      onChangeSort: (mode) => {
        ui.sortMode = mode;
        renderHand();
      },
    }
  );
}

function handleHoverCard(hexId) {
  if (ui.hoveredHexId === hexId) return;
  ui.hoveredHexId = hexId;

  // Update card highlight classes in-place so the tray never re-renders or loses scroll
  const cards = dom.bottomHand.querySelectorAll('.hex-intel-card');
  cards.forEach((el) => {
    const id = el.dataset.hexId;
    const isActive = id === ui.selectedHexId || id === ui.hoveredHexId;
    el.classList.toggle('active-card', isActive);
  });

  renderBoard();
}

// ---------------- Right Side Panel: Players ----------------
function renderPlayersPanel() {
  const activePlayer = getActivePlayer(state);
  const rowsHtml = state.players
    .map((p) => {
      const isActive =
        activePlayer && p.id === activePlayer.id && state.phase !== 'gameover';
      const territoryCount = getOwnedTiles(state, p.id).length;
      const relicCount = Array.isArray(p.relicsClaimed) ? p.relicsClaimed.length : 0;
      const classes = [
        'player-row',
        isActive ? 'active-turn' : '',
        p.eliminated ? 'eliminated' : '',
      ]
        .filter(Boolean)
        .join(' ');

      const statsText = p.eliminated
        ? 'Eliminated'
        : `${territoryCount} hex · ✦ ${relicCount}`;

      return `
        <div class="${classes}">
          <span style="display:inline-flex;align-items:center;">
            <span class="player-dot" style="background:${escapeHtml(p.color)};"></span>
            ${escapeHtml(p.name)}
          </span>
          <span style="font-size:0.82rem;color:var(--ink-mid);">${statsText}</span>
        </div>
      `;
    })
    .join('');

  dom.playersPanel.innerHTML = `
    <div class="panel-title">
      <span>Houses of the Realm</span>
      <span>${state.players.filter((p) => !p.eliminated).length}/${state.players.length}</span>
    </div>
    <div>${rowsHtml}</div>
  `;
}

// ---------------- Right Side Panel: Hex Inspector ----------------
function renderInspectorPanel() {
  const isCurtained = Boolean(state.awaitingHandoff && ui.activeModal !== 'lobby');
  const activePlayer = getActivePlayer(state);

  if (isCurtained) {
    dom.inspectorPanel.innerHTML = `
      <div class="panel-title"><span>Hex Inspector</span></div>
      <div class="inspector-hint">Map sealed awaiting hand-off.</div>
    `;
    return;
  }

  if (state.phase === 'draft_rank' && activePlayer) {
    const ranked = activePlayer.draftRankedIds || [];
    const rankSlots = [
      { idx: 0, label: '1st', bg: '#d4a238', fg: '#1f140b' },
      { idx: 1, label: '2nd', bg: '#a8b2bd', fg: '#1a2026' },
      { idx: 2, label: '3rd', bg: '#b57a4a', fg: '#fff8ea' },
    ];

    const slotsHtml = rankSlots
      .map((slot) => {
        const hexId = ranked[slot.idx];
        const card = hexId ? activePlayer.intelCards[hexId] : null;
        const summary = card
          ? `<strong>${escapeHtml(card.label)}</strong> · ${escapeHtml(formatResourceSummary(card.resource, card.richness))}${card.diceNumber != null ? ` · Roll ${card.diceNumber}` : ''}`
          : `<span style="color:var(--ink-muted);font-style:italic;">Click a scouted hex...</span>`;

        return `
          <div style="display:flex;align-items:center;gap:8px;padding:4px 6px;margin-bottom:4px;border-radius:4px;background:var(--parchment-bg);border:1px solid var(--parchment-edge);font-size:0.86rem;">
            <span style="display:inline-block;min-width:30px;text-align:center;font-family:var(--font-display);font-size:0.72rem;font-weight:800;padding:1px 5px;border-radius:4px;background:${slot.bg};color:${slot.fg};">${slot.label}</span>
            <span style="flex:1;min-width:0;">${summary}</span>
          </div>
        `;
      })
      .join('');

    dom.inspectorPanel.innerHTML = `
      <div class="panel-title">
        <span>Capital Priority</span>
        <span>${ranked.length}/3 Ranked</span>
      </div>
      <div>${slotsHtml}</div>
      <div class="inspector-actions">
        <button
          type="button"
          class="btn btn-wax btn-sm"
          id="btn-inspector-confirm-ranks"
          style="width:100%;"
          ${ranked.length === 3 ? '' : 'disabled'}
        >Confirm 3 Capital Ranks</button>
      </div>
      <div class="inspector-hint">
        Click any of your 5 dashed scouted hexes to rank or unrank it. Capitals resolve simultaneously with ≥2 hex spacing.
      </div>
    `;

    dom.inspectorPanel
      .querySelector('#btn-inspector-confirm-ranks')
      ?.addEventListener('click', handleConfirmCapitalRanks);
    return;
  }

  const draftNoticeHtml =
    state.phase === 'playing' && activePlayer && activePlayer.draftResultNote
      ? `
        <div style="background:#f5ebd4;border:1px solid var(--gold-accent);border-radius:5px;padding:7px 9px;margin-bottom:8px;font-size:0.84rem;line-height:1.35;color:var(--ink-dark);">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:3px;">
            <strong style="font-family:var(--font-display);font-size:0.74rem;text-transform:uppercase;color:var(--wax-red);">Turn 0 Capital Result</strong>
            <button type="button" id="btn-dismiss-draft-note" class="btn btn-sm" style="padding:1px 6px;font-size:0.68rem;">Dismiss</button>
          </div>
          <div>${escapeHtml(activePlayer.draftResultNote)}</div>
        </div>
      `
      : '';

  const bindDraftNoticeDismiss = () => {
    dom.inspectorPanel.querySelector('#btn-dismiss-draft-note')?.addEventListener('click', () => {
      if (activePlayer) activePlayer.draftResultNote = null;
      renderInspectorPanel();
    });
  };

  const tile = ui.selectedHexId ? state.tiles[ui.selectedHexId] : null;
  if (!tile || !activePlayer) {
    let prompt = 'Click any hex on the map or an Intel Card below to inspect it.';
    if (state.phase === 'draft_scout') {
      prompt = 'Turn 0 Draft: Click 5 shrouded hexes on the map to chart your opening Intel.';
    }
    dom.inspectorPanel.innerHTML = `
      ${draftNoticeHtml}
      <div class="panel-title"><span>Hex Inspector</span></div>
      <div class="inspector-hint">${escapeHtml(prompt)}</div>
    `;
    bindDraftNoticeDismiss();
    return;
  }

  const isOwned = tile.ownerId === activePlayer.id;
  const isPlaying = state.phase === 'playing';

  if (isOwned) {
    // Live vision for owned tile
    const rollText =
      tile.diceNumber != null
        ? `${tile.diceNumber}${tile.diceNumber === 7 ? ' ★ Prime' : ''}`
        : '—';
    const wallText = tile.hasWall ? 'Walled 🧱 (+2 Def)' : 'None';
    const armyText = `⚔ ${tile.army}${tile.armyMovedThisYear ? ' (Moved)' : ''}`;
    const relicRow = tile.relic
      ? `<div><strong>Relic:</strong> ${escapeHtml(tile.relic.name)} (${tile.relic.claimed ? 'Claimed' : 'Unclaimed'})</div>`
      : '';

    const recruitGain = hasSkill(activePlayer, 'warfare', 1) ? 2 : 1;
    const canRecruit = isPlaying && canAfford(activePlayer.resources, BUILD_COSTS.army);
    const canMarch = isPlaying && tile.army > 0 && !tile.armyMovedThisYear;
    const isMarchingFromHere = ui.marchFromHexId === tile.id;

    const hasEcon1 = hasSkill(activePlayer, 'economy', 1);
    const canBuildCity =
      isPlaying &&
      !tile.building &&
      hasEcon1 &&
      canAfford(activePlayer.resources, BUILD_COSTS.city);

    const hasFort1 = hasSkill(activePlayer, 'fortification', 1);
    const canBuildWall =
      isPlaying &&
      !tile.hasWall &&
      hasFort1 &&
      canAfford(activePlayer.resources, BUILD_COSTS.wall);

    const hints = [];
    if (isPlaying && !tile.building && !hasEcon1) {
      hints.push('Unlock Economy Tier 1 (Settlers Charter) to build Cities.');
    }
    if (isPlaying && !tile.hasWall && !hasFort1) {
      hints.push('Unlock Fortification Tier 1 (Stone Walls) to build Walls.');
    }

    const actionsHtml = isPlaying
      ? `
        <div class="inspector-actions">
          <button type="button" class="btn btn-sm btn-gold" id="act-recruit" ${canRecruit ? '' : 'disabled'}>
            Recruit (+${recruitGain} Army, 2 Food)
          </button>
          <button type="button" class="btn btn-sm btn-wax${isMarchingFromHere ? ' btn-active' : ''}" id="act-march" ${canMarch ? '' : 'disabled'}>
            ${isMarchingFromHere ? 'Cancel March' : 'March Army'}
          </button>
          ${
            !tile.building
              ? `<button type="button" class="btn btn-sm" id="act-city" ${canBuildCity ? '' : 'disabled'}>Build City (2W, 2S)</button>`
              : ''
          }
          ${
            !tile.hasWall
              ? `<button type="button" class="btn btn-sm" id="act-wall" ${canBuildWall ? '' : 'disabled'}>Build Wall (2S)</button>`
              : ''
          }
        </div>
        ${hints.length > 0 ? `<div class="inspector-hint">${escapeHtml(hints.join(' '))}</div>` : ''}
      `
      : '';

    dom.inspectorPanel.innerHTML = `
      ${draftNoticeHtml}
      <div class="panel-title">
        <span>Hex ${escapeHtml(tile.label)}</span>
        <span style="color:${escapeHtml(activePlayer.color)};">Owned · Live</span>
      </div>
      <div class="inspector-meta">
        <div><strong>Terrain:</strong> ${escapeHtml(formatResourceSummary(tile.resource, tile.richness))}</div>
        <div><strong>Roll:</strong> ${escapeHtml(rollText)}</div>
        <div><strong>Settlement:</strong> ${escapeHtml(formatBuildingLabel(tile.building))}</div>
        <div><strong>Wall:</strong> ${escapeHtml(wallText)}</div>
        <div><strong>Army:</strong> ${escapeHtml(armyText)}</div>
        ${relicRow}
      </div>
      ${actionsHtml}
    `;
    bindDraftNoticeDismiss();

    dom.inspectorPanel.querySelector('#act-recruit')?.addEventListener('click', () => {
      const res = recruitArmy(state, activePlayer.id, tile.id);
      if (!res.ok) setStatus(res.error, true);
      else clearStatus();
      renderAll();
    });

    dom.inspectorPanel.querySelector('#act-march')?.addEventListener('click', () => {
      ui.scoutMode = false;
      ui.marchFromHexId = ui.marchFromHexId === tile.id ? null : tile.id;
      clearStatus();
      renderTopBar();
      renderPhaseBanner();
      renderBoard();
      renderInspectorPanel();
    });

    dom.inspectorPanel.querySelector('#act-city')?.addEventListener('click', () => {
      const res = buildCity(state, activePlayer.id, tile.id);
      if (!res.ok) setStatus(res.error, true);
      else clearStatus();
      renderAll();
    });

    dom.inspectorPanel.querySelector('#act-wall')?.addEventListener('click', () => {
      const res = buildWall(state, activePlayer.id, tile.id);
      if (!res.ok) setStatus(res.error, true);
      else clearStatus();
      renderAll();
    });
    return;
  }

  // Unowned hex: STRICT Fog of War — read ONLY from activePlayer.intelCards[tile.id]
  const card = activePlayer.intelCards[tile.id] || null;
  const scoutCost = isPlaying ? getScoutCost(state, activePlayer.id, tile.id) : null;
  const canScout = isPlaying && activePlayer.resources.food >= scoutCost;

  const scoutBtnHtml = isPlaying
    ? `
      <div class="inspector-actions">
        <button type="button" class="btn btn-sm btn-gold" id="act-scout-hex" ${canScout ? '' : 'disabled'}>
          Send Scout Bird (${scoutCost} Food)
        </button>
      </div>
    `
    : '';

  if (card) {
    const isStale = card.observedYear < state.year;
    const snapOwner = card.ownerId ? getPlayerById(state, card.ownerId) : null;
    const rollText =
      card.diceNumber != null
        ? `${card.diceNumber}${card.diceNumber === 7 ? ' ★ Prime' : ''}`
        : '—';
    const relicRow = card.relic
      ? `<div><strong>Relic:</strong> ${escapeHtml(card.relic.name)} (${card.relic.claimed ? 'Claimed' : 'Unclaimed'})</div>`
      : '';

    dom.inspectorPanel.innerHTML = `
      ${draftNoticeHtml}
      <div class="panel-title">
        <span>Hex ${escapeHtml(card.label)}</span>
        <span>Intel Card</span>
      </div>
      <div class="inspector-snapshot-tag${isStale ? ' stale' : ''}">
        Snapshot from Year ${card.observedYear}${isStale ? ' · Stale' : ' · Fresh'}
      </div>
      <div class="inspector-meta">
        <div><strong>Terrain:</strong> ${escapeHtml(formatResourceSummary(card.resource, card.richness))}</div>
        <div><strong>Roll:</strong> ${escapeHtml(rollText)}</div>
        <div><strong>House:</strong> ${escapeHtml(snapOwner ? snapOwner.name : 'Unclaimed')}</div>
        <div><strong>Settlement:</strong> ${escapeHtml(formatBuildingLabel(card.building))}</div>
        <div><strong>Wall:</strong> ${card.hasWall ? 'Walled 🧱' : 'None'}</div>
        <div><strong>Army:</strong> ⚔ ${card.army || 0}</div>
        ${relicRow}
      </div>
      ${scoutBtnHtml}
    `;
  } else {
    dom.inspectorPanel.innerHTML = `
      ${draftNoticeHtml}
      <div class="panel-title">
        <span>Hex ${escapeHtml(tile.label)}</span>
        <span>Shrouded</span>
      </div>
      <div style="font-weight:700;color:var(--ink-mid);margin-bottom:4px;">Uncharted Fog</div>
      <div class="inspector-hint" style="margin-top:0;">
        No cartographer's record exists for ${escapeHtml(tile.label)}. Dispatch a Scout Bird or march troops adjacent to reveal it.
      </div>
      ${scoutBtnHtml}
    `;
  }
  bindDraftNoticeDismiss();

  dom.inspectorPanel.querySelector('#act-scout-hex')?.addEventListener('click', () => {
    const res = sendScoutBird(state, activePlayer.id, tile.id);
    if (!res.ok) {
      setStatus(res.error, true);
    } else {
      ui.scoutMode = false;
      setStatus(`Charted ${res.revealedLabels.join(' & ')}`);
    }
    renderAll();
  });
}

// ---------------- Right Side Panel: Chronicle ----------------
function renderChroniclePanel() {
  const entriesHtml = (state.log || [])
    .map(
      (entry) => `
        <div class="chronicle-entry">
          <span class="year-tag">${entry.year}</span>
          <span>${escapeHtml(entry.text)}</span>
        </div>
      `
    )
    .join('');

  dom.chroniclePanel.innerHTML = `
    <div class="panel-title"><span>Royal Chronicle</span></div>
    <div class="chronicle-list">${entriesHtml}</div>
  `;
}

// ---------------- Hex Click Handler ----------------
function handleSelectHex(hexId) {
  if (state.awaitingHandoff) return;
  const activePlayer = getActivePlayer(state);
  if (!activePlayer) return;

  if (state.phase === 'draft_scout') {
    const res = draftScoutHex(state, hexId);
    if (!res.ok) {
      setStatus(res.error, true);
    } else {
      ui.selectedHexId = hexId;
      clearStatus();
    }
    renderAll();
    return;
  }

  if (state.phase === 'draft_rank') {
    const res = toggleCapitalRank(state, hexId);
    if (!res.ok) {
      setStatus(res.error, true);
    } else {
      ui.selectedHexId = hexId;
      clearStatus();
    }
    renderAll();
    return;
  }

  if (state.phase === 'playing') {
    if (ui.scoutMode) {
      const res = sendScoutBird(state, activePlayer.id, hexId);
      if (!res.ok) {
        setStatus(res.error, true);
      } else {
        ui.scoutMode = false;
        ui.selectedHexId = hexId;
        setStatus(`Charted ${res.revealedLabels.join(' & ')}`);
      }
      renderAll();
      return;
    }

    if (ui.marchFromHexId) {
      const marchTargets = getMarchTargetIds();
      if (marchTargets.includes(hexId)) {
        const res = marchArmy(state, activePlayer.id, ui.marchFromHexId, hexId);
        ui.marchFromHexId = null;
        if (!res.ok) {
          setStatus(res.error, true);
        } else {
          ui.selectedHexId = hexId;
          if (res.summary) {
            setStatus(res.summary, res.outcome === 'defeat');
          } else {
            clearStatus();
          }
          if (state.phase === 'gameover') {
            ui.activeModal = 'victory';
          }
        }
        renderAll();
        return;
      }
      // Clicked non-adjacent hex: cancel march and select clicked hex
      ui.marchFromHexId = null;
    }

    ui.selectedHexId = hexId;
    renderAll();
    return;
  }

  // Gameover: allow inspecting hexes
  ui.selectedHexId = hexId;
  renderAll();
}

// ---------------- Modals & Overlays ----------------
function renderLobbyModal() {
  const playerCountBtns = [2, 3, 4]
    .map(
      (n) => `
        <button
          type="button"
          class="btn${ui.lobbyPlayerCount === n ? ' btn-gold btn-active' : ''}"
          data-player-count="${n}"
        >${n} Houses</button>
      `
    )
    .join('');

  dom.modalRoot.innerHTML = `
    <div class="modal-dialog lobby-dialog" role="dialog" aria-modal="true" aria-label="New Match Setup">
      <div class="modal-header">
        <span>1459 — Anno Domini</span>
        ${
          ui.hasStartedMatch
            ? `<button type="button" class="btn btn-dark btn-sm" id="lobby-cancel">Resume</button>`
            : ''
        }
      </div>
      <div class="modal-body">
        <div class="lobby-section">
          <div class="lobby-section-label">Select Number of Houses</div>
          <div class="lobby-btn-row">${playerCountBtns}</div>
        </div>

        <div class="lobby-section">
          <div class="lobby-section-label">Hot-Seat Privacy Hand-Off Curtain</div>
          <div class="lobby-btn-row">
            <button
              type="button"
              class="btn btn-sm${ui.lobbyPrivacyCurtain ? ' btn-gold btn-active' : ''}"
              id="lobby-curtain-on"
            >Curtain On (Recommended for Hot-Seat)</button>
            <button
              type="button"
              class="btn btn-sm${!ui.lobbyPrivacyCurtain ? ' btn-gold btn-active' : ''}"
              id="lobby-curtain-off"
            >Curtain Off (Solo Playtest)</button>
          </div>
        </div>

        <div class="lobby-summary">
          <strong>The Cartographer's Frontier:</strong> Every hex begins shrouded in parchment fog.
          Chart 5 opening hexes, secretly rank your top 3 Capitals, dispatch Scout Birds for static year-stamped
          Hexagon Intel Cards, strike truthful trades in the Ledger, master the 4-branch Skill Tree
          (or seize hidden Branch Relics), and become the Last House Standing.
        </div>

        <div class="lobby-footer">
          ${
            ui.hasStartedMatch
              ? `<button type="button" class="btn" id="lobby-cancel-bottom">Cancel</button>`
              : ''
          }
          <button type="button" class="btn btn-wax" id="lobby-start">Begin Year ${START_YEAR}</button>
        </div>
      </div>
    </div>
  `;

  dom.modalRoot.querySelectorAll('[data-player-count]').forEach((btn) => {
    btn.addEventListener('click', () => {
      ui.lobbyPlayerCount = Number(btn.getAttribute('data-player-count')) || 4;
      renderLobbyModal();
    });
  });

  dom.modalRoot.querySelector('#lobby-curtain-on')?.addEventListener('click', () => {
    ui.lobbyPrivacyCurtain = true;
    renderLobbyModal();
  });

  dom.modalRoot.querySelector('#lobby-curtain-off')?.addEventListener('click', () => {
    ui.lobbyPrivacyCurtain = false;
    renderLobbyModal();
  });

  const closeLobby = () => {
    ui.activeModal = null;
    renderModal();
  };
  dom.modalRoot.querySelector('#lobby-cancel')?.addEventListener('click', closeLobby);
  dom.modalRoot.querySelector('#lobby-cancel-bottom')?.addEventListener('click', closeLobby);

  dom.modalRoot.querySelector('#lobby-start')?.addEventListener('click', () => {
    startNewMatch(ui.lobbyPlayerCount, ui.lobbyPrivacyCurtain);
  });
}

function renderHandoffCurtain() {
  const activePlayer = getActivePlayer(state);
  if (!activePlayer) return;

  const phaseLabel =
    state.phase === 'draft_scout' || state.phase === 'draft_rank'
      ? `Year ${state.year} — Turn 0 Draft`
      : `Year ${state.year} — Active Turn`;

  dom.modalRoot.innerHTML = `
    <div class="modal-dialog handoff-dialog" role="dialog" aria-modal="true" aria-label="Privacy Hand-Off Curtain">
      <div class="modal-header">
        <span>Sealed Cartographer's Folio</span>
        <span style="font-size:0.8rem;color:#f6dfaa;">${escapeHtml(phaseLabel)}</span>
      </div>
      <div class="handoff-body">
        <div class="wax-seal-crest" style="border-color:${escapeHtml(activePlayer.color)};">
          1459
        </div>
        <h2 class="handoff-title">
          <span class="player-dot" style="background:${escapeHtml(activePlayer.color)};width:14px;height:14px;"></span>
          Pass the Map to ${escapeHtml(activePlayer.name)}
        </h2>
        <p class="handoff-subtitle">
          Ensure rival Houses have stepped away from the screen before breaking the wax seal on
          ${escapeHtml(activePlayer.name)}'s private Intel Cards and territory.
        </p>
        <button type="button" class="btn btn-wax" id="btn-reveal-map">
          Reveal ${escapeHtml(activePlayer.name)}'s Map
        </button>
      </div>
    </div>
  `;

  dom.modalRoot.querySelector('#btn-reveal-map')?.addEventListener('click', () => {
    state.awaitingHandoff = false;
    renderAll();
  });
}

function renderVictoryModal() {
  const winner = getPlayerById(state, state.winnerId);
  const territoryCount = winner ? getOwnedTiles(state, winner.id).length : 0;
  const relicCount = winner ? winner.relicsClaimed.length : 0;

  dom.modalRoot.innerHTML = `
    <div class="modal-dialog handoff-dialog" role="dialog" aria-modal="true" aria-label="Victory">
      <div class="modal-header">
        <span>Realm Conquered — Year ${state.year}</span>
        <button type="button" class="btn btn-dark btn-sm" id="victory-inspect">Inspect Map</button>
      </div>
      <div class="modal-body victory-banner">
        <div class="wax-seal-crest" style="margin:0 auto 14px;">🏆</div>
        <h2>${escapeHtml(winner ? winner.name : 'Victor')} Triumphs!</h2>
        <p style="font-size:1.05rem;color:var(--ink-mid);margin-bottom:14px;">
          Last House Standing in Anno Domini ${state.year} with ${territoryCount} hexes and ${relicCount} Relic${relicCount === 1 ? '' : 's'} claimed.
        </p>
        <button type="button" class="btn btn-wax" id="victory-new-match">New Match</button>
      </div>
    </div>
  `;

  dom.modalRoot.querySelector('#victory-inspect')?.addEventListener('click', () => {
    ui.activeModal = null;
    renderModal();
  });

  dom.modalRoot.querySelector('#victory-new-match')?.addEventListener('click', () => {
    ui.lobbyPlayerCount = state.players.length;
    ui.lobbyPrivacyCurtain = state.privacyCurtainEnabled;
    ui.activeModal = 'lobby';
    renderModal();
  });
}

function renderModal() {
  const activePlayer = getActivePlayer(state);

  if (ui.activeModal === 'lobby') {
    dom.modalRoot.classList.remove('hidden');
    renderLobbyModal();
    return;
  }

  if (state.awaitingHandoff) {
    dom.modalRoot.classList.remove('hidden');
    renderHandoffCurtain();
    return;
  }

  if (ui.activeModal === 'victory') {
    dom.modalRoot.classList.remove('hidden');
    renderVictoryModal();
    return;
  }

  if (ui.activeModal === 'trade' && activePlayer) {
    dom.modalRoot.classList.remove('hidden');
    renderTradeModal(
      dom.modalRoot,
      state,
      { viewerPlayerId: activePlayer.id },
      {
        onProposeTrade: (offer) => {
          const res = proposeTrade(state, offer);
          if (res.ok) {
            renderTopBar();
            renderChroniclePanel();
          }
          return res;
        },
        onRespondTrade: (tradeId, accept) => {
          const res = respondToTrade(state, tradeId, accept);
          if (res.ok) {
            renderTopBar();
            renderBoard();
            renderHand();
            renderPlayersPanel();
            renderInspectorPanel();
            renderChroniclePanel();
          }
          return res;
        },
        onClose: () => {
          ui.activeModal = null;
          renderTopBar();
          renderModal();
        },
      }
    );
    return;
  }

  if (ui.activeModal === 'skill' && activePlayer) {
    dom.modalRoot.classList.remove('hidden');
    renderSkillTreeModal(
      dom.modalRoot,
      state,
      { viewerPlayerId: activePlayer.id },
      {
        onUnlockSkill: (branchId) => {
          const res = unlockSkillTier(state, activePlayer.id, branchId);
          if (res.ok) {
            renderAll();
          }
          return res;
        },
        onClose: () => {
          ui.activeModal = null;
          renderTopBar();
          renderModal();
        },
      }
    );
    return;
  }

  dom.modalRoot.classList.add('hidden');
  dom.modalRoot.innerHTML = '';
}

// ---------------- Master Render ----------------
function renderAll() {
  renderTopBar();
  renderPhaseBanner();
  renderBoardLegend();
  renderBoard();
  renderPlayersPanel();
  renderInspectorPanel();
  renderChroniclePanel();
  renderHand();
  renderModal();
}

// ---------------- Global Modal Dismiss Handlers ----------------
dom.modalRoot.addEventListener('click', (e) => {
  if (e.target !== dom.modalRoot) return;
  if (ui.activeModal === 'trade' || ui.activeModal === 'skill') {
    ui.activeModal = null;
    renderTopBar();
    renderModal();
  }
});

window.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  if (ui.activeModal === 'trade' || ui.activeModal === 'skill') {
    ui.activeModal = null;
    renderTopBar();
    renderModal();
  } else if (ui.activeModal === 'lobby' && ui.hasStartedMatch) {
    ui.activeModal = null;
    renderModal();
  } else if (ui.scoutMode || ui.marchFromHexId) {
    ui.scoutMode = false;
    ui.marchFromHexId = null;
    renderTopBar();
    renderPhaseBanner();
    renderBoard();
    renderInspectorPanel();
  }
});

// ---------------- Boot ----------------
renderAll();
