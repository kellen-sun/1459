import {
  START_YEAR,
  UNIT_COSTS,
  BUILD_COSTS,
  createInitialState,
  getActivePlayer,
  getPlayerById,
  getOwnedTiles,
  getTotalUnits,
  getWallCount,
  hasLiveVision,
  canScoutHex,
  getValidMarchTargets,
  getLockedInProgress,
} from './engine/gameEngine.js';
import { AXIAL_DIRS, getNeighborIds } from './engine/hex.js';
import { hasSkill, canAfford } from './engine/skillTree.js';
import { applyAction } from './engine/protocol.js';
import { createOnlineClient } from './net/client.js';
import {
  renderHexBoard,
  zoomBoardBy,
  resetBoardCamera,
  focusBoardOnHex,
} from './ui/hexBoard.js';
import { renderBottomHand } from './ui/bottomHand.js';
import { renderTradeModal } from './ui/tradeModal.js';
import { renderSkillTreeModal } from './ui/skillTreeModal.js';
import { renderRulesModal } from './ui/rulesModal.js';

const RESOURCE_INFO = {
  food: { icon: '🌾', label: 'Food' },
  wood: { icon: '🪵', label: 'Wood' },
  stone: { icon: '🪨', label: 'Stone' },
  none: { icon: '·', label: 'Barren' },
};

const RESOURCE_KEYS = ['food', 'wood', 'stone'];

// ---------------- DOM Containers ----------------
const dom = {
  topBar: document.getElementById('top-bar'),
  phaseBanner: document.getElementById('phase-banner'),
  boardStage: document.querySelector('.board-stage'),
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

let mode = 'local'; // 'local' | 'online'
let onlineClient = null;
let onlineStatus = 'disconnected'; // 'disconnected' | 'connecting' | 'connected'
let roomInfo = null; // { roomCode, hostPlayerId, yourPlayerId, started, maxPlayers, seats }
let yourPlayerId = null;

const ui = {
  selectedHexId: null,
  hoveredHexId: null,
  sortMode: 'newest',
  angledView: true,
  scoutMode: false,
  outpostMode: false,
  actionMode: null, // 'march' | 'bombard' | null
  actionFromHexId: null,
  wallEditHexId: null,
  merchantOpen: false,
  merchantGive: 'food',
  activeModal: 'lobby', // 'lobby' | 'trade' | 'skill' | 'rules' | 'victory' | null
  previousModal: null,
  statusMessage: null, // { text: string, isError: boolean } | null
  hasStartedMatch: false,
  lobbyPlayerCount: 4,
  lobbyPrivacyCurtain: true,
  lobbyTab: 'online', // 'online' | 'local'
  lobbyPlayerName: '',
  lobbyJoinCode: '',
  lobbyError: '',
  lobbyOnlineMaxPlayers: 4,
  copiedRoomCode: false,
  dismissedDraftNotePlayers: new Set(),
};

function getOnlineClient() {
  if (!onlineClient) {
    onlineClient = createOnlineClient({
      onRoomUpdate(msg) {
        const prevStarted = Boolean(roomInfo?.started);
        roomInfo = msg;
        if (!prevStarted && msg.started) {
          ui.dismissedDraftNotePlayers.clear();
        }
        yourPlayerId = msg.yourPlayerId ?? yourPlayerId;
        mode = 'online';
        ui.lobbyError = '';
        if (msg.started && ui.activeModal === 'lobby') {
          ui.activeModal = null;
        }
        renderTopBar();
        renderPlayersPanel();
        renderModal();
      },
      onStateUpdate(view) {
        const prevPhase = state?.phase;
        mode = 'online';
        if (view?.viewerPlayerId) {
          yourPlayerId = view.viewerPlayerId;
        }
        state = view;
        ui.hasStartedMatch = true;
        if (ui.activeModal === 'lobby' && (!roomInfo || roomInfo.started)) {
          ui.activeModal = null;
        }
        if (state.phase === 'gameover' && prevPhase !== 'gameover') {
          ui.activeModal = 'victory';
        }
        renderAll();
      },
      onError(errorText) {
        const message = errorText || 'Online server error.';
        if (ui.activeModal === 'lobby') {
          ui.lobbyError = message;
          renderLobbyModal();
        } else {
          setStatus(message, true);
          renderPhaseBanner();
        }
      },
      onStatus(nextStatus) {
        onlineStatus = nextStatus;
        if (mode === 'online') {
          renderTopBar();
        }
      },
    });
  }
  return onlineClient;
}

function handleLeaveOnlineRoom() {
  if (onlineClient) {
    onlineClient.disconnect();
  }
  mode = 'local';
  roomInfo = null;
  yourPlayerId = null;
  onlineStatus = 'disconnected';
  ui.lobbyError = '';
  ui.copiedRoomCode = false;
  ui.dismissedDraftNotePlayers.clear();
  ui.activeModal = 'lobby';
  renderTopBar();
  renderModal();
}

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

function clearBoardModes() {
  ui.scoutMode = false;
  ui.outpostMode = false;
  ui.actionMode = null;
  ui.actionFromHexId = null;
  ui.wallEditHexId = null;
}

function openRulesModal() {
  if (ui.activeModal === 'rules') {
    closeRulesModal();
    return;
  }
  ui.previousModal = ui.activeModal === 'lobby' ? 'lobby' : null;
  clearBoardModes();
  ui.activeModal = 'rules';
  renderTopBar();
  renderPhaseBanner();
  renderBoard();
  renderModal();
}

function closeRulesModal() {
  const nextModal = ui.previousModal || null;
  ui.previousModal = null;
  ui.activeModal = nextModal;
  renderTopBar();
  renderModal();
}

function getViewerPlayer(currentState = state) {
  if (!currentState) return null;
  if (mode === 'online') {
    const id = yourPlayerId || currentState.viewerPlayerId;
    return id ? getPlayerById(currentState, id) : null;
  }
  return getActivePlayer(currentState);
}

function getViewerDraftStep(viewer = getViewerPlayer(state)) {
  if (!viewer || (state.phase !== 'draft_scout' && state.phase !== 'draft_rank')) {
    return 'none';
  }
  if (mode === 'online' || state.onlineSimultaneousDraft) {
    if (viewer.draftConfirmed) return 'waiting';
    if ((viewer.draftScoutedIds?.length || 0) < 5) return 'scout';
    return 'rank';
  }
  return state.phase === 'draft_scout' ? 'scout' : 'rank';
}

function dispatchGameAction(action) {
  if (mode === 'online') {
    const sent = getOnlineClient().sendAction(action);
    return sent
      ? { ok: true, pending: true }
      : { ok: false, error: 'Not connected to online server.' };
  }
  const viewer = getViewerPlayer(state);
  if (!viewer) {
    return { ok: false, error: 'No active House.' };
  }
  return applyAction(state, viewer.id, action);
}

function isAdjacentToOwned(tile, playerId) {
  if (!tile || !playerId) return false;
  return getNeighborIds(tile.q, tile.r, state.tiles).some(
    (nid) => state.tiles[nid]?.ownerId === playerId
  );
}

function getOutpostTargetIds() {
  if (state.phase !== 'playing') return [];
  const viewer = getViewerPlayer(state);
  if (!viewer || viewer.lockedInYear) return [];
  const queuedOutpostHexes = new Set(
    (viewer.queuedOrders || [])
      .filter((o) => o.type === 'outpost')
      .map((o) => o.hexId)
  );
  const targets = [];
  for (const hexId of Object.keys(viewer.intelCards || {})) {
    if (queuedOutpostHexes.has(hexId)) continue;
    const tile = state.tiles[hexId];
    if (!tile || tile.ownerId) continue;
    if (tile.unitOwnerId && tile.unitOwnerId !== viewer.id) continue;
    if (isAdjacentToOwned(tile, viewer.id)) {
      targets.push(hexId);
    }
  }
  return targets;
}

function getActiveActionTargets() {
  if (state.phase !== 'playing' || !ui.actionMode || !ui.actionFromHexId) {
    return { moveTargets: [], bombardTargets: [] };
  }
  const viewer = getViewerPlayer(state);
  if (!viewer || viewer.lockedInYear) return { moveTargets: [], bombardTargets: [] };
  return getValidMarchTargets(state, viewer.id, ui.actionFromHexId);
}

function formatResourceSummary(resource) {
  if (!resource || resource === 'none') return 'Barren';
  const info = RESOURCE_INFO[resource] || RESOURCE_INFO.none;
  return `${info.icon} ${info.label}`;
}

function formatBuildingLabel(building, isCapital = false) {
  if (isCapital) {
    return building === 'city' ? '👑 Capital City (+2)' : '👑 Capital Outpost (+1)';
  }
  if (building === 'city') return '🏰 City (+2)';
  if (building === 'outpost') return '🏠 Outpost (+1)';
  return 'None';
}

function formatWallSummary(walls) {
  const count = getWallCount(walls);
  if (count === 0) return '0/6 (None)';
  const dirs = [];
  for (let i = 0; i < 6; i++) {
    if (walls[i]) dirs.push(AXIAL_DIRS[i].name);
  }
  return `${count}/6 (${dirs.join(', ')})`;
}

function formatUnitsSummary(units) {
  const inf = units?.infantry || 0;
  const arc = units?.archers || 0;
  const cav = units?.cavalry || 0;
  const siege = units?.siege || 0;
  if (inf + arc + cav + siege === 0) return 'None';
  return `🛡 ${inf} · 🏹 ${arc} · 🐎 ${cav} · ⚙ ${siege}`;
}

function startNewMatch(playerCount, privacyCurtainEnabled) {
  if (mode === 'online' || roomInfo) {
    if (onlineClient) {
      onlineClient.disconnect();
    }
    mode = 'local';
    roomInfo = null;
    yourPlayerId = null;
    onlineStatus = 'disconnected';
  }
  state = createInitialState(playerCount);
  state.privacyCurtainEnabled = Boolean(privacyCurtainEnabled);
  state.awaitingHandoff = false;

  ui.selectedHexId = null;
  ui.hoveredHexId = null;
  ui.sortMode = 'newest';
  clearBoardModes();
  ui.merchantOpen = false;
  ui.activeModal = null;
  ui.hasStartedMatch = true;
  ui.lobbyError = '';
  ui.dismissedDraftNotePlayers.clear();
  clearStatus();
  renderAll();
}

function handleConfirmCapitalRanks() {
  const res = dispatchGameAction({ type: 'CONFIRM_CAPITAL_RANKS' });
  if (!res.ok) {
    setStatus(res.error || 'Could not confirm Capital ranks.', true);
    renderPhaseBanner();
    return;
  }
  ui.selectedHexId = null;
  ui.hoveredHexId = null;
  clearBoardModes();
  clearStatus();
  if (!res.pending) {
    renderAll();
  }
}

function handleSelectWallEdge(hexId, edgeIndex) {
  if (state.phase !== 'playing' || state.awaitingHandoff) return;
  const viewer = getViewerPlayer(state);
  if (!viewer || viewer.lockedInYear) return;

  const res = dispatchGameAction({ type: 'QUEUE_WALL', hexId, edgeIndex });
  if (!res.ok) {
    setStatus(res.error || 'Could not queue wall edge.', true);
    renderPhaseBanner();
    return;
  }

  const tile = state.tiles[hexId];
  const dirName = AXIAL_DIRS[edgeIndex]?.name || String(edgeIndex);
  setStatus(`Queued Stone Wall (${dirName}) on ${tile ? tile.label : hexId} (1🪨 reserved)`);

  if (!res.pending) {
    const queuedWallsHere = (viewer.queuedOrders || []).filter(
      (o) => o.type === 'wall' && o.hexId === hexId
    ).length;
    if (
      !tile ||
      getWallCount(tile.walls) + queuedWallsHere >= 6 ||
      !canAfford(viewer.resources, BUILD_COSTS.wallEdge)
    ) {
      ui.wallEditHexId = null;
    }
    renderAll();
  } else {
    renderPhaseBanner();
  }
}

// ---------------- Top Bar ----------------
const DIE_PIP_COORDS = {
  1: [[14, 14]],
  2: [
    [20.5, 7.5],
    [7.5, 20.5],
  ],
  3: [
    [20.5, 7.5],
    [14, 14],
    [7.5, 20.5],
  ],
  4: [
    [7.5, 7.5],
    [20.5, 7.5],
    [7.5, 20.5],
    [20.5, 20.5],
  ],
  5: [
    [7.5, 7.5],
    [20.5, 7.5],
    [14, 14],
    [7.5, 20.5],
    [20.5, 20.5],
  ],
  6: [
    [7.5, 7.5],
    [20.5, 7.5],
    [7.5, 14],
    [20.5, 14],
    [7.5, 20.5],
    [20.5, 20.5],
  ],
};

function renderDieSvg(value) {
  const n = Math.max(1, Math.min(6, Math.round(Number(value) || 1)));
  const pips = DIE_PIP_COORDS[n] || DIE_PIP_COORDS[1];
  const pipFill = n === 1 ? '#8c2620' : '#251c15';
  const pipRadius = n === 1 ? 2.8 : 2.3;
  const circles = pips
    .map(([cx, cy]) => `<circle cx="${cx}" cy="${cy}" r="${pipRadius}" fill="${pipFill}" />`)
    .join('');

  return `<svg class="die-svg" width="28" height="28" viewBox="0 0 28 28" role="img" aria-label="Die ${n}"><rect x="1" y="1" width="26" height="26" rx="5" fill="#f8f2e4" stroke="#c3ae86" stroke-width="1.4" />${circles}</svg>`;
}

function renderTopBar() {
  const viewer = getViewerPlayer(state);
  const isOnline = mode === 'online';
  const isPlaying = state.phase === 'playing' && !activePlayer?.lockedInYear;
  const isCurtained = Boolean(!isOnline && state.awaitingHandoff && ui.activeModal !== 'lobby');
  const isLockedIn = Boolean(viewer && viewer.lockedInYear);

  const incomingTradeCount =
    !isCurtained && viewer
      ? (state.pendingTrades || []).filter((t) => t.toPlayerId === viewer.id).length
      : 0;

  const diceHtml = state.lastRoll
    ? `
      ${renderDieSvg(state.lastRoll.d1)}
      ${renderDieSvg(state.lastRoll.d2)}
      <span class="dice-sum">= ${state.lastRoll.sum}</span>
    `
    : `<span class="dice-sum" style="margin-left:0;">Turn 0 Draft</span>`;

  const tradeBadgeHtml =
    incomingTradeCount > 0
      ? `<span class="btn-badge" aria-label="${incomingTradeCount} incoming trade offers">${incomingTradeCount}</span>`
      : '';

  const { lockedCount, totalSurvivors } = getLockedInProgress(state);

  const roomBadgeHtml =
    isOnline && roomInfo?.roomCode
      ? `
        <button
          type="button"
          id="btn-online-room-badge"
          class="online-room-badge${onlineStatus === 'disconnected' ? ' is-disconnected' : ''}"
          title="Online Room ${escapeHtml(roomInfo.roomCode)} (${escapeHtml(onlineStatus)}) — Click to view room"
        >
          <span class="room-badge-dot"></span>
          <span>🌐 Room ${escapeHtml(roomInfo.roomCode)}</span>
        </button>
      `
      : '';

  const curtainBtnHtml = isOnline
    ? ''
    : `
      <button
        type="button"
        id="btn-toggle-curtain"
        class="btn btn-dark btn-sm"
        title="Toggle the hotseat privacy screen between players when locking in turns"
      >Pass-Screen: ${state.privacyCurtainEnabled ? 'On' : 'Off'}</button>
    `;

  const lockInBtnHtml =
    isOnline && state.phase === 'playing' && isLockedIn
      ? `
      <button
        type="button"
        id="btn-unlock-year"
        class="btn btn-gold"
        title="Unlock your Year orders to make changes before everyone locks in"
      >🔓 Undo Lock-In (${lockedCount}/${totalSurvivors})</button>
    `
      : `
      <button
        type="button"
        id="btn-lock-in-year"
        class="btn btn-wax"
        title="Lock in your queued Year ${state.year} orders. When all surviving Houses lock in, the Year resolves simultaneously."
        ${!isPlaying || isCurtained || !viewer || isLockedIn ? 'disabled' : ''}
      >${escapeHtml(`Lock In Year ${state.year} (${lockedCount}/${totalSurvivors})`)}</button>
    `;

  dom.topBar.innerHTML = `
    <div class="brand-block">
      <span class="brand-title">1459</span>
      <span class="year-badge">Year ${state.year}</span>
      ${roomBadgeHtml}
    </div>

    <div class="dice-display" title="Annual 2d6 Harvest Roll">
      ${diceHtml}
    </div>

    <div class="top-actions">
      <button
        type="button"
        id="btn-scout-bird"
        class="btn btn-dark${ui.scoutMode ? ' btn-active' : ''}"
        title="Scout an adjacent hex (1 Food), or any hex once Scout Bird is unlocked"
        ${!isPlaying || isCurtained || isLockedIn ? 'disabled' : ''}
      >Scout</button>

      <button
        type="button"
        id="btn-outpost-mode"
        class="btn btn-dark${ui.outpostMode ? ' btn-active' : ''}"
        title="Highlight adjacent revealed neutral hexes to queue an Outpost (1 Food, 1 Wood)"
        ${!isPlaying || isCurtained || isLockedIn ? 'disabled' : ''}
      >Build Outpost</button>

      <button
        type="button"
        id="btn-trade-ledger"
        class="btn btn-dark${ui.activeModal === 'trade' ? ' btn-active' : ''}"
        title="Propose or respond to truthful Intel Card &amp; resource trades"
        ${isCurtained || state.phase === 'gameover' ? 'disabled' : ''}
      >Trade${tradeBadgeHtml}</button>

      <button
        type="button"
        id="btn-skill-tree"
        class="btn btn-dark${ui.activeModal === 'skill' ? ' btn-active' : ''}"
        title="Unlock Scouting, Construction, and Warfare abilities"
        ${isCurtained ? 'disabled' : ''}
      >Skill Tree</button>

      <button
        type="button"
        id="btn-rules"
        class="btn btn-dark btn-sm${ui.activeModal === 'rules' ? ' btn-active' : ''}"
        title="Open the 1459 Field Guide &amp; Rules"
      >? Rules</button>

      <button
        type="button"
        id="btn-toggle-view"
        class="btn btn-dark btn-sm${ui.angledView ? ' btn-active' : ''}"
        title="Switch between angled 2.5D perspective and flat 2D map"
      >${ui.angledView ? 'Tilt: 2.5D' : 'Flat: 2D'}</button>

      ${curtainBtnHtml}

      ${lockInBtnHtml}

      <button
        type="button"
        id="btn-new-match"
        class="btn btn-sm"
      >${isOnline ? 'Room' : 'New Match'}</button>
    </div>
  `;

  dom.topBar.querySelector('#btn-online-room-badge')?.addEventListener('click', () => {
    ui.lobbyTab = 'online';
    ui.lobbyError = '';
    ui.activeModal = 'lobby';
    renderModal();
  });

  dom.topBar.querySelector('#btn-scout-bird')?.addEventListener('click', () => {
    if (state.phase !== 'playing' || isCurtained || isLockedIn) return;
    const next = !ui.scoutMode;
    clearBoardModes();
    ui.scoutMode = next;
    clearStatus();
    renderTopBar();
    renderPhaseBanner();
    renderBoard();
    renderInspectorPanel();
  });

  dom.topBar.querySelector('#btn-outpost-mode')?.addEventListener('click', () => {
    if (state.phase !== 'playing' || isCurtained || isLockedIn) return;
    const next = !ui.outpostMode;
    clearBoardModes();
    ui.outpostMode = next;
    if (next && getOutpostTargetIds().length === 0) {
      setStatus('No adjacent revealed neutral hexes available. Scout an adjacent hex first!', true);
    } else {
      clearStatus();
    }
    renderTopBar();
    renderPhaseBanner();
    renderBoard();
    renderInspectorPanel();
  });

  dom.topBar.querySelector('#btn-trade-ledger')?.addEventListener('click', () => {
    if (isCurtained || state.phase === 'gameover') return;
    clearBoardModes();
    ui.activeModal = ui.activeModal === 'trade' ? null : 'trade';
    renderTopBar();
    renderPhaseBanner();
    renderBoard();
    renderModal();
  });

  dom.topBar.querySelector('#btn-skill-tree')?.addEventListener('click', () => {
    if (isCurtained) return;
    clearBoardModes();
    ui.activeModal = ui.activeModal === 'skill' ? null : 'skill';
    renderTopBar();
    renderPhaseBanner();
    renderBoard();
    renderModal();
  });

  dom.topBar.querySelector('#btn-rules')?.addEventListener('click', () => {
    openRulesModal();
  });

  dom.topBar.querySelector('#btn-toggle-view')?.addEventListener('click', () => {
    ui.angledView = !ui.angledView;
    renderTopBar();
    renderBoard();
  });

  dom.topBar.querySelector('#btn-toggle-curtain')?.addEventListener('click', () => {
    state.privacyCurtainEnabled = !state.privacyCurtainEnabled;
    if (!state.privacyCurtainEnabled && state.awaitingHandoff) {
      state.awaitingHandoff = false;
    }
    renderAll();
  });

  dom.topBar.querySelector('#btn-unlock-year')?.addEventListener('click', () => {
    if (state.phase !== 'playing' || isCurtained) return;
    const current = getViewerPlayer(state);
    if (!current || !current.lockedInYear) return;
    const res = dispatchGameAction({ type: 'UNLOCK_YEAR' });
    if (!res.ok) {
      setStatus(res.error || 'Could not unlock Year orders.', true);
      renderPhaseBanner();
      return;
    }
    if (res.pending) {
      setStatus(`Unlocking Year ${state.year} orders...`);
      renderPhaseBanner();
      return;
    }
    setStatus(`Unlocked Year ${state.year} orders — you may edit before locking in again.`);
    renderAll();
  });

  dom.topBar.querySelector('#btn-lock-in-year')?.addEventListener('click', () => {
    if (state.phase !== 'playing' || isCurtained) return;
    const current = getViewerPlayer(state);
    if (!current || current.lockedInYear) return;
    const lockedYear = state.year;
    const orderCount = (current.queuedOrders || []).length;
    const res = dispatchGameAction({ type: 'LOCK_IN_YEAR' });
    if (!res.ok) {
      setStatus(res.error || 'Could not lock in Year orders.', true);
      renderPhaseBanner();
      return;
    }
    ui.selectedHexId = null;
    ui.hoveredHexId = null;
    clearBoardModes();
    ui.merchantOpen = false;
    if (res.pending) {
      setStatus(
        `Locking in ${orderCount} order${orderCount === 1 ? '' : 's'} for Year ${lockedYear}...`
      );
      renderPhaseBanner();
      return;
    }
    ui.activeModal = state.phase === 'gameover' ? 'victory' : null;
    if (res.resolvedYear) {
      if (state.phase === 'gameover') {
        setStatus(`Year ${lockedYear} resolved — Last House Standing!`);
      } else {
        setStatus(`Year ${lockedYear} resolved simultaneously! Year ${state.year} begins.`);
      }
    } else {
      setStatus(
        `${current.name} locked in ${orderCount} order${orderCount === 1 ? '' : 's'} for Year ${lockedYear}.`
      );
    }
    renderAll();
  });

  dom.topBar.querySelector('#btn-new-match')?.addEventListener('click', () => {
    ui.lobbyPlayerCount = state.players.length;
    ui.lobbyPrivacyCurtain = state.privacyCurtainEnabled;
    ui.lobbyTab = mode === 'online' ? 'online' : 'local';
    ui.lobbyError = '';
    ui.activeModal = 'lobby';
    renderModal();
  });
}

// ---------------- Phase Banner ----------------
function renderPhaseBanner() {
  const viewer = getViewerPlayer(state);
  const isOnline = mode === 'online';
  const isCurtained = Boolean(!isOnline && state.awaitingHandoff && ui.activeModal !== 'lobby');
  const draftStep = getViewerDraftStep(viewer);
  let text = '';

  let actionBtnHtml = '';
  if (isCurtained) {
    text = `Map Sealed — Pass to ${viewer ? viewer.name : 'Next House'}`;
  } else if (draftStep === 'waiting' && viewer) {
    const confirmedCount = state.players.filter((p) => !p.eliminated && p.draftConfirmed).length;
    const totalSurvivors = state.players.filter((p) => !p.eliminated).length;
    text = `✓ Your 3 Capital ranks are locked in — waiting for other Houses... (${confirmedCount}/${totalSurvivors})`;
  } else if (draftStep === 'scout' && viewer) {
    const remaining = Math.max(0, 5 - (viewer.draftScoutedIds?.length || 0));
    text = `${viewer.name} — Turn 0 Draft: Scout ${remaining} more hex${remaining === 1 ? '' : 'es'} on the map`;
  } else if (draftStep === 'rank' && viewer) {
    const ranked = viewer.draftRankedIds || [];
    text = `${viewer.name} — Rank your top 3 Capital choices (${ranked.length}/3)`;
    actionBtnHtml = `<button type="button" id="btn-banner-confirm-ranks" class="btn btn-wax btn-sm" style="margin-left:10px;" ${ranked.length === 3 ? '' : 'disabled'}>Lock In 3 Ranks</button>`;
  } else if (state.phase === 'playing' && viewer) {
    if (isOnline && viewer.lockedInYear) {
      const { lockedCount, totalSurvivors } = getLockedInProgress(state);
      text = `✓ Locked In (${lockedCount}/${totalSurvivors}) — Waiting for other Houses (click Undo Lock-In to edit)`;
    } else if (ui.scoutMode) {
      const hasBird = hasSkill(viewer, 'scouting', 1);
      const hasWideSweep = hasSkill(viewer, 'scouting', 2);
      text = hasWideSweep
        ? `Scout Mode (Wide Sweep): Click any distant hex to chart a 3-hex vertex triangle (distance Food), or an adjacent hex (1🌾)`
        : hasBird
        ? `Scout Mode (Bird): Click any hex to chart fresh ${state.year} Intel (1🌾 adjacent, or distance Food by Bird)`
        : `Scout Mode (On-Foot): Click an adjacent hex to chart fresh ${state.year} Intel (1🌾)`;
    } else if (ui.outpostMode) {
      text = `Outpost Mode: Click a highlighted adjacent neutral hex to queue an Outpost (1🌾 1🪵)`;
    } else if (ui.wallEditHexId) {
      const label = state.tiles[ui.wallEditHexId]?.label || ui.wallEditHexId;
      text = `Fortify Mode: Click a glowing hex edge on ${label} (or compass button) to queue a Stone Wall (1🪨)`;
    } else if (ui.actionMode === 'march' && ui.actionFromHexId) {
      const fromTile = state.tiles[ui.actionFromHexId];
      const label = fromTile?.label || ui.actionFromHexId;
      const hasCav = (fromTile?.units?.cavalry || 0) > 0;
      const hasSiege = (fromTile?.units?.siege || 0) > 0;
      if (hasCav && hasSiege) {
        text = `Queue March from ${label}: Click a highlighted hex (🐎 Cavalry can raid 2 hexes · ⚙ Siege can smash Hard-Block Walls!)`;
      } else if (hasSiege) {
        text = `Queue March from ${label}: Click a highlighted hex (⚙ Siege Machine can smash through enemy Hard-Block Walls!)`;
      } else if (hasCav) {
        text = `Queue March from ${label}: Click a highlighted hex (🐎 Cavalry can raid 2 hexes!)`;
      } else {
        text = `Queue March from ${label}: Click a highlighted adjacent hex (🧱 enemy Walls hard-block without Siege)`;
      }
    } else if (ui.actionMode === 'bombard' && ui.actionFromHexId) {
      const label = state.tiles[ui.actionFromHexId]?.label || ui.actionFromHexId;
      text = `🏹 Queue Bombard from ${label}: Click a highlighted enemy hex to fire over walls`;
    } else {
      const queuedCount = (viewer.queuedOrders || []).length;
      const queuedHint = queuedCount > 0 ? ` · 📜 ${queuedCount} queued` : '';
      const titheHint = viewer.tithePending ? ' · 👑 Capital Tithe available (+1)' : '';
      text = `${viewer.name} — Planning Year ${state.year}${queuedHint}${titheHint}`;
    }
  } else if (state.phase === 'gameover') {
    const winner = getPlayerById(state, state.winnerId);
    text = `🏆 ${winner ? winner.name : 'Victor'} is the Last House Standing!`;
  }

  let statusHtml = '';
  if (ui.statusMessage && !isCurtained) {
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
    <span class="legend-item">🏠 Outpost (1 yield)</span>
    <span class="legend-item">🏰 City (2 yield)</span>
    <span class="legend-item">🧱 Hard-Block Wall</span>
    <span class="legend-item">🛡/🏹/🐎/⚙ Units</span>
    <span class="legend-item" style="color:var(--relic-purple);font-weight:700;">🦅/🏗/⚔ Ruins</span>
    <span class="legend-item" style="color:var(--gold-accent);font-weight:700;">★ Roll 7</span>
  `;
}

// ---------------- Board ----------------
function ensureBoardZoomControls() {
  if (!dom.boardStage) return null;
  let controls = dom.boardStage.querySelector('.board-zoom-controls');
  if (controls) return controls;

  controls = document.createElement('div');
  controls.className = 'board-zoom-controls';
  controls.setAttribute('aria-label', 'Map camera controls');
  controls.innerHTML = `
    <button type="button" class="board-zoom-btn" data-zoom-action="in" title="Zoom In" aria-label="Zoom In">+</button>
    <button type="button" class="board-zoom-btn" data-zoom-action="out" title="Zoom Out" aria-label="Zoom Out">−</button>
    <button type="button" class="board-zoom-btn" data-zoom-action="reset" title="Reset View (Fit Map)" aria-label="Reset View (Fit Map)">⌖</button>
    <button type="button" class="board-zoom-btn" data-zoom-action="capital" title="Center on Your Capital" aria-label="Center on Your Capital">👑</button>
  `;

  controls.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-zoom-action]');
    if (!btn || btn.disabled) return;
    const action = btn.getAttribute('data-zoom-action');
    if (action === 'in') {
      zoomBoardBy(1.25);
    } else if (action === 'out') {
      zoomBoardBy(0.8);
    } else if (action === 'reset') {
      resetBoardCamera();
    } else if (action === 'capital') {
      const viewer = getViewerPlayer(state);
      if (viewer?.capitalHexId) {
        focusBoardOnHex(viewer.capitalHexId, state, ui.angledView, 1.75);
      }
    }
  });

  dom.boardStage.appendChild(controls);
  return controls;
}

function renderBoardZoomControls(isCurtained, viewer) {
  const controls = ensureBoardZoomControls();
  if (!controls) return;
  controls.classList.toggle('hidden', Boolean(isCurtained));
  const capitalBtn = controls.querySelector('[data-zoom-action="capital"]');
  if (capitalBtn) {
    capitalBtn.disabled = !viewer?.capitalHexId;
  }
}

function renderBoard() {
  const isCurtained = Boolean(mode !== 'online' && state.awaitingHandoff && ui.activeModal !== 'lobby');
  const viewer = getViewerPlayer(state);
  renderBoardZoomControls(isCurtained, viewer);

  if (isCurtained) {
    dom.boardContainer.classList.remove('angled-view');
    dom.boardContainer.innerHTML = `<div class="veiled-message">Cartographer's Map Sealed</div>`;
    return;
  }

  const { moveTargets, bombardTargets } = getActiveActionTargets();
  const draftStep = getViewerDraftStep(viewer);
  const boardState =
    (draftStep === 'rank' || draftStep === 'waiting') && state.phase === 'draft_scout'
      ? { ...state, phase: 'draft_rank' }
      : state;

  renderHexBoard(
    dom.boardContainer,
    boardState,
    {
      viewerPlayerId: viewer ? viewer.id : null,
      selectedHexId: ui.selectedHexId,
      hoveredHexId: ui.hoveredHexId,
      marchTargetIds: ui.actionMode === 'march' ? moveTargets : [],
      bombardTargetIds: ui.actionMode === 'bombard' ? bombardTargets : [],
      outpostTargetIds: ui.outpostMode ? getOutpostTargetIds() : [],
      wallEditHexId: ui.wallEditHexId,
      scoutMode: ui.scoutMode,
      angledView: ui.angledView,
    },
    {
      onSelectHex: handleSelectHex,
      onSelectWallEdge: handleSelectWallEdge,
    }
  );
}

// ---------------- Bottom Hand ----------------
function renderHand() {
  const isCurtained = Boolean(mode !== 'online' && state.awaitingHandoff && ui.activeModal !== 'lobby');
  if (isCurtained) {
    dom.bottomHand.innerHTML = `<div class="veiled-message" style="grid-column:1 / -1;color:#d6c5a3;">Treasury &amp; Hexagon Intel Cards Sealed</div>`;
    return;
  }

  const viewer = getViewerPlayer(state);
  renderBottomHand(
    dom.bottomHand,
    state,
    {
      viewerPlayerId: viewer ? viewer.id : null,
      selectedHexId: ui.selectedHexId,
      hoveredHexId: ui.hoveredHexId,
      sortMode: ui.sortMode,
    },
    {
      onSelectHex: (hexId) => {
        handleSelectHex(hexId);
        focusBoardOnHex(hexId, state, ui.angledView, 0);
      },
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
  if (mode === 'online' && roomInfo && !roomInfo.started) {
    const seats = Array.isArray(roomInfo.seats) ? roomInfo.seats : [];
    const maxPlayers = Number(roomInfo.maxPlayers) || 4;
    const rowsHtml = seats
      .map(
        (seat) => `
          <div class="player-row${seat.playerId === roomInfo.yourPlayerId ? ' active-turn' : ''}">
            <span style="display:inline-flex;align-items:center;">
              <span class="player-dot" style="background:${escapeHtml(seat.color || '#8c2620')};"></span>
              ${escapeHtml(seat.name || seat.houseName || 'Player')}
            </span>
            <span style="font-size:0.82rem;color:var(--ink-mid);">${seat.connected === false ? 'Offline' : 'Ready'}</span>
          </div>
        `
      )
      .join('');

    dom.playersPanel.innerHTML = `
      <div class="panel-title">
        <span>Room ${escapeHtml(roomInfo.roomCode)}</span>
        <span>${seats.length}/${maxPlayers}</span>
      </div>
      <div>${rowsHtml}</div>
    `;
    return;
  }

  if (!ui.hasStartedMatch) {
    dom.playersPanel.innerHTML = `
      <div class="panel-title">
        <span>Houses of the Realm</span>
        <span>—</span>
      </div>
      <div style="font-size:0.86rem;color:var(--ink-muted);padding:4px 2px;">
        Create or join a match to begin.
      </div>
    `;
    return;
  }

  const viewer = getViewerPlayer(state);
  const isDraft = state.phase === 'draft_scout' || state.phase === 'draft_rank';
  const rowsHtml = state.players
    .map((p) => {
      const isHighlighted = viewer && p.id === viewer.id && state.phase !== 'gameover';
      const territoryCount =
        typeof p.ownedCount === 'number' ? p.ownedCount : getOwnedTiles(state, p.id).length;
      const relicCount = Array.isArray(p.relicsClaimed) ? p.relicsClaimed.length : 0;
      const classes = [
        'player-row',
        isHighlighted ? 'active-turn' : '',
        p.eliminated ? 'eliminated' : '',
      ]
        .filter(Boolean)
        .join(' ');

      const lockBadge =
        state.phase === 'playing' && !p.eliminated && p.lockedInYear
          ? ' · 🔒'
          : isDraft && !p.eliminated && p.draftConfirmed
          ? ' · ✓'
          : '';
      const statsText = p.eliminated
        ? 'Eliminated'
        : `${territoryCount} hex · ✦ ${relicCount}${lockBadge}`;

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

// ---------------- Inspector Sub-Widgets (Tithe & Merchant) ----------------
function buildCapitalTitheHtml(activePlayer) {
  if (state.phase !== 'playing' || !activePlayer || !activePlayer.tithePending || activePlayer.lockedInYear) {
    return '';
  }
  return `
    <div style="background:linear-gradient(135deg, #f8edd1 0%, #efe0b8 100%);border:1.5px solid var(--gold-accent);border-radius:6px;padding:8px 9px;margin-bottom:8px;">
      <div style="font-family:var(--font-display);font-size:0.74rem;font-weight:800;color:var(--wax-red);margin-bottom:6px;">
        👑 Annual Capital Tithe — Choose +1:
      </div>
      <div style="display:flex;gap:5px;">
        <button type="button" class="btn btn-gold btn-sm" data-tithe-res="food" style="flex:1;">🌾 Food</button>
        <button type="button" class="btn btn-gold btn-sm" data-tithe-res="wood" style="flex:1;">🪵 Wood</button>
        <button type="button" class="btn btn-gold btn-sm" data-tithe-res="stone" style="flex:1;">🪨 Stone</button>
      </div>
    </div>
  `;
}

function buildMerchantWidgetHtml(activePlayer) {
  if (state.phase !== 'playing' || !activePlayer || activePlayer.lockedInYear) return '';

  const canAny = RESOURCE_KEYS.some((k) => (activePlayer.resources?.[k] || 0) >= 3);
  if ((activePlayer.resources?.[ui.merchantGive] || 0) < 3) {
    const firstAvail = RESOURCE_KEYS.find((k) => (activePlayer.resources?.[k] || 0) >= 3);
    if (firstAvail) ui.merchantGive = firstAvail;
  }

  const giveRes = ui.merchantGive;
  const giveMeta = RESOURCE_INFO[giveRes];
  const hasThree = (activePlayer.resources?.[giveRes] || 0) >= 3;

  const bodyHtml = ui.merchantOpen
    ? `
      <div style="margin-top:6px;display:flex;flex-direction:column;gap:5px;">
        <div style="display:flex;align-items:center;gap:4px;font-size:0.78rem;">
          <span style="color:var(--ink-mid);font-weight:700;">Give 3:</span>
          ${RESOURCE_KEYS.map((k) => {
            const m = RESOURCE_INFO[k];
            const count = activePlayer.resources?.[k] || 0;
            const selected = giveRes === k;
            return `<button type="button" class="btn btn-sm${selected ? ' btn-gold' : ''}" data-merchant-give="${k}" style="padding:2px 6px;font-size:0.7rem;" ${count < 3 ? 'disabled' : ''}>${m.icon} ${count}</button>`;
          }).join('')}
        </div>
        <div style="display:flex;align-items:center;gap:5px;">
          <span style="font-size:0.78rem;color:var(--ink-mid);font-weight:700;">Get +1:</span>
          ${RESOURCE_KEYS.filter((k) => k !== giveRes)
            .map((k) => {
              const m = RESOURCE_INFO[k];
              return `<button type="button" class="btn btn-sm btn-wax" data-merchant-get="${k}" style="flex:1;padding:3px 6px;font-size:0.7rem;" ${hasThree ? '' : 'disabled'}>3${giveMeta.icon} → +1${m.icon} ${m.label}</button>`;
            })
            .join('')}
        </div>
      </div>
    `
    : '';

  return `
    <div style="background:var(--parchment-bg);border:1px solid var(--parchment-edge);border-radius:5px;padding:5px 8px;margin-bottom:8px;">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;">
        <span style="font-family:var(--font-display);font-size:0.72rem;font-weight:700;color:var(--ink-mid);">
          ⚖ Royal Merchant (3 → 1)
        </span>
        <button type="button" id="btn-toggle-merchant" class="btn btn-sm" style="padding:1px 7px;font-size:0.68rem;">
          ${ui.merchantOpen ? 'Hide' : canAny ? 'Trade' : 'Open'}
        </button>
      </div>
      ${bodyHtml}
    </div>
  `;
}

function formatQueuedOrderLabel(order) {
  if (!order) return '';
  if (order.type === 'outpost') {
    const label = state.tiles[order.hexId]?.label || order.hexId;
    return `🏠 Outpost at ${label}`;
  }
  if (order.type === 'wall') {
    const label = state.tiles[order.hexId]?.label || order.hexId;
    const dirName = AXIAL_DIRS[order.edgeIndex]?.name || String(order.edgeIndex);
    return `🧱 Wall ${dirName} on ${label}`;
  }
  if (order.type === 'march') {
    const fromLabel = state.tiles[order.fromHexId]?.label || order.fromHexId;
    const toLabel = state.tiles[order.toHexId]?.label || order.toHexId;
    return `⚔ March ${fromLabel} → ${toLabel}`;
  }
  if (order.type === 'bombard') {
    const fromLabel = state.tiles[order.fromHexId]?.label || order.fromHexId;
    const toLabel = state.tiles[order.toHexId]?.label || order.toHexId;
    return `🏹 Bombard ${fromLabel} → ${toLabel}`;
  }
  return order.type;
}

function buildQueuedOrdersHtml(activePlayer) {
  if (state.phase !== 'playing' || !activePlayer) return '';
  const orders = activePlayer.queuedOrders || [];
  if (orders.length === 0) return '';

  const rowsHtml = orders
    .map((order) => {
      const desc = formatQueuedOrderLabel(order);
      return `
        <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;padding:3px 5px;border-radius:4px;background:rgba(255,252,242,0.75);border:1px solid var(--parchment-edge);font-size:0.8rem;">
          <span style="flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(desc)}</span>
          <button
            type="button"
            class="btn btn-sm"
            data-cancel-order="${escapeHtml(order.id)}"
            title="Cancel order &amp; refund any reserved resources"
            style="padding:1px 6px;font-size:0.7rem;line-height:1.2;"
            ${activePlayer.lockedInYear ? 'disabled' : ''}
          >✕</button>
        </div>
      `;
    })
    .join('');

  return `
    <div style="background:linear-gradient(135deg, #f6eedc 0%, #ede1c4 100%);border:1.5px solid var(--gold-accent);border-radius:6px;padding:6px 8px;margin-bottom:8px;">
      <div style="font-family:var(--font-display);font-size:0.73rem;font-weight:800;color:var(--wax-red);margin-bottom:5px;">
        📜 Queued Year ${state.year} Orders (${orders.length})
      </div>
      <div style="display:flex;flex-direction:column;gap:4px;">
        ${rowsHtml}
      </div>
    </div>
  `;
}

function bindInspectorWidgets(activePlayer) {
  dom.inspectorPanel.querySelectorAll('[data-cancel-order]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (!activePlayer || activePlayer.lockedInYear) return;
      const orderId = btn.getAttribute('data-cancel-order');
      const res = dispatchGameAction({ type: 'CANCEL_ORDER', orderId });
      if (!res.ok) {
        setStatus(res.error || 'Could not cancel queued order.', true);
      } else if (!res.pending) {
        const desc = formatQueuedOrderLabel(res.order);
        const refundNote = res.order?.cost ? ' (resources refunded)' : '';
        setStatus(`Cancelled ${desc}${refundNote}`);
      }
      if (!res.pending) renderAll();
      else renderPhaseBanner();
    });
  });

  dom.inspectorPanel.querySelector('#btn-dismiss-draft-note')?.addEventListener('click', () => {
    if (activePlayer) {
      ui.dismissedDraftNotePlayers.add(activePlayer.id);
      activePlayer.draftResultNote = null;
    }
    renderInspectorPanel();
  });

  dom.inspectorPanel.querySelectorAll('[data-tithe-res]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (!activePlayer || activePlayer.lockedInYear) return;
      const resType = btn.getAttribute('data-tithe-res');
      const res = dispatchGameAction({ type: 'CLAIM_TITHE', resource: resType });
      if (!res.ok) {
        setStatus(res.error, true);
      } else {
        const meta = RESOURCE_INFO[resType];
        setStatus(`Claimed Annual Capital Tithe: +1 ${meta.icon} ${meta.label}`);
      }
      if (!res.pending) renderAll();
      else renderPhaseBanner();
    });
  });

  dom.inspectorPanel.querySelector('#btn-toggle-merchant')?.addEventListener('click', () => {
    ui.merchantOpen = !ui.merchantOpen;
    renderInspectorPanel();
  });

  dom.inspectorPanel.querySelectorAll('[data-merchant-give]').forEach((btn) => {
    btn.addEventListener('click', () => {
      ui.merchantGive = btn.getAttribute('data-merchant-give');
      renderInspectorPanel();
    });
  });

  dom.inspectorPanel.querySelectorAll('[data-merchant-get]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (!activePlayer || activePlayer.lockedInYear) return;
      const getRes = btn.getAttribute('data-merchant-get');
      const giveRes = ui.merchantGive;
      const res = dispatchGameAction({
        type: 'MERCHANT_EXCHANGE',
        giveResource: giveRes,
        getResource: getRes,
      });
      if (!res.ok) {
        setStatus(res.error, true);
      } else {
        setStatus(
          `Merchant Exchange: 3${RESOURCE_INFO[giveRes].icon} → +1${RESOURCE_INFO[getRes].icon} ${RESOURCE_INFO[getRes].label}`
        );
      }
      if (!res.pending) renderAll();
      else renderPhaseBanner();
    });
  });
}

// ---------------- Right Side Panel: Hex Inspector ----------------
function renderInspectorPanel() {
  const isCurtained = Boolean(mode !== 'online' && state.awaitingHandoff && ui.activeModal !== 'lobby');
  const activePlayer = getViewerPlayer(state);
  const draftStep = getViewerDraftStep(activePlayer);

  dom.inspectorPanel.style.maxHeight = '62%';
  dom.inspectorPanel.style.overflowY = 'auto';

  if (isCurtained) {
    dom.inspectorPanel.innerHTML = `
      <div class="panel-title"><span>Hex Inspector</span></div>
      <div class="inspector-hint">Map sealed awaiting hand-off.</div>
    `;
    return;
  }

  if ((draftStep === 'rank' || draftStep === 'waiting') && activePlayer) {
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
          ? `<strong>${escapeHtml(card.label)}</strong> · ${escapeHtml(formatResourceSummary(card.resource))}${card.diceNumber != null ? ` · Roll ${card.diceNumber}` : ''}`
          : `<span style="color:var(--ink-muted);font-style:italic;">Click a scouted hex...</span>`;

        return `
          <div style="display:flex;align-items:center;gap:8px;padding:4px 6px;margin-bottom:4px;border-radius:4px;background:var(--parchment-bg);border:1px solid var(--parchment-edge);font-size:0.86rem;">
            <span style="display:inline-block;min-width:30px;text-align:center;font-family:var(--font-display);font-size:0.72rem;font-weight:800;padding:1px 5px;border-radius:4px;background:${slot.bg};color:${slot.fg};">${slot.label}</span>
            <span style="flex:1;min-width:0;">${summary}</span>
          </div>
        `;
      })
      .join('');

    if (draftStep === 'waiting') {
      dom.inspectorPanel.innerHTML = `
        <div class="panel-title">
          <span>Capital Priority</span>
          <span>Locked In</span>
        </div>
        <div>${slotsHtml}</div>
        <div class="inspector-hint" style="color:var(--food-color);font-weight:700;font-style:normal;">
          ✓ Your 3 Capital ranks are locked in — waiting for other Houses...
        </div>
      `;
      return;
    }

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

  const titheHtml = buildCapitalTitheHtml(activePlayer);
  const queuedOrdersHtml = buildQueuedOrdersHtml(activePlayer);
  const merchantHtml = buildMerchantWidgetHtml(activePlayer);

  const draftNoticeHtml =
    state.phase === 'playing' &&
    activePlayer &&
    activePlayer.draftResultNote &&
    !ui.dismissedDraftNotePlayers.has(activePlayer.id)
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

  const topWidgetsHtml = `${titheHtml}${queuedOrdersHtml}${draftNoticeHtml}${merchantHtml}`;

  const tile = ui.selectedHexId ? state.tiles[ui.selectedHexId] : null;
  if (!tile || !activePlayer) {
    let prompt = 'Click any hex on the map or an Intel Card below to inspect it.';
    if (state.phase === 'draft_scout') {
      prompt = 'Turn 0 Draft: Click 5 shrouded hexes on the map to chart your opening Intel.';
    }
    dom.inspectorPanel.innerHTML = `
      ${topWidgetsHtml}
      <div class="panel-title"><span>Hex Inspector</span></div>
      <div class="inspector-hint">${escapeHtml(prompt)}</div>
    `;
    bindInspectorWidgets(activePlayer);
    return;
  }

  const isOwned = tile.ownerId === activePlayer.id;
  const isNeutralOccupied = !tile.ownerId && tile.unitOwnerId === activePlayer.id;
  const isLiveSpy =
    hasSkill(activePlayer, 'scouting', 3) && activePlayer.liveSpyHexId === tile.id;
  const liveVision = hasLiveVision(state, activePlayer.id, tile.id);
  const isPassiveLiveVision = liveVision && !isOwned && !isNeutralOccupied;
  const isPlaying = state.phase === 'playing' && !activePlayer?.lockedInYear;
  const hasLiveSpySkill = hasSkill(activePlayer, 'scouting', 3);

  const liveSpyBtnHtml =
    isPlaying && hasLiveSpySkill && !isOwned
      ? `<button type="button" class="btn btn-sm${isLiveSpy ? '' : ' btn-gold'}" id="act-set-live-spy" ${isLiveSpy ? 'disabled' : ''} title="${isLiveSpy ? 'Your Live Spy is actively watching this hex' : 'Designate this hex as your Live Spy (Live Vision & auto-refreshes each Year)'}">${isLiveSpy ? '👁 Live Spy Active' : '👁 Set Live Spy Here'}</button>`
      : '';

  if (liveVision) {
    // Live vision: owned tile, troop-occupied neutral hex, Live Spy, or Watchtower-adjacent hex
    const rollText =
      tile.diceNumber != null
        ? `${tile.diceNumber}${tile.diceNumber === 7 ? ' ★ Prime' : ''}`
        : '—';
    const wallCount = getWallCount(tile.walls);
    const wallText = formatWallSummary(tile.walls);
    const totalUnits = getTotalUnits(tile.units);
    const units = tile.units || { infantry: 0, archers: 0, cavalry: 0, siege: 0 };
    const liveOwner = tile.ownerId ? getPlayerById(state, tile.ownerId) : null;
    const relicRow = tile.relic
      ? `<div style="grid-column:1 / -1;"><strong>Ruin:</strong> ${escapeHtml(tile.relic.name)} (${tile.relic.claimed ? 'Claimed' : 'Unclaimed'})</div>`
      : '';

    const hasConst1 = hasSkill(activePlayer, 'construction', 1);
    const hasConst2 = hasSkill(activePlayer, 'construction', 2);
    const hasWar1 = hasSkill(activePlayer, 'warfare', 1);
    const hasWar2 = hasSkill(activePlayer, 'warfare', 2);
    const hasWar3 = hasSkill(activePlayer, 'warfare', 3);
    const hasScoutBird = hasSkill(activePlayer, 'scouting', 1);
    const hasWideSweep = hasSkill(activePlayer, 'scouting', 2);

    const canRecruitInf = isPlaying && isOwned && canAfford(activePlayer.resources, UNIT_COSTS.infantry);
    const canRecruitArc =
      isPlaying && isOwned && hasWar1 && canAfford(activePlayer.resources, UNIT_COSTS.archers);
    const canRecruitCav =
      isPlaying && isOwned && hasWar2 && canAfford(activePlayer.resources, UNIT_COSTS.cavalry);
    const canRecruitSiege =
      isPlaying && isOwned && hasWar3 && canAfford(activePlayer.resources, UNIT_COSTS.siege);

    const { moveTargets, bombardTargets } = isPlaying
      ? getValidMarchTargets(state, activePlayer.id, tile.id)
      : { moveTargets: [], bombardTargets: [] };

    const hasFriendlyUnits = tile.unitOwnerId === activePlayer.id && totalUnits > 0;
    const canMarch = isPlaying && hasFriendlyUnits && !tile.movedThisYear && moveTargets.length > 0;
    const canBombard =
      isPlaying &&
      hasFriendlyUnits &&
      (units.archers || 0) > 0 &&
      !tile.bombardedThisYear &&
      bombardTargets.length > 0;

    const isMarchingFromHere = ui.actionMode === 'march' && ui.actionFromHexId === tile.id;
    const isBombardingFromHere = ui.actionMode === 'bombard' && ui.actionFromHexId === tile.id;
    const isWallEditingHere = isOwned && ui.wallEditHexId === tile.id;

    const canUpgradeCity = isOwned && tile.building === 'outpost';
    const canBuildCityNow =
      isPlaying &&
      canUpgradeCity &&
      hasConst2 &&
      canAfford(activePlayer.resources, BUILD_COSTS.city);

    const canBuildWallNow =
      isPlaying &&
      isOwned &&
      wallCount < 6 &&
      hasConst1 &&
      canAfford(activePlayer.resources, BUILD_COSTS.wallEdge);

    const canBuildOutpostOnNeutral =
      isPlaying &&
      !tile.ownerId &&
      (!tile.unitOwnerId || tile.unitOwnerId === activePlayer.id) &&
      Boolean(activePlayer.intelCards[tile.id]) &&
      isAdjacentToOwned(tile, activePlayer.id);
    const canAffordOutpostHere = canAfford(activePlayer.resources, BUILD_COSTS.outpost);

    const occupiedNoticeHtml = isNeutralOccupied
      ? `
        <div style="background:#f5ebd4;border:1px solid var(--gold-accent);border-radius:5px;padding:6px 8px;margin-bottom:8px;font-size:0.82rem;line-height:1.35;color:var(--ink-dark);">
          ⚔ Occupied by your troops (not harvesting — build an Outpost to claim &amp; harvest +1)
        </div>
      `
      : isLiveSpy
      ? `
        <div style="background:#e6fffa;border:1px solid #2c7a7b;border-radius:5px;padding:6px 8px;margin-bottom:8px;font-size:0.82rem;line-height:1.35;color:#1d4e4f;">
          👁 Active Live Spy — real-time vision &amp; auto-refreshes its Intel Card every Year.
        </div>
      `
      : isPassiveLiveVision
      ? `
        <div style="background:#f5ebd4;border:1px solid var(--parchment-edge);border-radius:5px;padding:6px 8px;margin-bottom:8px;font-size:0.82rem;line-height:1.35;color:var(--ink-dark);">
          🔭 Watchtower Border Vision — adjacent to your realm; stays live automatically.
        </div>
      `
      : '';

    const passiveScoutCheck =
      isPlaying && isPassiveLiveVision ? canScoutHex(state, activePlayer.id, tile.id) : null;
    let passiveScoutBtnHtml = '';
    if (passiveScoutCheck && passiveScoutCheck.mode === 'bird' && hasScoutBird && hasWideSweep) {
      passiveScoutBtnHtml = `<button type="button" class="btn btn-sm btn-gold" id="act-scout-hex" ${passiveScoutCheck.ok ? '' : 'disabled'} title="${escapeHtml(passiveScoutCheck.error || 'Wide Sweep (3-hex vertex triangle): reveal this hex + 2 mutually adjacent hexes')}">🦅 Wide Sweep (${passiveScoutCheck.cost}🌾)</button>`;
    }

    const compassHtml =
      isPlaying && isWallEditingHere
        ? `
          <div style="margin-top:6px;padding:6px 7px;border-radius:5px;background:var(--parchment-bg);border:1px solid var(--gold-accent);">
            <div style="font-family:var(--font-display);font-size:0.7rem;color:var(--ink-mid);margin-bottom:5px;">
              Click glowing SVG edge or pick compass side to queue Wall (1🪨):
            </div>
            <div style="display:grid;grid-template-columns:repeat(6, 1fr);gap:4px;">
              ${AXIAL_DIRS.map((d, idx) => {
                const built = Boolean(tile.walls?.[idx]);
                const queued = (activePlayer.queuedOrders || []).some(
                  (o) => o.type === 'wall' && o.hexId === tile.id && o.edgeIndex === idx
                );
                const disabled =
                  built || queued || !canAfford(activePlayer.resources, BUILD_COSTS.wallEdge);
                const label = built ? '🧱' : queued ? '📜' : d.name;
                return `<button type="button" class="btn btn-sm${built || queued ? '' : ' btn-gold'}" data-wall-edge="${idx}" style="padding:3px 2px;font-size:0.68rem;" ${disabled ? 'disabled' : ''}>${label}</button>`;
              }).join('')}
            </div>
          </div>
        `
        : '';

    const hints = [];
    if (isPlaying && isOwned) {
      if (wallCount < 6 && !hasConst1) {
        hints.push('Unlock Stone Walls (Construction T1).');
      }
      if (canUpgradeCity && !hasConst2) {
        hints.push('Unlock Cities (Construction T2).');
      }
      if (!hasWar1) {
        hints.push('Warfare T1 unlocks Archers.');
      } else if (!hasWar2) {
        hints.push('Warfare T2 unlocks Cavalry.');
      } else if (!hasWar3) {
        hints.push('Warfare T3 unlocks Siege Machines.');
      }
    } else if (isPlaying && isNeutralOccupied && !canBuildOutpostOnNeutral) {
      hints.push('Build an Outpost adjacent to this hex to claim & harvest it.');
    }

    const isOutpostQueuedHere = (activePlayer.queuedOrders || []).some(
      (o) => o.type === 'outpost' && o.hexId === tile.id
    );
    const actionsHtml = isPlaying
      ? isOwned
        ? `
          <div class="inspector-actions">
            <button type="button" class="btn btn-sm btn-gold" data-recruit="infantry" ${canRecruitInf ? '' : 'disabled'}>
              +1 🛡 Infantry (2🌾)
            </button>
            <button type="button" class="btn btn-sm btn-gold" data-recruit="archers" ${canRecruitArc ? '' : 'disabled'} title="${hasWar1 ? 'Archers can bombard over walls' : 'Unlock Archers (Warfare T1)'}">
              +1 🏹 Archers (1🌾 1🪵)${hasWar1 ? '' : ' 🔒'}
            </button>
            <button type="button" class="btn btn-sm btn-gold" data-recruit="cavalry" ${canRecruitCav ? '' : 'disabled'} title="${hasWar2 ? 'Cavalry march 2 hexes & flank' : 'Unlock Cavalry (Warfare T2)'}">
              +1 🐎 Cavalry (2🌾 1🪵)${hasWar2 ? '' : ' 🔒'}
            </button>
            <button type="button" class="btn btn-sm btn-gold" data-recruit="siege" ${canRecruitSiege ? '' : 'disabled'} title="${hasWar3 ? 'Siege Machines smash through enemy Hard-Block Walls' : 'Unlock Siege Machine (Warfare T3)'}">
              +1 ⚙ Siege (2🪵 2🪨)${hasWar3 ? '' : ' 🔒'}
            </button>
          </div>

          <div class="inspector-actions">
            <button type="button" class="btn btn-sm btn-wax${isMarchingFromHere ? ' btn-active' : ''}" id="act-march" ${canMarch || isMarchingFromHere ? '' : 'disabled'}>
              ${isMarchingFromHere ? 'Cancel March' : '⚔ Queue March'}
            </button>
            <button type="button" class="btn btn-sm btn-wax${isBombardingFromHere ? ' btn-active' : ''}" id="act-bombard" ${canBombard || isBombardingFromHere ? '' : 'disabled'} title="Archers fire over walls at adjacent enemy hexes">
              ${isBombardingFromHere ? 'Cancel Volley' : '🏹 Queue Bombard'}
            </button>
            ${
              canUpgradeCity
                ? `<button type="button" class="btn btn-sm" id="act-city" ${canBuildCityNow ? '' : 'disabled'} title="${hasConst2 ? 'Upgrade to a City (2 yield on roll)' : 'Unlock Cities (Construction T2)'}">🏰 Upgrade ${tile.isCapital ? 'Capital' : 'Outpost'} to City (2🪵 2🪨)${hasConst2 ? '' : ' 🔒'}</button>`
                : ''
            }
            ${
              wallCount < 6
                ? `<button type="button" class="btn btn-sm${isWallEditingHere ? ' btn-gold btn-active' : ''}" id="act-wall-edge" ${canBuildWallNow || isWallEditingHere ? '' : 'disabled'} title="${hasConst1 ? 'Queue a directional hard-block Stone Wall (1 Stone)' : 'Unlock Stone Walls (Construction T1)'}">${isWallEditingHere ? 'Done Walling' : `🧱 Queue Wall Edge (1🪨)${hasConst1 ? '' : ' 🔒'}`}</button>`
                : ''
            }
          </div>
          ${compassHtml}
          ${hints.length > 0 ? `<div class="inspector-hint">${escapeHtml(hints.join(' '))}</div>` : ''}
        `
        : isNeutralOccupied
        ? `
          <div class="inspector-actions">
            <button type="button" class="btn btn-sm btn-wax${isMarchingFromHere ? ' btn-active' : ''}" id="act-march" ${canMarch || isMarchingFromHere ? '' : 'disabled'}>
              ${isMarchingFromHere ? 'Cancel March' : '⚔ Queue March'}
            </button>
            <button type="button" class="btn btn-sm btn-wax${isBombardingFromHere ? ' btn-active' : ''}" id="act-bombard" ${canBombard || isBombardingFromHere ? '' : 'disabled'} title="Archers fire over walls at adjacent enemy hexes">
              ${isBombardingFromHere ? 'Cancel Volley' : '🏹 Queue Bombard'}
            </button>
            ${
              canBuildOutpostOnNeutral
                ? `<button type="button" class="btn btn-sm btn-gold" id="act-build-outpost" ${canAffordOutpostHere && !isOutpostQueuedHere ? '' : 'disabled'}>${isOutpostQueuedHere ? '📜 Outpost Queued' : '🏠 Queue Outpost (1🌾 1🪵)'}</button>`
                : ''
            }
            ${liveSpyBtnHtml}
          </div>
          ${hints.length > 0 ? `<div class="inspector-hint">${escapeHtml(hints.join(' '))}</div>` : ''}
        `
        : `
          <div class="inspector-actions">
            ${
              canBuildOutpostOnNeutral
                ? `<button type="button" class="btn btn-sm btn-wax" id="act-build-outpost" ${canAffordOutpostHere && !isOutpostQueuedHere ? '' : 'disabled'}>${isOutpostQueuedHere ? '📜 Outpost Queued' : '🏠 Queue Outpost (1🌾 1🪵)'}</button>`
                : ''
            }
            ${passiveScoutBtnHtml}
            ${liveSpyBtnHtml}
          </div>
        `
      : '';

    const statusTags = [];
    if (tile.movedThisYear && tile.unitOwnerId === activePlayer.id) statusTags.push('Marched');
    if (tile.bombardedThisYear && tile.unitOwnerId === activePlayer.id) statusTags.push('Fired');
    const unitStatusSuffix = statusTags.length > 0 ? ` (${statusTags.join(', ')})` : '';

    const visionBadgeText = isOwned
      ? 'Owned · Live'
      : isNeutralOccupied
      ? 'Occupied · Live'
      : isLiveSpy
      ? '👁 Live Spy · Live'
      : '🔭 Watchtower · Live';
    const visionBadgeColor = isOwned || isNeutralOccupied
      ? activePlayer.color
      : isLiveSpy
      ? '#2c7a7b'
      : 'var(--ink-mid)';

    const houseRowHtml = isPassiveLiveVision
      ? `<div><strong>House:</strong> ${escapeHtml(liveOwner ? liveOwner.name : 'Unclaimed')}</div>`
      : '';

    dom.inspectorPanel.innerHTML = `
      ${topWidgetsHtml}
      <div class="panel-title">
        <span>Hex ${escapeHtml(tile.label)}</span>
        <span style="color:${escapeHtml(visionBadgeColor)};">${visionBadgeText}</span>
      </div>
      ${occupiedNoticeHtml}
      <div class="inspector-meta">
        <div><strong>Terrain:</strong> ${escapeHtml(formatResourceSummary(tile.resource))}</div>
        <div><strong>Roll:</strong> ${escapeHtml(rollText)}</div>
        ${houseRowHtml}
        <div><strong>Settlement:</strong> ${escapeHtml(formatBuildingLabel(tile.building, tile.isCapital))}</div>
        <div><strong>Walls:</strong> 🧱 ${escapeHtml(wallText)}</div>
        <div style="grid-column:1 / -1;">
          <strong>Units:</strong> 🛡 ${units.infantry || 0} · 🏹 ${units.archers || 0} · 🐎 ${units.cavalry || 0} · ⚙ ${units.siege || 0}${escapeHtml(unitStatusSuffix)}
        </div>
        ${relicRow}
      </div>
      ${actionsHtml}
    `;
    bindInspectorWidgets(activePlayer);

    dom.inspectorPanel.querySelector('#act-set-live-spy')?.addEventListener('click', () => {
      const res = dispatchGameAction({ type: 'SET_LIVE_SPY', hexId: tile.id });
      if (!res.ok) setStatus(res.error, true);
      else if (!res.pending) setStatus(`👁 Live Spy positioned on ${res.label}!`);
      if (!res.pending) renderAll();
      else renderPhaseBanner();
    });

    dom.inspectorPanel.querySelector('#act-scout-hex')?.addEventListener('click', () => {
      const res = dispatchGameAction({ type: 'SCOUT_HEX', hexId: tile.id });
      if (!res.ok) {
        setStatus(res.error, true);
      } else {
        ui.scoutMode = false;
        if (!res.pending) setStatus(`Charted ${res.revealedLabels.join(', ')}`);
      }
      if (!res.pending) renderAll();
      else renderPhaseBanner();
    });

    dom.inspectorPanel.querySelectorAll('[data-recruit]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const unitType = btn.getAttribute('data-recruit');
        const res = dispatchGameAction({ type: 'RECRUIT_UNIT', hexId: tile.id, unitType });
        if (!res.ok) setStatus(res.error, true);
        else clearStatus();
        if (!res.pending) renderAll();
        else renderPhaseBanner();
      });
    });

    dom.inspectorPanel.querySelector('#act-march')?.addEventListener('click', () => {
      const wasActive = ui.actionMode === 'march' && ui.actionFromHexId === tile.id;
      clearBoardModes();
      if (!wasActive) {
        ui.actionMode = 'march';
        ui.actionFromHexId = tile.id;
      }
      clearStatus();
      renderTopBar();
      renderPhaseBanner();
      renderBoard();
      renderInspectorPanel();
    });

    dom.inspectorPanel.querySelector('#act-bombard')?.addEventListener('click', () => {
      const wasActive = ui.actionMode === 'bombard' && ui.actionFromHexId === tile.id;
      clearBoardModes();
      if (!wasActive) {
        ui.actionMode = 'bombard';
        ui.actionFromHexId = tile.id;
      }
      clearStatus();
      renderTopBar();
      renderPhaseBanner();
      renderBoard();
      renderInspectorPanel();
    });

    dom.inspectorPanel.querySelector('#act-city')?.addEventListener('click', () => {
      const res = dispatchGameAction({ type: 'BUILD_CITY', hexId: tile.id });
      if (!res.ok) setStatus(res.error, true);
      else clearStatus();
      if (!res.pending) renderAll();
      else renderPhaseBanner();
    });

    dom.inspectorPanel.querySelector('#act-build-outpost')?.addEventListener('click', () => {
      const res = dispatchGameAction({ type: 'QUEUE_OUTPOST', hexId: tile.id });
      if (!res.ok) {
        setStatus(res.error, true);
      } else {
        ui.outpostMode = false;
        setStatus(`Queued Outpost at ${tile.label} (1🌾 1🪵 reserved)`);
      }
      if (!res.pending) renderAll();
      else renderPhaseBanner();
    });

    dom.inspectorPanel.querySelector('#act-wall-edge')?.addEventListener('click', () => {
      const wasActive = ui.wallEditHexId === tile.id;
      clearBoardModes();
      if (!wasActive) {
        ui.wallEditHexId = tile.id;
      }
      clearStatus();
      renderTopBar();
      renderPhaseBanner();
      renderBoard();
      renderInspectorPanel();
    });

    dom.inspectorPanel.querySelectorAll('[data-wall-edge]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const edgeIdx = Number(btn.getAttribute('data-wall-edge'));
        handleSelectWallEdge(tile.id, edgeIdx);
      });
    });
    return;
  }

  // Unowned hex: STRICT Fog of War — read ONLY from activePlayer.intelCards[tile.id]
  const card = activePlayer.intelCards[tile.id] || null;
  const scoutCheck = isPlaying ? canScoutHex(state, activePlayer.id, tile.id) : null;
  const hasScoutBird = hasSkill(activePlayer, 'scouting', 1);
  const hasWideSweep = hasSkill(activePlayer, 'scouting', 2);

  let scoutBtnHtml = '';
  let scoutLockHintHtml = '';
  if (isPlaying && scoutCheck) {
    if (scoutCheck.mode === 'foot') {
      scoutBtnHtml = `<button type="button" class="btn btn-sm btn-gold" id="act-scout-hex" ${scoutCheck.ok ? '' : 'disabled'} title="${escapeHtml(scoutCheck.error || 'Send an On-Foot Scout to this adjacent hex')}">🥾 On-Foot Scout (${scoutCheck.cost}🌾)</button>`;
    } else if (scoutCheck.mode === 'bird' && hasScoutBird) {
      const birdLabel = hasWideSweep
        ? `🦅 Wide Sweep (${scoutCheck.cost}🌾)`
        : `🦅 Send Scout Bird (${scoutCheck.cost}🌾)`;
      const birdTitle = hasWideSweep
        ? 'Wide Sweep (3-hex vertex triangle): reveal this hex + 2 mutually adjacent hexes'
        : 'Dispatch a Scout Bird to this distant hex';
      scoutBtnHtml = `<button type="button" class="btn btn-sm btn-gold" id="act-scout-hex" ${scoutCheck.ok ? '' : 'disabled'} title="${escapeHtml(scoutCheck.error || birdTitle)}">${birdLabel}</button>`;
    } else {
      scoutBtnHtml = `<button type="button" class="btn btn-sm btn-gold" id="act-scout-hex" disabled title="Unlock Scout Bird (Scouting T1) to scout distant hexes">🦅 Scout Bird (${scoutCheck.cost}🌾) 🔒</button>`;
      scoutLockHintHtml = `<div class="inspector-hint">Unlock Scout Bird (Scouting T1) to scout distant hexes</div>`;
    }
  }

  // Outpost eligibility: revealed neutral hex adjacent to owned territory
  const canBuildOutpostHere =
    isPlaying &&
    Boolean(card) &&
    !tile.ownerId &&
    (!tile.unitOwnerId || tile.unitOwnerId === activePlayer.id) &&
    isAdjacentToOwned(tile, activePlayer.id);
  const canAffordOutpost = canAfford(activePlayer.resources, BUILD_COSTS.outpost);
  const isOutpostQueuedHere = (activePlayer.queuedOrders || []).some(
    (o) => o.type === 'outpost' && o.hexId === tile.id
  );

  const actionBtnsHtml = isPlaying
    ? `
      <div class="inspector-actions">
        ${
          canBuildOutpostHere
            ? `<button type="button" class="btn btn-sm btn-wax" id="act-build-outpost" ${canAffordOutpost && !isOutpostQueuedHere ? '' : 'disabled'}>${isOutpostQueuedHere ? '📜 Outpost Queued' : '🏠 Queue Outpost (1🌾 1🪵)'}</button>`
            : ''
        }
        ${scoutBtnHtml}
        ${liveSpyBtnHtml}
      </div>
      ${scoutLockHintHtml}
    `
    : '';

  if (card) {
    const isStale = card.observedYear < state.year;
    const snapOwner = card.ownerId ? getPlayerById(state, card.ownerId) : null;
    const snapUnitOwner = card.unitOwnerId ? getPlayerById(state, card.unitOwnerId) : null;
    const totalSnapUnits = getTotalUnits(card.units);
    const rollText =
      card.diceNumber != null
        ? `${card.diceNumber}${card.diceNumber === 7 ? ' ★ Prime' : ''}`
        : '—';
    const observedHouseHtml = snapOwner
      ? `<div style="grid-column:1 / -1;"><strong>Observed House:</strong> <span class="player-dot" style="background:${escapeHtml(snapOwner.color)};vertical-align:middle;"></span>${escapeHtml(snapOwner.name)}${card.isCapital || card.building ? ` · ${escapeHtml(formatBuildingLabel(card.building, card.isCapital))}` : ''}</div>`
      : `<div><strong>Observed House:</strong> Unclaimed</div><div><strong>Settlement:</strong> ${escapeHtml(formatBuildingLabel(card.building, card.isCapital))}</div>`;
    const observedTroopsHtml =
      totalSnapUnits > 0
        ? `<div style="grid-column:1 / -1;"><strong>Observed Troops:</strong> ${snapUnitOwner ? `<span class="player-dot" style="background:${escapeHtml(snapUnitOwner.color)};vertical-align:middle;"></span>${escapeHtml(snapUnitOwner.name)} · ` : ''}${escapeHtml(formatUnitsSummary(card.units))}</div>`
        : `<div><strong>Observed Troops:</strong> None</div>`;
    const relicRow = card.relic
      ? `<div style="grid-column:1 / -1;"><strong>Ruin:</strong> ${escapeHtml(card.relic.name)} (${card.relic.claimed ? 'Claimed' : 'Unclaimed'})</div>`
      : '';

    dom.inspectorPanel.innerHTML = `
      ${topWidgetsHtml}
      <div class="panel-title">
        <span>Hex ${escapeHtml(card.label)}</span>
        <span>Intel Card</span>
      </div>
      <div class="inspector-snapshot-tag${isStale ? ' stale' : ''}">
        Snapshot from Year ${card.observedYear}${isStale ? ' · Stale' : ' · Fresh'}
      </div>
      <div class="inspector-meta">
        <div><strong>Terrain:</strong> ${escapeHtml(formatResourceSummary(card.resource))}</div>
        <div><strong>Roll:</strong> ${escapeHtml(rollText)}</div>
        ${observedHouseHtml}
        <div><strong>Walls:</strong> 🧱 ${escapeHtml(formatWallSummary(card.walls))}</div>
        ${observedTroopsHtml}
        ${relicRow}
      </div>
      ${actionBtnsHtml}
    `;
  } else {
    dom.inspectorPanel.innerHTML = `
      ${topWidgetsHtml}
      <div class="panel-title">
        <span>Hex ${escapeHtml(tile.label)}</span>
        <span>Shrouded</span>
      </div>
      <div style="font-weight:700;color:var(--ink-mid);margin-bottom:4px;">Uncharted Fog</div>
      <div class="inspector-hint" style="margin-top:0;">
        No cartographer's record exists for ${escapeHtml(tile.label)}. Scout it or march troops into it to chart it.
      </div>
      ${actionBtnsHtml}
    `;
  }
  bindInspectorWidgets(activePlayer);

  dom.inspectorPanel.querySelector('#act-build-outpost')?.addEventListener('click', () => {
    const res = dispatchGameAction({ type: 'QUEUE_OUTPOST', hexId: tile.id });
    if (!res.ok) {
      setStatus(res.error, true);
    } else {
      ui.outpostMode = false;
      setStatus(`Queued Outpost at ${tile.label} (1🌾 1🪵 reserved)`);
    }
    if (!res.pending) renderAll();
    else renderPhaseBanner();
  });

  dom.inspectorPanel.querySelector('#act-scout-hex')?.addEventListener('click', () => {
    const res = dispatchGameAction({ type: 'SCOUT_HEX', hexId: tile.id });
    if (!res.ok) {
      setStatus(res.error, true);
    } else {
      ui.scoutMode = false;
      if (!res.pending) setStatus(`Charted ${res.revealedLabels.join(', ')}`);
    }
    if (!res.pending) renderAll();
    else renderPhaseBanner();
  });

  dom.inspectorPanel.querySelector('#act-set-live-spy')?.addEventListener('click', () => {
    const res = dispatchGameAction({ type: 'SET_LIVE_SPY', hexId: tile.id });
    if (!res.ok) {
      setStatus(res.error, true);
    } else if (!res.pending) {
      setStatus(`👁 Live Spy positioned on ${res.label}!`);
    }
    if (!res.pending) renderAll();
    else renderPhaseBanner();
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
  if (mode !== 'online' && state.awaitingHandoff) return;
  const viewer = getViewerPlayer(state);
  if (!viewer) return;

  const draftStep = getViewerDraftStep(viewer);
  if (draftStep === 'waiting') {
    ui.selectedHexId = hexId;
    renderAll();
    return;
  }

  if (draftStep === 'scout') {
    const res = dispatchGameAction({ type: 'DRAFT_SCOUT', hexId });
    if (!res.ok) {
      setStatus(res.error, true);
    } else {
      ui.selectedHexId = hexId;
      clearStatus();
    }
    if (!res.pending) renderAll();
    else renderPhaseBanner();
    return;
  }

  if (draftStep === 'rank') {
    const res = dispatchGameAction({ type: 'TOGGLE_CAPITAL_RANK', hexId });
    if (!res.ok) {
      setStatus(res.error, true);
    } else {
      ui.selectedHexId = hexId;
      clearStatus();
    }
    if (!res.pending) renderAll();
    else renderPhaseBanner();
    return;
  }

  if (state.phase === 'playing') {
    if (ui.scoutMode && !viewer.lockedInYear) {
      const res = dispatchGameAction({ type: 'SCOUT_HEX', hexId });
      if (!res.ok) {
        setStatus(res.error, true);
      } else {
        ui.scoutMode = false;
        ui.selectedHexId = hexId;
        if (!res.pending) setStatus(`Charted ${res.revealedLabels.join(', ')}`);
      }
      if (!res.pending) renderAll();
      else renderPhaseBanner();
      return;
    }

    if (ui.outpostMode && !viewer.lockedInYear) {
      const outpostTargets = getOutpostTargetIds();
      if (outpostTargets.includes(hexId)) {
        const res = dispatchGameAction({ type: 'QUEUE_OUTPOST', hexId });
        ui.outpostMode = false;
        if (!res.ok) {
          setStatus(res.error, true);
        } else {
          ui.selectedHexId = hexId;
          setStatus(`Queued Outpost at ${state.tiles[hexId]?.label || hexId} (1🌾 1🪵 reserved)`);
        }
        if (!res.pending) renderAll();
        else renderPhaseBanner();
        return;
      }
      ui.outpostMode = false;
    }

    if (ui.actionMode === 'march' && ui.actionFromHexId && !viewer.lockedInYear) {
      const { moveTargets } = getActiveActionTargets();
      if (moveTargets.includes(hexId)) {
        const fromHexId = ui.actionFromHexId;
        const res = dispatchGameAction({ type: 'QUEUE_MARCH', fromHexId, toHexId: hexId });
        ui.actionMode = null;
        ui.actionFromHexId = null;
        if (!res.ok) {
          setStatus(res.error, true);
        } else {
          ui.selectedHexId = fromHexId;
          const fromLabel = state.tiles[fromHexId]?.label || fromHexId;
          const toLabel = state.tiles[hexId]?.label || hexId;
          setStatus(`Queued March: ${fromLabel} → ${toLabel}`);
        }
        if (!res.pending) renderAll();
        else renderPhaseBanner();
        return;
      }
      ui.actionMode = null;
      ui.actionFromHexId = null;
    }

    if (ui.actionMode === 'bombard' && ui.actionFromHexId && !viewer.lockedInYear) {
      const { bombardTargets } = getActiveActionTargets();
      if (bombardTargets.includes(hexId)) {
        const fromHexId = ui.actionFromHexId;
        const res = dispatchGameAction({ type: 'QUEUE_BOMBARD', fromHexId, toHexId: hexId });
        ui.actionMode = null;
        ui.actionFromHexId = null;
        if (!res.ok) {
          setStatus(res.error, true);
        } else {
          ui.selectedHexId = fromHexId;
          const fromLabel = state.tiles[fromHexId]?.label || fromHexId;
          const toLabel = state.tiles[hexId]?.label || hexId;
          setStatus(`Queued Bombard: ${fromLabel} → ${toLabel}`);
        }
        if (!res.pending) renderAll();
        else renderPhaseBanner();
        return;
      }
      ui.actionMode = null;
      ui.actionFromHexId = null;
    }

    if (ui.wallEditHexId && ui.wallEditHexId !== hexId) {
      ui.wallEditHexId = null;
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
  const client = getOnlineClient();
  const savedSession = client.getSavedSession();
  const isOnlineTab = ui.lobbyTab === 'online';

  const tabsHtml = `
    <div class="lobby-tabs" role="tablist" aria-label="Match Mode">
      <button
        type="button"
        role="tab"
        aria-selected="${isOnlineTab}"
        class="lobby-tab${isOnlineTab ? ' active' : ''}"
        id="lobby-tab-online"
      >Online Multiplayer</button>
      <button
        type="button"
        role="tab"
        aria-selected="${!isOnlineTab}"
        class="lobby-tab${!isOnlineTab ? ' active' : ''}"
        id="lobby-tab-local"
      >Local Hotseat</button>
    </div>
  `;

  let bodyContentHtml = '';

  if (!isOnlineTab) {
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

    bodyContentHtml = `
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

      <div class="lobby-footer">
        ${
          ui.hasStartedMatch
            ? `<button type="button" class="btn" id="lobby-cancel-bottom">Cancel</button>`
            : ''
        }
        <button type="button" class="btn btn-wax" id="lobby-start">Begin Year ${START_YEAR}</button>
      </div>
    `;
  } else if (roomInfo && !roomInfo.started) {
    const seats = Array.isArray(roomInfo.seats) ? roomInfo.seats : [];
    const maxPlayers = Number(roomInfo.maxPlayers) || 4;
    const isHost = roomInfo.yourPlayerId === roomInfo.hostPlayerId;
    const canStart = seats.length >= 2;

    const seatRows = [];
    for (let i = 0; i < maxPlayers; i++) {
      const seat = seats[i];
      if (seat) {
        const isYou = seat.playerId === roomInfo.yourPlayerId;
        const isSeatHost = seat.playerId === roomInfo.hostPlayerId;
        const statusClass = seat.connected === false ? 'disconnected' : 'connected';
        const statusLabel = seat.connected === false ? 'Offline' : 'Connected';
        seatRows.push(`
          <div class="seat-row">
            <span class="seat-identity">
              <span class="seat-status-dot ${statusClass}" title="${statusLabel}"></span>
              <span class="seat-crest" style="background:${escapeHtml(seat.color || '#8c2620')};"></span>
              <strong>${escapeHtml(seat.name || seat.houseName || 'Player')}</strong>
              ${seat.houseName && seat.name && seat.houseName !== seat.name ? `<span style="color:var(--ink-muted);font-size:0.84rem;">(${escapeHtml(seat.houseName)})</span>` : ''}
            </span>
            <span class="seat-meta">
              ${isSeatHost ? '<span class="seat-badge">Host</span>' : ''}
              ${isYou ? '<span class="seat-badge">You</span>' : ''}
            </span>
          </div>
        `);
      } else {
        seatRows.push(`
          <div class="seat-row is-empty">
            <span>Waiting for player...</span>
            <span class="seat-meta">Seat ${i + 1}</span>
          </div>
        `);
      }
    }

    bodyContentHtml = `
      ${ui.lobbyError ? `<div class="lobby-error">${escapeHtml(ui.lobbyError)}</div>` : ''}

      <div class="room-code-banner">
        <div style="font-family:var(--font-display);font-size:0.74rem;letter-spacing:0.12em;text-transform:uppercase;color:#dfd0b0;">
          Room Code
        </div>
        <div class="room-code-row">
          <span class="room-code-pill" id="room-code-value">${escapeHtml(roomInfo.roomCode)}</span>
          <button type="button" class="btn btn-gold btn-sm" id="btn-copy-room-code">
            ${ui.copiedRoomCode ? '✓ Copied' : 'Copy Code'}
          </button>
        </div>
        <div class="room-code-hint">
          Open another browser tab or share this URL with friends to join!
        </div>
      </div>

      <div class="lobby-section">
        <div class="lobby-section-label">Waiting Room (${seats.length}/${maxPlayers} Houses)</div>
        <div class="seat-list">${seatRows.join('')}</div>
      </div>

      <div class="lobby-footer" style="justify-content:space-between;align-items:center;">
        <button type="button" class="btn" id="btn-leave-room">Leave Room</button>
        ${
          isHost
            ? `<button type="button" class="btn btn-wax" id="btn-start-online-match" ${canStart ? '' : 'disabled'}>Start Match</button>`
            : `<span class="waiting-host-note">Waiting for host to start...</span>`
        }
      </div>
    `;
  } else if (roomInfo && roomInfo.started) {
    const seats = Array.isArray(roomInfo.seats) ? roomInfo.seats : [];
    const seatRows = seats
      .map((seat) => {
        const isYou = seat.playerId === roomInfo.yourPlayerId;
        const statusClass = seat.connected === false ? 'disconnected' : 'connected';
        return `
          <div class="seat-row">
            <span class="seat-identity">
              <span class="seat-status-dot ${statusClass}"></span>
              <span class="seat-crest" style="background:${escapeHtml(seat.color || '#8c2620')};"></span>
              <strong>${escapeHtml(seat.name || seat.houseName || 'Player')}</strong>
            </span>
            <span class="seat-meta">
              ${isYou ? '<span class="seat-badge">You</span>' : ''}
            </span>
          </div>
        `;
      })
      .join('');

    bodyContentHtml = `
      <div class="room-code-banner">
        <div style="font-family:var(--font-display);font-size:0.74rem;letter-spacing:0.12em;text-transform:uppercase;color:#dfd0b0;">
          Active Online Room
        </div>
        <div class="room-code-row">
          <span class="room-code-pill">${escapeHtml(roomInfo.roomCode)}</span>
          <button type="button" class="btn btn-gold btn-sm" id="btn-copy-room-code">
            ${ui.copiedRoomCode ? '✓ Copied' : 'Copy Code'}
          </button>
        </div>
      </div>

      <div class="lobby-section">
        <div class="lobby-section-label">Connected Houses</div>
        <div class="seat-list">${seatRows}</div>
      </div>

      <div class="lobby-footer" style="justify-content:space-between;">
        <button type="button" class="btn" id="btn-leave-room">Leave Room</button>
        <button type="button" class="btn btn-wax" id="lobby-cancel-bottom">Return to Match</button>
      </div>
    `;
  } else {
    const maxPlayerBtns = [2, 3, 4]
      .map(
        (n) => `
          <button
            type="button"
            class="btn btn-sm${ui.lobbyOnlineMaxPlayers === n ? ' btn-gold btn-active' : ''}"
            data-online-max="${n}"
          >${n}P</button>
        `
      )
      .join('');

    const rejoinHtml = savedSession
      ? `
        <div class="lobby-rejoin-banner">
          <span>Previous session found for Room <strong>${escapeHtml(savedSession.roomCode)}</strong></span>
          <button type="button" class="btn btn-gold btn-sm" id="btn-rejoin-room">
            Rejoin Room ${escapeHtml(savedSession.roomCode)}
          </button>
        </div>
      `
      : '';

    bodyContentHtml = `
      ${ui.lobbyError ? `<div class="lobby-error">${escapeHtml(ui.lobbyError)}</div>` : ''}
      ${rejoinHtml}

      <div class="lobby-section">
        <label class="lobby-section-label" for="lobby-player-name" style="display:block;">Player Name</label>
        <input
          type="text"
          id="lobby-player-name"
          class="lobby-input"
          maxlength="24"
          placeholder="Enter your name..."
          value="${escapeHtml(ui.lobbyPlayerName)}"
        />
      </div>

      <div class="lobby-online-grid">
        <div class="lobby-card">
          <div class="lobby-card-title">Create Room</div>
          <div class="lobby-btn-row">${maxPlayerBtns}</div>
          <button type="button" class="btn btn-wax" id="btn-create-room" style="margin-top:auto;">
            Create Online Room
          </button>
        </div>

        <div class="lobby-card">
          <div class="lobby-card-title">Join Room</div>
          <input
            type="text"
            id="lobby-join-code"
            class="lobby-input lobby-input-code"
            maxlength="4"
            placeholder="K9X2"
            value="${escapeHtml(ui.lobbyJoinCode)}"
            aria-label="4-letter Room Code"
          />
          <button type="button" class="btn btn-gold" id="btn-join-room" style="margin-top:auto;">
            Join Room
          </button>
        </div>
      </div>
    `;
  }

  dom.modalRoot.innerHTML = `
    <div class="modal-dialog lobby-dialog" role="dialog" aria-modal="true" aria-label="New Match Setup">
      <div class="modal-header">
        <span>1459</span>
        <div style="display:flex;align-items:center;gap:8px;">
          <button type="button" class="btn btn-dark btn-sm" id="lobby-how-to-play">? How to Play</button>
          ${
            ui.hasStartedMatch
              ? `<button type="button" class="btn btn-dark btn-sm" id="lobby-cancel">Resume</button>`
              : ''
          }
        </div>
      </div>
      <div class="modal-body">
        ${tabsHtml}
        ${bodyContentHtml}
      </div>
    </div>
  `;

  dom.modalRoot.querySelector('#lobby-tab-local')?.addEventListener('click', () => {
    ui.lobbyTab = 'local';
    ui.lobbyError = '';
    renderLobbyModal();
  });

  dom.modalRoot.querySelector('#lobby-tab-online')?.addEventListener('click', () => {
    ui.lobbyTab = 'online';
    ui.lobbyError = '';
    renderLobbyModal();
  });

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

  dom.modalRoot.querySelector('#lobby-how-to-play')?.addEventListener('click', () => {
    openRulesModal();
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

  // Online Lobby bindings
  dom.modalRoot.querySelector('#lobby-player-name')?.addEventListener('input', (e) => {
    ui.lobbyPlayerName = e.target.value;
  });

  dom.modalRoot.querySelector('#lobby-join-code')?.addEventListener('input', (e) => {
    const cleaned = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);
    ui.lobbyJoinCode = cleaned;
    if (e.target.value !== cleaned) {
      e.target.value = cleaned;
    }
  });

  dom.modalRoot.querySelectorAll('[data-online-max]').forEach((btn) => {
    btn.addEventListener('click', () => {
      ui.lobbyOnlineMaxPlayers = Number(btn.getAttribute('data-online-max')) || 4;
      renderLobbyModal();
    });
  });

  dom.modalRoot.querySelector('#btn-create-room')?.addEventListener('click', () => {
    const playerName = (ui.lobbyPlayerName || '').trim();
    if (!playerName) {
      ui.lobbyError = 'Please enter your name first.';
      renderLobbyModal();
      dom.modalRoot.querySelector('#lobby-player-name')?.focus();
      return;
    }
    ui.lobbyPlayerName = playerName;
    ui.lobbyError = '';
    client.createRoom(playerName, ui.lobbyOnlineMaxPlayers).catch((err) => {
      ui.lobbyError = err?.message || 'Could not connect to multiplayer server.';
      renderLobbyModal();
    });
  });

  dom.modalRoot.querySelector('#btn-join-room')?.addEventListener('click', () => {
    const playerName = (ui.lobbyPlayerName || '').trim();
    if (!playerName) {
      ui.lobbyError = 'Please enter your name first.';
      renderLobbyModal();
      dom.modalRoot.querySelector('#lobby-player-name')?.focus();
      return;
    }
    const code = (ui.lobbyJoinCode || '').trim().toUpperCase();
    if (code.length !== 4) {
      ui.lobbyError = 'Enter a 4-letter Room Code to join.';
      renderLobbyModal();
      return;
    }
    ui.lobbyPlayerName = playerName;
    ui.lobbyError = '';
    client.joinRoom(code, playerName).catch((err) => {
      ui.lobbyError = err?.message || 'Could not join online room.';
      renderLobbyModal();
    });
  });

  dom.modalRoot.querySelector('#btn-rejoin-room')?.addEventListener('click', () => {
    if (!savedSession) return;
    ui.lobbyError = '';
    const name = (ui.lobbyPlayerName || '').trim() || savedSession.playerName || 'Cartographer';
    client.joinRoom(savedSession.roomCode, name, savedSession.sessionToken).catch((err) => {
      ui.lobbyError = err?.message || 'Could not rejoin saved room.';
      renderLobbyModal();
    });
  });

  dom.modalRoot.querySelector('#btn-copy-room-code')?.addEventListener('click', () => {
    if (!roomInfo?.roomCode) return;
    const code = roomInfo.roomCode;
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      navigator.clipboard.writeText(code).catch(() => {});
    }
    ui.copiedRoomCode = true;
    renderLobbyModal();
    setTimeout(() => {
      ui.copiedRoomCode = false;
      if (ui.activeModal === 'lobby') renderLobbyModal();
    }, 1800);
  });

  dom.modalRoot.querySelector('#btn-start-online-match')?.addEventListener('click', () => {
    ui.lobbyError = '';
    client.startMatch();
  });

  dom.modalRoot.querySelector('#btn-leave-room')?.addEventListener('click', () => {
    handleLeaveOnlineRoom();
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
  const territoryCount = winner
    ? typeof winner.ownedCount === 'number'
      ? winner.ownedCount
      : getOwnedTiles(state, winner.id).length
    : 0;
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
  const viewer = getViewerPlayer(state);

  if (ui.activeModal === 'lobby') {
    dom.modalRoot.classList.remove('hidden');
    renderLobbyModal();
    return;
  }

  if (ui.activeModal === 'rules') {
    dom.modalRoot.classList.remove('hidden');
    renderRulesModal(dom.modalRoot, {
      onClose: () => {
        closeRulesModal();
      },
    });
    return;
  }

  if (mode !== 'online' && state.awaitingHandoff) {
    dom.modalRoot.classList.remove('hidden');
    renderHandoffCurtain();
    return;
  }

  if (ui.activeModal === 'victory') {
    dom.modalRoot.classList.remove('hidden');
    renderVictoryModal();
    return;
  }

  if (ui.activeModal === 'trade' && viewer) {
    dom.modalRoot.classList.remove('hidden');
    renderTradeModal(
      dom.modalRoot,
      state,
      { viewerPlayerId: viewer.id },
      {
        onProposeTrade: (offer) => {
          const res = dispatchGameAction({ type: 'PROPOSE_TRADE', offer });
          if (res.ok && !res.pending) {
            renderTopBar();
            renderChroniclePanel();
          }
          return res;
        },
        onRespondTrade: (tradeId, accept) => {
          const res = dispatchGameAction({ type: 'RESPOND_TRADE', tradeId, accept });
          if (res.ok && !res.pending) {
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

  if (ui.activeModal === 'skill' && viewer) {
    dom.modalRoot.classList.remove('hidden');
    renderSkillTreeModal(
      dom.modalRoot,
      state,
      { viewerPlayerId: viewer.id },
      {
        onUnlockSkill: (branchId) => {
          const res = dispatchGameAction({ type: 'UNLOCK_SKILL', branchId });
          if (res.ok && !res.pending) {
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
  if (ui.activeModal === 'rules') {
    closeRulesModal();
  } else if (ui.activeModal === 'trade' || ui.activeModal === 'skill') {
    ui.activeModal = null;
    renderTopBar();
    renderModal();
  }
});

window.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  if (ui.activeModal === 'rules') {
    closeRulesModal();
  } else if (ui.activeModal === 'trade' || ui.activeModal === 'skill') {
    ui.activeModal = null;
    renderTopBar();
    renderModal();
  } else if (ui.activeModal === 'lobby' && ui.hasStartedMatch) {
    ui.activeModal = null;
    renderModal();
  } else if (ui.scoutMode || ui.outpostMode || ui.actionMode || ui.wallEditHexId) {
    clearBoardModes();
    renderTopBar();
    renderPhaseBanner();
    renderBoard();
    renderInspectorPanel();
  }
});

// ---------------- Boot ----------------
renderAll();
