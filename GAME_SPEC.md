# Game Specification: 1459 (v3 Lean Design Spec)

> **Title:** *1459* (inspired by Fra Mauro's Map — compiled from traded merchant intelligence)  
> **Setting:** Begins in **Year 1459**  
> **Players:** 2–4 Human Players (Local Hotseat with Privacy Hand-Off Screen; online multiplayer planned next)  
> **Victory Condition:** **Last One Standing** (capture/destroy all enemy Capitals)  
> **Visual Theme:** Medieval Cartographer / Parchment — angled **2.5D war-table board** (with optional 2D flat toggle), wax seals, tactile Hexagon Intel Cards

---

## 1. The Board (61-Hex Map — 2 Tile Types + 3 Ruins)

* **Shape:** Regular hexagon of radius 4 (**61 hexes** total), axial coordinates `(q, r)` labeled `A1`–`I5`.
* **Perspective:** Viewed at a **tabletop 2.5D angle** (with a quick 2D flat toggle).
* **Fog of War:** Every hex begins hidden under parchment fog.
* **Strictly 2 Tile Types (No "Rich Clusters" or Bonus Yield Multipliers):**
  1. **Resource Hexes** (`Food`, `Wood`, or `Stone`) with a **`2d6` dice number (`2`–`12`)**. The `2d6` roll probability *alone* determines how valuable a hex is (`7` = 6/36 hottest, `6/8` = 5/36, ..., `2/12` = 1/36).
  2. **Barren Wasteland Hexes** (no resource, no dice number — empty land, buffers, and fortification chokepoints).
* **3 Ancient Ruins (Branch Relics):**
  * Three **Ruins** are hidden across the map — one for each of the 3 Skill Tree branches (*Ruin of the Hawk* → Scouting, *Ruin of the Mason* → Construction, *Ruin of Mars* → Warfare).
  * Moving a unit onto or settling an unclaimed Ruin **immediately unlocks that entire Skill Tree branch for free**.

---

## 2. Static Hexagon Intel Cards (The Signature Mechanic)

* Whenever you reveal a hex (Turn 0 Draft, On-Foot Scout, Scout Bird, or marching units), you gain a **Hexagon Intel Card** in your bottom hand.
* Each card is a **static, truthful snapshot** stamped with:
  * **Coordinate** (e.g., `D4`)
  * **Year Observed** (e.g., `1459`)
  * **Observed Contents** (resource + `2d6` roll number or Barren, Ruin presence, **which House owns the settlement or has troops stationed there**, settlement tier, units, and **which of the 6 hex edges had Walls built in that year**).
* **Live-Vision Intel Auto-Refresh:** Any hex you currently have Live Vision of (your Capital, Outposts, Cities, troop-occupied hexes, Live Spy, or Watchtower border hexes) automatically updates its Intel Card to the **current Year** each round so your own territory's Intel stays current and tradable.
* **Undo Lock-In:** During the Simultaneous WEGO Planning Phase, any player who has locked in their Year orders can click **Undo Lock-In** to unlock and edit orders/trades at any time *before* the final surviving House locks in.
* Intel is always **100% truthful** for its stamped year—never forged. Older cards visually age in sepia.

---

## 3. Turn 0 Draft (Ranked Simultaneous Blind Pick)

1. Each player privately clicks **5 shrouded hexes** on the 61-hex map to receive 5 **Year 1459** Hexagon Intel Cards.
2. Each player privately **ranks their top 3 Capital choices (`1st`, `2nd`, `3rd`)** among their 5 scouted hexes and locks them in.
3. Once all players confirm, the engine resolves all Capitals **simultaneously** (maximizing 1st choices while enforcing **≥2-hex spacing**).
4. Each player receives a **private Turn 0 result note** stating whether they won their 1st choice or were bumped to a lower rank.

---

## 4. The Year Loop, Settlements & Economy (1459, 1460, ...)

* **Starting State (`0 Food, 0 Wood, 0 Stone`, `0 Troops`):** Every House begins Year 1459 with **zero stockpiled resources** and **zero starting troops** at their Capital (you must recruit your own Infantry; your Capital still has intrinsic `+2` Capital defense). On-Foot Scouting (`1 Food`, adjacent hexes) is a separate scouting action, distinct from recruiting Melee Infantry (`2 Food`).

Each round represents **1 Year** (evolving from sequential turns to **Simultaneous WEGO Years** in `T-026`):
1. **Year Roll & Harvest (`2d6`):** Two six-sided dice are rolled and announced to all players.
   * **Outposts** (and starting **Capitals**, which begin at Outpost level) produce **+1** of their hex's resource when the Year Roll matches their dice number.
   * **Cities** (upgraded Outposts and upgraded **Capitals**) produce **+2** when the Year Roll matches their dice number.
   * Neutral hexes occupied only by marching troops do **NOT** harvest until an Outpost is built there.
2. **Annual Capital Tithe (Choose 1 Resource Each Year):**
   * Every Year, each House asynchronously chooses **+1 Food, Wood, or Stone** from their Capital so nobody is ever soft-locked on Turn 1.
3. **Simultaneous WEGO Planning & Deterministic Resolution (`T-026`):**
   * All Houses secretly queue their orders for the Year at the same time (Scouting, Tech Unlocks, Builds/Recruits, Archer Bombardments, and March arrows) and click **Lock In Year**. Truthful **Trades** are negotiated and sealed during the Planning Phase so players can act on newly acquired Intel Cards or resources.
   * Once all Houses lock in, orders resolve simultaneously in strict priority order:
     1. **Phase A — Economy, Tech & Construction:** Skill Tree unlocks, Wall segments, Outposts, Cities, and Unit Recruits resolve first.
        * *Contested Neutral Outpost Conflict:* If 2+ Houses order an Outpost on the **exact same unoccupied neutral hex** in the same Year, both Outpost orders bounce (resources refunded). To secure a contested hex, a House either **marches troops onto that neutral hex first** (blocking rivals from settling there while occupied) or **negotiates**!
        * *Wall vs. March Timing:* Because Walls finish in Phase A before Movement (Phase C), raising a Wall on an edge blocks an enemy Infantry/Cavalry march targeting that edge in the same Year (the attacker bounces back and discovers the new Wall).
     2. **Phase B — Archer Bombardment:** All ranged volleys over walls fire simultaneously before melee/cavalry marches.
     3. **Phase C — Simultaneous Marches & Combat:**
        * *Head-On Crossing (`A → B` while `B → A`):* Crossing armies intercept and fight on the border; the winner advances onto the target hex and the loser is repulsed.
        * *Shared Destination (`A → C` and `B → C`):* Armies arriving on the same neutral hex clash immediately for control of `C`. Pure **scouting** (On-Foot or Bird) on the same hex never conflicts — multiple Houses can scout the same hex peacefully.
4. **Royal Merchant (3:1 Fallback Exchange):**
   * Players can always trade **3 of any one resource → 1 of another** with the Royal Merchant.
5. **Scouting & Expansion Rules:**
   * **On-Foot Scouting (Turn 1):** Scout an adjacent shrouded hex (or march a troop onto it) to reveal it.
   * **Bird Scouting (Scouting Tier 1):** Send a flying bird **anywhere** on the map for pure **long-range Intel Cards** (for planning or trading). **Bird-scouted hexes CANNOT have Outposts built on them unless they are connected (adjacent) to your existing settlements.**
   * **No Auto-Claim:** Marching troops onto a neutral hex occupies/guards & reveals it, **without** auto-claiming it for harvest. You must spend **1 Food + 1 Wood** to build an **Outpost** on an adjacent revealed hex to harvest its resource (`+1`).
   * **Capital & Outpost Upgrades:** Once **Cities** (Construction Tier 2) is unlocked, you can upgrade any Outpost **or your Capital** (`2 Wood + 2 Stone`) to a **City** (`+2` yield on roll).
6. **Year Increments:** After resolution completes, the Year increments (`1459 → 1460`) and a new `2d6` roll begins.

---

## 5. Complementary Skill Tree (3×3 Balanced Design — Target for Wave 5)

*(Note: Wave 4 implements the lean `1/2/3` core first; Wave 5 (`T-021`) expands Scouting & Construction to this finalized symmetric **3×3** tree!)*

| Branch | Depth | Linked Ruin | Base (Turn 1) | Tier 1 | Tier 2 | Tier 3 |
| :--- | :---: | :--- | :--- | :--- | :--- | :--- |
| **🦅 Scouting** | **3** | *Ruin of the Hawk* | **On-Foot Scout** (adjacent hexes) | **Scout Bird** (`2🌾 2🪨`) — Fly anywhere on the map for 1 fresh Intel Card | **Wide Sweep** (`3🌾 3🪨`) — Bird reveals a **3-hex triangle sharing a vertex** (3 mutually adjacent hexes!) | **Live Spy** (`4🌾 4🪨`) — Designate **1 distant hex** to stay Live Vision (auto-refreshes its Intel Card every Year) |
| **🏗 Construction** | **3** | *Ruin of the Mason* | **Outpost** (`+1` yield; Capital starts at Outpost level) | **Stone Walls** (`2🌾 2🪵`) — Build cheap `1🪨` hard-block directional edge walls | **Cities** (`3🪵 3🪨`) — Upgrade Outposts & your Capital to Cities (`+2` yield) | **Watchtowers** (`4🌾 4🪵`) — Your walled/owned border hexes automatically grant **Live Vision** of adjacent hexes |
| **⚔ Warfare** | **3** | *Ruin of Mars* | **Infantry** (`2🌾`, 1 hex/yr) | **Archers** (`2🪵 2🪨`) — Unlock Archers (`1🌾 1🪵`, shoot over walls 1 hex away) | **Cavalry** (`3🌾 3🪨`) — Unlock Cavalry (`2🌾 1🪵`, move **2 hexes/yr**) | **Siege Machine** (`4🪵 4🪨`) — Unlock Siege (`2🪵 2🪨`, smash & march through hard-block walls!) |

---

## 6. Units, Hard-Block 6-Side Walls & Combat

### 4 Distinct Unit Types
| Unit | Cost | Move / Year | Unlock | Role & Special Rule |
| :--- | :--- | :---: | :--- | :--- |
| **🛡 Infantry (Melee)** | `2🌾` | 1 hex | Turn 1 | Sturdy & cheap frontline. Blocked by enemy walls (must go around). |
| **🏹 Archers (Ranged)** | `1🌾 1🪵` | 1 hex | Warfare T1 | **Shoots over walls from 1 hex away!** Bombards adjacent enemy hexes without moving in. |
| **🐎 Cavalry** | `2🌾 1🪵` | **2 hexes** | Warfare T2 | Fast raiders & flankers (2 hexes/year). Blocked by enemy walls (must go around). |
| **🪨 Siege Machine** | `2🪵 2🪨` | 1 hex | Warfare T3 | **Wall-breaker!** Can attack directly through a **Hard-Block Wall**, destroying that wall edge on victory (or breaching it on assault). |

### Directional Hard-Block 6-Side Walls
* Each owned hex has **6 individual sides** (`walls[0..5]`).
* Building a wall on 1 side costs **1 Stone** (requires Construction Tier 1). Walls are **purely constructive** (your own troops pass freely through your own gates).
* **Hard Block Rule:** Enemy **Infantry** and **Cavalry** **cannot** march across a walled hex edge at all! To take a walled hex, enemies must:
  1. **Go around** to an unwalled side,
  2. **Shoot over the wall** with **Archers** from 1 hex away, OR
  3. Bring a **Siege Machine** (Warfare Tier 3) to smash through the walled edge!

### Combat Resolution (`2d6` + Unit Strength)
* **Assault:** `2d6 + Infantry*1 + Archers*1 + Cavalry*1.5 + Siege*2 + Flanking (+1 per adjacent friendly unit hex)` vs `2d6 + Defender Units + Capital (+2)`.
* **Archer Bombardment (Over Walls):** `2d6 + Archers*2` vs `2d6 + Defender Units` — chips down enemy units from 1 hex away over any wall.
* Capturing an opponent's **Capital** eliminates that House. **Last One Standing** wins!
