import {
  BRANCH_LIST,
  hasSkill,
  getNextTierNode,
  canAfford,
} from '../engine/skillTree.js';
import { getActivePlayer, getPlayerById } from '../engine/gameEngine.js';

const RESOURCE_META = [
  { key: 'food', label: 'Food', icon: '🌾', color: 'var(--food-color)' },
  { key: 'wood', label: 'Wood', icon: '🪵', color: 'var(--wood-color)' },
  { key: 'stone', label: 'Stone', icon: '🪨', color: 'var(--stone-color)' },
];

const BRANCH_ICONS = {
  economy: '🌾',
  fortification: '🧱',
  warfare: '⚔',
  falconry: '🦅',
};

function escapeHtml(text) {
  return String(text ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function renderCostBadges(cost) {
  const parts = RESOURCE_META.filter((r) => (cost?.[r.key] || 0) > 0).map(
    (r) =>
      `<span style="display:inline-flex;align-items:center;gap:3px;font-weight:700;color:${r.color};">${r.icon} ${cost[r.key]} ${r.label}</span>`
  );
  return parts.join('<span style="color:var(--ink-muted);margin:0 4px;">·</span>');
}

/**
 * Renders the 4-branch Complementary Skill Tree & Relics modal into `container`.
 *
 * @param {HTMLElement} container
 * @param {object} state
 * @param {{ viewerPlayerId?: string }} viewOptions
 * @param {{ onUnlockSkill?: (branchId: string) => { ok: boolean, error?: string }, onClose?: () => void }} callbacks
 */
export function renderSkillTreeModal(container, state, viewOptions = {}, callbacks = {}) {
  if (!container || !state) return;

  const player =
    (viewOptions?.viewerPlayerId && getPlayerById(state, viewOptions.viewerPlayerId)) ||
    getActivePlayer(state);

  if (!player) {
    container.innerHTML = '';
    return;
  }

  const isPlaying = state.phase === 'playing';
  const relicsClaimed = Array.isArray(player.relicsClaimed) ? player.relicsClaimed : [];

  const stockpileHtml = RESOURCE_META.map(
    (r) => `
      <span style="display:inline-flex;align-items:center;gap:5px;padding:3px 9px;border-radius:4px;background:var(--parchment-light);border:1px solid var(--parchment-edge);font-weight:700;font-size:0.9rem;color:${r.color};">
        <span>${r.icon}</span>
        <span>${player.resources?.[r.key] ?? 0}</span>
        <span style="font-size:0.76rem;color:var(--ink-mid);text-transform:uppercase;letter-spacing:0.04em;">${r.label}</span>
      </span>
    `
  ).join('');

  const branchesHtml = BRANCH_LIST.map((branch) => {
    const branchIcon = BRANCH_ICONS[branch.id] || '✦';
    const relicClaimed =
      relicsClaimed.includes(branch.relicName) || relicsClaimed.includes(branch.relicId);
    const nextNode = getNextTierNode(player, branch.id);

    const relicBadgeHtml = relicClaimed
      ? `<span style="display:inline-flex;align-items:center;gap:4px;padding:3px 8px;border-radius:12px;font-family:var(--font-body);font-size:0.76rem;font-weight:700;background:linear-gradient(135deg, rgba(107,59,130,0.16), rgba(224,176,67,0.22));color:var(--relic-purple);border:1px solid var(--gold-accent);white-space:nowrap;">✦ ${escapeHtml(branch.relicName)} Claimed</span>`
      : `<span style="display:inline-flex;align-items:center;padding:2px 8px;border-radius:12px;font-family:var(--font-body);font-size:0.74rem;font-weight:600;background:rgba(120,99,77,0.1);color:var(--ink-muted);border:1px solid var(--parchment-edge);white-space:nowrap;">Relic: ${escapeHtml(branch.relicName)}</span>`;

    const tiersHtml = branch.tiers
      .map((tier) => {
        const unlocked = hasSkill(player, branch.id, tier.tier);
        const isNext = !unlocked && nextNode && nextNode.id === tier.id;
        const affordable = canAfford(player.resources, tier.cost);
        const canUnlock = isNext && isPlaying && affordable;

        let actionHtml = '';
        if (unlocked) {
          actionHtml = `<span style="display:inline-flex;align-items:center;gap:4px;padding:3px 8px;border-radius:4px;background:rgba(79,122,56,0.14);color:var(--food-color);font-family:var(--font-display);font-size:0.72rem;font-weight:700;letter-spacing:0.04em;white-space:nowrap;">✓ Unlocked</span>`;
        } else if (isNext) {
          actionHtml = `<button type="button" class="btn btn-gold btn-sm" data-unlock-branch="${escapeHtml(branch.id)}" ${canUnlock ? '' : 'disabled'}>Unlock</button>`;
        } else {
          actionHtml = `<span style="font-size:0.78rem;color:var(--ink-muted);font-style:italic;white-space:nowrap;">Locked</span>`;
        }

        return `
          <div class="skill-tier${unlocked ? ' unlocked' : ''}">
            <div style="min-width:0;flex:1;">
              <div class="skill-tier-name">Tier ${tier.tier} · ${escapeHtml(tier.name)}</div>
              <div class="skill-tier-desc">${escapeHtml(tier.desc)}</div>
              <div style="margin-top:4px;font-size:0.78rem;display:flex;align-items:center;flex-wrap:wrap;gap:2px;">
                <span style="color:var(--ink-muted);margin-right:4px;">Cost:</span>
                ${renderCostBadges(tier.cost)}
              </div>
            </div>
            <div style="flex:0 0 auto;margin-left:6px;">
              ${actionHtml}
            </div>
          </div>
        `;
      })
      .join('');

    return `
      <section class="skill-branch" data-branch-id="${escapeHtml(branch.id)}">
        <div class="skill-branch-header" style="gap:8px;flex-wrap:wrap;align-items:flex-start;">
          <div>
            <div style="display:inline-flex;align-items:center;gap:6px;font-weight:700;color:var(--ink-dark);">
              <span aria-hidden="true">${branchIcon}</span>
              <span>${escapeHtml(branch.name)}</span>
            </div>
            <div style="font-family:var(--font-body);font-size:0.78rem;color:var(--ink-muted);margin-top:1px;">Costs: ${escapeHtml(branch.costTheme)}</div>
          </div>
          ${relicBadgeHtml}
        </div>
        ${tiersHtml}
      </section>
    `;
  }).join('');

  container.innerHTML = `
    <div class="modal-dialog" role="dialog" aria-modal="true" aria-label="Royal Academy — Complementary Skill Tree">
      <div class="modal-header">
        <span>Royal Academy — Complementary Skill Tree</span>
        <button type="button" class="btn btn-dark btn-sm" data-modal-close>Close</button>
      </div>
      <div class="modal-body">
        <div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px;padding:10px 12px;margin-bottom:14px;background:var(--parchment-bg);border:1px solid var(--parchment-edge);border-radius:6px;">
          <div style="display:flex;align-items:center;flex-wrap:wrap;gap:8px;">
            <span style="display:inline-flex;align-items:center;font-family:var(--font-display);font-size:0.8rem;font-weight:700;color:var(--ink-dark);margin-right:4px;">
              <span class="player-dot" style="background:${escapeHtml(player.color || '#78634d')};"></span>
              ${escapeHtml(player.name)}
            </span>
            ${stockpileHtml}
          </div>
          <div style="font-size:0.84rem;color:var(--ink-mid);line-height:1.4;flex:1 1 340px;">
            <strong>Unit Unlocks:</strong> Infantry available Turn 1; Archers shoot over walls; Cavalry move 2 hexes · <strong>Branch Relics:</strong> Claim a map Relic to unlock its entire branch for free.
          </div>
        </div>
        <div class="trade-feedback" data-skill-feedback style="display:none;margin-top:0;margin-bottom:12px;"></div>
        <div class="skill-grid">
          ${branchesHtml}
        </div>
      </div>
    </div>
  `;

  const closeBtn = container.querySelector('[data-modal-close]');
  if (closeBtn) {
    closeBtn.addEventListener('click', () => {
      callbacks?.onClose?.();
    });
  }

  const feedbackEl = container.querySelector('[data-skill-feedback]');
  const unlockBtns = container.querySelectorAll('[data-unlock-branch]');
  unlockBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      const branchId = btn.getAttribute('data-unlock-branch');
      if (!branchId) return;
      const result = callbacks?.onUnlockSkill?.(branchId);
      if (result && !result.ok && result.error && feedbackEl) {
        feedbackEl.textContent = result.error;
        feedbackEl.style.display = 'block';
      }
    });
  });
}
