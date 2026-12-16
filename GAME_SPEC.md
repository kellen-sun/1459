# Game Specification: 1459 (v1 Prototype)

> **Title:** *1459* (inspired by Fra Mauro's Map — compiled from traded merchant intelligence)  
> **Setting:** Begins in **Year 1459**  
> **Players:** 2–4 Human Players (Local Hotseat with Privacy Hand-Off Screen; online multiplayer planned next)  
> **Victory Condition:** **Last One Standing** (capture/destroy all enemy Capitals)  
> **Visual Theme:** Medieval Cartographer / Parchment (warm parchment, ink cartography, wax seals, tactile hexagon intel cards)

---

## 1. The Board (61-Hex Map)

* **Shape:** Regular hexagon of radius 4 (**61 hexes** total), using axial coordinates `(q, r)` labeled cleanly for players (e.g., `A1`–`I5` / row-column coordinates).
* **Fog of War:** Every hex begins hidden under parchment fog.
* **High-Variance Terrain & Resource Clusters:**
  * Procedural generation creates **Rich Clusters** (high-yield hexes with frequent dice numbers like `6, 7, 8`), **Standard Hexes**, and **Barren Wastelands** (low/no yield, sparse numbers like `2, 3, 11, 12`, or rocky impassable/difficult terrain).
  * **3 Core Resources:**
    * **Food** (Fields / Orchards) — sustains armies, funds scouting birds, unlocks Stone/Defense tech.
    * **Wood** (Forests / Timberlands) — builds structures & cities, unlocks Military & Scouting tech.
    * **Stone** (Quarries / Highlands) — fortifies Walls & Cities, unlocks Economy & Food tech.
* **Dice Numbers (`2d6`):**
  * Each resource-producing hex has a number from `2` to `12`.
  * **`7` is the most valuable number** (highest roll probability on `2d6`), making `7`-hexes prime targets to scout, trade intel about, and fight over.
* **4 Branch Relics:**
  * Four ancient **Relics** are hidden across the map (one for each Skill Tree branch: *Agronomy*, *Fortification*, *Warfare*, *Falconry*).
  * Moving an army onto a Relic hex claims it and **immediately unlocks that entire Skill Tree branch for free** — no resource investment needed.

---

## 2. Static Hexagon Intel Cards (The Signature Mechanic)

* Whenever you reveal a hex (via Turn 0 Draft, sending a Scout Bird, or marching adjacent/onto it), you gain a **Hexagon Intel Card** in your hand at the bottom of the screen.
* Each Intel Card is a **static, truthful snapshot** stamped with:
  * **Coordinate** (e.g., `D4`)
  * **Year Observed** (e.g., `1426`)
  * **Observed Contents** (terrain, resource richness, dice number, Relic presence, and any City/Wall/Army present *in that year*).
* **Important:** Intel is always **100% truthful** for the year stamped on the card, never forged. However, the board changes over time—a 1426 card might not reflect a Wall built in 1430.
* Re-scouting a hex updates your card to the newer year.

---

## 3. Turn 0 Draft ("Scout 5, Rank Top 3 — Simultaneous Blind Pick")

1. Every player privately clicks **5 hexes** on the shrouded 61-hex map to scout them, receiving 5 **Year 1459** Hex Intel Cards.
2. Each player then **secretly ranks their top 3** of those 5 scouted hexes (`1st`, `2nd`, `3rd` priority) as Capital candidates and locks in their choices. The remaining 2 scouted hexes serve as automatic `4th` and `5th` emergency fallbacks.
3. **Simultaneous Resolution & 2-Hex Spacing Rule (Zero Info Leakage):**
   * No Capitals are placed during individual draft turns, eliminating turn-order probing and hidden-position leakage.
   * Once the final House locks in its 3 ranks, the engine simultaneously resolves all Capitals across all valid combinations, enforcing **≥2 hex spacing** between every pair of Capitals while minimizing total preference cost (`1st: 0`, `2nd: 2`, `3rd: 5`, `4th: 30`, `5th: 40`, with fair random tie-breaking). If no combination satisfies ≥2 spacing, it falls back to any distinct-hex assignment.
   * Each House receives a private **Turn 0 Capital Result** notice on Year 1459 indicating whether their 1st choice stood uncontested or whether a nearby conflict placed them at a lower-ranked choice, alongside one neutral public Chronicle announcement.

---

## 4. The Year Loop (1426, 1427, ...)

Each round represents **1 Year**:
1. **Year Roll (`2d6`):** Two six-sided dice are rolled and announced to all players.
2. **Resource Harvest:** Every player gathers resources from all controlled hexes (and bonus yields from Cities) whose dice number matches the Year Roll. (Capitals also provide a small guaranteed baseline drip so nobody gets completely soft-locked by bad rolls.)
3. **Player Turns:** Each surviving player takes their actions for the year:
   * **Send Scout Bird:** Spend **Food** (base cost + distance scaling from nearest owned hex/army) to reveal any shrouded or stale hex and receive a fresh Hex Intel Card stamped with the current year.
   * **Trade (Truthful Intel & Resources):** Propose deals to any other player:
     * *Intel Card ↔ Intel Card* (propose by coordinate + year stamp *without* revealing contents until accepted!)
     * *Intel Card ↔ Resources* (sell or buy map knowledge for Food/Wood/Stone)
     * *Resources ↔ Resources*
   * **Unlock Skill Tree Nodes:** Invest complementary resources to unlock structures and upgrades.
   * **Build / Recruit:** Construct Cities, Walls, or recruit Armies on owned hexes.
   * **March Armies & Attack:** Move armies to adjacent hexes to clear fog, claim territory, capture Relics, or engage enemy forces.
4. **Year Increments:** Once all players finish their turn, the year advances (`1426 → 1427`) and the next `2d6` roll begins.

---

## 5. Complementary Skill Tree (Clash-of-Clans Style)

Each branch requires spending **complementary resources** to unlock benefits in another domain:

| Branch | Relic | Primary Cost | Tier 1 | Tier 2 | Tier 3 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Economy (Granaries & Cities)** | *Relic of Plenty* | **Stone & Wood** | **Settlers** (Unlock building Cities) | **Granary Network** (+1 bonus resource on City harvest) | **Grand Charter** (Cities harvest on adjacent rolls ±1) |
| **Fortification (Walls & Bastions)** | *Relic of the Bastion* | **Food & Wood** | **Stone Walls** (Unlock building Walls: +2 Defense) | **Watchtowers** (Walls grant +1 Defense to adjacent owned hexes) | **Citadel** (Capitals & Walled Cities get +3 Defense) |
| **Warfare (Armies & Tactics)** | *Relic of Mars* | **Wood & Stone** | **Barracks** (Recruit larger armies cheaply) | **Flanking Doctrine** (+1 Attack per additional adjacent friendly army) | **Siegecraft** (Ignore 2 points of enemy Wall defense) |
| **Falconry (Scouting & Trade)** | *Relic of the Hawk* | **Food & Stone** | **Swift Birds** (-1 distance penalty on Scout Birds) | **Keen Eyes** (Scout Birds also reveal 1 random adjacent hex) | **Master Cartographer** (Scout Birds cost 50% less Food) |

---

## 6. Combat & Adjacency

* **Movement:** Each army may march **1 hex per year** (clearing fog on arrival and claiming neutral hexes).
* **Combat Resolution (`2d6` + Modifiers):**
  * **Attacker Score:** `2d6 + Army Strength + Flanking Bonus (adjacent friendly armies) + Tech Bonuses`
  * **Defender Score:** `2d6 + Army Strength + Wall/Capital Defense + Adjacent Watchtower Bonus`
  * Higher total wins the hex; losses scale with the margin of victory.
  * Capturing an opponent's **Capital City** eliminates that player (their remaining territory becomes neutral/contested). Last player with a standing Capital wins!
