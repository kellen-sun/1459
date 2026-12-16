const RESOURCE_META = [
  { key: 'food', label: 'Food', icon: '🌾' },
  { key: 'wood', label: 'Wood', icon: '🪵' },
  { key: 'stone', label: 'Stone', icon: '🪨' },
];

const RESOURCE_ICONS = {
  food: '🌾',
  wood: '🪵',
  stone: '🪨',
  none: '·',
};

const MAX_REQUEST_RESOURCE = 20;

const draftState = {
  viewerPlayerId: null,
  toPlayerId: null,
  offerIntelIds: new Set(),
  requestIntelIds: new Set(),
  offerResources: { food: 0, wood: 0, stone: 0 },
  requestResources: { food: 0, wood: 0, stone: 0 },
  feedback: null, // { type: 'success' | 'error', text: string }
};

function resetDraft(viewerPlayerId) {
  draftState.viewerPlayerId = viewerPlayerId;
  draftState.toPlayerId = null;
  draftState.offerIntelIds.clear();
  draftState.requestIntelIds.clear();
  draftState.offerResources = { food: 0, wood: 0, stone: 0 };
  draftState.requestResources = { food: 0, wood: 0, stone: 0 };
  draftState.feedback = null;
}

function resetDraftSelectionOnly() {
  draftState.offerIntelIds.clear();
  draftState.requestIntelIds.clear();
  draftState.offerResources = { food: 0, wood: 0, stone: 0 };
  draftState.requestResources = { food: 0, wood: 0, stone: 0 };
}

function getPlayer(state, playerId) {
  return state.players.find((p) => p.id === playerId) || null;
}

function formatResourcesSummary(res) {
  if (!res) return '';
  const parts = [];
  for (const { key, label, icon } of RESOURCE_META) {
    const val = res[key] || 0;
    if (val > 0) parts.push(`${icon} ${val} ${label}`);
  }
  return parts.join(', ');
}

function formatIntelMetaList(metaList) {
  if (!metaList || metaList.length === 0) return '';
  return metaList.map((m) => `${m.label} (Yr ${m.observedYear})`).join(', ');
}

function formatTradeSideSummary(resources, intelMeta) {
  const parts = [];
  const resStr = formatResourcesSummary(resources);
  const intelStr = formatIntelMetaList(intelMeta);
  if (resStr) parts.push(resStr);
  if (intelStr) parts.push(`Intel: ${intelStr}`);
  return parts.length > 0 ? parts.join(' + ') : 'Nothing';
}

function formatPrivateIntelHint(card) {
  const icon = RESOURCE_ICONS[card.resource] || '·';
  const roll = card.diceNumber ? String(card.diceNumber) : '—';
  const relicTag = card.relic ? ' ✦' : '';
  if (card.resource === 'none') {
    return `Barren${relicTag}`;
  }
  return `${icon}${roll}${relicTag}`;
}

function sortIntelCards(intelCardsMap) {
  return Object.values(intelCardsMap || {}).sort((a, b) =>
    a.label.localeCompare(b.label, undefined, { numeric: true })
  );
}

function createHouseBadge(player) {
  const span = document.createElement('span');
  span.style.display = 'inline-flex';
  span.style.alignItems = 'center';
  span.style.fontWeight = '700';

  const dot = document.createElement('span');
  dot.className = 'player-dot';
  dot.style.backgroundColor = player ? player.color : '#888';

  const name = document.createTextNode(player ? player.name : 'Unknown House');
  span.appendChild(dot);
  span.appendChild(name);
  return span;
}

function buildResourceSteppers(values, maxValues, onChange) {
  const wrap = document.createElement('div');
  for (const { key, label, icon } of RESOURCE_META) {
    const row = document.createElement('div');
    row.className = 'res-stepper';

    const left = document.createElement('span');
    const maxVal = maxValues ? maxValues[key] ?? 0 : MAX_REQUEST_RESOURCE;
    left.textContent = maxValues
      ? `${icon} ${label} (have ${maxVal})`
      : `${icon} ${label}`;

    const controls = document.createElement('div');
    controls.className = 'res-stepper-controls';

    const decBtn = document.createElement('button');
    decBtn.type = 'button';
    decBtn.className = 'btn btn-sm';
    decBtn.textContent = '-';
    decBtn.disabled = (values[key] || 0) <= 0;
    decBtn.addEventListener('click', () => {
      onChange(key, Math.max(0, (values[key] || 0) - 1));
    });

    const valSpan = document.createElement('span');
    valSpan.style.minWidth = '20px';
    valSpan.style.textAlign = 'center';
    valSpan.style.fontWeight = '700';
    valSpan.textContent = String(values[key] || 0);

    const incBtn = document.createElement('button');
    incBtn.type = 'button';
    incBtn.className = 'btn btn-sm';
    incBtn.textContent = '+';
    incBtn.disabled = (values[key] || 0) >= maxVal;
    incBtn.addEventListener('click', () => {
      onChange(key, Math.min(maxVal, (values[key] || 0) + 1));
    });

    controls.appendChild(decBtn);
    controls.appendChild(valSpan);
    controls.appendChild(incBtn);

    row.appendChild(left);
    row.appendChild(controls);
    wrap.appendChild(row);
  }
  return wrap;
}

export function renderTradeModal(container, state, viewOptions, callbacks) {
  const viewerPlayerId = viewOptions?.viewerPlayerId;
  const viewer = getPlayer(state, viewerPlayerId);
  if (!viewer) {
    container.innerHTML = '';
    return;
  }

  if (draftState.viewerPlayerId !== viewerPlayerId) {
    resetDraft(viewerPlayerId);
  }

  const rivals = state.players.filter((p) => p.id !== viewerPlayerId && !p.eliminated);
  if (!draftState.toPlayerId || !rivals.some((r) => r.id === draftState.toPlayerId)) {
    draftState.toPlayerId = rivals.length > 0 ? rivals[0].id : null;
    draftState.requestIntelIds.clear();
  }

  const targetPlayer = draftState.toPlayerId ? getPlayer(state, draftState.toPlayerId) : null;

  // Clamp offer resources and prune stale intel selections
  for (const { key } of RESOURCE_META) {
    const cap = viewer.resources[key] || 0;
    if (draftState.offerResources[key] > cap) {
      draftState.offerResources[key] = cap;
    }
  }
  for (const hexId of Array.from(draftState.offerIntelIds)) {
    if (!viewer.intelCards[hexId]) draftState.offerIntelIds.delete(hexId);
  }
  if (targetPlayer) {
    for (const hexId of Array.from(draftState.requestIntelIds)) {
      if (!targetPlayer.intelCards[hexId]) draftState.requestIntelIds.delete(hexId);
    }
  } else {
    draftState.requestIntelIds.clear();
  }

  const rerender = () => renderTradeModal(container, state, viewOptions, callbacks);

  container.innerHTML = '';

  const dialog = document.createElement('div');
  dialog.className = 'modal-dialog';

  // Header
  const header = document.createElement('div');
  header.className = 'modal-header';

  const title = document.createElement('span');
  title.textContent = "Cartographer's Trade Ledger";

  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'btn btn-dark btn-sm';
  closeBtn.textContent = 'Close';
  closeBtn.addEventListener('click', () => {
    callbacks?.onClose?.();
  });

  header.appendChild(title);
  header.appendChild(closeBtn);
  dialog.appendChild(header);

  // Body
  const body = document.createElement('div');
  body.className = 'modal-body';

  // =========================================================================
  // Section 1: Incoming Sealed Dispatches (+ Outgoing Pending Dispatches)
  // =========================================================================
  const incomingSection = document.createElement('div');
  incomingSection.style.marginBottom = '16px';

  const incomingHeading = document.createElement('div');
  incomingHeading.className = 'trade-section-label';
  incomingHeading.textContent = 'Incoming Sealed Dispatches';
  incomingSection.appendChild(incomingHeading);

  const incomingTrades = (state.pendingTrades || []).filter(
    (tr) => tr.toPlayerId === viewerPlayerId
  );

  if (incomingTrades.length === 0) {
    const emptyMsg = document.createElement('div');
    emptyMsg.style.fontSize = '0.88rem';
    emptyMsg.style.color = 'var(--ink-muted)';
    emptyMsg.style.fontStyle = 'italic';
    emptyMsg.style.marginBottom = '8px';
    emptyMsg.textContent = 'No sealed trade dispatches awaiting your seal.';
    incomingSection.appendChild(emptyMsg);
  } else {
    for (const trade of incomingTrades) {
      const sender = getPlayer(state, trade.fromPlayerId);
      const card = document.createElement('div');
      card.className = 'trade-box';
      card.style.marginBottom = '8px';

      const topRow = document.createElement('div');
      topRow.style.display = 'flex';
      topRow.style.justifyContent = 'space-between';
      topRow.style.alignItems = 'center';
      topRow.style.marginBottom = '6px';

      const fromWrap = document.createElement('div');
      fromWrap.appendChild(createHouseBadge(sender));
      const yearSpan = document.createElement('span');
      yearSpan.style.marginLeft = '8px';
      yearSpan.style.fontSize = '0.82rem';
      yearSpan.style.color = 'var(--ink-muted)';
      yearSpan.textContent = `Sent Yr ${trade.createdYear}`;
      fromWrap.appendChild(yearSpan);

      const actionWrap = document.createElement('div');
      actionWrap.style.display = 'flex';
      actionWrap.style.gap = '6px';

      const acceptBtn = document.createElement('button');
      acceptBtn.type = 'button';
      acceptBtn.className = 'btn btn-wax btn-sm';
      acceptBtn.textContent = 'Accept Deal';
      acceptBtn.addEventListener('click', () => {
        const res = callbacks?.onRespondTrade?.(trade.id, true);
        if (res && res.ok) {
          draftState.feedback = {
            type: 'success',
            text: `Truthful trade sealed with ${sender ? sender.name : 'rival'}!`,
          };
        } else {
          draftState.feedback = {
            type: 'error',
            text: res?.error || 'Could not accept trade dispatch.',
          };
        }
        rerender();
      });

      const declineBtn = document.createElement('button');
      declineBtn.type = 'button';
      declineBtn.className = 'btn btn-sm';
      declineBtn.textContent = 'Decline';
      declineBtn.addEventListener('click', () => {
        const res = callbacks?.onRespondTrade?.(trade.id, false);
        if (res && res.ok) {
          draftState.feedback = {
            type: 'success',
            text: `Declined dispatch from ${sender ? sender.name : 'rival'}.`,
          };
        } else {
          draftState.feedback = {
            type: 'error',
            text: res?.error || 'Could not decline trade dispatch.',
          };
        }
        rerender();
      });

      actionWrap.appendChild(acceptBtn);
      actionWrap.appendChild(declineBtn);

      topRow.appendChild(fromWrap);
      topRow.appendChild(actionWrap);
      card.appendChild(topRow);

      // Strictly show coordinate & year only for offered Intel Cards (never reveal contents)
      const offerLine = document.createElement('div');
      offerLine.style.fontSize = '0.88rem';
      offerLine.style.marginBottom = '3px';
      const offerStrong = document.createElement('strong');
      offerStrong.textContent = 'They Offer: ';
      offerLine.appendChild(offerStrong);
      offerLine.appendChild(
        document.createTextNode(
          formatTradeSideSummary(trade.offerResources, trade.offerIntelMeta)
        )
      );

      const reqLine = document.createElement('div');
      reqLine.style.fontSize = '0.88rem';
      const reqStrong = document.createElement('strong');
      reqStrong.textContent = 'They Request: ';
      reqLine.appendChild(reqStrong);
      reqLine.appendChild(
        document.createTextNode(
          formatTradeSideSummary(trade.requestResources, trade.requestIntelMeta)
        )
      );

      card.appendChild(offerLine);
      card.appendChild(reqLine);
      incomingSection.appendChild(card);
    }
  }

  // Outgoing Pending Dispatches
  const outgoingTrades = (state.pendingTrades || []).filter(
    (tr) => tr.fromPlayerId === viewerPlayerId
  );
  if (outgoingTrades.length > 0) {
    const outHeading = document.createElement('div');
    outHeading.className = 'trade-section-label';
    outHeading.style.marginTop = '10px';
    outHeading.textContent = 'Outgoing Dispatches';
    incomingSection.appendChild(outHeading);

    for (const trade of outgoingTrades) {
      const recipient = getPlayer(state, trade.toPlayerId);
      const row = document.createElement('div');
      row.style.display = 'flex';
      row.style.justifyContent = 'space-between';
      row.style.alignItems = 'center';
      row.style.gap = '8px';
      row.style.padding = '6px 10px';
      row.style.marginBottom = '5px';
      row.style.borderRadius = '4px';
      row.style.background = 'var(--parchment-bg)';
      row.style.border = '1px solid var(--parchment-edge)';
      row.style.fontSize = '0.84rem';

      const info = document.createElement('div');
      info.appendChild(document.createTextNode('To '));
      info.appendChild(createHouseBadge(recipient));
      info.appendChild(
        document.createTextNode(
          ` (Yr ${trade.createdYear}) — Offer: ${formatTradeSideSummary(
            trade.offerResources,
            trade.offerIntelMeta
          )} | Ask: ${formatTradeSideSummary(
            trade.requestResources,
            trade.requestIntelMeta
          )}`
        )
      );

      const statusBadge = document.createElement('span');
      statusBadge.style.whiteSpace = 'nowrap';
      statusBadge.style.fontSize = '0.76rem';
      statusBadge.style.fontStyle = 'italic';
      statusBadge.style.color = 'var(--ink-muted)';
      statusBadge.textContent = 'Awaiting their turn';

      row.appendChild(info);
      row.appendChild(statusBadge);
      incomingSection.appendChild(row);
    }
  }

  body.appendChild(incomingSection);

  // =========================================================================
  // Section 2: Propose New Truthful Trade
  // =========================================================================
  const proposeSection = document.createElement('div');
  proposeSection.style.borderTop = '1px solid var(--parchment-dark)';
  proposeSection.style.paddingTop = '12px';

  const proposeHeading = document.createElement('div');
  proposeHeading.className = 'trade-section-label';
  proposeHeading.textContent = 'Propose New Truthful Trade';
  proposeSection.appendChild(proposeHeading);

  if (rivals.length === 0) {
    const noRivals = document.createElement('div');
    noRivals.style.fontSize = '0.9rem';
    noRivals.style.color = 'var(--ink-muted)';
    noRivals.textContent = 'No active rival Houses available for trade.';
    proposeSection.appendChild(noRivals);
  } else {
    // Target House Selector
    const selectorRow = document.createElement('div');
    selectorRow.style.display = 'flex';
    selectorRow.style.alignItems = 'center';
    selectorRow.style.gap = '10px';
    selectorRow.style.marginBottom = '12px';

    const selectorLabel = document.createElement('label');
    selectorLabel.style.fontWeight = '700';
    selectorLabel.style.fontSize = '0.9rem';
    selectorLabel.textContent = 'Trade Partner:';
    selectorLabel.htmlFor = 'trade-target-select';

    const select = document.createElement('select');
    select.id = 'trade-target-select';
    select.style.padding = '5px 10px';
    select.style.borderRadius = '4px';
    select.style.border = '1px solid var(--parchment-edge)';
    select.style.background = 'var(--parchment-light)';
    select.style.fontFamily = 'var(--font-body)';
    select.style.fontSize = '0.92rem';
    select.style.color = 'var(--ink-dark)';

    for (const rival of rivals) {
      const opt = document.createElement('option');
      opt.value = rival.id;
      opt.textContent = rival.name;
      if (rival.id === draftState.toPlayerId) opt.selected = true;
      select.appendChild(opt);
    }

    select.addEventListener('change', (e) => {
      draftState.toPlayerId = e.target.value;
      draftState.requestIntelIds.clear();
      draftState.feedback = null;
      rerender();
    });

    selectorRow.appendChild(selectorLabel);
    selectorRow.appendChild(select);
    if (targetPlayer) {
      const dot = document.createElement('span');
      dot.className = 'player-dot';
      dot.style.backgroundColor = targetPlayer.color;
      selectorRow.appendChild(dot);
    }
    proposeSection.appendChild(selectorRow);

    // Two-column .trade-layout
    const layout = document.createElement('div');
    layout.className = 'trade-layout';

    // Left Column: You Offer
    const offerBox = document.createElement('div');
    offerBox.className = 'trade-box';

    const offerTitle = document.createElement('div');
    offerTitle.className = 'trade-section-label';
    offerTitle.textContent = 'You Offer';
    offerBox.appendChild(offerTitle);

    const ownIntelLabel = document.createElement('div');
    ownIntelLabel.style.fontSize = '0.8rem';
    ownIntelLabel.style.color = 'var(--ink-muted)';
    ownIntelLabel.style.marginBottom = '5px';
    ownIntelLabel.textContent = 'Your Intel Cards (private hints visible only to you):';
    offerBox.appendChild(ownIntelLabel);

    const ownChipList = document.createElement('div');
    ownChipList.className = 'trade-chip-list';
    const ownCards = sortIntelCards(viewer.intelCards);

    if (ownCards.length === 0) {
      const empty = document.createElement('span');
      empty.style.fontSize = '0.82rem';
      empty.style.color = 'var(--ink-muted)';
      empty.style.fontStyle = 'italic';
      empty.textContent = 'No Intel Cards in hand.';
      ownChipList.appendChild(empty);
    } else {
      for (const card of ownCards) {
        const chip = document.createElement('button');
        chip.type = 'button';
        chip.className =
          'trade-chip' + (draftState.offerIntelIds.has(card.hexId) ? ' selected' : '');
        chip.textContent = `${card.label} (${card.observedYear}) · ${formatPrivateIntelHint(card)}`;
        chip.addEventListener('click', () => {
          if (draftState.offerIntelIds.has(card.hexId)) {
            draftState.offerIntelIds.delete(card.hexId);
          } else {
            draftState.offerIntelIds.add(card.hexId);
          }
          draftState.feedback = null;
          rerender();
        });
        ownChipList.appendChild(chip);
      }
    }
    offerBox.appendChild(ownChipList);

    offerBox.appendChild(
      buildResourceSteppers(draftState.offerResources, viewer.resources, (key, val) => {
        draftState.offerResources[key] = val;
        draftState.feedback = null;
        rerender();
      })
    );

    // Right Column: You Request
    const requestBox = document.createElement('div');
    requestBox.className = 'trade-box';

    const requestTitle = document.createElement('div');
    requestTitle.className = 'trade-section-label';
    requestTitle.textContent = `You Request from ${targetPlayer ? targetPlayer.name : 'Rival'}`;
    requestBox.appendChild(requestTitle);

    const targetIntelLabel = document.createElement('div');
    targetIntelLabel.style.fontSize = '0.8rem';
    targetIntelLabel.style.color = 'var(--ink-muted)';
    targetIntelLabel.style.marginBottom = '5px';
    targetIntelLabel.textContent = 'Their Sealed Intel Cards (contents hidden until traded):';
    requestBox.appendChild(targetIntelLabel);

    const targetChipList = document.createElement('div');
    targetChipList.className = 'trade-chip-list';
    const targetCards = targetPlayer ? sortIntelCards(targetPlayer.intelCards) : [];

    if (targetCards.length === 0) {
      const empty = document.createElement('span');
      empty.style.fontSize = '0.82rem';
      empty.style.color = 'var(--ink-muted)';
      empty.style.fontStyle = 'italic';
      empty.textContent = 'They hold no Intel Cards.';
      targetChipList.appendChild(empty);
    } else {
      for (const card of targetCards) {
        const chip = document.createElement('button');
        chip.type = 'button';
        chip.className =
          'trade-chip' + (draftState.requestIntelIds.has(card.hexId) ? ' selected' : '');
        // STRICTLY Coordinate (Yr YYYY) — never reveal contents of rival Intel Cards
        chip.textContent = `${card.label} (Yr ${card.observedYear})`;
        chip.addEventListener('click', () => {
          if (draftState.requestIntelIds.has(card.hexId)) {
            draftState.requestIntelIds.delete(card.hexId);
          } else {
            draftState.requestIntelIds.add(card.hexId);
          }
          draftState.feedback = null;
          rerender();
        });
        targetChipList.appendChild(chip);
      }
    }
    requestBox.appendChild(targetChipList);

    requestBox.appendChild(
      buildResourceSteppers(draftState.requestResources, null, (key, val) => {
        draftState.requestResources[key] = val;
        draftState.feedback = null;
        rerender();
      })
    );

    layout.appendChild(offerBox);
    layout.appendChild(requestBox);
    proposeSection.appendChild(layout);

    // Submit Row
    const submitRow = document.createElement('div');
    submitRow.style.display = 'flex';
    submitRow.style.justifyContent = 'flex-end';
    submitRow.style.marginTop = '12px';

    const sendBtn = document.createElement('button');
    sendBtn.type = 'button';
    sendBtn.className = 'btn btn-gold';
    sendBtn.textContent = 'Seal & Send Dispatch';
    sendBtn.addEventListener('click', () => {
      const offer = {
        fromPlayerId: viewerPlayerId,
        toPlayerId: draftState.toPlayerId,
        offerIntelIds: Array.from(draftState.offerIntelIds),
        requestIntelIds: Array.from(draftState.requestIntelIds),
        offerResources: { ...draftState.offerResources },
        requestResources: { ...draftState.requestResources },
      };
      const res = callbacks?.onProposeTrade?.(offer);
      if (res && res.ok) {
        resetDraftSelectionOnly();
        draftState.feedback = {
          type: 'success',
          text: `Sealed dispatch sent to ${targetPlayer ? targetPlayer.name : 'rival'}. Awaiting their turn.`,
        };
      } else {
        draftState.feedback = {
          type: 'error',
          text: res?.error || 'Could not send trade dispatch.',
        };
      }
      rerender();
    });

    submitRow.appendChild(sendBtn);
    proposeSection.appendChild(submitRow);
  }

  // Feedback banner
  if (draftState.feedback) {
    const feedbackEl = document.createElement('div');
    feedbackEl.className = 'trade-feedback';
    if (draftState.feedback.type === 'error') {
      feedbackEl.style.borderColor = 'var(--wax-red)';
      feedbackEl.style.color = 'var(--wax-red)';
    }
    feedbackEl.textContent = draftState.feedback.text;
    proposeSection.appendChild(feedbackEl);
  }

  body.appendChild(proposeSection);
  dialog.appendChild(body);
  container.appendChild(dialog);
}
