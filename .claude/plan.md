# Plan

## Where we are
Phase 0 (bugs) is done (flight W / S, camp bomber, tank self kill). Next: phase 1 (package restructure), task 1.1.
Work the phases in order, the tasks in each phase top down. One line status after each task (`done task, n/total, next`).

## How to use this plan (read first)
- Every task says **Where** (files / packages), **Do** (steps), **Done when** (how to check). Do only that; rough first pass, the owner refines.
- Before a task: read the files under Where. Trust the code over this text; if they disagree, follow the code and note it in the status.
- After editing a package's `src/`: `npm run build` in that package. New package or new dependency: `npm install` at the root, then restart the dev server (`node bin/start.mjs -- --port 4100`).
- Check headless with playwright (see `facts.md` "Working notes"). Commit on `main` after each task (never a branch).
- New packages only with `npm run create`. No new runtime deps outside papit without asking. Papit bugs: report to the owner, don't patch papit.
- When a task is done: tick it `[x]` here. When a whole phase is done: move its useful notes to `facts.md`, delete the phase from this file.

---

## Phase 1: package restructure
Goal: folders say what a package is for; the owner can read one file to know what each package does. Package names (`@polywar/x`) stay unless a rename is listed.

### 1.1 [x] PACKAGES.md
- **Where**: new `PACKAGES.md` in the repo root.
- **Do**: one line per package: name, folder, what it does (one sentence, plain words), headless or client. Read each package's README / `src/index.ts` to write it. Group by the new folders below (write the new folder even before moving).
- **Done when**: every `packages/**/package.json` has a line.

### 1.2 [ ] Move folders
New layout (old folder -> new folder):
| new folder | packages |
| --- | --- |
| `packages/games/` | training-camp (rename folder `camp`, keep name `@polywar/training-camp`), frontline (stays until phase 4 splits it), later: menu, session, explore, hunt, warfare |
| `packages/gameplay/` | everything in `packages/gameplay/` (player, mover, viewmodel, weapons, ballistics, health, stress, bots, animal, vehicle, aircraft, doors) |
| `packages/world/` | world, sites, ways, bridges, rail, settlement, city, castle, building-builder, backyard, farm, fence, military, props |
| `packages/world/nature/` | terrain, hydrology, water, ecosystem, grass, weather (headless) |
| `packages/render/` | everything in `packages/ui/viewport/` (renderer, viewport, viewport-camera, scatter, kit-draw, shadows, ssao, light, painterly, close-dark, 3d-asset-preview, gallery) |
| `packages/render/materials/` | everything in `packages/library/materials/` (fog, grass-material, shading, terrain-material, textured) |
| `packages/effects/` | everything in `packages/world/fx/` (explosion, impacts, debris, destruction, cloth, lightning) + smoke, craters, fireflies, precipitation, sky (from world/nature) |
| `packages/audio/` | unchanged |
| `packages/animation/` | unchanged (skeleton, ragdoll, gun-hands) |
| `packages/content/` | `packages/library/` catalog, characters, nature-assets |
| `packages/network/` | unchanged (net, ping) |
| `packages/tools/` | everything in `packages/utils/` (destructible-bake, mesh-bake, sfx-gen, noise, sweep, pathfinding, placements) |
| `packages/ui/` | gun-menu (from ui/game); lobby, room, share stay until 3.x merges them into menu |
- **Do**: `git mv` one group at a time. After each group:
  1. Fix relative paths inside the moved packages: `tsconfig.json` `extends`, `package.json` scripts, `views/**/index.html` script / import map paths (`../../../`), any `../../` asset paths. Folder depth changes break these.
  2. Fix code that points into a package by path: `grep -rn "packages/<old>/" --include=*.{js,ts,mjs,html,json,md,py}` (tools/, bin/, views, CLAUDE.md, facts.md).
  3. `npm install` at the root (workspaces glob `packages/**/*` already finds the new folders), `npm run build` in each moved package, restart the server.
  4. Open one view of each moved package (playwright, no page errors) + camp + frontline play.
- **Done when**: old folders `play/`, `library/`, `utils/`, `ui/viewport/`, `world/fx/` are gone, camp + frontline + 3 package views load without errors. Update the folder table in `CLAUDE.md` and `PACKAGES.md`.

### 1.3 [ ] Merge lobby + room + share into the menu (do in phase 3.1, listed here so the restructure is complete)

---

## Phase 2: a world that makes sense
Owner screenshots (Desktop, 2026-11-29 23.08-23.11): towns on plateaus with 100 m sheer cliffs, roads 15-20 m wide with broken joins and triangle spikes, a church sunk into a gully, roads cut into cliffs.
Check every task in `world/views/world` (top down + walk) on 3 world codes; screenshots before / after in the status.

### 2.1 [ ] Checker view (do first, it measures the rest)
- **Where**: new view `packages/world/world/views/check/` (index.html + main.js), uses `World`.
- **Do**: generate a world, then list + mark problems: building pieces whose base is > .3 m above or below the ground (floating / buried), lots or landmarks on slope > `maxSlope`, terrain steps > 3 m inside 6 m around a settlement (cliffs), road segments steeper than 12% or with width > 9 m, roads crossing walls / houses, rail without a station. Show counts in a panel and red markers in the view; `window.check()` returns the counts (for headless).
- **Done when**: the counts print headless for one world code.

### 2.2 [ ] Towns sit on the land (no plateau cliffs)
- **Where**: `packages/world/world/src/world.ts` `laySettlements` (the press loop sets every grid node inside `R = radius * 1.3 + 10` to `ground.height`, a hard disc edge = cliff), `@polywar/settlement` `settlementGround`.
- **Do**: (a) pick sites by slope: the loop already measures `lo` / `hi` round the site; skip a site when `hi - lo` > 25 m (town) / 15 m (village). (b) Blend the press out: weight = 1 inside `radius`, falls smoothly to 0 at `R + 40`; new height = mix(original, pressed, weight). (c) In the settlement, terrace lots: each lot keeps its own flat height, steps between lots max 1.5 m (retaining wall piece if more).
- **Done when**: checker "cliff steps round settlements" is 0 on 3 codes; screenshots show towns on gentle slopes.

### 2.3 [ ] Roads: sane widths, clean joins, sloped cuts
- **Where**: `packages/world/ways/src/` (road classes / widths, `roads/terrain.ts` cut + fill, mesh building), `world.ts` where roads become streets.
- **Do**: widths by class: track 2.5 m, lane 3.5 m, road 5.5 m, main 7 m (find where `width` is set per road and cap it). Junctions: one joined patch where roads meet (no overlapping strips, no spikes: drop strip triangles whose normal flips). Cut / fill: banks at max 35° slope over 3-12 m beside the road, never vertical; very deep cut (> 12 m) = tunnel (2.5), very high fill (> 10 m) = bridge.
- **Done when**: checker road width / spike counts are 0; screenshot of a town crossing looks like a street, not a car park.

### 2.4 [ ] Landmarks on their own pad
- **Where**: `@polywar/city` / `@polywar/settlement` landmark placement (church, hall, ...), `maxSlope`.
- **Do**: each landmark gets a flat pad (its footprint + 4 m), pressed like lots (2.2 blend). If the pad needs > 4 m cut / fill, move the landmark to another lot or skip it.
- **Done when**: checker buried / floating building count is 0 for landmarks.

### 2.5 [ ] Rail + tunnels + stations
- **Where**: `@polywar/rail`, `@polywar/ways` (`structures` kinds `portal`, bridges), `world.ts` `furnish`.
- **Do**: rail joins towns (largest first), max grade 3%; through hills a tunnel (portal model at both ends, no track drawn inside the hill), over valleys a bridge; a small station (platform + shed from the kit) where it enters a town. Make sure it is drawn in the frontline play view too.
- **Done when**: on 3 codes the rail is visible end to end, every tunnel has two portals, every town on the line has a station.

### 2.6 [ ] Walking tracks that lead somewhere
- **Where**: `@polywar/ways` trails, `furnish` (trail furniture).
- **Do**: trails only between real places: village <-> farm, town <-> viewpoint / peak, road <-> bridge / ford, along rivers. Drop trails that end in nothing. Steps where steep (already `logSteps`), boardwalks over wet ground (already).
- **Done when**: checker "trail dead ends" = 0.

### 2.7 [ ] Placement rules overall
- **Do**: military camps away from towns (> 300 m), farms round villages, airfield on the flattest open land, nothing on > 30° slopes, nothing in rivers. Put the numbers in one `PLACEMENT` table in `world.ts` (settings) so the owner can tune.
- **Done when**: checker all zeros on 3 codes; owner looks.

### 2.8 [ ] Building-builder bugs (from `bugs.md`)
- Tall / narrow houses: floating jetty posts, bare tower boxes, wing blocks with no roof, tunnel arch stone block, waterwheel supports. See `bugs.md` for the check loop. One bug per commit; delete it from `bugs.md` when fixed.

### 2.9 [ ] World leftovers
- Castle: city places a castle on a hill with a village below, city walls via `walls()`, moat water mesh, cannon asset, wooden palisade style, side paths in the yard. Roads must not run through castle walls (gate or around).
- Farm: yard + fields not all brown (paint by kind), animals in the farm pens (from `wildlife.js` farm herds), props / village lods.
- Military: bunkers breakable (hook world military pieces into `@polywar/destruction` like the camp does), hill lines with more than 2-3 bunkers, hedgehog stance.
- Save / load a generated world: bake to a file (skip generation), later send over the network.

---

## Phase 3: menu (`packages/games/menu`, `@polywar/menu`)
Flow: start screen -> pick mode (Explore / Hunt / Warfare) -> Warfare asks Offline / Online -> setup -> play. Explore and Hunt are offline only. Menus are paper sheets (owner can switch to glass later: keep the look in one CSS file).

### 3.1 [ ] Package + screens skeleton
- **Where**: `npm run create` -> `packages/games/menu`. Move the useful parts of `ui/game/lobby`, `room`, `share` in (game list, room, share link), then delete those three packages.
- **Do**: one web component `pw-menu` with screens: start, mode, online / offline, setup, online list, room. Back button on each. Keys: Enter / Esc.
- **Done when**: you can click through every screen in `menu/views/menu`.

### 3.2 [ ] Background scene
- **Where**: a tool script `packages/tools/...` or `tools/menu-scene.mjs` that builds a small terrain (`@polywar/terrain`, 512 m, hills + trees + a road) once and saves it to `assets/menu/scene.glb` (+ `scene.json` for tree / prop placements). The menu loads only the files (no generation at runtime).
- **Do**: place in the scene: a soldier (character model, idle clip), 2-3 tanks / a jeep (stylised: our vehicle models), a few trees, sandbags. 5 camera presets per screen (start: wide, far away; warfare: the soldier close; hunt: a deer / hunter; explore: landscape). Pick a preset at random on load, slow drift.
- **Done when**: the menu view shows the scene behind the menu, a new angle on reload, < 3 s load.

### 3.3 [ ] Time + light from the clock
- **Do**: `sky.setTime(local hour)` from `new Date()`; sun / moon / night light as in the world view.
- **Done when**: at 22:00 local the menu scene is night.

### 3.4 [ ] Lobby music
- **Where**: `assets/audio/songs/menu/` ("March of Resolve.mp3", "March of the Brave.mp3").
- **Do**: play shuffled, loop the list, fade out when the game starts; volume slider + mute in the start screen (saved). Start on the first click (browsers block autoplay).
- **Done when**: music plays after the first click, mute is remembered.

### 3.5 [ ] Setup screen (world + mode tweaks)
- **Do**: world: size (small 1.5 km / medium 3 km / large 6 km), preset (grassland, mountains, desert, beach / islands, forest: add these to `terrain/src/presets.ts` as option sets if missing), roads on / off, towns (none / few / many), rail on / off, animals on / off, seed (random button). Mode tweaks (only what fits the mode): Warfare: bots count, bot skill, vehicles on / off, planes on / off; Hunt: animal amount, predators on / off; Explore: vehicles on / off, time of day. Output = URL params + world code for the game page.
- **Done when**: "play" opens the mode page with those settings and they take effect.

### 3.6 [ ] Online list + create
- **Do**: list of open games on the network (game-network, like `pw-lobby` did), join; create = setup screen (3.5) + host. Warfare only.
- **Done when**: two browsers: one creates, the other sees it in the list and joins into the same world.

### 3.7 [ ] Wire it as the start page
- **Do**: the site root (GitHub Pages) opens the menu; camp stays reachable as "training camp" in the start screen.

---

## Phase 4: game modes as packages
Split `packages/game/frontline` (main.js does everything now) into a shared session + one package per mode. All via `npm run create`.

### 4.1 [ ] `@polywar/session` (games/session)
- **Do**: move from frontline `views/play/main.js`: world load (from settings), player, health, planes / vehicles, doors, HUD base, pause menu, online sync (`sync.js`), wildlife setup. API: `const s = await session(settings)`; `s.tick(fn)`, `s.hud`, `s.world`, `s.player`.
- **Done when**: frontline play still works on top of it.

### 4.2 [ ] `@polywar/explore`
- Free walk / drive / fly, no enemies, animals if on. Map key (M) with the world from above.

### 4.3 [ ] `@polywar/hunt`
- Wildlife on, rifle + binoculars, kill tally + trophy list, animals flee / predators attack (from `wildlife.js`). Goal text: "hunt 3 deer" etc. (simple goals list).

### 4.4 [ ] `@polywar/warfare`
- From `war.js` / `jeeps.js` / `soldier.js`. Clear goal: capture areas (outpost, airfield, towns as more areas), a score per side (tickets), win when the other side has no tickets or no areas. HUD: goal line + area owners + score. Bots get orders from the areas (no wandering: scouts patrol near their area, max 120 m). Online warfare = this with `session` sync.
- **Done when**: a full round can be won or lost offline; online two players in one round.

### 4.5 [ ] Delete `packages/game/frontline`
- After 4.1-4.4 work; links in the menu point at the new mode pages.

---

## Phase 5: bots look alive
### 5.1 [ ] No gliding
- **Where**: `war.js` (clip time), `soldier.js` (clip pick).
- **Do**: advance the walk / run clip by distance moved, not by time: `clipTime += speed * dt / strideLength` (stride per clip: measure the foot travel of one loop). Blend idle <-> walk <-> run by speed. Turn: body yaw eases toward the move direction (max ~4 rad/s), turning in place plays a small step.
- **Done when**: feet don't slide in a slowed down screen recording (headless screenshots every 50 ms).

### 5.2 [ ] New clips on the base rig (Blender)
- **Where**: `assets/models/characters/base/model.blend`, export with `--bake` (see `characters/src/rigs.ts` comments), Blender is `/Applications/Blender.app/Contents/MacOS/Blender -b`.
- **Do**: script `tools/blender/packs/soldier-clips.py` that keys (on a copy, never saving the owner's blend unless asked): rifle walk, rifle run, crouch idle, crouch walk, aim stand / crouch, turn left / right, hit react, death fall (2). Then export to every soldier character glb. Replace the code crouch pose in `soldier.js` with the clip.
- **Done when**: the clips play on bots in frontline / warfare; owner reviews and refines in Blender.

### 5.3 [ ] Kill = ragdoll
- **Where**: `@polywar/ragdoll` (`HumanRagdoll`, already used for the player's knockdown), `soldier.js` (draw), `war.js` / `sync.js` (dead bots / remote players).
- **Do**: on death the bot's body becomes a HumanRagdoll from its current pose + the hit's push (direction, round energy / blast); it settles and stays (sleep ~20 s like debris, cap ~30 bodies, oldest freeze). The rifle drops as debris. Online: the host sends the death push, every client runs its own ragdoll (no sync after).
- **Done when**: shot bots fall by the hit's direction, blasted bots fly; no T-pose / flat bodies.

### 5.4 [ ] Hit zones change the soldier (bots + player body)
- **Where**: `@polywar/health` (zones head / torso / arms / legs / feet, `sever`, `mobility`), `@polywar/bots` (`pierce` picks the zone), `soldier.js`.
- **Do**: per zone effects on bots: head = most kills; torso = slows, bleeds; arm hit = aim shakes, slower fire; both arms = drops the rifle; leg hit = limps (slow, clip with a limp: 5.2), both legs = crawls / down; a hit always flinches (hit react). Severed (rifle at close range, blasts): the hand or forearm comes off (hide the bones below the cut, scale ~0; the piece flies as a small debris body), the rest of that arm hangs limp (that arm's chain runs as a ragdoll chain from the shoulder while the body keeps animating; IK released). Same for a foot / lower leg: the soldier goes down. Blood: a dark decal + drip trail (impacts package) at the wound.
- **Done when**: shooting each zone headless gives the listed effect; a severed forearm dangles.

### 5.5 [ ] Bleeding out
- **Do**: bots: bleeding (health already bleeds + clots) slows them, then they sit / lie down, then die (ragdoll from the slumped pose). Player: see 5.6.

### 5.6 [ ] Shock vision for the player (bleeding, concussion, death)
- **Where**: player screen effects (`@polywar/close-dark`, daze / blur / ringing in camp `grenades.js` + `health.js`, `Knockdown` out cold), renderer post pass.
- **Do**:
  - Bleeding: colour drains to grey as blood is lost; the image gets brighter and brighter (exposure up); dark creeping in the corners (vignette).
  - Death: fade to very bright (white-out), not black.
  - Knocked out: black while the eyes are shut (as now). On waking the eyes open on a super bright, washed out image that slowly settles (~6-10 s, eased: fast at first, slow at the end): eye light adaptation. Together with the ringing + motion blur already there = the concussion / shock feel.
  - Brightness depends on the scene: the over-exposure scales with what you look at (average scene light), so at night it's only blurry / groggy, unless you look at a light (lamp, fire, flare, explosion, moon), which blooms hard.
  - Bright light while dazed (or a near blast / staring at a lamp) raises the arm over the eyes: the reflex (7.12) — do 7.12 together with this.
- **Done when**: three headless screenshots each (bleeding 50% / 90%, death, waking by day vs night) look as described; owner tunes.

---

## Phase 6: vehicles + destruction
- [ ] 6.1 Crash / fling / blast shock -> health damage (thresholds in `nades.fling`, `Vehicle.crashAt`).
- [ ] 6.2 Bug: after a bike crash the rider once shot up high (fling / ragdoll launch). Reproduce in camp, fix.
- [ ] 6.3 Vehicle damage: jeep dents + frame squeeze, tank turret off, aircraft wing off + engine smoke (parts off already done).
- [ ] 6.4 Tank: tracks scroll, gunner sight zoom + reticle, shell types AP / HE, armour + penetration, cannon sound files, tank in the exported camp layout.
- [ ] 6.5 Tank crew stations (driver / loader / gunner / commander, loading by hand, commander gives coordinates): plan with the owner first.
- [ ] 6.6 Planes: star textures, an enemy plane (bot pilot), plane damage; store planes' guns / seats / wheels checked; Spitfire (.rar) + biplane imports; touch flight controls (with phase 11).
- [ ] 6.7 Ladder climb (mover mode, hands / feet on rungs, broken rungs end it).
- [ ] 6.8 Put-down gun: real rigidbody drop, hand IK to the grip on take back.
- [ ] 6.9 Jeep: star decal (texture), roads in the camp drivable.

## Phase 7: player, guns, hands
- [ ] 7.1 Hand poses as clips (owner poses in model.blend: grip pistol / wrist / fore, mag, flat, open, trigger), blended per hand with a bone mask; replaces finger IK curl in `grip()`.
- [ ] 7.2 weapon.json `hands` per gun picks pose + placement (hand editor, key H: side silhouette, drag hand circles, elbow / shoulder per pose, export with `npm run aim`).
- [ ] 7.3 Mag switch / bolt / slide hands follow the reload cues; per gun hand clips (5b) where the owner animates them.
- [ ] 7.4 Arms-grip 5: drop box arms, mag / bullet grab, pockets, first shot flyer (grab animation: owner designs).
- [ ] 7.5 Gun animation map: rename gun files to `<id>.model.blend` / `<id>.model.glb` / `<id>.weapon.json`, `animation` block in the WeaponFile type, player reads clips / cues / points from it, write it for kar98k, arisaka-type-99, beretta-m1951, mp40.
- [ ] 7.6 Scope / zero: replan (default scope hides iron sights, tilting shoots high, zero steps by key per gun, in-game turret clicks).
- [ ] 7.7 Elbow lag, recoil control from fatigue / wounds, two hand grip steadier, muzzle flash shape (star / cone).
- [ ] 7.8 Third person camera (body + gun in hand), loadout screen (character, attachments, guns) — goes into the menu (phase 3) when done.
- [ ] 7.9 Stamina / breath (sway, hold breath, out of breath), stances (sit / prone, capsule height).
- [ ] 7.10 Gun tuning: scopes floating on P14 (`mount` per gun), aperture sights notch, pistol-grip guns hold by KIND numbers, per gun hip / aim pose, pistol two hand hold, per gun hand frames.
- [ ] 7.11 Assets: shot shell + 20 mm cases, Ithaca ejects down, `store.mjs` new store layout, downloads to import (~/Downloads Nov 14 list in `facts.md`).
- [ ] 7.12 Grenades: in-game selector + slots. Eye shield reflex (`@polywar/reflex`): forearm over the eyes on a bright thing (near blast = quick, staring at a lamp / sun ~1.5 s = slow), needs line of sight; do it with 5.6.
- [ ] 7.13 Weapon editor: see fingers on the gun, grip per hand.
- [ ] 7.14 Gun sounds: real recordings can replace sfx-gen files; OGG / fewer variants for Pages size.

## Phase 8: effects, sky, weather
- [ ] 8.1 Wet / snowy ground on terrain + grass materials (`Precipitation.wetness` / `snowCover`).
- [ ] 8.2 Roofs / tents give `under` in WeatherAudio; rain stops under roofs.
- [ ] 8.3 World tones per time / weather; storm towers (cumulonimbus + anvil); light fog (distance + height).
- [ ] 8.4 Explosion: own package composing smoke + debris + shock waves; ground blast side heavy, volcano debris, shock rings; knockdown poses by situation; shake through optics; ragdoll fall on big pushes. Ref GIF (dribbble 21023971), screenshot 2026-11-20 22.50.17.
- [ ] 8.5 Steel plates ring + metal cans as targets.

## Phase 9: training camp
- [ ] 9.1 Gun per case picked on purpose; armory room with every gun on racks.
- [ ] 9.2 Textured draw for distance numbers, target faces, flag (needs renderer textures, see 10.3).
- [ ] 9.3 Booth collision as boxes; tents / trees collision; mover with more than one floor per spot.
- [ ] 9.4 Surroundings from our packages (terrain patch, mountains, trees by weight paint); proper tree models (owner).
- [ ] 9.5 Leftovers: vehicle empties preview in camp.blend, fence shadow cut-out, berm rename (owner), impacts before tufts while driving, leftover meshes to camp-props.blend (owner), light decor vehicle versions, motorbike stray wheel.

## Phase 10: tech + cleanup
- [ ] 10.1 Load time: road A* (~4.8 s) on a coarser grid or in a worker (needs a bundled worker: import maps don't reach module workers); generation in workers.
- [ ] 10.2 Vec3 -> papit vector cleanup (271 uses), JSON tuples renamed `Point3`.
- [ ] 10.3 Renderer textures + palette materials (3 shaders: opaque / cutout / transparent, one palette texture + property texture; Blender step to snap UVs). Needs papit `game-mesh` texture support (report).
- [ ] 10.4 Scene format: `scene.json` placements, instanced; Blender export writes placements instead of copies.
- [ ] 10.5 Ground map (one painted RGB map: grass density / height / fog) replacing grass rectangles — check what the world generator makes first.
- [ ] 10.6 Foot planting on uneven ground (leg IK, near the camera).
- [ ] 10.7 Character imports: allied strap spikes (store_soldiers.py), knight helmet offsets.

## Phase 11: animals (owner-led)
- [ ] 11.1 Owner tunes presets / rules; then models + clips, quadruped ragdoll weight, animals in camp / farm.

## Owner checks (later: the owner doesn't want to check now; only when asked)
- [ ] Mouse look feels like before. Flight: W nose down, S nose up, shift / ctrl throttle, mouse looks (menu option "mouse flies the plane").
- [ ] Camp: bomber parked nose out on the apron, takes off; tank shots no longer kill the crew.
- [ ] Town doors (E, solid when shut), bots open doors, houses sit on the ground, doorways walkable.
- [ ] Bots: hold rifles, crouch behind cover, spread out, squads push to the outpost / airfield.
- [ ] Military buildings stand on the ground and are solid; props block.
- [ ] Jeep drives the roads, crew bails near you. Hunter mode (animals flee, predators attack, kill count). Online: host + join, bots / jeep / doors in sync.
- [ ] Older rounds still marked "needs in-game check" in `facts.md` (camp, motorbike, tank, fighter, bomber, farm, weather, city, settlements, animals).

## Papit reports (tell the owner, don't patch)
- `@papit/audio`: no master limiter / ducking, buses have no effect slot.
- `@papit/rigidbody`: no joints / constraints, no heightfield / triangle mesh shape; its sweep-and-prune could be a general spatial index.
- `@papit/quaternion`: no from-matrix / from-axes. `Vector` has no `toJSON`.
- `@papit/game-mesh`: no texture sampling, no glTF writer (`building-builder/src/glb.ts` meanwhile); mirrored pieces lighting rule (preview has it).

## Long term
- Browser editor: place assets (scene.json), pose / animate on the rig, gun hand clips, materials. Grows from viewport, gallery, gizmo, weapon / hand editor.
