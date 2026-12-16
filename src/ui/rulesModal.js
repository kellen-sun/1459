import { BRANCH_LIST } from '../engine/skillTree.js';
import { BUILD_COSTS, UNIT_COSTS } from '../engine/gameEngine.js';

let activeTab = 'basics'; // 'basics' | 'intel' | 'combat' | 'costs'

const TABS = [
  { id: 'basics', label: 'Basics & Turn Flow', icon: '🧭' },
  { id: 'intel', label: 'Intel & Trading', icon: '🗺' },
  { id: 'combat', label: 'Units, Walls & Combat', icon: '⚔' },
  { id: 'costs', label: 'Costs & Skill Tree', icon: '📜' },
];

const RESOURCE_META = [
  { key: 'food', label: 'Food', icon: '🌾', color: 'var(--food-color)' },
  { key: 'wood', label: 'Wood', icon: '🪵', color: 'var(--wood-color)' },
  { key: 'stone', label: 'Stone', icon: '🪨', color: 'var(--stone-color)' },
];

const BRANCH_ICONS = {
  scouting: '🦅',
  construction: '🏗',
  warfare: '⚔',
};

function escapeHtml(text) {
  return String(text ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatCostPills(cost) {
  const parts = RESOURCE_META.filter((r) => (cost?.[r.key] || 0) > 0).map(
    (r) => `<span class="rules-cost-pill" style="color:${r.color};">${cost[r.key]}${r.icon}</span>`
  );
  return parts.length > 0 ? parts.join(' ') : '<span class="rules-muted">Free</span>';
}

function renderBasicsTab() {
  return `
    <div class="rules-hero">
      <div class="rules-hero-badge">🏆 Victory</div>
      <div>
        <strong>Last House Standing</strong> — Capture all enemy Capitals on the 61-hex frontier. Every House begins at <strong>0 resources &amp; 0 troops</strong> (Capitals have intrinsic <strong>+2</strong> defense).
      </div>
    </div>

    <div class="rules-grid">
      <section class="rules-card">
        <div class="rules-card-title">🕯 Turn 0 Draft (Simultaneous Blind Pick)</div>
        <ol class="rules-steps">
          <li><strong>Scout 5 Hexes:</strong> Privately click 5 shrouded hexes to receive 5 Year 1459 Intel Cards.</li>
          <li><strong>Rank Top 3 Capitals:</strong> Secretly pick your <strong>1st</strong>, <strong>2nd</strong>, and <strong>3rd</strong> Capital choices and confirm.</li>
          <li><strong>Simultaneous Placement:</strong> All Capitals resolve together at least <strong>2 hexes apart</strong>.</li>
        </ol>
      </section>

      <section class="rules-card">
        <div class="rules-card-title">🎲 Each Year (Simultaneous WEGO)</div>
        <ol class="rules-steps">
          <li><strong>2d6 Year Roll:</strong> Matching Outposts &amp; starting Capitals harvest <strong>+1</strong>; upgraded Cities &amp; Capitals harvest <strong>+2</strong>. (<strong>7</strong> rolls most often!)</li>
          <li><strong>Annual Capital Tithe:</strong> Pick <strong>+1 🌾 Food, 🪵 Wood, or 🪨 Stone</strong> free every Year.</li>
          <li><strong>Plan &amp; Queue Orders:</strong> Scout, trade, unlock skills, recruit, and queue Outposts, Walls, Marches, and Bombardments.</li>
          <li><strong>Lock In Year:</strong> Once everyone locks in, all queued orders resolve simultaneously.</li>
        </ol>
      </section>
    </div>

    <section class="rules-card">
      <div class="rules-card-title">⚙ Simultaneous Resolution Priority</div>
      <div class="rules-phase-strip">
        <div class="rules-phase-item">
          <span class="rules-phase-tag">Phase A</span>
          <strong>Walls, Outposts &amp; Recruits</strong>
          <span>Tech unlocks, Walls, Outposts, Cities, and new troops finish first.</span>
        </div>
        <div class="rules-phase-arrow" aria-hidden="true">→</div>
        <div class="rules-phase-item">
          <span class="rules-phase-tag">Phase B</span>
          <strong>Archer Bombardments</strong>
          <span>Ranged volleys fire over walls before armies march.</span>
        </div>
        <div class="rules-phase-arrow" aria-hidden="true">→</div>
        <div class="rules-phase-item">
          <span class="rules-phase-tag">Phase C</span>
          <strong>Marches &amp; Combat</strong>
          <span>Armies move, intercept crossing foes, and clash simultaneously.</span>
        </div>
      </div>
    </section>
  `;
}

function renderIntelTab() {
  return `
    <div class="rules-grid">
      <section class="rules-card">
        <div class="rules-card-title">🃏 Static Hexagon Intel Cards</div>
        <ul class="rules-list">
          <li>Every revealed hex adds a <strong>static, 100% truthful snapshot</strong> to your bottom hand, stamped with its <strong>Coordinate</strong> and <strong>Year Observed</strong>.</li>
          <li>Cards never lie or get forged — but rival movements and walls can change later. Cards from past Years <strong>age in sepia</strong> to remind you they may be outdated.</li>
          <li>Your owned hexes, stationed troops, <strong>Live Spy</strong> (Scouting T3), and <strong>Watchtowers</strong> (Construction T3) stay live every Year.</li>
        </ul>
      </section>

      <section class="rules-card">
        <div class="rules-card-title">🦅 On-Foot vs. Bird Scouting</div>
        <ul class="rules-list">
          <li><strong>On-Foot Scout (Turn 1 · 1🌾):</strong> Peek any adjacent shrouded hex next to your territory or troops.</li>
          <li><strong>Scout Bird (Scouting T1):</strong> Fly <strong>anywhere on the map</strong> for a fresh Intel Card — ideal for scouting distant rivals, Ruins, or trade bait.</li>
          <li><strong>Connected Expansion Rule:</strong> Bird-scouted hexes give pure Intel only — you can only build Outposts <strong>adjacent to your connected settlements</strong>.</li>
        </ul>
      </section>
    </div>

    <section class="rules-card">
      <div class="rules-card-title">⚖ Truthful Trading &amp; Royal Merchant</div>
      <div class="rules-grid">
        <div>
          <p class="rules-p"><strong>Sealed Intel Offers:</strong> In the Trade Ledger, offer or request Intel Cards strictly by <strong>Coordinate + Year</strong> (e.g. <code>D4 · 1459</code>). Card contents stay sealed until the trade is accepted!</p>
        </div>
        <div>
          <p class="rules-p"><strong>Royal Merchant (3:1 Fallback):</strong> Stuck without a resource? Trade <strong>3 of any one resource → 1 of another</strong> anytime during planning.</p>
        </div>
      </div>
    </section>
  `;
}

function renderCombatTab() {
  return `
    <section class="rules-card" style="margin-bottom:12px;">
      <div class="rules-card-title">⚔ The 4 Unit Types</div>
      <table class="rules-table">
        <thead>
          <tr>
            <th>Unit</th>
            <th>Cost</th>
            <th>Move</th>
            <th>Unlock</th>
            <th>Role &amp; Special Rule</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td><strong>🛡 Infantry</strong></td>
            <td>${formatCostPills(UNIT_COSTS.infantry)}</td>
            <td>1 hex/yr</td>
            <td>Turn 1</td>
            <td>Sturdy frontline (str 1). Blocked by enemy walls — must go around.</td>
          </tr>
          <tr>
            <td><strong>🏹 Archers</strong></td>
            <td>${formatCostPills(UNIT_COSTS.archers)}</td>
            <td>1 hex/yr</td>
            <td>Warfare T1</td>
            <td><strong>Shoot over walls</strong> from 1 hex away! Bombards enemies in Phase B without moving in.</td>
          </tr>
          <tr>
            <td><strong>🐎 Cavalry</strong></td>
            <td>${formatCostPills(UNIT_COSTS.cavalry)}</td>
            <td><strong>2 hexes/yr</strong></td>
            <td>Warfare T2</td>
            <td>Fast raiders &amp; flankers (str 1.5). Blocked by enemy walls.</td>
          </tr>
          <tr>
            <td><strong>⚙ Siege Machine</strong></td>
            <td>${formatCostPills(UNIT_COSTS.siege)}</td>
            <td>1 hex/yr</td>
            <td>Warfare T3</td>
            <td><strong>Smash hard-block walls</strong> (str 2) — attacks directly through walled edges and breaches them!</td>
          </tr>
        </tbody>
      </table>
    </section>

    <div class="rules-grid">
      <section class="rules-card">
        <div class="rules-card-title">🧱 6-Side Hard-Block Walls (1🪨 / Edge)</div>
        <ul class="rules-list">
          <li>Each owned hex has <strong>6 individual edges</strong>. Walls are <strong>purely constructive</strong> — your own troops pass freely through your gates.</li>
          <li>Enemy <strong>Infantry &amp; Cavalry cannot cross</strong> a walled edge. They must go around, bombard over with Archers, or breach with Siege.</li>
          <li><strong>No Auto-Claim:</strong> Marching onto a neutral hex occupies &amp; secures it without harvesting — build an <strong>Outpost</strong> to claim &amp; harvest.</li>
        </ul>
      </section>

      <section class="rules-card">
        <div class="rules-card-title">⚡ Simultaneous Conflicts &amp; Rolls</div>
        <ul class="rules-list">
          <li><strong>Walls vs. Marches:</strong> Walls finish in Phase A and block same-Year Infantry/Cavalry marches targeting that edge.</li>
          <li><strong>Contested Outposts:</strong> If 2+ Houses order an Outpost on the same neutral hex in the same Year, both <strong>bounce &amp; refund</strong>.</li>
          <li><strong>Head-On Crossing:</strong> Armies marching into each other (<code>A → B</code> &amp; <code>B → A</code>) intercept and fight on the border!</li>
          <li><strong>Combat Roll:</strong> <code>2d6 + Units + Flanking (+1/adj hex)</code> vs <code>2d6 + Defenders + Capital (+2)</code>.</li>
        </ul>
      </section>
    </div>
  `;
}

function renderCostsTab() {
  const branchesHtml = BRANCH_LIST.map((branch) => {
    const icon = BRANCH_ICONS[branch.id] || '✦';
    const tiersHtml = branch.tiers
      .map(
        (t) => `
          <div class="rules-tier-row">
            <div class="rules-tier-head">
              <strong>T${t.tier} · ${escapeHtml(t.name)}</strong>
              <span class="rules-tier-cost">${formatCostPills(t.cost)}</span>
            </div>
            <div class="rules-tier-desc">${escapeHtml(t.desc)}</div>
          </div>
        `
      )
      .join('');

    return `
      <section class="rules-card rules-branch-card">
        <div class="rules-card-title">
          <span>${icon} ${escapeHtml(branch.name)}</span>
          <span class="rules-ruin-tag">✦ ${escapeHtml(branch.relicName)}</span>
        </div>
        <div class="rules-base-note"><strong>Turn 1 Base:</strong> ${escapeHtml(branch.baseDesc)}</div>
        <div class="rules-tier-list">${tiersHtml}</div>
      </section>
    `;
  }).join('');

  return `
    <div class="rules-grid" style="margin-bottom:12px;">
      <section class="rules-card">
        <div class="rules-card-title">🏗 Construction &amp; Scouting</div>
        <table class="rules-table rules-table-compact">
          <tbody>
            <tr>
              <td><strong>🏠 Outpost</strong> <span class="rules-muted">(+1 yield)</span></td>
              <td class="rules-cost-cell">${formatCostPills(BUILD_COSTS.outpost)}</td>
            </tr>
            <tr>
              <td><strong>🏰 City Upgrade</strong> <span class="rules-muted">(+2 yield)</span></td>
              <td class="rules-cost-cell">${formatCostPills(BUILD_COSTS.city)}</td>
            </tr>
            <tr>
              <td><strong>🧱 Stone Wall Edge</strong> <span class="rules-muted">(1 of 6 sides)</span></td>
              <td class="rules-cost-cell">${formatCostPills(BUILD_COSTS.wallEdge)}</td>
            </tr>
            <tr>
              <td><strong>👣 On-Foot Scout</strong> <span class="rules-muted">(adjacent hex)</span></td>
              <td class="rules-cost-cell">${formatCostPills({ food: 1, wood: 0, stone: 0 })}</td>
            </tr>
          </tbody>
        </table>
      </section>

      <section class="rules-card">
        <div class="rules-card-title">⚔ Unit Recruitment</div>
        <table class="rules-table rules-table-compact">
          <tbody>
            <tr>
              <td><strong>🛡 Infantry</strong> <span class="rules-muted">(Turn 1)</span></td>
              <td class="rules-cost-cell">${formatCostPills(UNIT_COSTS.infantry)}</td>
            </tr>
            <tr>
              <td><strong>🏹 Archers</strong> <span class="rules-muted">(Warfare T1)</span></td>
              <td class="rules-cost-cell">${formatCostPills(UNIT_COSTS.archers)}</td>
            </tr>
            <tr>
              <td><strong>🐎 Cavalry</strong> <span class="rules-muted">(Warfare T2)</span></td>
              <td class="rules-cost-cell">${formatCostPills(UNIT_COSTS.cavalry)}</td>
            </tr>
            <tr>
              <td><strong>⚙ Siege Machine</strong> <span class="rules-muted">(Warfare T3)</span></td>
              <td class="rules-cost-cell">${formatCostPills(UNIT_COSTS.siege)}</td>
            </tr>
          </tbody>
        </table>
      </section>
    </div>

    <div class="rules-ruin-banner">
      <strong>✦ 3×3 Skill Tree &amp; Ancient Ruins:</strong> Unlock tiers in order with resources, or move onto / settle an unclaimed <strong>Ancient Ruin</strong> on the map to unlock its entire branch for free!
    </div>

    <div class="rules-grid rules-grid-3">
      ${branchesHtml}
    </div>
  `;
}

function renderActiveTabContent() {
  if (activeTab === 'intel') return renderIntelTab();
  if (activeTab === 'combat') return renderCombatTab();
  if (activeTab === 'costs') return renderCostsTab();
  return renderBasicsTab();
}

/**
 * Renders the player-friendly tabbed How to Play / Field Guide modal into `container`.
 *
 * @param {HTMLElement} container
 * @param {{ onClose?: () => void }} callbacks
 */
export function renderRulesModal(container, callbacks = {}) {
  if (!container) return;

  const tabsHtml = TABS.map(
    (tab) => `
      <button
        type="button"
        class="rules-tab${activeTab === tab.id ? ' active' : ''}"
        data-rules-tab="${tab.id}"
        role="tab"
        aria-selected="${activeTab === tab.id ? 'true' : 'false'}"
      >
        <span aria-hidden="true">${tab.icon}</span>
        <span>${escapeHtml(tab.label)}</span>
      </button>
    `
  ).join('');

  container.innerHTML = `
    <div class="modal-dialog rules-dialog" role="dialog" aria-modal="true" aria-label="1459 Field Guide — How to Play">
      <div class="modal-header">
        <span>1459 — Field Guide &amp; Rules</span>
        <button type="button" class="btn btn-dark btn-sm" data-modal-close>Close</button>
      </div>
      <div class="modal-body">
        <div class="rules-tabs" role="tablist" aria-label="Rule Sections">
          ${tabsHtml}
        </div>
        <div class="rules-content" role="tabpanel">
          ${renderActiveTabContent()}
        </div>
      </div>
    </div>
  `;

  container.querySelector('[data-modal-close]')?.addEventListener('click', () => {
    callbacks?.onClose?.();
  });

  container.querySelectorAll('[data-rules-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const nextTab = btn.getAttribute('data-rules-tab');
      if (!nextTab || nextTab === activeTab) return;
      activeTab = nextTab;
      renderRulesModal(container, callbacks);
    });
  });
}
