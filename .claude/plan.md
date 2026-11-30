# Plan

## Where we are
Phase 0 (bugs) is done (flight W / S, camp bomber, tank self kill). Phase 1 (package restructure) is done: new folders, `PACKAGES.md`; lobby / room / share merge is in phase 3.1. Next: phase 12 (owner play-test feedback), 4 sessions in parallel.
Work the phases in order, the tasks in each phase top down. One line status after each task (`done task, n/total, next`).

## How to use this plan (read first)
- Every task says **Where** (files / packages), **Do** (steps), **Done when** (how to check). Do only that; rough first pass, the owner refines.
- Before a task: read the files under Where. Trust the code over this text; if they disagree, follow the code and note it in the status.
- After editing a package's `src/`: `npm run build` in that package. New package or new dependency: `npm install` at the root, then restart the dev server (`node bin/start.mjs -- --port 4100`).
- Check headless with playwright (see `facts.md` "Working notes"). Commit on `main` after each task (never a branch).
- The owner does no asset or Blender work: anything marked "owner" you do yourself (Blender scripts, `-b`). Before saving an owner `.blend`, copy it to `<name>.bak.blend` next to it. Use existing assets (e.g. `assets/models/nature` trees) where the owner would have made new ones.
- New packages only with `npm run create`. No new runtime deps outside papit without asking. Papit bugs: report to the owner, don't patch papit.
- When a task is done: tick it `[x]` here. When a whole phase is done: move its useful notes to `facts.md`, delete the phase from this file.

---

## Phase 12: alive, clear, fun (owner play-test 2026-11-30; do this before anything else)
Owner played the modes: can't walk on roads, sees no animals, dead bots stand in odd poses, buildings too small, no clouds / weather, no footsteps, death feels flat, doesn't know what to do, floating castles, too much ground flattened, world feels cold and dead, menu not designed, wants to shoot friends online. Nothing was removed: weather, clouds, footsteps and ambience only ever existed in the camp (`camp/views/camp/weather.js`, `ambience.js`); the modes never got them.
Rough first pass, verify yourself headless (playwright, `--use-gl=angle --enable-unsafe-swiftshader`, port 4100, `tools/mode-check.mjs`, `tools/camp-eval.mjs`), screenshots described in the status. ~30 min per task max, leftovers under "Notes from phase 12".
Sessions (4 in parallel): A = 12.1-12.3, B = 12.4-12.6, C = 12.7-12.9, D = 12.10-12.11.

### 12.1 [x] Weather, clouds, sky and time in the modes (A)
- **Where**: `packages/games/session` (shared by explore / hunt / warfare), camp `views/camp/weather.js` (copy from it), `@polywar/weather`, `sky`, `precipitation`, `lightning`, `weather-audio`, smoke clouds.
- **Do**: move what camp `weather.js` does into the session (a `sessionWeather` part, or better a small shared part in `@polywar/weather` that camp and session both use): sky + sun / moon, clouds, rain / snow, thunder + lightning, wet ground, weather audio (rain, wind, under roofs). Settings: `hour`, `timeSpeed` (0 = frozen, 1 = real, 60 = a day in 24 min), `weather` (clear / cloudy / rain / storm / auto). Read them from the URL / menu options; in the pause menu add sliders / selects to change them live. Online: host's time + weather sent to guests.
- **Done when**: explore screenshot by day with clouds, by night, in a storm with rain + lightning; pause menu changes hour / speed / weather live.

### 12.2 [x] Sound of a living world (A)
- **Where**: session, camp `views/camp/ambience.js` (footsteps, crickets, frogs, fireflies), `@polywar/footstep-audio`, `ambience-audio`, `animal-audio`, `assets/audio/animals/crow`, `@polywar/sfx-gen`.
- **Do**: footsteps for the player in the modes (surface: grass / road / wood / wet; also other players' and bots' steps, 3D). Crickets / frogs / fireflies like the camp. Birds, a LOT by day: crows (have recordings) cawing from trees and flying over in flocks, songbird twitter in trees / bushes (make twitter calls with `sfx-gen` if no recording: several call shapes, random pitch), dawn chorus loudest, quiet at night (owls if easy). Wind in trees. Gunshots scare birds up (flock flies off cawing).
- **Done when**: a 30 s headless run in explore logs the sounds started (footsteps, birds, crows, crickets at night) and the counts look rich (birds every few seconds by day).

### 12.3 [x] Animals you see and hear (A)
- **Where**: `packages/games/session/src/wildlife.js`, `@polywar/animal`, `animal-audio`, `@polywar/ecosystem`.
- **Do**: find why the owner sees no animals (spawn count, distance, which modes spawn them: explore + hunt + warfare all should, warfare fewer). Herds / flocks near the player within ~150 m, deer / foxes / birds on the ground, farm animals in pens; each makes its sounds (`animal-audio`), flees from shots.
- **Done when**: screenshot in explore with animals in view within the first minute; counts logged per mode.

### 12.4 [x] Walk on roads (B)
- **Where**: session player colliders (`solids.js`), `@polywar/mover`, `@polywar/ways` road beds, world `colliders()` / `cast`.
- **Do**: reproduce headless: put the player on a road, walk along it and across it, log feet y vs road surface; find what blocks (road slabs as walls? kerb step > `step` .45? bed above ground). Fix so roads are walkable and drivable (ground under the feet = road surface).
- **Done when**: headless walk along + across 3 roads (town street, highway, bridge) without getting stuck.

### 12.5 [x] Choose flat spots, flatten little (B)
- **Where**: `world/world/src/world.ts` (`pressTowns`, `fitSite`, `PLACEMENT`), `@polywar/city`, `settlement`, `castle`, `sites`.
- **Do**: owner rule: flatten only where a house stands (its footprint + ~2 m), never the whole town area; the land between houses keeps its shape. Choose the spots instead: lots / houses go where the ground is already near flat; skip a lot that needs > ~2 m cut / fill. Castles only on a hill top that fits; every castle piece stands on the ground (no floating castles: check with the checker's floating count for castle pieces). Keep the town counts (checker `towns`) reasonable, fewer towns is fine.
- **Done when**: checker floating castle pieces 0 on 3 codes; screenshots: a town on a slope with natural ground between houses, a castle on a hill.

### 12.6 [x] Buildings at human size (B)
- **Where**: `@polywar/building-builder` (`core.ts` STOREY = 2 cells, door 2 cells = 1.5 m wide), the kit scale where settlements place pieces, player height 1.8 m (`mover` `height`).
- **Do**: measure in the world: door height and storey height in metres vs the 1.8 m player. Target: door ~2.1 m high, storey ~3 m, rooms you can walk in. Scale the kit up (one factor where pieces are placed; doors, colliders, lots and streets follow), check the town still fits (lot sizes / street spacing grow with it).
- **Done when**: first person screenshot in front of a house door (door clearly taller than you) and inside a room.

### 12.7 [x] Death and knock-out you feel (C)
- **Where**: `@polywar/shock-vision`, `@polywar/health`, session player death / respawn, audio (`@polywar/sfx-gen`, the mixer).
- **Do**: knock-out and near blasts: tinnitus ringing (high tone fading over seconds), world sound muffled (low-pass on the mixer) then slowly opening, motion blur + blurry vision as now. Death: a heart monitor pulse ("beep ... beep") slowing, then the flat tone; world sound muffles away; screen fades (bright by day, dim at night as now); the camera leaves the head and floats up slowly over your body (third person, looking down at your ragdoll, ~5 s) before the respawn / death screen. Make the beep / flatline / ringing with `sfx-gen` into `assets/audio/effects/`.
- **Done when**: headless death + knock-out log the sounds and filter; screenshots of the camera above the body.

### 12.8 [x] Dead bots lie down (C)
- **Where**: `@polywar/bots`, session `soldier.js` (draw), `@polywar/ragdoll`, sync (guests).
- **Do**: find the bots that stand in an odd pose (dead but not ragdolled? bleed-out sit pose stuck? guests without the ragdoll? frozen clip at the end?). Every dead bot ends as a ragdoll lying on the ground, host and guest.
- **Done when**: headless: kill 10 bots by different hits (head, legs, bleed-out, blast), screenshot each 3 s later: all lying.

### 12.9 [x] Know what to do (C)
- **Where**: `packages/games/explore`, `hunt`, `warfare`, session HUD / map.
- **Do**: each mode opens with a short intro card (goal in one line + 3 key controls, dismiss with click / key, "?" shows it again). A HUD objective line always visible (warfare: "Capture the outpost (B): 3 of 5 areas held, tickets 120 / 87"; hunt: "Hunt: 2 deer, 1 fox - find tracks with B"; explore: "Explore: find the castle / the airfield", a few points of interest with a marker). Warfare: area markers on screen (letter + distance, colour by owner), the map shows them, a short "Area B captured" banner, kill feed (who shot whom with what).
- **Done when**: screenshots of each mode's intro + HUD.

### 12.10 [x] Menu that looks like the game (D)
- **Where**: `packages/games/menu`, `packages/ui/*`, papit components (`~/Developer/projects/papit` `.claude/CATALOG.md`: button, input, select, slider, card, tabs, ... use them, theme them).
- **Do**: a full design pass: frosted glass panels (transparent, `backdrop-filter: blur`, thin light border, soft shadow) over the 3D background; one type scale; strong title; big clear buttons (papit button themed: military / paper-label feel, hover + press states, sounds on hover / click); every screen in the same style: start (offline / online), mode pick (cards with an image / icon + one line each), world setup (size, preset, roads / towns / animals, hour, time speed, weather), loadout, online game list, join by code, settings (mouse, flight, volume, graphics). Smooth transitions between screens. Keep the lobby music.
- **Done when**: screenshots of every menu screen, all in one consistent style.

### 12.11 [ ] Shoot your friends (D)
- **Where**: menu online screens, `@polywar/warfare`, session online (`sync.js`, `@polywar/net`), `@polywar/share`, `tools/online-check` (from 4.6).
- **Do**: make playing with friends easy and fun: host game -> a share link / short code to copy, game list shows open games (name, mode, players, map), join in one click; in game: scoreboard on Tab (kills, deaths, team), kill feed, player name tags on teammates, team pick (or auto), respawn choice (base / held area), free-for-all option besides teams. Bots fill empty slots.
- **Done when**: two headless pages: host + join via the list, both shoot each other, kill shows in both scoreboards and feeds.


## Notes from phase 12
- 12.11 (not ticked, code in): sync.js tallies kills / deaths per player ('kill' msg on death, last hit 10 s), teams (auto / allies / axis, no friendly fire) + free-for-all (host meta `ffa`), share link; warfare `versus.js`: Tab scoreboard + code / copy link, player kill feed (session `killFeed`), name tags; menu: team / ffa setup, list shows mode · teams · size · land. Headless (`tools/versus-check.mjs`): game shows in the guest's list, but joining (list or ?game) times out, and the old `tools/online-check.mjs` fails the same (lobby WebRTC "join timed out") on this machine now: rerun when the box is quiet. Respawn choice not done.
- 12.5 (partial): towns press only house pads + castle ground (banks fade out 2-16 m round pads), lots skip > 2 m cut (city `maxCut`), castle houses get pads. Checker (3 codes): ground moved in towns 969 -> 396, steepLot 76 -> 18, towns 32 kept; but townCliff 377 -> 956 (pad edges on steep land) and castleFloat (new check) 214 -> 151, not 0. Castle houses stand ~1 m over the ground (piece y vs pad y mismatch); no screenshots taken.
- 12.6: kit scaled 1.5 (city `KIT`, castle houses): cell 1.5 m, storey 3 m, door leaf 3 m x 2.25 m (bit over the 2.1 m target; a door-only scale would need a kit change). Lots keep their metres (fewer, bigger cells). Headless door shots unclear (help card over it, camera at the wall); measured by numbers only.
- 12.10: settings screen stores `polywar.flightSense`, `polywar.invertFlight`, `polywar.volume` in localStorage; session only reads `polywar.sense` so far. Papit has no select / slider / card: native inputs styled, `pap-button` themed.

## Phase 2: a world that makes sense
**Rough first pass (owner rule)**: the "Done when" numbers are targets, not requirements. One honest attempt per task, measure once before / after, commit, tick, move on. Max ~15 minutes per task; leftovers go under "Notes from phase 2".
Owner screenshots (Desktop, 2026-11-29 23.08-23.11): towns on plateaus with 100 m sheer cliffs, roads 15-20 m wide with broken joins and triangle spikes, a church sunk into a gully, roads cut into cliffs.
Check every task in `world/views/world` (top down + walk) on 3 world codes; screenshots before / after in the status.

### 2.1 [x] Checker view (do first, it measures the rest)
- **Where**: new view `packages/world/world/views/check/` (index.html + main.js), uses `World`.
- **Do**: generate a world, then list + mark problems: building pieces whose base is > .3 m above or below the ground (floating / buried), lots or landmarks on slope > `maxSlope`, terrain steps > 3 m inside 6 m around a settlement (cliffs), road segments steeper than 12% or with width > 9 m, roads crossing walls / houses, rail without a station. Show counts in a panel and red markers in the view; `window.check()` returns the counts (for headless).
- **Done when**: the counts print headless for one world code.

### 2.2 [x] Towns sit on the land (no plateau cliffs)
- **Where**: `packages/world/world/src/world.ts` `laySettlements` (the press loop sets every grid node inside `R = radius * 1.3 + 10` to `ground.height`, a hard disc edge = cliff), `@polywar/settlement` `settlementGround`.
- **Do**: (a) pick sites by slope: the loop already measures `lo` / `hi` round the site; skip a site when `hi - lo` > 25 m (town) / 15 m (village). (b) Blend the press out: weight = 1 inside `radius`, falls smoothly to 0 at `R + 40`; new height = mix(original, pressed, weight). (c) In the settlement, terrace lots: each lot keeps its own flat height, steps between lots max 1.5 m (retaining wall piece if more).
- **Done when**: checker "cliff steps round settlements" is 0 on 3 codes; screenshots show towns on gentle slopes.

### 2.3 [x] Roads: sane widths, clean joins, sloped cuts
- **Where**: `packages/world/ways/src/` (road classes / widths, `roads/terrain.ts` cut + fill, mesh building), `world.ts` where roads become streets.
- **Do**: widths by class: track 2.5 m, lane 3.5 m, road 5.5 m, main 7 m (find where `width` is set per road and cap it). Junctions: one joined patch where roads meet (no overlapping strips, no spikes: drop strip triangles whose normal flips). Cut / fill: banks at max 35° slope over 3-12 m beside the road, never vertical; very deep cut (> 12 m) = tunnel (2.5), very high fill (> 10 m) = bridge.
- **Done when**: checker road width / spike counts are 0; screenshot of a town crossing looks like a street, not a car park.

### 2.4 [x] Landmarks on their own pad
- **Where**: `@polywar/city` / `@polywar/settlement` landmark placement (church, hall, ...), `maxSlope`.
- **Do**: each landmark gets a flat pad (its footprint + 4 m), pressed like lots (2.2 blend). If the pad needs > 4 m cut / fill, move the landmark to another lot or skip it.
- **Done when**: checker buried / floating building count is 0 for landmarks.

### 2.5 [x] Rail + tunnels + stations
- **Where**: `@polywar/rail`, `@polywar/ways` (`structures` kinds `portal`, bridges), `world.ts` `furnish`.
- **Do**: rail joins towns (largest first), max grade 3%; through hills a tunnel (portal model at both ends, no track drawn inside the hill), over valleys a bridge; a small station (platform + shed from the kit) where it enters a town. Make sure it is drawn in the frontline play view too.
- **Done when**: on 3 codes the rail is visible end to end, every tunnel has two portals, every town on the line has a station.

### 2.6 [x] Walking tracks that lead somewhere
- **Where**: `@polywar/ways` trails, `furnish` (trail furniture).
- **Do**: trails only between real places: village <-> farm, town <-> viewpoint / peak, road <-> bridge / ford, along rivers. Drop trails that end in nothing. Steps where steep (already `logSteps`), boardwalks over wet ground (already).
- **Done when**: checker "trail dead ends" = 0.

### 2.7 [x] Placement rules overall
- **Do**: military camps away from towns (> 300 m), farms round villages, airfield on the flattest open land, nothing on > 30° slopes, nothing in rivers. Put the numbers in one `PLACEMENT` table in `world.ts` (settings) so the owner can tune.
- **Done when**: checker all zeros on 3 codes; owner looks.

### 2.8 [x] Building-builder bugs (from `bugs.md`)
- Tall / narrow houses: floating jetty posts, bare tower boxes, wing blocks with no roof, tunnel arch stone block, waterwheel supports. See `bugs.md` for the check loop. One bug per commit; delete it from `bugs.md` when fixed.

### 2.9 [ ] World leftovers
- Castle: city places a castle on a hill with a village below, city walls via `walls()`, moat water mesh, cannon asset, wooden palisade style, side paths in the yard. Roads must not run through castle walls (gate or around).
- Farm: yard + fields not all brown (paint by kind), animals in the farm pens (from `wildlife.js` farm herds), props / village lods.
- Military: bunkers breakable (hook world military pieces into `@polywar/destruction` like the camp does), hill lines with more than 2-3 bunkers, hedgehog stance.
- Save / load a generated world: bake to a file (skip generation), later send over the network.

### 2.10 [x] Phase 2 hookups (run after sessions A-C are done: touches their files)
- **Castle gates**: in `@polywar/settlement` `settlement.ts` add `roads: given.map(s => s.line)` to the `layCastle(...)` call (gate + moat bridge code is in castle already). Check a castle with a road through it gets a gate.
- **Farm herds**: `wildlife.js` (games/session or the mode that has it) reads `pasture.herd` and fills every pasture incl. chicken runs.
- **Breakable bunkers**: military pieces are tagged with what they break as; wire them into `@polywar/destruction` on the game side (session), copy the camp's `destruction.js` way. Rough first pass.
- **Village prop lods**: bake them (command in "Notes from phase 2").
- **Rail grade**: ~150 rail sections > 3% because `ways` lifts the track onto ground raised by town / farm presses (pulling the ground back down made cliffs worse). Fix in `ways`: rail keeps its graded bed (cut / bank the ground to the bed near the track instead of lifting the track). See "Notes from phase 2".
- **Rail in the session view**: screenshot a mode page (explore) near a station, rail + station must show.
- **Town streets**: a road keeps one width end to end, so a 7 m highway stays 7 m through a town: narrow it to street width (5.5 m) inside the town ring. Screenshot a town crossing (top down + walk): must look like a street.
- **Removed lanes**: dead-end lanes dropped in 2.6 still leave a faint cut line in the ground: drop them before the ground is carved.
- **Floating landmarks**: ~30 landmarks (mostly churches) float 1.5-3.5 m; guess: building wider than its pad. Check, size the pad from the real footprint.
- **Buildings in water**: 9 left; skip lots whose footprint touches water / river.
- **Town count in the checker**: add `towns` per code to `tools/world-check.mjs` output.
- **Done when**: each checked headless once, committed.

### 2.11 [ ] World polish (later, low priority: phase 2 is good enough to move on)
- **Floating landmarks** (~30, churches): not the pad size; check the church model offset (-1.4 s, y - .1) vs the RTIN / `sharp` mask at church 413,990 (t1).
- **Buildings in water**: 9 left; skip lots whose footprint touches water / river.
- **Town count in the checker**: `towns` per code in `tools/world-check.mjs`.
- **Town streets**: width steps abruptly at the town ring: ease over ~20 m; screenshot a real town crossing.
- **Done when**: each tried once, committed.

---

## Phase 4b: mode leftovers (run after phase 2: the world settings part touches world code)
### 4.6 [x] Finish the modes
- **Where**: `packages/games/session`, `explore`, `hunt`, `warfare`, `menu`, `world/world/src` (settings only), `tools/mode-check.mjs`.
- **Do**:
  - Menu world options reach the world: roads on / off, rail on / off, towns none / few / many (World settings: `settlements.off`, road / rail switches; add switches in `World` if missing).
  - Explore: the hour setting sets the time of day (`sky.setTime`).
  - Hunt: draw a binoculars model in the hands when B is held (simple low poly model made by script / MeshBuilder if no asset).
  - `npm run site` includes the mode pages (explore, hunt, warfare) next to menu + camp.
  - Remove the leftover frontline entry from package-lock.json (`npm install` after the package is gone does it).
  - Online check: two headless pages, one hosts warfare, the other joins by code; both see each other, bots, area owners and tickets, and bot / player wounds (limp, lost limbs, bleeding) show on the joiner. Fix what fails.
  - Fires and flares give light (position + brightness into the lights list the reflex reads, like lamps / sun), so staring at them raises the arm.
- **Done when**: each item checked headless (`tools/mode-check.mjs`), two-player round confirmed.
- Warfare bot skill setting: done in phase 5 (bots get a `skill` 0..1: reaction, aim spread, how often they take cover).

## Phase 5b: wound leftovers
### 5.7 [x] Finish phase 5 (the owner checks nothing: verify yourself)
- **Where**: `@polywar/health`, `@polywar/bots`, `@polywar/session` / `warfare` (soldier draw, sync), `@polywar/shock-vision`, `@polywar/reflex`, `@polywar/weapons` `GrenadePouch`, camp `views/camp/grenades.js`.
- **Do**:
  - Your own body: hit zones affect the player too (arm hit = aim shakes, both arms = can't aim / drops the gun, leg = limp, both legs = down / crawl, every hit flinches the view), from the player's `Health` zones.
  - A dead bot's rifle falls as a loose debris piece (`@polywar/debris`), not drawn by the hand.
  - Lights into the reflex: pass lamps, fires, explosions, flares, sun and moon (position + brightness) so staring at a light raises the arm (~1.5 s), a near blast quick.
  - Night check + tune: headless with night (`?hour=22` / `sky.setTime(22)`; if the sky stays bright, find why and fix the night setting in the mode pages), screenshots of bleeding / death / waking by day and night; tune `shock-vision` numbers so night = blurry / groggy, not bright, unless looking at a light.
  - Online: limp, lost limbs and bleeding sent to the other players (bot snapshot carries them; remote players too).
  - 7.12 grenade selector: camp `grenades.js` takes from `GrenadePouch` (crates `add`, H `cycle`, HUD `label`); same in warfare if grenades exist there.
  - Verify what phase 5 couldn't: foot sliding (screenshots every 50 ms of a walking bot, feet must stay planted), the dangling cut arm (third person close screenshot), bleeding out to death (speed up time headless: `dt` x 10 or a test hook).
- **Done when**: each item checked headless with screenshots described in the status.

## Phase 6: vehicles + destruction
- [x] 6.1 Crash / fling / blast shock -> health damage (thresholds in `nades.fling`, `Vehicle.crashAt`).
- [x] 6.2 Bug: after a bike crash the rider once shot up high (fling / ragdoll launch). Reproduce in camp, fix.
- [x] 6.3 Vehicle damage: jeep dents + frame squeeze, tank turret off, aircraft wing off + engine smoke (parts off already done).
- [x] 6.4 Tank: tracks scroll, gunner sight zoom + reticle, shell types AP / HE, armour + penetration, cannon sound files, tank in the exported camp layout.
- [x] 6.5 Tank crew stations (driver / loader / gunner / commander, loading by hand, commander gives coordinates): plan with the owner first.
- [x] 6.6 Planes: star textures, an enemy plane (bot pilot), plane damage; store planes' guns / seats / wheels checked; Spitfire (.rar) + biplane imports; touch flight controls (with phase 11).
- [x] 6.7 Ladder climb (mover mode, hands / feet on rungs, broken rungs end it).
- [x] 6.8 Put-down gun: real rigidbody drop, hand IK to the grip on take back.
- [x] 6.9 Jeep: star decal (texture), roads in the camp drivable.
- [x] 6.10 Phase 6 leftovers (the owner does none of these: do them yourself, `.bak.blend` before saving a blend):
  - Wings come off visibly: split each plane's wings into `Wing.L` / `Wing.R` parts by Blender script (fighter, bomber, store planes), re-export, hook them to the wing-off damage (part flies off as debris). Check the roll direction after a wing loss headless (plane rolls toward the lost side).
  - Tank tracks scroll: a link mesh (one track link model repeated along the track path, moved by track speed) — no textures needed.
  - Cannon sounds: make them with `@polywar/sfx-gen` (75 mm shot: sharp crack + deep boom + tail, 3 variants) into `assets/audio/`, use them for the tank gun instead of the explosion sound.
  - Tank in the camp layout: extend `camp-layout.py` to place tanks too, run the Blender export.
  - Plane imports: Spitfire / biplane files are not on this Mac: drop them (no task).
  - Ladder hands + feet on the rungs: phase 7 is done, use the player body IK (hands to the rung above, feet below while climbing).
  - Camp road edge: the 12 cm drop at the gravel road's edge: blend the road edge into the ground (ramp over ~1 m).

## Phase 7: player, guns, hands
- [x] 7.1 Hand poses as clips (owner poses in model.blend: grip pistol / wrist / fore, mag, flat, open, trigger), blended per hand with a bone mask; replaces finger IK curl in `grip()`.
- [x] 7.2 weapon.json `hands` per gun picks pose + placement (hand editor, key H: side silhouette, drag hand circles, elbow / shoulder per pose, export with `npm run aim`).
- [x] 7.3 Mag switch / bolt / slide hands follow the reload cues; per gun hand clips (5b) where the owner animates them.
- [x] 7.4 Arms-grip 5: drop box arms, mag / bullet grab, pockets, first shot flyer (grab animation: owner designs).
- [x] 7.5 Gun animation map: rename gun files to `<id>.model.blend` / `<id>.model.glb` / `<id>.weapon.json`, `animation` block in the WeaponFile type, player reads clips / cues / points from it, write it for kar98k, arisaka-type-99, beretta-m1951, mp40.
- [x] 7.6 Scope / zero: replan (default scope hides iron sights, tilting shoots high, zero steps by key per gun, in-game turret clicks).
- [x] 7.7 Elbow lag, recoil control from fatigue / wounds, two hand grip steadier, muzzle flash shape (star / cone).
- [x] 7.8 Third person camera (body + gun in hand), loadout screen (character, attachments, guns) — goes into the menu (phase 3) when done.
- [x] 7.9 Stamina / breath (sway, hold breath, out of breath), stances (sit / prone, capsule height).
- [x] 7.10 Gun tuning: scopes floating on P14 (`mount` per gun), aperture sights notch, pistol-grip guns hold by KIND numbers, per gun hip / aim pose, pistol two hand hold, per gun hand frames.
- [x] 7.11 Assets: shot shell + 20 mm cases, Ithaca ejects down, `store.mjs` new store layout, downloads to import (~/Downloads Nov 14 list in `facts.md`).
- [x] 7.12 Grenades: in-game selector + slots. Eye shield reflex (`@polywar/reflex`): forearm over the eyes on a bright thing (near blast = quick, staring at a lamp / sun ~1.5 s = slow), needs line of sight; do it with 5.6.
- [x] 7.13 Weapon editor: see fingers on the gun, grip per hand.
- [x] 7.14 Gun sounds: real recordings can replace sfx-gen files; OGG / fewer variants for Pages size.

## Phase 8: effects, sky, weather
- [x] 8.1 Wet / snowy ground on terrain + grass materials (`Precipitation.wetness` / `snowCover`).
- [x] 8.2 Roofs / tents give `under` in WeatherAudio; rain stops under roofs.
- [x] 8.3 World tones per time / weather; storm towers (cumulonimbus + anvil); light fog (distance + height).
- [x] 8.4 Explosion: own package composing smoke + debris + shock waves; ground blast side heavy, volcano debris, shock rings; knockdown poses by situation; shake through optics; ragdoll fall on big pushes. Ref GIF (dribbble 21023971), screenshot 2026-11-20 22.50.17.
- [x] 8.5 Steel plates ring + metal cans as targets.

## Phase 9: training camp
- [x] 9.1 Gun per case picked on purpose; armory room with every gun on racks.
- [ ] 9.2 Textured draw for distance numbers, target faces, flag (needs renderer textures, see 10.3).
- [x] 9.3 Booth collision as boxes; tents / trees collision; mover with more than one floor per spot. (already in code: checked headless, no change)
- [ ] 9.4 Surroundings from our packages (terrain patch, mountains, trees by weight paint); proper tree models (owner). Rough terrain ring + mountains done (`views/camp/surroundings.js`); left: trees by weight paint (owner paints in camp.blend), tree models (owner).
- [x] 9.5 Leftovers: vehicle empties preview in camp.blend, fence shadow cut-out, berm rename (owner), impacts before tufts while driving, leftover meshes to camp-props.blend (owner), light decor vehicle versions, motorbike stray wheel.

### 9.6 [x] Owner items done by you (the owner doesn't take part)
- **Where**: `assets/.../camp.blend`, `camp-props.blend`, `tools/blender/packs/shooting-range.py` / `training-camp.py`, camp `views/camp/`.
- **Do**: (a) trees round the camp: placed by rules in code (no weight paint): off roads / range lanes / buildings, denser at the edges toward the hills from 9.4, models from `assets/models/nature` trees. (b) Berm rename by script (`Berm*` -> `Berm earth *`), then drop the `Berm` rule (main.js EARTH, shooting-range.py ROLES), re-export. (c) Vehicle empties in camp.blend show the real model (link the asset glb / collection as the empty's instance, script). (d) Leftover Alt+D meshes only in camp.blend (cubes, cylinders, sandbag wall, tent canvas) moved to camp-props.blend by script, re-export so the package keeps only model.glb + range.json. Back up each .blend first (`.bak.blend`).
- **Done when**: camp loads with trees round it, berms still earth, no cubes for vehicles in the blend, export clean.

### 9.7 [x] Decor vehicles light + ki-43 gear bits
- **Answers from the owner side**: motorbike stray wheel: an old unsure note, not seen: dropped. "Light decor vehicle versions" means: parked vehicles that are only decoration (not drivable, e.g. extra tanks / trucks in the camp, wrecks) use the full models (~3 MB each, drawn one by one); make light versions: a low poly LOD (`lod.py` .3 / .1, or `mesh-bake`) per vehicle model and draw decor copies instanced (`@polywar/scatter`) like props. Also make the vehicle scales consistent (the empties carry the scale now: bake a uniform scale into each vehicle.json / model so empties are scale 1).
- **Do**: the above; ki-43: the gear bits under the wing root go with the wing part (or stay on the body without floating) after the split.
- **Done when**: camp load / fps headless before vs after (fewer draw calls), decor vehicles look the same from 20 m.

## Phase 10: tech + cleanup
- [x] 10.1 Load time: road A* (~4.8 s) on a coarser grid or in a worker (needs a bundled worker: import maps don't reach module workers); generation in workers.
- [x] 10.2 Vec3 -> papit vector cleanup (271 uses), JSON tuples renamed `Point3`.
- [ ] 10.3 Renderer textures + palette materials (3 shaders: opaque / cutout / transparent, one palette texture + property texture; Blender step to snap UVs). Needs papit `game-mesh` texture support (report).
- [ ] 10.4 Scene format: `scene.json` placements, instanced; Blender export writes placements instead of copies.
- [x] 10.5 Ground map (one painted RGB map: grass density / height / fog) replacing grass rectangles — check what the world generator makes first.
- [x] 10.6 Foot planting on uneven ground (leg IK, near the camera).
- [x] 10.7 Character imports: allied strap spikes (store_soldiers.py), knight helmet offsets.
- [x] 10.8 Generic destruction: camp `destruction.js` (~1000 lines, tied to `range`) -> a reusable part in `@polywar/destruction` (config / callbacks), camp uses it; then world military pieces (tagged with what they break as) break in the session on blasts (wire grenades / shells in the session if missing). Rough first pass.

## Phase 11: animals (owner-led)
- [ ] 11.1 Owner tunes presets / rules; then models + clips, quadruped ragdoll weight, animals in camp / farm.

## Owner checks (later: the owner doesn't want to check now; only when asked)
- [ ] Mouse look feels like before. Flight: W nose down, S nose up, shift / ctrl throttle, mouse looks (menu option "mouse flies the plane").
- [ ] Camp: bomber parked nose out on the apron, takes off; tank shots no longer kill the crew.
- [ ] Bots: feet stay planted while walking (no sliding); a shot-off forearm leaves the upper arm dangling (headless too slow to check).
- [ ] Town doors (E, solid when shut), bots open doors, houses sit on the ground, doorways walkable.
- [ ] Bots: hold rifles, crouch behind cover, spread out, squads push to the outpost / airfield.
- [ ] Military buildings stand on the ground and are solid; props block.
- [ ] Jeep drives the roads, crew bails near you. Hunter mode (animals flee, predators attack, kill count). Online: host + join, bots / jeep / doors in sync.
- [ ] Older rounds still marked "needs in-game check" in `facts.md` (camp, motorbike, tank, fighter, bomber, farm, weather, city, settlements, animals).

## Papit reports (tell the owner, don't patch)
- `@papit/static` publishes one page folder per run and only package asset folders: a multi-page game site (menu + several game pages) + a root `assets/` folder needs a wrapper script (see `bin/site.mjs`).
- `@papit/audio`: no master limiter / ducking, buses have no effect slot.
- `@papit/rigidbody`: no joints / constraints, no heightfield / triangle mesh shape; its sweep-and-prune could be a general spatial index.
- `@papit/quaternion`: no from-matrix / from-axes. `Vector` has no `toJSON`.
- `@papit/game-mesh`: no texture sampling, no glTF writer (`building-builder/src/glb.ts` meanwhile); mirrored pieces lighting rule (preview has it).

## Long term
- Browser editor: place assets (scene.json), pose / animate on the rig, gun hand clips, materials. Grows from viewport, gallery, gizmo, weapon / hand editor.

## Notes from phase 4
- 4.6 binoculars: hunt draws `binoculars-1.glb` at `player.binocularsAt` (part draw), but headless never showed it (raise forced .3 / .8, nothing on screen; gun also gone while the optic is on). Check the model's origin / the optic hiding parts.
- 4.6 online: `tools/online-check.mjs` (host + guest by `?game=CODE`, now joins via `net.join`): both pages' lobby joins time out ("join timed out" -> own lobby -> `not-found`), so sync of bots / wounds unverified. Likely slow swiftshader pages vs the 6 s lobby handshake; try a real browser pair.
- 4.6 lights: no campfires / flares exist yet; burning wrecks (camp) are fire lights the reflex reads. Warfare has no wreck fires.

## Notes from phase 10
- 10.1 roads routing cell 8 -> 12 m: A* 5.9 -> 3.2 s (t1); checker mixed (floating 137 -> 179, wallCross 0 -> 7, bank 944 -> 731, floatRoad 24 -> 7); cell 10 no better. Worker not done: needs a bundled module worker (import maps); generation in workers left.
- 10.6 `soldier.js` `plant`: feet onto `ground` (passed by warfare / sync), body drops by the lowest foot, CCD thigh + shin, foot keeps its world rotation; `eye` option limits to 40 m (no caller passes it yet). Runs without errors; not seen on a slope headless (owner check).
- 10.7 knight helmets: `at` y .6 -> .71 (head mesh top 1.47 in Head bone space, helmet half height .84), not seen rendered. Allied strap spikes: model.blend posed (arms / legs bent) has no stretched edges (> 3x): not reproduced; owner: say where / which clip.
- 10.8 `breakables({ site, kinds, struck, ... })` in @polywar/destruction (moved as is, `@ts-nocheck`), camp a 25 line wrapper, camp loads. Not done: session side (world military pieces need a `site` adapter: props by name, solids add / remove, ground, blasts wired to `wreck.blast`).
- 10.5 world already has a cover map (terrain-material `coverMap`: density / dry / height / flowers), left as is. Camp: `assets/maps/camp-ground.png` (1 texel/m, R density, G height, B fog unused yet) + `.json` bounds, baked once by `tools/ground-map.mjs` from range.json zones; camp main.js reads it (zones no longer used). Owner paints the PNG.
- 10.4 not done: camp export (`training-camp.py` `props()`) already writes placements (range.json `props`, instanced; linked libs + Alt+D meshes). camp.blend has only 59 unshared same-geometry copies (14 tent canvases, 13 Grass.none, 12 Barracks, 8 barrels, 10 targets): mostly breakable / special nodes, small win. A separate `scene.json` needs a decision on what else (world kits?) should use it.
- 10.3 skipped: papit `game-mesh` still has no glTF images / texture upload / sampling (report below stands: needs base colour texture + UV upload + a sampler in the mesh shader path for the 3 palette shaders).
- 10.2 rename only: tuple type `Vec3` -> `Point3` in 34 packages (each built + committed, camp loads). Not done: math on tuples -> papit `Vector` (a behaviour change per call site; do it when touching a package).

## Notes from phase 7
- 7.7 muzzle flash shape (star / cone) lives in `@polywar/impacts` `flash()` (effects, phase 8): add a `shape: "star" | "cone"` arg there; the player would pass `gun.spec.flashShape`. Not done here.
- 7.8 `ThirdPerson` (`@polywar/player`): camera controller over the player's (M toggles, Z orbits), in the range view. Camp (phase 9) can swap its own dev third person for it. Loadout screen left for phase 3.
- 8.4: `Explosion.ondebris(at, v, size)` (real clods) is wired only in the explosion view. Camp: hook it to `hamlet.debris` / a clod model in `grenades.js` (phase 9). `Knockdown.hit(..., out, pose)` takes `"stand" | "crouch" | "prone" | "cover"`: player has no crouch / prone yet; pass it once it does (phase 7). Shake through optics: `Optic` offset should add `player` shake (player.ts / viewmodel, phase 7). Ragdoll on big pushes already exists (`player.limp` on knockdown).
- 7.10 P14 scope height: no code bug found (mount = receiver top); tune it in the weapon editor (T, scope sliders) and export (`mount@<scope>`). Aperture guns: set `points.aperture` (ring middle) in weapon.json.
- 7.11 done: shot shell + 20 mm cases (`tools/blender/packs/case-gen.py`, rough cylinders), Ithaca ejects down. Not done (no info in code / facts): `store.mjs` "new store layout" and the ~/Downloads Nov 14 list (not in `facts.md`): owner, say what the layout / list is.
- 7.12 `GrenadePouch` (`@polywar/weapons`): slots per kind, `cycle` / `take` / `label`. Camp (phase 9) `grenades.js` should take from it (crates `add`, H `cycle`, hud `label`). Eye reflex left for 5.6.

## Notes from phase 8
- Commit aeda989 (8.1) also swept in another session's staged deletions of packages/ui/lobby, room, share (shared git index). Their removal is now committed; phase 3 doesn't need to commit it again.
- 7.14 `node tools/weapons/sound-pack.mjs [--keep 1] [--encode] [--dry] [set ...]`: recordings in `<set>/recorded/<sound>-n.*` win, fewer variants, wav -> m4a (afconvert, ~7x smaller) or ogg if ffmpeg is installed (not on this Mac). Not run on the assets yet: owner's call (dry: 22.6 -> 11.2 MB with `--keep 1`, before encoding).

## Notes from phase 6
- 6.2 not reproduced headless: the rider's throw velocity is now capped (flat <= crash speed, up 1.5-3.5 m/s). Owner: check a bike crash.
- 6.3 wing off flies away only if the plane models get `Wing.L` / `Wing.R` nodes (now inside `Body`); without them only the flight shows it (rolls, less lift, smoke from the stub). Roll sign: check in game. Tank turret off was already on destroy.
- 6.5 tank crew plan (owner to confirm, no code yet):
  1. Stations on the tank spec: `stations: { driver, gunner, loader, commander }`, each a seat + eye + hatch; F1-F4 / C swaps seat (alone: you swap, bots fill the rest later).
  2. Driver: drives (today's controls), periscope view only. Gunner: turret + sight (today's V sight), fires only when loaded.
  3. Loader: shell rack (AP / HE counts) in the turret; loading by hand = look at the rack, hold click to pull a shell, carry to the breech, push (2-4 s, slower moving / under fire). The gun's `loading` becomes the loader's state, not a timer.
  4. Commander: hatch up/down (binoculars, exposed to fire), marks a target (click) -> bearing + range shown to the gunner as an arrow / text ("tank, 2 o'clock, 600 m"), net-synced later.
  5. Damage per station: penetration (6.4) hits a random station -> that crew member hurt / dead, station empty.
  6. Online (phase net): each station a player slot.
  Decided: alone you swap seats (F1-F4), empty stations get bot crew (auto load / drive / spot). Loading = a timed hold (hold click at the rack, 3 s), no mini game.
- 6.6 done: stars (`camp/insignia.js`, geometry decal, vehicle.json `insignia` overrides the guessed spots), enemy fighter (`?enemy`, `planes.enemy(c, [x, z])`, `Pilot` in @polywar/aircraft: dives, pulls out ~150 m, fires in a 3 degree cone), plane damage = 6.3. Store planes (a6m2, a6m3, ki-43): guns / seat / eye / exit / wheels all there; their wheels have no nodes (wheels are part of Body, so they don't spin). Not done: Spitfire (.rar) + biplane imports, the files aren't in ~/Downloads or ~/Desktop. Touch controls skipped (phase 11).
- 6.7 ladder: `Mover.grab(ladder)` / `release` / `climb` / `rungs()` (hand + foot rung heights for IK), camp `ladder.js` (lookout 8 m right of spawn, rung 7 broken). Hands / feet onto `rungs()` needs the player body IK (`@polywar/player`, phase 7): not done here.
- 6.8 already in code (`@polywar/player`): `putDown` / `knockGun` / thrown G drop a rigidbody gun (`letGo`, settles), `pickUp` bends the eye down and the hand IK reaches `downGrip` (`reachDown`). No change made. Only laid / leant (G on a table / wall) and car seat stow stay fixed, on purpose.
- 6.9 jeep star: `insignia.js` (hood, 6.6). Camp road: `Ground road` (camp-layout.py) is already ground (ROLES "Ground"), so jeeps drive on it. Only rough spot: its edges drop 12 cm over .25 m (a small kerb). World roads (phase 2) are a separate thing.
- 6.4 left: tracks scroll needs a texture or link mesh on `Tracks` (vertex colours only now, road wheels already turn). Cannon sound files: none in `assets/audio`, owner records / picks (explosion-audio `deep` meanwhile). Tank in the exported camp layout: `tools/blender/packs/camp-layout.py` `vehicles()` only places jeeps; needs the owner's Blender run.

## Notes from phase 9
- 9.4 commit 540d075 also took phase 6's unstaged main.js lines (shared file, `commit -- path`).
- 9.2 waits for 10.3. Owner: weight paint for trees, tree models, berm rename, camp.blend vehicle empties / leftover meshes. 9.5 code items (stray wheel, decor vehicles) overlap phase 6: left.
- 9.5: empties / berms / leftover meshes done in 9.6. Impacts while driving now drawn after the tufts (`drawSeated(..., late)`). Fence shadow cut-out: already works (shadow pass uses the renderer shader, which discards alpha < .5). Motorbike stray wheel: not found (model and camp look whole); owner: say where. Light decor vehicle versions: unclear what is wanted; owner: describe it.
- 9.7: decor vehicles (truck, artillery: already instanced props) on their own scatter with lods (`model.lod1/2.glb`, 50 / 150 m); their scale baked into glb + model.blend, camp.blend vehicle empties scale 1 (boxes scaled), camp re-exported. Draw calls at the trucks 6364 -> 6226, load ~8.4 -> ~6.8 s: vehicles are a small part, ~6k calls/frame come from elsewhere (other models drawn one by one: worth a look). Drivable cars still load a model each (they keep pose / damage state per model). ki-43: loose gear islands beside the root go with the wing (`wings.py`, 600 faces), applies to fighter / bomber on their next export. `tools/camp-perf.mjs` = load + calls/frame headless.
- 6.10 done: wings split (`tools/blender/lib/wings.py`, in fighter / bomber / planes.py; roll onto the lost side checked headless; ki-43 keeps small gear bits under the root), track links (`camp/tracks.js`), cannon sounds (sfx-gen `cannon`, explosion-audio `cannon`, muzzle tag `cannon`), tanks were already in the layout, plane imports dropped, ladder IK (`Player` setting `limbs`; not seen headless: owner check in third person), road edge ramp (1 m). Vehicle .json files kept as they were when re-running the plane packs.

## Notes from phase 5
- Phase 5 done (notes in `facts.md` "Bots alive"). Left / for the owner:
  - 5.4 player body: zone effects only on bots; the player's own body (severed arm dangling in first / third person) not done.
  - 5.3 rifle of a dead bot lies by its hand (drawn), not a rigidbody debris piece. Warfare has no grenades / shells on bots yet: `fight.blast(at, power)` is ready for them.
  - 5.6 reflex staring: `campHealth({ lights })` gets no lights yet (camp main.js could pass explosion lights / lamps / sun). Night look only checked with a faked dark light (sky stays bright headless): owner tunes `@polywar/shock-vision` (expose / bloom / vignette numbers in `update`).
  - 7.12: only the eye reflex done (with 5.6); the grenade selector + slots part is still open.
  - Online: guests don't get bots' wounds (snapshot has hp only), so limp / severed show on the host only.


## Notes from phase 2
Status: 2.1 done; 2.2 code in (not ticked: town cliffs not 0 yet); part of 2.4 folded in (landmark pads). Measure: `node tools/world-check.mjs` (3 codes, dev server 4100; `LIST=townCliff,floating` prints the worst, `SHOT=/tmp/x` screenshots).
- Baseline (3 codes): floating 1261, buried 654, steepLot 255, townCliff 2800, bank 6325, steepRoad 718, wideRoad 104, floatRoad 146, spike 457, wallCross 51, noStation 10, deadEnd 58, inWater 449.
- Now (after 813d9ee): floating 317, buried 138, steepLot 54, townCliff 152 (t1 76, seed2 33, seed3 43), wallCross 23, inWater 7 (roads untouched: 2.3 next).
- Session 2 (813d9ee): cliffs 335 -> 152. Found by stage snapshots (check view: `world.unpressed` -> `pressed` (towns) -> `armed` (moats + military) -> `unsealed` (farms) -> final (seal); `world.pins` / `world.cones` {up, dn, add, beyond} expose the press): (1) military pads (airfield on 20 m slope) lifted land 10-20 m next to hamlets: `militaryGround` now widens each pad's blend to fill depth / .35 (cap 90 m), `layMilitary` rejects a site whose reach overlaps a town, airfield rough < 40 (was 70). (2) seal lifted town cuts beside lakes as walls: `pressTowns` keeps a shore floor (lake level + .2, easing at BANK). (3) checker skips steps where no press moved the ground (seal-only banks = hydrology). (4) city terraces: lots within 24 m step ≤ 1.5 + .35 * gap (was 3 m / 1.5). (5) ROUGH hamlet 15 / village 18 (was 25 / 25): biggest win; town count after this NOT re-checked yet.
- Remaining 152 cliffs: almost all "cone conflicts" (dn > up: pads further apart in height than BANK .38 allows: hill villages, castles, low pads 100+ m away capping uphill ground); the code takes the midpoint = shelf with a cliff. Castle @588,660 (t1): yard pin 114.5 next to its own 10 m lower edit (moat / lower yard) = layout conflict. Tried and reverted: cap cut / fill at the pads' own fill / cut fading .38 (natural + delta slope): 509, worse; in conflicts only: 327, worse. Next ideas: relax non-house pins (squares, castle yards) toward each other before the cones, or split a conflicting settlement / reject sites whose pads conflict; check town counts per code before tightening ROUGH more.
- Done in 2.2: `World.pressTowns` replaces the hard disc press: pads (flatten edits) pinned, building pads a cell wider, other edits as deltas, banks ≤ .38 via min/max cone envelopes (chamfer), change fades .1 m/m past R (no plateau cliffs, overlapping towns keep each other). Old per-piece floor press removed. `pressCastle(..., yards=false)` = moat only; no moat when its line rises > 4 m (dug 23 m trenches). City: no lots / landmarks on water (`Ground.water`), landmark + square pads at mid height and only where cut/fill ≤ 4 m over footprint + 4 m (`PAD_CUT`, `PAD_GROW`), lots within 3 m step ≤ 1.5 m (`TERRACE_*`, lower one raised). Terrain: `TerrainData.sharp` mask: near mesh keeps those nodes (pads); before, the RTIN mesh (detail .3) drew ±1.5 m off the pads = most "floating / buried".
- Site fit (`World.fitSite`, `ROUGH` / `SPAN` / `SMALLEST`): nudge to flattest spot within .3 room, shrink till rise fits, castle / hill → town, else skip. Trade-off found: plan's 25 / 15 m limits + a natural-cliff test leave 3–6 tiny towns per map (cliffs ~50); no cliff test keeps 14–19 towns (cliffs ~590). Current: limits 40 / 25 (hill 60), cliff test 10 m per 6 m in the inner 80% → 9–13 towns, cliffs 335. Remaining cliffs = towns against natural cliffs (cones cut the cliff top back) and the hydrology `seal` lifting pads cut below a lake level. Ideas: cap cone cut at ~4 m (leave natural cliffs alone), or pick village sites flatter in `@polywar/sites` (village maxSlope .32 at r 35 is lenient; cities are pre-flattened by the terrain at r 90).
- Checker cliff rule: a step > 3 m in 6 m that the press made > 1 m steeper than the natural ground (natural cliffs don't count). Floating check skips wall points inside a neighbouring house (party walls).
- Session 3 (2.2 ticked): town counts per code OK (13 / 11 / 15 incl. castles, 2026-11-30 world). Soft pins (squares / yards with no building) clamped into the building pads' cones before the full cones: cliffs 281 -> 263 (baseline moved with other sessions' road / rail work). Left: hard-vs-hard pad conflicts (hill villages, castles).
- Roads (2.3 done, 6c6c582): highway 7 m (plain strip, was 16 m dual), fill > 10 m = bridge; `carve` keeps ground within 35° of the bed up to 30 m out (`BANK`; two ways disagree: nearest holds); `roads.follow` hook (last in world.ts combine) moves ground beds by what towns / farms pressed; pads capped at 1.6 × reach + angle sorted, corners highway 9 / road 6. Left: town streets are still one width per road (a highway through a town is 7 m; per-span width would need `Road` change); spikes 175 left are mostly sweep 'corner off the way' ~3 m on tight curves; steepRoad not touched; bank 2230 (conflicts / town press).
- Trails (2.6 done, de9cfa6): `prune` (ways) in `roads.follow` drops lanes / paths whose end meets nothing or a site left empty (world sets `roads.built`: farm / town laid there); deadEnd 52 -> 0, t1 keeps 35 lanes / 27 paths. Not done: new trails road <-> bridge / ford and along rivers (topology only links landmark -> nearest town / farm); pruned lanes leave their carved trace in the ground.
- 2.8 (session 3): jetty corner, windmill windows, tunnel open arch (`Stone_Arch_Outer_Open` glb + lods, made from `Stone_Arch_Outer` minus the stone block), waterwheel fixed. Wing-no-roof not reproduced in Blender (left in `bugs.md`, suspect browser mirror culling).
- 2.9 (session 3, castle / farm / military side): castle `area.roads` -> a gate + moat bridge where each road crosses the ring (3ecfdb9). **Hook missing** (settlement not my area, edit was blocked): `settlement.ts` `layCastle({ ..., entry, roads: given.map(s => s.line) }, ...)`. Farm: field kinds hay (grass kept, bales) / fallow next to wheat / corn (`field.paint`); `pasture.herd` {x, z, count} incl. chicken runs (wildlife.js skips runs today: use `p.herd`). Military: hill lines 3-7 bunkers (world hills 5, was 3), hedgehogs sunk .15 m, pieces carry `breakable` material.
- 2.9 left: bunkers breakable needs the session / world side (like camp `destruction.js`, ~600 lines: not a small hook). Village prop lods: run `tools/blender/lod.py <glb> .5 .2` over `assets/models/props/village/*.glb`, then world.ts farm scatter url: also allow lods for `props/village/` (blocked here: shared assets). Checker after (3 codes, all sessions' changes mixed): wallCross 32 -> 22, townCliff 727 -> 221.
- Rail (2.5 done, 625d0e4): tunnels / portals / bridges / 2.5% grade were already in `@polywar/ways`. New `@polywar/rail` `stations` + `stationMesh` (platform + shed, boxes, not the kit yet): one per rail town end, slid along the line to where the ground stays within 1.5 m of the bed; drawn with the fence tiles, so the session view has them (it draws `world.draw`, roads on). noStation 10 -> 3 (left: ends in cuts / tunnels, no fitting spot within 220 m).
- Rail left: steepRail ~150 = ways `surface` lifts the track onto `max(bed, ground)` where town / farm presses raised ground over the bed. Tried re-holding the ground to the bed after the presses (`holdBed` hook before seal): townCliff 212 -> 550, steepRail worse; reverted. Fix belongs in ways (grade rail after the presses, or rail keeps its bed + cuts).
- 2.10 (all built, checker 3 codes): castle gates hooked (wallCross 22 -> 16), farm herds spawn from `pasture.herd` (runs incl.), village prop lods baked + farm scatter uses them, rail + station show in explore (screenshot ok). Rail: `holdRail` (ways `follow`) cuts ground over the graded bed within 4 m: steepRail 155 -> 79 but townCliff +45, bank +200 (the steep spots were mostly natural ground over the bed: carve never cut it, not presses). Streets: `WaysInput.street` caps road width to 5.5 m inside town rings (abrupt at the ring, screenshot only hit a castle bridge: re-check a real town crossing). Pruned lanes: `uncarve` puts pre-carve ground back where nothing pressed since: townCliff +14.
- 2.10 left: breakable bunkers: session has no blasts / grenades wired yet and camp `destruction.js` is tied to `range` (1000 lines): needs a generic version first. Floating landmarks: widening the church / hall pad 3 m changed nothing (floating 394 same): cause is not the pad size; check the church model's offset (-1.4 s, y - .1) vs the RTIN / sharp mask at e.g. church 413,990 (t1).
