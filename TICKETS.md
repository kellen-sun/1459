# Project Tickets & Concurrent Execution Plan

> **Workflow:** Tickets are grouped into **Execution Waves**. All tickets inside the same Wave touch **strictly separate files** so they can be assigned to concurrent sub-agents in parallel without merge conflicts.
>
> **Sub-Agent Commit Standard:** Every sub-agent works in its own isolated git worktree/branch and MUST break larger features into **small, logical, functional commits** (one commit per coherent sub-feature/concern, rather than one giant commit per ticket) before merging back into `main` with `--no-ff`.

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

## Wave 3 — Gameplay & Visual Overhaul (`DONE` — all 5 merged into `main`)

### T-009 — Engine v2: Capital Tithe, Outposts, 3 Unit Types & 6-Side Walls (`DONE` — `30b2702`, merged `6effa2c`)
* **Owner Files:** `src/engine/hex.js`, `src/engine/skillTree.js`, `src/engine/mapGen.js`, `src/engine/gameEngine.js`
* **Scope:**
  * **Capital Baseline Tithe:** Each player gets `tithePending: true` each Year and calls `claimCapitalTithe(state, playerId, resource)` to pick +1 Food, Wood, or Stone.
  * **3:1 Royal Merchant:** Add `merchantExchange(state, playerId, giveResource, getResource)` (3 → 1).
  * **Outpost → City Progression:** Add `buildOutpost(state, playerId, hexId)` (1 Food + 1 Wood on an adjacent neutral hex the player has Intel on; produces +1 on roll). Update `buildCity` to upgrade an owned Outpost → City (+2 on roll).
  * **Directional 6-Side Walls:** Replace `hasWall` with `walls: [false, false, false, false, false, false]` indexed by `AXIAL_DIRS` (0..5). Add `buildEdgeWall(state, playerId, hexId, edgeIndex)` costing **1 Stone**. Include `walls` snapshot inside `IntelCard`.
  * **3 Unit Types (`units: { infantry, archers, cavalry }`):**
    * Update Warfare Skill Tree: Tier 1 unlocks **Archers** (1 Food + 1 Wood), Tier 2 unlocks **Cavalry** (2 Food + 1 Wood), Tier 3 = **Siegecraft**.
    * Infantry (2 Food, move 1), Archers (move 1 + `bombardHex(state, playerId, fromHexId, toHexId)` shoots over walls from 1 hex away!), Cavalry (move up to **2 hexes/year**).
    * Combat checks the exact **crossed hex edge** for directional wall defense (+2 Def; Cavalry takes a wall penalty; Archers bombard over walls ignoring wall defense).

### T-010 — Board v2: Angled 2.5D Tabletop View, Decluttered Hexes & 6-Side Walls (`DONE` — `4cdc0c1`, merged `eb229e4`)
* **Owner Files:** `src/ui/hexBoard.js`, `src/ui/styles.css`
* **Scope:**
  * Add **angled 2.5D tabletop perspective** (`rotateX` tilt + extruded hex bottom bevels & grounded drop shadows) + clean `viewOptions.angledView` toggle.
  * **Declutter tiles:** Remove `"Rich"` / `"Std"` text strings completely; convey richness cleanly via visual tint + double icon vs single icon + crisp `2d6` badge.
  * Render **6-side directional wall bars** on owned hexes (live) and Intel Card hexes (snapshot!), plus clickable edge targets when in "Build Wall Edge" mode.
  * Display compact unit icons (`🛡` Infantry, `🏹` Archers, `🐎` Cavalry) cleanly and highlight Archer bombardment targets & Cavalry 2-hex range.

### T-011 — Bottom Hand v2: Clean Intel Cards with Units & Wall Indicators (`DONE` — `b895ae6`, merged `cb5bd38`)
* **Owner File:** `src/ui/bottomHand.js`
* **Scope:**
  * Remove `"Rich"` / `"Std"` text clutter from Hexagon Intel Cards; use clean icons (e.g., `🌾🌾` for rich, `🌾` for normal, `—` for barren).
  * Show snapshot unit breakdown (`🛡/🏹/🐎`) and directional wall count (`🧱×2`) cleanly on cards.

### T-012 — Skill Tree Modal v2: Updated Warfare & Economy Copy (`DONE` — `94e4865`, merged `c4c4d9e`)
* **Owner File:** `src/ui/skillTreeModal.js`
* **Scope:**
  * Ensure Skill Tree modal cleanly reflects Archers (Tier 1 Warfare), Cavalry (Tier 2 Warfare), Outpost→City upgrades, and 1-Stone directional walls.

### T-013 — App Controller v2: Capital Tithe Picker, Outposts, Bombardment & 2D/3D Toggle (`DONE` — `5a750d4`, merged `3e67bf3`)
* **Owner File:** `src/main.js`
* **Scope:**
  * Add **Capital Tithe Picker** buttons each Year (`Choose +1: [🌾 Food] [🪵 Wood] [🪨 Stone]`).
  * Add **3:1 Royal Merchant** quick-trade controls.
  * Add **2.5D Tilt / 2D Flat** toggle button in the top bar.
  * Wire **Build Outpost**, **Upgrade to City**, **Build Wall Edge** (6-side edge selector), **Recruit Infantry / Archers / Cavalry**, **March** (1 hex for Infantry/Archers, 2 hexes for Cavalry), and **Archer Bombard (1 hex over walls)** in the Inspector Panel.

---

## Wave 4 — v3 Lean Design Alignment (`DONE` — all 4 merged into `main`)

### T-017 — Engine v3: Simplify Map, 3-Branch Skill Tree (1/2/3), Hard-Block Walls, Siege & No Auto-Claim (`DONE` — 4 commits, merged `7a8a24a`)
* **Owner Files:** `src/engine/mapGen.js`, `src/engine/skillTree.js`, `src/engine/gameEngine.js`
* **Scope (broken into small functional commits on `feat/t017-engine-v3`):**
  1. **Map Simplification (`mapGen.js`):** Remove "rich clusters" & `richness` bonus yield completely. Generate strictly **Resource Hexes** (`food`/`wood`/`stone` + `2d6` roll `2..12`) and **Barren Wasteland Hexes** (`none`), plus **3 Ruins** (1 per branch). Add `isCapital` and `unitOwnerId` + `units: { infantry, archers, cavalry, siege }`.
  2. **3-Branch Skill Tree (`skillTree.js`):** Replace 4 branches with **Scouting (Depth 1: Scout Bird)**, **Construction (Depth 2: Stone Walls → Cities)**, and **Warfare (Depth 3: Archers → Cavalry → Siege Machine)**.
  3. **Settlements & Scouting (`gameEngine.js`):** Capital starts at Outpost level (`+1` on roll) and can upgrade to City (`+2` on roll) once Construction T2 is unlocked. Add **On-Foot Scout** (adjacent hexes, Turn 1) vs **Scout Bird** (requires Scouting T1, global Intel only, cannot build unconnected Outposts).
  4. **No Auto-Claim & Hard-Block Walls + Siege (`gameEngine.js`):** Marching onto a neutral hex occupies/reveals it (`unitOwnerId`) without auto-claiming `ownerId` for harvest. Enemy Infantry & Cavalry are **hard-blocked** from crossing any walled edge (checked in both `getValidMarchTargets` and `marchArmy`); **Siege Machines** (`2🪵 2🪨`, Warfare T3) can assault through walled edges and smash the wall!

### T-018 — Board & Bottom Hand v3: Clean Single Icons, Distinct 3 Ruins, Hard-Block Walls & Siege (`DONE` — 2 commits, merged `3bd4d87`)
* **Owner Files:** `src/ui/hexBoard.js`, `src/ui/bottomHand.js`
* **Scope:** Remove doubled rich icons; render single crisp resource icons + `2d6` tokens, distinct icons/colors for the 3 Ruins, neutral-occupied troop markers (troops on an unclaimed hex), and `⚙` Siege unit badge.

### T-019 — Skill Tree Modal v3: Asymmetric 3-Branch Layout (`DONE` — `b8d235f`, merged `90833fa`)
* **Owner File:** `src/ui/skillTreeModal.js`
* **Scope:** Render the clean 3-branch tree (*Scouting* 1-deep, *Construction* 2-deep, *Warfare* 3-deep) showing each branch's Turn 1 base ability, unlock tiers, and linked Ruin.

### T-020 — App Controller v3: On-Foot vs Bird Scout, Capital Upgrade to City, Siege & Hard-Block UX (`DONE` — 2 commits, merged `4ac1765`)
* **Owner File:** `src/main.js`
* **Scope:** Wire On-Foot Scout (adjacent) vs Scout Bird (unlocked via Scouting T1), Capital upgrade (`Outpost → City`), Siege Machine recruitment & wall-breach feedback, and clear inspector messaging when troops occupy a neutral hex ("Build Outpost to harvest").

---

## Wave 5 — Finalized 3×3 Skill Tree Expansion (`DONE` — merged into `main`)

### T-021 — Balanced 3×3 Skill Tree: Wide Sweep (Vertex Triangle), Live Spy & Watchtowers (`DONE` — 4 commits, merged `02fc625`)
* **Owner Files:** `src/engine/skillTree.js`, `src/engine/gameEngine.js`, `src/ui/hexBoard.js`, `src/main.js`
* **Scope (small functional commits on `feat/t021-3x3-skill-tree`):**
  1. **Scouting T2 — Wide Sweep:** Bird flights reveal a **3-hex triangle sharing a single vertex** (target hex + 2 mutually adjacent neighbors).
  2. **Scouting T3 — Live Spy:** Player can designate 1 distant hex (`player.liveSpyHexId`) to stay Live Vision (auto-refreshes its Intel Card each Year).
  3. **Construction T3 — Watchtowers:** Owned/walled hexes automatically grant Live Vision of all adjacent hexes (preventing unseen Siege/army approaches).

---

## Wave 6 — Automated Verification & Visual Polish

### T-024 — Visual Polish: Crisp Vector Isometric 2.5D, Matching Card/Map Colors & Stale-Only Year Stamps (`DONE` — 3 commits, merged into `main`)
* **Owner Files:** `src/ui/hexBoard.js`, `src/ui/bottomHand.js`, `src/ui/styles.css`
* **Scope (from Playtest #2 screenshot review):**
  1. **Fix Map Blur & Awkward Tilt (True Vector Isometric 2.5D):** Remove CSS `rotateX()` rasterization (which causes SVG blur and awkward shallow tilt) and project the 2.5D tabletop angle directly in **crisp vector SVG math** (steeper, clean tabletop squash + extruded 3D side facets) so every line and icon stays 100% razor-sharp!
  2. **Match Intel Card Colors to Map Tile Colors:** Tint Hexagon Intel Cards in `bottomHand.js` with the exact same resource palette as the map (Food = sage, Wood = warm tan, Stone = cool slate, Barren = pale parchment). Show Ruins with a crisp emblem/border instead of turning the whole card purple.
  3. **Year Stamp Only for Past/Non-Live Intel:** Never render a year pill on live/occupied hexes; only show the year stamp as a clear reminder on non-live / past-year static intel (`observedYear < state.year` or dimmed non-live indicator).
  4. **Fix Icon Overlap & Legend Clipping:** Separate the Ruin emblem cleanly from the `2d6` roll token (e.g., `G6` Mars Ruin overlapping `9`), and add clean layout spacing so `#board-legend` never overlaps bottom-row hexes (`I2`–`I5`).

### T-006 — Engine Logic & Edge-Case Verification (`DONE` — 2 commits, merged into `main`, 15/15 passing via `jsc -m tests/engine.test.js`)
* **Owner File:** `tests/engine.test.js`
* **Scope:** Automated assertions for 61 hexes, 4 Relics, Ranked Simultaneous Draft, Capital Tithe, Outpost→City yields, 6-side directional walls, Archer over-wall bombardment, Cavalry 2-hex movement, truthful trades, and Last One Standing.

### T-007 — Live Browser Playtest & Visual Polish
* **Owner File:** Minor fixes in `src/ui/styles.css` / UI components as needed.

---

## Wave 7 — Economy Tuning (`DONE` — merged into `main`)

### T-025 — Zero Starting Resources (`0 Food, 0 Wood, 0 Stone`) (`DONE` — 2 commits, merged into `main`, 16/16 tests passing)
* **Owner Files:** `src/engine/gameEngine.js`, `tests/engine.test.js`
* **Scope:** Drop initial player resources in `createInitialState` from `{ food: 4, wood: 3, stone: 3 }` to `{ food: 0, wood: 0, stone: 0 }` so the opening economy is driven cleanly by the Annual Capital Tithe (`+1` of choice), `2d6` harvests, and truthful trading. Update engine tests accordingly.

---

## Wave 8 — Simultaneous WEGO & True Perspective 2.5D (`DONE` — all 3 merged into `main`)

### T-026A — WEGO Engine & Simultaneous Phase A/B/C Resolver (`DONE` — 3 commits, merged `d61c0fb`, 22/22 tests passing)
* **Owner Files:** `src/engine/gameEngine.js`, `tests/engine.test.js`
* **Scope:** Order queue/cancel/refund (`queueBuildEdgeWall`, `queueBuildOutpost`, `queueBombard`, `queueMarch`, `cancelQueuedOrder`), `lockInYearOrders`, deterministic `resolveSimultaneousYear` (Phase A Construction/Walls/Contested Outpost bounce → Phase B Archer Bombardments → Phase C Simultaneous Marches, Wall Blocks, Head-On Crossings, Shared Destinations), and full WEGO unit tests.

### T-026B — WEGO Board Order Arrows & Lock-In Year Controller (`DONE` — 2 commits, merged into `main`)
* **Owner Files:** `src/main.js`, `src/engine/gameEngine.js`, `tests/engine.test.js`
* **Scope:** Replace End Turn with `"Lock In Year YYYY (X/N)"` and a Queued Orders list with one-click Cancel/Refund; start Capitals with 0 troops; clarify legend to `Outpost (1 yield)` / `City (2 yield)`.

### T-027 — True 1-Point Perspective Projection in 2.5D Vector SVG (`DONE` — 2 commits, merged into `main`)
* **Owner File:** `src/ui/hexBoard.js`
* **Scope:** Replace orthographic isometric squash (`y * 0.64`) with true **1-point perspective camera math** (`scale = cameraDist / (cameraDist - y * sin(tilt))`) directly in SVG coordinates so distant top rows (`A–C`) naturally taper smaller and closer bottom rows (`G–I`) expand larger like a real physical war table — while staying 100% razor-sharp native vector with zero CSS 3D blur.

---

## Wave 9 — Online Multiplayer & Skill Tree Polish (`DONE` — all 6 merged into `main`, 34/34 tests passing)

### Wave 9A — 4 Concurrent Worktrees (`DONE`)

#### T-014A — Fog-of-War View Filter & Uniform Action Dispatcher (`DONE` — 3 commits, merged into `main`, 6/6 tests passing)
* **Owner Files:** `src/engine/protocol.js`, `tests/protocol.test.js`
* **Scope:** Implement `getPlayerView(state, playerId)` (strict cheat-proof Fog-of-War sanitization) and `applyAction(state, playerId, action)` covering all Draft, Economy, Scouting, WEGO Queue, Trade, and Lock-In commands, plus unit tests verifying zero secret leaks.

#### T-014B — Authoritative Node.js WebSocket Room Server (`DONE` — 3 commits, merged into `main`)
* **Owner Files:** `package.json`, `server/roomManager.js`, `server/server.js`
* **Scope:** Single-dependency (`ws`) Node server serving static files (`index.html`, `src/`) + `/ws` rooms with 4-letter codes, seat claiming, reconnect session tokens, and per-player `getPlayerView` broadcasts (ready for `localhost` multi-tab testing and Render/Railway/Fly.io deploy).

#### T-014C — Browser WebSocket Client Adapter (`DONE` — `2c9c9c4`, merged into `main`)
* **Owner Files:** `src/net/client.js`
* **Scope:** Clean WebSocket client (`createOnlineClient`) handling `createRoom`, `joinRoom`, `startMatch`, `sendAction`, connection status, and `sessionStorage` reconnect tokens.

#### T-029 — Skill Tree Modal Polish (Remove Redundant Depth Pill) (`DONE` — `e970b01`, merged into `main`)
* **Owner Files:** `src/ui/skillTreeModal.js`
* **Scope:** Remove the unnecessary `"Depth 3"` pill from branch headers in `skillTreeModal.js`.

### Wave 9B — Integration & Multi-Client Verification (`DONE`)

#### T-014D — Online Room Lobby & Dual-Mode App Controller (`DONE` — 2 commits, merged into `main`)
* **Owner Files:** `src/main.js`, `src/ui/styles.css`
* **Scope:** Add **Local Hotseat** vs. **Online Room (Create / Join 4-letter code)** in the Lobby, waiting room roster + Start Match button, simultaneous online Turn 0 Draft support, and routing actions through `applyAction` (local) or `onlineClient.sendAction` (online).

#### T-014E — Automated Multi-Client WebSocket Verification (`DONE` — `e061460`, merged into `main`, 6/6 live WS tests passing)
* **Owner Files:** `tests/multiplayer.test.js`
* **Scope:** Spin up `server/server.js` with 2 WebSocket clients, run Create/Join/Start → Turn 0 Draft → verify zero Fog-of-War leaks over the wire → simultaneous WEGO order lock-in → Year `1459 → 1460` resolution.

---

## Wave 10 — Cloudflare Workers + Durable Objects Free-Tier Deployment (`DONE` — live on Cloudflare!)

### T-030 — Cloudflare Worker & SQLite Durable Object Room Adapter (`DONE` — 3 commits, merged into `main`, deployed live at `https://game-1459.game-1459.workers.dev`)

### T-031 — GitHub Pages (`kellensun.com/1459`) Cross-Origin WebSocket Routing (`DONE` — `ebb7052`, merged into `main`)
* **Owner File:** `src/net/client.js`
* **Scope:** Route `kellensun.com` and `*.github.io` WebSocket traffic to `wss://game-1459.game-1459.workers.dev/ws` while keeping same-origin `/ws` for local dev and `workers.dev`.

### T-032 — Lobby Polish (`DONE` — `a7783c4`, merged `abee983`)
* **Owner File:** `src/main.js`
* **Scope:** Make Online Multiplayer the first/default tab, start Player Name empty with validation, simplify Lobby header to `1459`.

### T-033 — Player-Friendly How to Play / Game Rules Modal (`DONE` — 2 commits, merged into `main`)
* **Owner Files:** `src/ui/rulesModal.js`, `src/ui/styles.css`, `src/main.js`
* **Scope:** Remove the `.lobby-summary` text blurbs from the Start Menu and replace them with a clean, tabbed video-game **How to Play** modal accessible from both the Start Menu (`? How to Play`) and the in-game top bar (`? Rules`), covering Basics & WEGO, Intel & Trading, Units & Hard-Block Walls, and full Costs & `3×3` Skill Tree.
* **Owner Files:** `src/net/client.js`, `cloudflare/worker.js`, `cloudflare/gameRoom.js`, `wrangler.jsonc`, `scripts/prepare-assets.mjs`, `package.json`
* **Scope (small functional commits on `feat/t030-cloudflare-deploy`):**
  1. Update `src/net/client.js` to append `?room=<CODE>` on `/ws` URLs (generating a 4-letter code on `createRoom` if not provided) while remaining 100% compatible with local Node `server/server.js`.
  2. Implement `cloudflare/gameRoom.js` (`GameRoom extends DurableObject` using SQLite-backed storage + WebSocket Hibernation API, importing our exact `src/engine/gameEngine.js` & `src/engine/protocol.js` with zero rule duplication!).
  3. Implement `cloudflare/worker.js` routing `/ws?room=XXXX` to `env.GAME_ROOMS.getByName(roomCode)` and serving static assets (`index.html`, `src/**`) from `dist-public/` via Workers Static Assets (`wrangler.jsonc` + `scripts/prepare-assets.mjs`).
  4. Verify all 34 existing tests (`engine`, `protocol`, `multiplayer`) still pass 100%.

---

## Wave 11 — Playtest QoL & Intel Clarity (`DONE` — all 3 merged into `main`, 30/30 tests passing)

### T-034A — Undo Lock-In & Auto-Refresh Live-Vision Intel Cards (`DONE` — 3 commits, merged into `main`)
* **Owner Files:** `src/engine/gameEngine.js`, `src/engine/protocol.js`, `tests/engine.test.js`, `tests/protocol.test.js`
* **Scope:**
  1. Add `unlockYearOrders(state, playerId)` + `UNLOCK_YEAR` action in `protocol.js` so a locked-in player can undo their lock-in before all Houses lock in and resolve the Year.
  2. Update `refreshPassiveVisionIntel(state)` to refresh `intelCards[tile.id]` for **every** hex with `hasLiveVision(state, p.id, tile.id)` (including owned Capital/Outposts/Cities and troop-occupied hexes) on Year rollover so owned Intel Cards never stay stuck at `Yr 1459`.
  3. Add unit tests verifying Undo Lock-In and automatic Year-timestamp refresh for owned Capitals/Outposts.

### T-034B — Rival Presence on Intel Cards, Board Snapshots & Undo Lock-In UI (`DONE` — 3 commits, merged into `main`)
* **Owner Files:** `src/ui/bottomHand.js`, `src/ui/hexBoard.js`, `src/main.js`, `src/ui/styles.css`
* **Scope:**
  1. **Bottom Hexagon Intel Cards (`bottomHand.js`):** Visually display when a card shows another House's settlement or troops (colored House crest/dot + player name on card & tooltip).
  2. **Board Static Snapshots (`hexBoard.js`):** Clearly render observed rival House border color & troop owner color on static Intel hexes (including Capital/City/Outpost + unit owner).
  3. **Undo Lock-In Button (`main.js`):** When `viewer.lockedInYear` is true in Online mode, render an active **`🔓 Undo Lock-In (X/N)`** button dispatching `UNLOCK_YEAR`, and show observed House owner/troop owner with color dots in the Hex Inspector.

### T-035 — Persist Dismissed Turn 0 Capital Result Notice (`DONE` — `b5a7218`, merged into `main`)
* **Owner File:** `src/main.js`
* **Scope:** Track dismissed Turn 0 Capital Result notices per player in client UI state (`dismissedDraftNotePlayers`) so incoming online `STATE_UPDATE`s never re-display it after dismissal.

---

## Wave 12 — Interactive Camera (`DONE` — merged into `main`, 30/30 tests passing)

### T-036 — Vector SVG Pan & Zoom + 2.5D Perspective Refinement (`DONE` — 2 commits, merged into `main`)
* **Owner Files:** `src/ui/hexBoard.js`, `src/ui/styles.css`, `src/main.js`
* **Scope (small functional commits on `feat/t036-pan-zoom`):**
  1. **Vector `viewBox` Camera (`hexBoard.js`):** Support `{ zoom, panX, panY }` camera state (zoom `0.85×`–`3.0×`), scroll-wheel zoom toward cursor, click-and-drag panning (with 6px drag threshold so hex clicks never misfire), and `focusHex(hexId)` helper.
  2. **2.5D Tuning (`hexBoard.js`):** Slightly refine perspective focal length (`CAMERA_DIST = 1150`, `TILT_RAD = 0.66`) so top rows stay crisp & readable while keeping genuine depth foreshortening, plus a subtle warm tabletop drop-frame.
  3. **Camera Controls (`main.js` + `styles.css`):** Add compact floating `+`, `−`, `⌖` (Reset / Center on Capital) zoom controls on the board stage, and auto-pan gently when clicking an Intel Card while zoomed in.

---

## Completed & Future Backlog

* **T-008 — Turn 0 Ranked Simultaneous Blind Pick (`DONE` — commit `df65b7f`, merged `41bde3e`):** Replaced sequential Capital placement with Ranked Simultaneous Blind Pick (`draft_rank`), enforcing ≥2-hex spacing without turn-order leaks.
* **T-028 — UI Copy, SVG Dice Pips & Top-Bar Clarity Pass (`DONE` — 2 commits, merged into `main`, 22/22 tests passing):**
  * Render actual **SVG dice faces with dot pips** (1–6) in the top-left instead of plain digits.
  * Rename ambiguous top-bar buttons to crystal-clear labels with hover tooltips: `Expand` → `Build Outpost`, `Trade Ledger` → `Trade`, `Curtain: On/Off` → `Pass-Screen: On/Off` (explaining hotseat privacy screen on turn hand-off), `Scout (On-Foot)` → `Scout`.
  * Keep *"Anno Domini 1459"*, while trimming fluffier frontier prose across `gameEngine.js`, `main.js`, and modals for crisp, scannable copy.
* **T-022 — Engine Domain Modularization (`DONE` — 6 commits, merged into `main`, 30/30 engine+protocol tests passing):** Split `src/engine/gameEngine.js` into focused acyclic domain modules (`state.js`, `vision.js`, `draft.js`, `economy.js`, `combat.js`, `trade.js`, `wego.js`) with `gameEngine.js` as a 73-line backward-compatible barrel re-export.
* **T-023 — Zero-Build TypeScript Checking (`DONE` — 3 commits, merged into `main`, `npm run typecheck` 0 errors, 36/36 tests passing):** Added `typescript` devDependency, `tsconfig.json` (`checkJs: true`, `noEmit: true`), `src/engine/types.d.ts`, JSDoc type annotations across all `src/engine/*.js` modules, and `npm run typecheck` (`tsc --noEmit`) with zero browser build step.
* **T-015 — Competitive Elo Rating & Achievements:** Persistent match history, Elo calculation, and milestone achievements.
* **T-016 — Optional AI Bots:** Add bots only after the multiplayer gameplay loop is tuned and fun.
