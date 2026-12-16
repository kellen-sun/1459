# Game Design Brief: Fog-of-War Information Strategy Game

> **Purpose:** Starter design document for building a novel, browser-playable, high-skill-ceiling strategy game. Intended for an **output-driven, playtest-first workflow**—iterate on gameplay feel, balance, and UX without requiring manual code review.

---

## 1. Core Vision & Pillars

* **Browser-First & Easy to Share:** Runs directly in the browser for effortless testing, hosting, and sharing.
* **High Skill Ceiling & Replayability:** Deep strategic decisions, asymmetric information, procedural maps, achievements, and a competitive **Elo rating system**.
* **Core Novelty — Truthful Information Valuation:** Players operate under fog of war and must **internally value** what their private map knowledge is worth, estimate what other players know, and decide whether—and at what price—to trade it.
* **Last One Standing:** Pure conquest/elimination victory condition.

---

## 2. Core Mechanics

### A. Map & Opening Draft ("Scout 5, Pick 1")
* The entire board starts **hidden under fog of war** (hex grid recommended for clean movement and adjacency rules; exact shape and size TBD during prototyping).
* **Turn 0 Draft:** Each player privately chooses **5 tiles** to reveal, then selects **1** of those 5 to place their starting **Capital City**.
* Players retain private knowledge of the other 4 revealed tiles. Other players may scout overlapping tiles without knowing it, creating immediate Turn-0 asymmetric intel and deduction.

### B. Active Scouting (Early, Mid, and Late Game)
* Scouting is not limited to Turn 0. Throughout the match, players can **spend resources (e.g., Gold)** to send a scout/bird to reveal hidden tiles on the map.
* **Distance Scaling:** Scouting cost can scale with distance from the player's territory or armies.
* **Tradable Output:** Information gained from mid-game and late-game scouting (resource tiles, relics/special sites, fortifications, etc.) becomes part of the player's private knowledge pool and can be traded to others.

### C. Truthful Information Trading
* **What Is Traded:** Board/tile knowledge (what is on specific tiles, resource richness, relics/special sites) traded for:
  * **Tile Intel ↔ Tile Intel** (e.g., my knowledge of tile `A3` for your knowledge of tile `E5`)
  * **Tile Intel ↔ Resources** (e.g., selling tile knowledge for Gold/Ore/etc.)
  * **Resources ↔ Resources**
* **Always Truthful (No Forgery):** Traded intel is guaranteed accurate. The mind-game comes from **selective disclosure and valuation**—offering coordinates without spoiling contents upfront, deciding how much a rival needs a region, and deducing *why* another player is offering or requesting specific tiles.

### D. Resource Gathering, Skill Tree & Building
* **Resource Gathering:** Controlled tiles and cities produce resources each turn, incorporating an element of **chance/luck** (e.g., dice rolls each turn to determine resource yields).
* **Skill-Tree-Gated Construction:** Players cannot build everything from Turn 1. They must first **invest resources into a Skill Tree** to unlock specific structures and capabilities (such as Cities, Walls/Fortifications, advanced military units, or improved scouting), and *then* spend resources to construct them on the board.
* **Buildings:** Capital City, expanded Cities, Walls/Fortifications, and other tech-unlocked structures.

### E. Marching Armies, Adjacency & Combat
* **Movement:** Players march armies across adjacent tiles, clearing fog of war, claiming territory, and positioning strategically.
* **Adjacency Effects:** Units and structures exert effects on adjacent tiles (e.g., defense/walls, flanking, contesting enemy gathering, zone of control).
* **Combat & Conquest:** Armies fight to conquer territory and destroy/capture enemy Capitals, using **dice-based chance** modified by army strength, walls/fortifications, tech upgrades, and positioning.

---

## 3. Competitive & Meta Systems

* **Win Condition:** **Last One Standing** (eliminate opponents / capture enemy Capitals).
* **Player Counts:** Designed to support **1v1** and **3–6 player** matches (3–4+ players especially amplifies multi-way info trading and social deduction). Prototyping can focus on one player count first (with AI bots for solo playtesting) and expand later.
* **Elo Rating System:** Track competitive skill rating across matches (against other players, and optionally tiered AI bots during development).
* **Achievements:** In-game milestones and achievements to reward creative strategies and boost long-term replayability.

---

## 4. Explicit Non-Goals (Keep It Lean)

To avoid feature bloat and preserve a crisp, readable core loop, **do not include**:
* **No Victory Point (VP) race** — stick to Last One Standing.
* **No seasonal event decks / random global weather cards.**
* **No lying / forged information mechanics** — keep traded intel strictly truthful.
* **No bloated extra intel categories** (no separate tech-tree intel, forecast intel, or chat-like sightings-intel trading systems—focus strictly on board/tile/relic intel).

---

## 5. Open Design Questions for Prototyping

1. **Map Shape & Size:** Exact hex-grid dimensions (e.g., 37 vs. 61 hexes) and whether the map has natural chokepoints or open borders.
2. **Resource Types:** Exact count and names (e.g., 3–4 core resources like Food/Timber, Ore/Stone, Gold) and how dice rolls map to tile yields.
3. **Skill Tree Layout:** Number of branches (e.g., Economy/Cities, Defense/Walls, Military, Scouting) and exact unlock costs.
4. **Starting Mode for v1:** Whether to build v1 around **1v1** or **3–4 players** (with AI bots filling seats until online multiplayer is added).
5. **Visual Theme:** Minimalist tactical board, parchment/cartographer map, or modern dark UI.
