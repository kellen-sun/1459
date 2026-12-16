# Project Tickets & Concurrent Execution Plan

> **Workflow:** Tickets are grouped into **Execution Waves**. All tickets inside the same Wave touch **strictly separate files** so they can be assigned to concurrent sub-agents in parallel without merge conflicts.

---

## Completed Foundation

### T-000 — Docs, Styles & Headless Engine Foundation (`DONE` — commit `e8e3c38`)
* **Files:** `DESIGN_BRIEF.md`, `GAME_SPEC.md`, `ARCHITECTURE.md`, `index.html`, `src/ui/styles.css`, `src/engine/hex.js`, `src/engine/skillTree.js`, `src/engine/mapGen.js`, `src/engine/gameEngine.js`
* **Summary:** 61-hex axial math, procedural high-variance cluster & 4-Relic map generator, 4-branch complementary skill tree, and pure headless game engine for 2–4 player hotseat (Turn 0 Draft, Year 1426 `2d6` loop, static timestamped Intel Cards, Scout Birds, truthful pending trade offers, building, marching, `2d6` combat, and Last One Standing victory).

---

## Wave 1 — Parallel UI Modules (`DONE` — all 4 merged into `main`)

### T-001 — Interactive 61-Hex Cartographer Board (`DONE` — commit `2d032d4`, merged `422aed4`)
* **Owner File:** `src/ui/hexBoard.js`
* **Scope:**
  * Render the 61-hex SVG board strictly through the active player's fog-of-war lens:
    * **Owned hexes (Live Vision):** Full house color border, resource icon/tint, `2d6` roll token (`7` highlighted in gold), City/Capital/Wall icons, Army count badge, Relic icon.
    * **Intel Card hexes (Static Snapshot):** Render snapshot contents from `player.intelCards[hexId]` with a subtle **Year stamp** (e.g., `1426`) and aged sepia tint if `observedYear < state.year`.
    * **Shrouded Fog hexes:** Textured parchment fog showing only the coordinate label (e.g., `E4`).
  * Visual highlights for: selected hex, hovered Intel Card hex, valid adjacent March targets, and Turn 0 scouted hexes (showing which are valid Capital picks).
  * Exports: `renderHexBoard(container, state, viewOptions, callbacks)`.
* **Acceptance Criteria:**
  * Never reads live `state.tiles` details for unowned hexes (zero fog-of-war leaks).
  * Clicking any hex fires `onSelectHex(hexId)`.
  * Scales cleanly inside the center viewport without scrollbars.

### T-002 — Bottom Resource & Hexagon Intel Card Hand (`DONE` — commit `a1c7af8`, merged `803aca0`)
* **Owner File:** `src/ui/bottomHand.js`
* **Scope:**
  * Left block: Active player's **Food**, **Wood**, and **Stone** stockpiles with clear icons and counts.
  * Right tray: Horizontally scrollable hand of tactile **Hexagon Intel Cards** (`clip-path` hexes) for every hex in `player.intelCards`.
  * Each card displays: Coordinate (`D4`), Year stamp (`1426`), Resource + Richness, `2d6` roll number, and Relic/City/Wall badges if observed.
  * Stale cards (`observedYear < state.year`) display an aged tint; Relic cards get a subtle violet parchment glow.
  * Hovering a card fires `onHoverCard(hexId)` to highlight that hex on the map; clicking fires `onSelectHex(hexId)`.
  * Simple sort toggle: *Newest*, *Coord*, *Relics/Rich*.
  * Exports: `renderBottomHand(container, state, viewOptions, callbacks)`.
* **Acceptance Criteria:**
  * Cards update immediately when scouting, marching, or accepting a trade.
  * Hover-to-highlight syncs smoothly with `hexBoard.js`.

### T-003 — Truthful Trade Ledger Modal (`DONE` — commit `a2d7389`, merged `10e2354`)
* **Owner File:** `src/ui/tradeModal.js`
* **Scope:**
  * Two sections inside the modal:
    1. **Incoming Sealed Dispatches:** Lists pending offers addressed to the active player. Shows offered Intel Cards **strictly by Coordinate + Observed Year** (never spoiling contents!) plus any resources, with **Accept** and **Decline** buttons.
    2. **Propose New Trade:** Pick a target House, toggle your own Intel Cards to offer, toggle target House's known Intel Cards to request (shown only by Coordinate + Year stamp), and set Food/Wood/Stone steppers on either side.
  * Displays clear validation feedback (e.g., insufficient resources or empty offer).
  * Exports: `renderTradeModal(container, state, callbacks)`.
* **Acceptance Criteria:**
  * Offered Intel Card contents remain completely hidden until accepted.
  * Accepting a trade transfers the exact static snapshot cards and resources truthfully.

### T-004 — Complementary Skill Tree & Relics Modal (`DONE` — commit `8dd6a22`, merged `4f59286`)
* **Owner File:** `src/ui/skillTreeModal.js`
* **Scope:**
  * Displays all 4 complementary branches (*Agronomy & Cities*, *Fortification*, *Warfare*, *Falconry & Intel*) in a 2×2 parchment grid.
  * Shows each branch's **Branch Relic** name and whether it has been claimed (highlighting the full branch as mastered if unlocked via Relic).
  * Shows Tier 1–3 nodes, descriptions, complementary resource costs (Food/Wood/Stone), current unlock state, and an **Unlock** button enabled only when the next tier is affordable.
  * Exports: `renderSkillTreeModal(container, state, callbacks)`.
* **Acceptance Criteria:**
  * Clearly communicates Clash-of-Clans style cross-resource costs.
  * Clicking Unlock updates state and refreshes immediately.

---

## Wave 2 — Integration & Turn Flow (`DONE` — merged into `main`)

### T-005 — App Controller, Privacy Hand-Off & Side Panel (`DONE` — commit `0db9a04`, merged `3dd0a47`)
* **Owner File:** `src/main.js`
* **Scope:**
  * Connects `gameEngine.js` with `hexBoard.js`, `bottomHand.js`, `tradeModal.js`, and `skillTreeModal.js`.
  * **New Match / Lobby Overlay:** Select 2–4 players and toggle **Privacy Curtain** (on for pass-and-play, off for quick solo playtesting).
  * **Privacy Hand-Off Curtain:** Between turns, hides the board and bottom hand behind a wax-sealed banner (*"Pass the map to House Azure — Reveal Map"*).
  * **Top Bar:** Year (`1426`), `2d6` dice display, Scout Bird mode toggle, Trade Ledger button (with badge count for incoming offers), Skill Tree button, End Turn button, New Game button.
  * **Right Side Panel:**
    * Houses list (turn indicator, territory count, Relic count, eliminated status).
    * Selected Hex Inspector (shows live or static snapshot details + contextual actions: *Send Scout Bird (X Food)*, *Recruit Army*, *March Army*, *Build City*, *Build Wall*).
    * Chronicle log (recent dice rolls, scouts, trades, battles, eliminations).
  * **Victory Modal:** Celebrates the Last House Standing with a "Play Again" button.
* **Acceptance Criteria:**
  * Full game loop works end-to-end from Turn 0 Draft through Year 1426+ to Last One Standing victory.

---

## Wave 3 — Verification & Playtest Polish (2 Concurrent Sub-Agents, depends on Wave 2)

### T-006 — Engine Logic & Edge-Case Verification
* **Owner File:** `tests/verify_engine.html` (or browser/script verification runner)
* **Scope:**
  * Automated checks verifying: 61 hexes generated, 4 distinct Relics placed, Turn 0 2-hex Capital spacing & fallback, `2d6` harvest + Grand Charter ±1 math, Relic full-branch unlock, truthful trade atomic transfer, and Capital capture elimination.
* **Acceptance Criteria:**
  * All engine assertions pass with 0 failures.

### T-007 — Live Browser Playtest & Visual Polish
* **Owner File:** Minor fixes in `src/ui/styles.css` / UI components as needed
* **Scope:**
  * Serve app locally via `python3 -m http.server`, test Turn 0 Draft, Year 1426 roll, Scout Bird, Trade Offer/Accept, Skill Tree, March/Combat, and Privacy Hand-Off in a live browser.
  * Verify zero console errors, crisp parchment readability, and zero fog-of-war leaks.

---

## Future Backlog (Post-v1 Playtest)

* **T-008 — Turn 0 Hidden-Draft Spacing Refinement (`DONE`):** Replaced sequential Capital placement (`draft_capital`) with Ranked Simultaneous Blind Pick (`draft_rank`). Players scout 5 hexes, secretly rank their top 3 (`1st`/`2nd`/`3rd`) with gold/silver/bronze badges, and lock in; once all Houses confirm, Capitals resolve simultaneously enforcing ≥2 hex spacing (with distinct-hex fallback), delivering private per-player result notices and a single neutral Chronicle entry.
* **T-009 — Online Multiplayer Backend:** Host `src/engine/` on a lightweight server (e.g., PartyKit / Cloudflare Workers) with real-time rooms and server-enforced fog of war.
* **T-010 — Competitive Elo Rating & Achievements:** Persistent match history, Elo calculation, and milestone achievements.
* **T-011 — Optional AI Bots:** Add bots only after the multiplayer gameplay loop is tuned and fun.
