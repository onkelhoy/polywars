# Polywar

Full scale low poly war game on papit. Second goal: every system is a small, decoupled package that could later move into papit (grass, terrain, city builder, animal AI, explosion, ...).

## Start here
- `.claude/plan.md`: current confirmed tasks. "Where we are" says what's next.
- `.claude/facts.md`: lasting knowledge (pipelines, conventions, how systems fit). Read the part you need.
- `.claude/backlog.md`: everything else, grouped by feature/bug (incl. paused tasks, papit reports). Don't read it unless needed.
- `.claude/bugs.md`: known bugs + workarounds (create when first needed).

## How we work
- We work in iterations: rough working version first, then the owner refines it to taste. Don't over-polish a first pass.
- Always a summarised plan before work; owner confirms. "next task" runs until no tasks left (or the given count), one line status per task.
- **NEVER create branches. All work goes straight on `main`.** No feature branches, no PRs unless the owner explicitly asks.
- "prepare PR" (only if asked): cleanup, remove done tasks from plan, tick backlog, open GitHub PR. Praise like "great job" = ask before cleaning up `plan.md`.
- No subagents. No tests unless asked.
- New packages only via `npm run create` (`@papit/create`). Each package has `views/` to be seen alone in the dev server.
- Decouple: one concern per package, config/callbacks over hardcoded game logic. Game specifics live in the game package only.
- No runtime deps outside papit without asking.
- Hosted on GitHub Pages via `@papit/static`.

## Package folders
One rule per folder; put a new package where its role says.

| folder | holds |
| --- | --- |
| `packages/games/` | playable content: camp (`@polywar/training-camp`), menu, session (shared), modes: explore, hunt, warfare |
| `packages/gameplay/` | gameplay systems: player, mover, viewmodel, weapons, ballistics, health, stress, bots, animal, vehicle, aircraft, doors |
| `packages/world/` | map generation: world (composer), sites, ways, bridges, rail, settlement, city, castle, building-builder, backyard, farm, fence, military, props |
| `packages/world/nature/` | terrain, hydrology, water, ecosystem, grass, weather (headless) |
| `packages/effects/` | explosion, impacts, debris, destruction, cloth, lightning, smoke (+ clouds), craters, fireflies, precipitation, sky |
| `packages/render/` | drawing + viewing: renderer, viewport, viewport-camera, scatter, kit-draw, shadows, ssao, light, painterly, close-dark, asset preview, gallery |
| `packages/render/materials/` | fog, grass-material, shading, terrain-material, textured |
| `packages/audio/` | sound packages: weapon, vehicle, explosion, footstep, animal, weather, ambience audio |
| `packages/content/` | asset data: `catalog` (`@polywar/assets`, the one gallery of all assets), characters, nature-assets |
| `packages/ui/` | game UI: gun-menu, lobby, room, share |
| `packages/tools/` | offline/dev tools and pure helpers (bakers, sfx-gen, noise, sweep, pathfinding, placements) |
| `packages/network/` | networking (net, ping) |
| `packages/animation/` | skeleton, ragdoll, gun-hands |

One line per package: `PACKAGES.md`.

Rule: headless logic and client-only parts (audio, drawing) stay in separate packages.

## Assets
All assets live in root `assets/` (models, audio, textures, animations) so the owner edits them in one place. Packages reference them, never copy. Target format glTF 2.0 (rigged, animations baked in the file).

## Papit
Repo `~/Developer/projects/papit`. Start with `.claude/CATALOG.md`, then READMEs. Trust code over docs. Papit bugs/missing pieces get reported to the owner, not patched here.
Key names: `engine`, `game-mesh` (mesh/skin/glTF), `armature` (FK/IK), `rigidbody`, `gjk`, `vector`, `matrix`, `quaternion`, `audio` (3D), `irregular-grid`, `game-network`, `web-component`.
Reference game: `~/Developer/games/arrow-warfare` (copy before writing new).
- `@papit/structure`: owner considers it bad, do not build on it.
