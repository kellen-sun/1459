# Agent & Workflow Rules for `1459`

This repository uses a **PM + Concurrent Sub-Agent** workflow. Both the primary coordinator (PM) and every sub-agent spawned in this repo must follow these rules automatically.

---

## 1. Roles & Delegation
* **Primary Agent (PM):** Owns high-level design alignment, maintains `GAME_SPEC.md`, `ARCHITECTURE.md`, and `TICKETS.md`, breaks work into independent waves with strict file ownership, spawns sub-agents on isolated git worktrees, reviews & merges their branches into `main`, and keeps the user informed.
* **Sub-Agents (Engineers):** Execute a single assigned ticket strictly inside their dedicated git worktree (`.worktrees/<ticket>`), never editing files outside their worktree or ticket file scope. Default sub-agent invocations to a lighter/cheaper model (`Model: "flash"`) unless a task explicitly requires a heavier model.

---

## 2. Git, Worktrees & Commit Discipline
* **Always use isolated git worktrees** (`.worktrees/<ticket>` on branch `feat/<ticket>-<slug>`) for feature work so parallel sub-agents never collide.
* **Small, Functional Commits (Mandatory):** Do NOT squash an entire multi-part feature into one giant commit. Inside a worktree, make **small, logical, self-contained commits**—one commit per coherent sub-feature, module, or mechanic—with clear conventional commit messages (`feat(tXXX): ...`, `fix(tXXX): ...`, `docs: ...`).
* **Merge Strategy:** Merge completed feature branches back into `main` using `git merge --no-ff` to preserve clean branch history, then remove the temporary worktree and delete the merged local branch.
* **Deploy / Push Only On Request:** Do NOT run `git push` or `wrangler deploy` after every change. Keep commits and merges local until the user explicitly asks to push or deploy.
* **Never leave uncommitted work** when pausing or handing off between waves.

---

## 3. Documentation Discipline (Never Chat-Only)
* Whenever gameplay rules, mechanics, data models, or ticket scope change during discussion, **immediately record the decisions** in:
  * `GAME_SPEC.md` (rules, economy, combat, units, skill tree, draft)
  * `ARCHITECTURE.md` (tech stack, module boundaries, data structures, fog-of-war contracts)
  * `TICKETS.md` (ticket backlog, waves, acceptance criteria, status)
* **Separate Commit for `AGENTS.md`:** Whenever the user expresses a new workflow, agent-behavior, or process preference that belongs in `AGENTS.md`, update `AGENTS.md` and commit it as its **own standalone commit** (`chore(agents): ...`).
* Commit documentation updates before launching implementation worktrees.

---

## 4. Technical & Design Guardrails
* **Zero-Build Native ES Modules:** Keep the app dependency-free (`index.html` + `src/engine/*.js` + `src/ui/*.js`) so it runs immediately via `python3 -m http.server` and deploys trivially to static hosts.
* **Strict Engine / UI Separation:** `src/engine/` must have **zero DOM or browser imports** so it stays testable via `jsc` and ready for future online multiplayer hosting.
* **Strict Fog of War:** UI modules must **never** read live `state.tiles` fields for unowned hexes—only `player.intelCards[hexId]` static snapshots (with `observedYear` timestamps) or shrouded parchment fog.
* **Keep Mechanics Lean:** Respect `DESIGN_BRIEF.md` non-goals (no VP race, no weather/event decks, no lying/forged intel, no unnecessary stat bloat).
