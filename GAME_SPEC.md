# Game Specification: 1459 (v2 Design Spec)

> **Title:** *1459* (inspired by Fra Mauro's Map — compiled from traded merchant intelligence)  
> **Setting:** Begins in **Year 1459**  
> **Players:** 2–4 Human Players (Local Hotseat with Privacy Hand-Off Screen; online multiplayer planned next)  
> **Victory Condition:** **Last One Standing** (capture/destroy all enemy Capitals)  
> **Visual Theme:** Medieval Cartographer / Parchment — angled **2.5D war-table board** (with optional 2D flat toggle), wax seals, tactile Hexagon Intel Cards

---

## 1. The Board (61-Hex Map & Clean Visuals)

* **Shape:** Regular hexagon of radius 4 (**61 hexes** total), axial coordinates `(q, r)` labeled `A1`–`I5`.
* **Perspective:** Viewed at a **tabletop 2.5D angle** (CSS 3D perspective tilt + extruded hex thickness/shadows) with a quick 2D/3D view toggle.
* **Fog of War:** Every hex begins hidden under parchment fog.
* **Clean Tile Readability (No Noisy Text Labels):**
  * Do **not** print words like `"Rich"` or `"Std"` on hexes.
  * Communicate terrain & richness cleanly through visuals: color tint, single vs. double resource icon (for rich clusters), and a clean `2d6` dice number badge (`7` highlighted in gold). Barren wastes show pale parchment/rocky texture with no roll badge.
* **3 Core Resources:**
  * **Food** (Fields / Orchards) — recruits Infantry/units, funds Scout Birds, unlocks Fortification tech.
  * **Wood** (Forests / Timberlands) — builds Outposts & Cities, recruits Archers/Cavalry, unlocks Warfare & Economy tech.
  * **Stone** (Quarries / Highlands) — builds cheap directional Hex-Edge Walls & Cities, unlocks Economy & Falconry tech.
* **Dice Numbers (`2d6`):**
  * Resource hexes have numbers `2`–`12`. **`7` is the most valuable number** (highest `2d6` frequency).
* **4 Branch Relics:**
  * Four ancient **Relics** are hidden across the map (one per Skill Tree branch). Moving a unit onto an unclaimed Relic hex immediately **unlocks that entire Skill Tree branch for free**.

---

## 2. Static Hexagon Intel Cards (The Signature Mechanic)

* Whenever you reveal a hex (Turn 0 Draft, Scout Bird, or moving adjacent/onto it), you gain a **Hexagon Intel Card** in your hand at the bottom of the screen.
* Each card is a **static, truthful snapshot** stamped with:
  * **Coordinate** (e.g., `D4`)
  * **Year Observed** (e.g., `1459`)
  * **Observed Contents** (resource, richness, `2d6` number, Relic, settlement tier, units, and **which of the 6 hex edges had Walls built in that year**).
* Intel is always **100% truthful** for its stamped year—never forged. Stale cards visually age in sepia, making fresh mid-game scouting and Intel Card trades crucial (e.g., checking whether a rival fortified their East edge since 1459).

---

## 3. Turn 0 Draft (Ranked Simultaneous Blind Pick)

1. Each player privately clicks **5 shrouded hexes** on the 61-hex map to receive 5 **Year 1459** Hexagon Intel Cards.
2. Immediately afterward, that player privately **ranks their top 3 Capital choices (`1st`, `2nd`, `3rd`)** among their 5 scouted hexes and locks them in.
3. Once every player has locked in their top 3 ranks, the engine resolves all Capitals **simultaneously** (maximizing 1st-choice placements while enforcing **≥2-hex spacing** between every pair of Capitals).
4. Each player receives a **private Turn 0 result note** stating whether they won their 1st choice or were bumped to a lower rank (without revealing who contested them or which direction).

---

## 4. The Year Loop & Resource Economy (1459, 1460, ...)

Each round represents **1 Year**:
1. **Year Roll (`2d6`):** Two six-sided dice are rolled and announced to all players.
2. **Resource Harvest:**
   * Controlled **Outposts** produce **+1** of their hex's resource when the Year Roll matches their number (rich tiles add +1 bonus).
   * Controlled **Cities** and **Capitals** produce **+2** when the Year Roll matches their number (plus Economy tech bonuses).
3. **Capital Baseline Tithe (Choose 1 Resource Each Year):**
   * At the start of each player's turn in a new Year, their Capital grants **+1 of any resource they choose** (Food, Wood, or Stone). This ensures no player is ever hard-locked out of Wood/Stone/Food on Turn 1.
4. **Royal Merchant (3:1 Fallback Exchange):**
   * Players can always trade **3 of any one resource for 1 of another** with the Royal Merchant (worse than player-to-player trading, preventing soft-locks).
5. **Player Actions:**
   * **Send Scout Bird:** Spend Food (scaling with distance) to chart any hidden/stale hex with a fresh Year-stamped Intel Card.
   * **Trade Ledger:** Propose or accept truthful sealed trades (Intel Cards by Coordinate+Year without spoiling contents, and/or Resources).
   * **Expand — Build Outpost ("Rudimentary House"):** On any **adjacent neutral hex you have Intel on**, spend **1 Food + 1 Wood** to establish an **Outpost** (+1 yield on roll).
   * **Upgrade Outpost → City:** Once Economy Tier 1 is unlocked, spend **2 Wood + 2 Stone** to upgrade an Outpost to a **City** (+2 yield on roll).
   * **Build Directional Wall Segment:** Click any of the **6 edges** of an owned hex to build a wall segment for **1 Stone** (cheap!).
   * **Unlock Skill Tree Nodes**, **Recruit Units**, **March / Bombard**.
6. **Year Increments:** After the last surviving House ends its turn, the Year increments (`1459 → 1460`) and a new `2d6` roll begins.

---

## 5. Units, Directional Walls & Combat

### 3 Distinct Unit Types
| Unit | Cost | Move / Year | Special Ability & Role |
| :--- | :--- | :--- | :--- |
| **Infantry (Melee)** | 2 Food | 1 hex | Sturdy & cheap frontline. Absorbs hits first; strong holding walled hexes and capturing Capitals. |
| **Archers (Ranged)** | 1 Food + 1 Wood | 1 hex | **Shoots over walls from 1 hex away!** Can bombard an adjacent enemy hex without moving in, ignoring directional wall defense. |
| **Cavalry** | 2 Food + 1 Wood | **2 hexes** | Fast raiders & flankers. Moves up to 2 hexes/year to snatch Relics or strike unwalled flanks; penalized when attacking head-on into a walled edge. |

### Directional 6-Side Hex Walls
* Every hex has **6 sides** (`edges[0..5]`, corresponding to the 6 axial neighbor directions).
* Each side can independently have a **Wall segment** built for **1 Stone** (requires Fortification Tier 1).
* A wall segment grants **+2 Defense** (or more with Fortification tech) **only** against melee/cavalry attacks crossing **that specific edge**.
* **Archers shoot right over walls** from 1 hex away, ignoring wall defense!

### Combat Resolution (`2d6` + Modifiers)
* **Melee / Cavalry Assault:** Attacker marches into an enemy hex across a specific edge.
  * `Attacker = 2d6 + Infantry*1 + Cavalry*1.5 + Archers*1 + Flanking Bonus + Tech`
  * `Defender = 2d6 + Total Defending Units + Edge Wall Bonus (if attacking across a walled edge) + Capital/Watchtower Bonus`
* **Archer Ranged Bombardment (1 hex away):**
  * Archers fire from an adjacent owned hex **over walls** (`2d6 + Archer Count` vs `2d6 + Defender Units`, ignoring Wall defense) to whittle down enemy garrisons before Infantry/Cavalry storm the hex!
* Capturing an opponent's **Capital City** eliminates that House. **Last One Standing** wins!

---

## 6. Complementary Skill Tree (Clash-of-Clans Style)

| Branch | Relic | Primary Cost | Tier 1 | Tier 2 | Tier 3 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Economy (Outposts & Cities)** | *Relic of Plenty* | **Stone & Wood** | **Settlers Charter** (Upgrade Outposts → Cities: +2 yield) | **Granary Network** (+1 bonus resource on City harvest) | **Grand Charter** (Cities harvest on adjacent rolls ±1) |
| **Fortification (6-Side Walls)** | *Relic of the Bastion* | **Food & Wood** | **Stone Walls** (Build cheap 1-Stone directional edge walls: +2 Def) | **Watchtowers** (Walled hexes grant +1 Def to adjacent friendly hexes) | **Citadel Keep** (Capitals & Cities gain +3 base Defense) |
| **Warfare (Melee, Ranged, Cavalry)** | *Relic of Mars* | **Wood & Stone** | **Archery Ranges** (Unlock recruiting Archers — shoot over walls from 1 hex away) | **Cavalry Stables** (Unlock recruiting Cavalry — 2 hex move/year + flanking) | **Siegecraft** (Ignore 2 points of enemy Wall & Citadel defense) |
| **Falconry (Scouting & Intel)** | *Relic of the Hawk* | **Food & Stone** | **Swift Birds** (-1 distance penalty on Scout Birds) | **Keen Eyes** (Scout Birds also reveal 1 random adjacent hex) | **Master Cartographer** (Scout Birds cost 1 Food flat) |
