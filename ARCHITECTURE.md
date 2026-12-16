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

## 3. Fog-of-War & Intel Architecture

* **True Board State (`state.tiles`):** Stores the authoritative terrain, resource, dice number, relic, owner, city/wall, and army for all 61 hexes.
* **Per-Player Intel Knowledge (`player.intelCards`):** A map of `hexId -> IntelCard`. Each card is a **static snapshot** taken in a specific `year` (`observedYear`).
* **UI Rendering Rule:** The UI for the human player **never** renders `state.tiles` directly for unowned/unseen hexes — it renders only:
  1. **Live Vision:** Hexes currently owned by the player or occupied by their armies (always up-to-date).
  2. **Static Intel:** Hexes for which the player holds an `IntelCard` (displays the snapshot contents + a subtle year badge like `1426`, slightly aged/sepia if stale).
  3. **Shrouded Fog:** All other hexes show only their coordinate label (e.g., `E4`) on textured parchment fog.
* **Multiplayer Readiness:** Because `src/engine/` has zero DOM dependencies and explicit per-player intel snapshots, migrating to online multiplayer later only requires running `src/engine/` on a server and sending each client their own `intelCards` + live-vision slice.
