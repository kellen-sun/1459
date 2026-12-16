# Technical Architecture

This project is designed for an **output-driven, playtest-first workflow** with a strict separation between the **headless game engine** and the **browser UI**.

---

## 1. Tech Stack (Zero-Build Native Web)

* **Runtime:** Native Browser ES Modules (`<script type="module">`) + HTML5 + CSS3 + inline SVG
* **Zero External Dependencies:** No `npm install`, no bundler, no `node_modules` — opens instantly via any static file server (e.g., `python3 -m http.server 8000`) and deploys effortlessly to GitHub Pages, Netlify, or Cloudflare Pages.
* **UI Rendering:** Crisp vector SVG for the 61-hex cartographer map + HTML/CSS for the tactile Hexagon Intel Cards hand, Trade Ledger, Skill Tree, and Chronicle log.

---

## 2. Folder Structure

```text
game/
├── DESIGN_BRIEF.md        # Original starter design brief
├── GAME_SPEC.md           # Concrete v1 rules, resources, skill tree, and year loop
├── ARCHITECTURE.md        # This file: tech stack, module boundaries, data flow
├── index.html             # App entry point (Google Fonts: Cinzel & Crimson Pro + module loader)
└── src/
    ├── main.js            # App controller, event wiring, render loop
    ├── engine/            # Pure, headless game engine (NO DOM imports)
    │   ├── hex.js         # 61-hex radius-4 axial math, labels (A1..I5), neighbors, distance
    │   ├── skillTree.js   # 4-branch complementary skill tree definitions & Relic mappings
    │   ├── mapGen.js      # Procedural high-variance cluster & 4-Relic map generator
    │   └── gameEngine.js  # State transitions: Turn 0 draft, Year dice roll, harvest, scout, trade offers, build, march/combat
    └── ui/                # Browser presentation layer
        ├── styles.css     # Medieval Cartographer / Parchment theme, wax seals, hex card tray
        ├── hexBoard.js    # Interactive 61-hex SVG map with fog of war, relics, armies, cities, walls
        ├── bottomHand.js  # Resource stockpiles (Food/Wood/Stone) + tactile Hexagon Intel Cards
        ├── tradeModal.js  # Truthful Intel Card ↔ Intel Card / Resource trade ledger & bot evaluation
        └── skillTreeModal.js # 4-branch complementary Skill Tree & Relic status modal
```

---

## 3. Fog-of-War, Hard-Block Walls & Unit Data Model

* **True Board State (`state.tiles`):** Stores the authoritative tile type (`resource: 'food' | 'wood' | 'stone' | 'none'`, `diceNumber: 2..12 | null`, no redundant richness yield multiplier), optional Ruin/Relic (`3` total, 1 per Skill Tree branch), settlement ownership (`ownerId`, `building: null | 'outpost' | 'city'`, `isCapital: boolean`), directional **Hard-Block Walls** (`walls: [bool x 6]` indexed by `AXIAL_DIRS`), and unit occupancy (`unitOwnerId`, `units: { infantry, archers, cavalry, siege }` — allowing troops to occupy neutral hexes without auto-claiming them for harvest!).
* **Skill Tree (`src/engine/skillTree.js`):** 3 asymmetric branches with depths **1** (`scouting`), **2** (`construction`), and **3** (`warfare`), plus 3 matching Ruins.
* **Per-Player Intel Knowledge (`player.intelCards`):** A map of `hexId -> IntelCard`. Each card is a **static snapshot** taken in a specific `year` (`observedYear`), including a copy of `walls: [bool x 6]` and `units` as of that year.
* **Board Rendering (`src/ui/hexBoard.js`):**
  * Supports an angled **2.5D tabletop tilt** (CSS 3D perspective + extruded hex depth) with a toggleable flat 2D view.
  * Renders clean, uncluttered hexes (single resource icon + `2d6` roll token, or clean Barren hex, plus distinct Ruin emblems) and renders thick **6-side hard-block wall bars** along exact hex edges.
* **UI Rendering Rule:** The UI for the active player **never** renders `state.tiles` directly for unowned/unseen hexes — it renders only:
  1. **Live Vision:** Hexes currently owned by or occupied by the player's units (always up-to-date).
  2. **Static Intel:** Hexes for which the player holds an `IntelCard` (displays the snapshot contents + Year badge, slightly aged/sepia if stale).
  3. **Shrouded Fog:** All other hexes show only their coordinate label (e.g., `E4`) on textured parchment fog.
* **Multiplayer Readiness:** Because `src/engine/` has zero DOM dependencies and explicit per-player intel snapshots, migrating to online multiplayer later only requires running `src/engine/` on a server and sending each client their own `intelCards` + live-vision slice.

---

## 4. Online Multiplayer Protocol Contract (`T-014`)

To allow parallel development of the protocol filter (`T-014A`), Node room server (`T-014B`), browser WebSocket client (`T-014C`), and dual-mode UI (`T-014D`), all four modules share this exact contract:

* **WebSocket Endpoint:** `ws://<host>/ws` (or `wss://` in production) on the same HTTP server serving `index.html` and `src/`.
* **Client → Server Messages:**
  * `{ type: 'CREATE_ROOM', playerName, maxPlayers }` (`maxPlayers`: 2–4)
  * `{ type: 'JOIN_ROOM', roomCode, playerName, sessionToken? }`
  * `{ type: 'START_MATCH' }` (host only, when ≥2 players joined)
  * `{ type: 'ACTION', action }` (where `action` is `{ type: 'SCOUT_HEX' | 'QUEUE_MARCH' | 'LOCK_IN_YEAR' | ..., ...payload }`)
* **Server → Client Messages:**
  * `{ type: 'ROOM_UPDATE', roomCode, hostPlayerId, yourPlayerId, sessionToken, started, maxPlayers, seats: [{ playerId, name, houseName, color, connected }] }`
  * `{ type: 'STATE_UPDATE', view }` (where `view = getPlayerView(state, yourPlayerId)` — strictly Fog-of-War filtered!)
  * `{ type: 'ACTION_ERROR', error }`
* **Engine Exports (`src/engine/protocol.js`):**
  * `getPlayerView(state, playerId)` → sanitized per-player view (unseen tiles stripped to `{ id, label, q, r }`; rival resources/queuedOrders/draftRanks stripped; rival `intelCardMeta` exposes only `[{ hexId, label, observedYear }]` for truthful trade requests).
  * `applyAction(state, playerId, action)` → `{ ok, error?, ... }`

---

## 5. Planned Future Architecture Upgrades (Post-Playtest Backlog)

* **Domain-Split Engine Modules:** Split `src/engine/gameEngine.js` into focused, ~150-line modules (`draft.js`, `economy.js`, `combat.js`, `trade.js`, `vision.js`) for easier maintenance and parallel sub-agent ownership.
* **Client / Server / Shared Split (`shared/engine/`, `client/`, `server/`):** Move the headless engine into `shared/engine/` so an authoritative WebSocket room server (e.g., Cloudflare Workers / Durable Objects or Node `ws`) and the browser client share the exact same rules with cheat-proof server-enforced Fog of War.
* **TypeScript Migration (Optional, Post-Rule-Stabilization):** Introduce TypeScript once core mechanics stabilize to gain compile-time contract safety across `shared/engine/`, `client/`, and `server/`.
