# Facts

Lasting knowledge: how the systems work, where things are, what each round built. Tasks live in `plan.md`.
Sections "needs in-game check" are listed as owner checks in `plan.md` (phase 0b).

## Working notes
- Dev server: `node bin/start.mjs -- --port 4100`. Restart after new packages / deps (`npm install` first).
- Folders: see `PACKAGES.md` (one line per package). After moving packages, a stale `package-lock.json` (old paths) breaks `npm install` with 404s: delete it and reinstall.
- Packages are served from `lib/bundle.js`: after editing a package's `src/`, run `npm run build` inside that package. Game views (`views/*.js`) need no build.
- Headless checks: a playwright script in the repo root, chromium with `--use-gl=angle --enable-unsafe-swiftshader`. Camp needs `#play` clicked before `player.input` exists. Frontline world takes ~20-60 s to load headless.
- `Mover.place(x, z)` without a y puts the feet on the highest collider top (roofs): pass a y in tests.
- Mover colliders: `kind: "box"` (min / max with heights, optional `yaw`) or `"cylinder"`. Any other kind has no height: it blocks at every height.
- World: `world.colliders(x, z)` (8 m grid, settlement kit pieces + `addSolids`), `world.cast(from, to)`, `World` option `swingDoors` (doors drawn by the game, `world.doorPieces`).
- Character models face +z: draw with rotationY(yaw + pi). Bots / player: forward = (-sin yaw, -cos yaw).
- Game modes (phase 4): `@polywar/session` `session(settings)` -> `s` (world, player, hurt, fleet, cars, planes, fauna, link, hud { goal, prompt, ammo, line() }, `add(part)` { cast, hit, draw, update, control, others, feet }, `tick(fn)`, `key(k, fn)`); src: session.js, sync.js (online), soldier.js (bot / remote body), wildlife.js (`onkill`), solids.js, towndoors.js, map.js (`worldMap(s, { marks })`). Session's src is JS (allowJs); camp plane.js / health.js load at runtime by URL (outside the build). Mode pages `views/<mode>/` call `explore` / `hunt` / `warfare(readSetup())`. Warfare: war.js (areas, tickets, orders, `frontSnap` online), jeeps.js. Headless: `node tools/mode-check.mjs <page> [secs] [eval]`.
- Phase 4 not done: world settings (roads / rail / towns off from `worldSettings`) are not passed to `World` yet (only the hash code); `hour` (explore) and `skill` (warfare, Bots has none) unused; binoculars have no model drawn (hunt); the site (`bin/site.mjs`) doesn't ship the mode pages yet.

## Military: needs check
1. [x] Camp airstrip grass: no-grass zones over runway, apron, hangar floor, vehicle park (`range.json`).
2. [x] Models: `tools/blender/packs/military.py` -> `~/Developer/3d/military/military.blend` + `assets/models/military/*.glb` (hill bunker, pillbox, casemate, MG nest, sandbag wall, hedgehog, dragon tooth, AA gun, Nissen hut, hangar, control tower, runway / end / apron tiles, runway light, windsock). Re-export after editing: `blender -b <blend> -P tools/blender/packs/military.py -- --export`.
3. [x] `@polywar/military` (world): `military(area, ground, { kind })` camp / airfield / hill / coast, `militaryGround` (pads, paint, grass), `pressMilitary`. View `military/views/experiment` (`#airfield&radius=300`).
4. [x] World: airfield first (flattest spot), camps beside towns + remote (gentle land only), hill lines on peak / pass sites, coast batteries on beach sites; own scatter (no far cards), paint, no grass, no trees. `settings.military` chances / `off`.
5. [ ] Military bunkers breakable (world has no destruction hookup yet), collision solids for the pieces in the world.
Rough: hilly maps (island) get few camps; hill lines only 2-3 bunkers; hedgehog stands a bit odd.

## Gun hands + panic
1. [x] Workshop: `tools/blender/packs/gun-workshop.py` -> `assets/models/weapons/guns/guns.workshop.blend` (one collection per gun: mesh, `<id>.rig`, clips `<id>.<clip>` (fire -> shoot), `<id>.hands` = base rig copy, right hand on the grip). Rebuild only on purpose: it overwrites owner edits in the workshop.
2. [x] Palette: `gun-palette.py` (one `gun` material, 4x4 `assets/textures/palette/guns.png` + `guns.pbr.png`, faces by hue group, vertex colours `Col`). Rough: some stocks grey / pistol frames brown where the store had them so (owner repaints).
3. [x] Export: `gun-export.py` (workshop -> every `<id>/model.glb`, + `model.hands.json` when `<id>.hands.<clip>` actions exist: wrists in gun body space + finger rotations).
4. [x] `@polywar/gun-hands` (animation): hand paths per feed (mag / clip / rounds / break) + bolt / pump / lever cycle, gun tilt, stress plan (tremor, misses, drop, short stroke, slower). Player uses it (`pathHand`), viewmodel `handTilt`, gun `timeline` / `pace` / `reloads`.
5. [x] `@polywar/stress` (play): meter (blast / snap / hit / close / jolt), latched panic. Player: blasts + shakes push it; camp: plane rounds near the head; menu slider "panic" forces it.
6. [x] Seeded hand keys: `node tools/weapons/hand-points.mjs --paths /tmp/hand-paths.json` then `gun-hands-seed.py` (keys every 3rd frame on `hand.L` / `hand.R` + props `close` / `holds`, actions `<id>.hands.reload` / `reload-empty` / `cycle`; keeps owner edited actions unless `--force`). Export -> `model.hands.json` (at / thumb / palm / close / holds per hand). Player plays them calm (no misses / drop), the made paths under panic.
7. [x] Points per gun into weapon.json (`hand-points.mjs --write`, only missing: grip / fore / mag / magBottom / bolt; bones win). Mag / clip / round box in the hand (not for guns with a `mag` bone: their clips move it), a panic dropped mag falls as debris. Rough: store guns are one mesh, their mag stays in the gun while one is in the hand (owner: split + `mag` bone in the workshop).
Owner loop: edit hands in the workshop -> `gun-export.py [-- <id>]` -> reload camp.

## Destruction
Approach: assets as named pieces (`post_` / `plank_` / `wall_`, material tag), pack script pre-cuts (wood: grain splinters, concrete: voronoi); support graph (pieces = nodes, ground = root, hp, load from above: overload sags then fails), cut off clusters -> rigid bodies (sleep, capped). Vehicles: part hp (wheels, doors, hood, engine, fuel, turret, wings), vertex dents + frame squeeze, smoke -> fire -> explode, parts fly off. Craters: height dent + burnt cover + no grass.
Packages: `@polywar/destruction` (world/fx), `@polywar/fracture` (utils), `@polywar/damage` (play), `@polywar/deform` (client). Climb = a mover mode (ladders), IK in player.
1. [x] Bunker C walkable (ground under a roof: `ground(x, z, below)`), grass on its roof. Rough: grenades / explosions inside still use the highest ground.
2. [x] Fighter wings collide: `points` in vehicle.json (wing tips + mid, tail plane, fin) hit ground + solids (spring, like the chassis corners). Rough: wing tip points ~.3 m past the tip chord.
3. [x] `@polywar/destruction` (world/fx): `Structure` (box pieces, links by contact, anchored by the ground, hp by cross section, `cast` / `hit` / `blast`; wood splits at the hit: halves keep their links, splinters fly; else 2x2x2 blocks; cut off groups -> `Chunk` (one hull body) via `onloose`), `fence()` builder. View `destruction/views/fence` (click shoot, shift click blast, chunks as `@polywar/debris`). Rough: chunk hull is convex (post + rails fall as one fat block), not in camp yet (camp fences are barbed metal).
4. Watch tower: owner's models cut into pieces (owner: (a), I do the cutting).
   - [x] `tools/blender/packs/pieces.py` (glb -> weld, loose parts, fitted boxes, material, role post / plank / rung -> `<name>.pieces.json` + `.pieces.glb`), done for watchtower-01..04. Rough: tower 04's tapered posts are hulls (bbox for hits / links).
   - [x] Buckling: uprights (posts, ladder rails, braces) carry the weight above, shared; hp share < .35 x load / design load -> snaps mid height, others take more (repeat); falling tops tip toward the last lost support; heavy overkill (blast) splinters a piece whole. View `destruction/views/tower`. Rough: one sided damage doesn't tilt the top (no load paths), stays up on the other legs.
   - [x] Calmer: pushes are impulses (speed = impulse / mass, cap 9 m/s), falls tip over (spin round the foot, debris `roll` per piece).
   - [x] Metal bends (never shatters): a post at 0 hp lets go of the ground, the section topples whole. Barbed fence cut (`fence-metal-barbed-*.pieces.*`), tiny bits (< 8 cm) never break alone. In the tower view (5 sections in front).
   - [x] `Wall` (cell grid, .25 m default): `hit` wears a cell (+15% to neighbours), `blast` bites by distance, `quads()` remesh with ragged corners round holes, `boxes()` row runs for solids, rubble chip per 2 cells, parts cut from the ground fall as one chunk. View `destruction/views/wall` (concrete .3 / brick .2 / planks .05). Rough: .3 m concrete ignores rifles (by design: hp = strength x cell x thickness).
   - [x] Trees: `Trunk` (hp per 25 cm band = wood x cross section; snap -> top falls whole off the stump, away from the hit). View `destruction/views/trees`: rifle 2 / 5 / 18 / 57 rounds for r 5 / 10 / 18 / 32 cm, oak 60 cm only big blasts.
   - [x] Blasts scale by power^⅓ (`blastDamage` / `blastReach`): tank shell ~3.5x a grenade's reach.
   - [x] Buildings: `StructureOptions.holds` (a `Wall` under a roof piece holds it, `Wall.holds`), `Structure.recheck()` after wall damage. View `destruction/views/building` (plank barn, concrete blockhouse). Rough: a 2.5 kg shell takes a whole plank wall; roofs are one slab per side.
   - [x] Camp (`views/camp/destruction.js`): watch towers + barbed fences break. A copy stays instanced until hurt (a round on its solids: `Hit.solid`, or a blast near), then wakes: its range solids out (`TrainingCamp.removeSolids` / `addSolid`), its pieces' boxes in (re-made on change), drawn piece by piece, hidden from the scatter (re-placed). Rounds: energy x .12 (a .30-06 ~440), to the first piece on the path (mesh panels let them through). Every `explosion.explode` blasts them too. Own physics world for the bits (cap 300). Debris cap fix (fading ones don't count).
   - [x] Camp: trees, buildings (walls -> `Wall`, real holes by charge, simple collapse), tents (solid; poles wood, ropes snap, canvas -> coarse cloth only when down, settles), wrecks fly apart (wheels, turret, barrel), rope / cloth snap whole, metal bends. All debris sleeps (~20 s).
   - [x] Offline bake: `npm run destructible -- <glb ...> [--only=<node regex>] [--grey=..]` (`@polywar/destructible-bake`) -> `<name>.destructible.json/.bin` (material + role from names); camp loads baked, live split only as fallback. Re-run after editing an asset. Rough: camp ready ~5 s headless; perf pass still open.
   - [ ] Ladder climb (mover mode, hands / feet on rungs), broken rungs end the climb.
5. [x] Barn / building collapse, concrete voronoi chunks.
6. [x] Craters.
7. [ ] Vehicle damage (parts off done; dents / frame squeeze open): jeep (dents, frame squeeze, parts off), tank (turret off), aircraft (wing off, engine smoke).
Papit gap (owner): `@papit/rigidbody` has no joints / constraints (hinged doors, half broken planks).

## Animals round 1: needs check (owner)
`@polywar/animal` (packages/play): presets with ranges + per animal roll, live traits = base + rules (state / age / sex / weather / social -> traits, abilities), needs (digest -> sleepy), senses, herd / pack / school / swarm, scored actions, steering, gunshot / distress / death events, near / mid / far detail. View `animal/views/sandbox` (meshes + labels + state card, shoot, pens, trees). Round 2: no insects, pack hunts / feasts together, `setObstacles` (fences / trees), `world.drink` troughs.
Round 3: no twitching, observer invisible (you only in play), spawner + live tuning, play mode (`onstrike` -> push / daze / knockdown, rifle damage by mass), goat (Alpaca stand-in), real world (grass, forests, farm fences / buildings as obstacles). Known: missing `Plant_*.lod5.glb` (500s, world assets).
Round 4: fences passable (player), spawner min / max per trait + click to place, size aware picking, `sim.shot` zones (head kills ~90%, vitals x2 + bleed, legs half), wounds ride on the animal / ragdoll, `QuadrupedRagdoll` (@polywar/ragdoll: bones by name, hoof / IK handles moved, armature `turn`), dinos (raptor pack, triceratops / stegosaurus / apatosaurus / parasaur herds), chicken + goose (static goose glb from the store zip, waddle in code; chickens tinted, fill the farm's run). Rough: ragdoll legs stretch a bit; goose zip has no licence file.
Round 5: bigger livestock (cattle 2.7-3.3 m, horse 2.6-3.1, sheep / goat / pig / deer up), attacks run to nose contact + face you + strike only when facing (`a.struck` restarts the attack clip), `tether` (number = r round the spawn, or `{x, z, r}`) + `still` (stall: turns / looks, never walks) on `spawn` / `AnimalOptions`, `Obstacles.boxes` (footprint -> wall segments once, `open` sides for doors). Sandbox: tether / still in the spawner.
Round 6: clip speed per animal (`gait` table in the sandbox, `window.gait` live), calls: `Preset.voice` (range, idle gap, answer chance), `sim.oncall(a, kind, range)` (idle / alarm / angry / hurt / death / young; kin may answer, answers never chain), `@polywar/animal-audio` (packages/audio: `<id>/sounds.json` per species, 3D, follows the animal, max 6 nearest, pitch per animal, young higher; view `calls`). Sounds: `tools/animal-sounds.mjs` (CC0, 20 species, 112 calls, 2.4 MB; no dolphin; rough picks, owner swaps ids).
Next: owner tunes presets / rules, then models + clips, quadruped ragdoll (weight), animals in camp / farm.

## Needs in-game check (owner)
- Ambience: `@polywar/ambience-audio` (crickets dusk / night in bursts, frogs louder at night / rain), `@polywar/fireflies` (grass, night, not in rain; drawn by `@polywar/light` Glow), `@polywar/footstep-audio` (6 steps + wet set, landing thump). Camp: `views/camp/ambience.js`. Rough: emitters on a 14 m grid at load, frogs in the ditch (ground < -1 m, no swamps in camp), one step set for all surfaces, no crouch.
- Camp: range rework (ditch, targets per board, markers, props, movable lane targets, binoculars / fixed scopes, scope on any gun), gun obstruction, lights + glow, doors, grass (falloff, no SSAO on tufts, grass in the scope), optics 1-6.
- Jeep dust now via `@polywar/smoke` (grenades' `nades.smoke`, one puff per Dust emit).
- Arms-grip 4 / 4b (brace hand on walls / rails, aim at a wall backs off). Jeep 1-8, jeep crash fix.
- Gun drop / swap: G `drop` (lay on a top, lean on a wall, else throw), F `pickUp` (swap). Stand guns still instant.
- FX fixes: camera near .25, smoke after tufts, marks ride on what they hit (`Hit.carrier`), muzzle sound scene rays, `@polywar/fog`, `@polywar/shadows`, parked cars hold, jeep glass last.
- Explosion (`@polywar/explosion`): look, `BlastForce`, `ExplosionAudio` + `stun`, `Daze`, `Knockdown` (a new blast always counts, from the current pose).
- Grenades: `Grenade` / `GRENADES` (mk2, f1, M24 stick: flips + twists) in `@polywar/weapons`. Camp `views/camp/grenades.js`: crates at x 16 z 40-44, F takes 4 (one in hand: gun to the off hand, `viewmodel.offhand*`, `player.busyHand`), hold fire = wind up + arc, let go = throw, H next / put back, right click pin back. Cover by the camp's own walls. Console: `nades.lastHit()`, `nades.live()`.

## Motorbike: needs in-game check (owner)
Then: ww2 tank, ww2 truck, ww2 fighter (plan each when we get there).
- Asset: `tools/blender/packs/motorbike.py` (reads the owner's model.blend, never saves it) -> model.glb (texture kept, star shows) + vehicle.json (`kind: "bike"`, `fork` raked 28°, `grips`, seat / eye / exit eyeballed). Camp: asset empties `vehicles/ww2-motorcycle/model` become vehicles in the exporter (`ASSET_VEHICLES` in training-camp.py).
- Physics: `Vehicle` bike mode: balance torque leans into turns (`balance`, `balanceDamping`, `maxLean`), kickstand lean when parked (weak: a good shove tips it), no sideways glide when slow, tyre load straight up off the ground. Crash (`fallen` + `oncrash`): roll + spin kick, tyres skid, it tumbles and slides on its side; `raise()` (E at a fallen bike). Drive view: `?v=ww2-motorcycle`.
- Fork + front wheel turn round the raked axis, wheels spin. Sound: `ENGINES.bike` (V-twin).
- Camp: E ride / get off (hips swing over the seat, ~.9 s), rider on pegs + grips, rifle slung on the back (back in the hands on getting off). Crash: thrown with the speed, `nades.fling` -> knockdown + daze (hard = down long).

## Motorbike round 2: needs in-game check (owner)
- Grips fixed (hands were crossed). Bike: upside down counts as fallen, rolls onto a side, stays down. Getting on: right leg swings up over the seat.
- Dev cam: M third person (whole body + gun, no daze / lids), hold Z to orbit. `player.thirdPerson` = the eye matrix.
- `@polywar/ragdoll` (packages/animation): heavy verlet (copied from arrow-warfare) + `HumanRagdoll` (points from the HUMANOID bones, torso as one block, limbs `pointAt`). `player.limp(v)` / `player.rise()`; eye rides the head. Blast knockdown and thrown off a vehicle go limp; the get up starts where the hips lie (snap, no blend yet).
- Crash: `Vehicle.oncrash` for cars too (`crashAt` 7 m/s lost in a step, `crashVelocity`); the jeep throws you over 8 m/s. `nades.fling(v, speed)`: <4 m/s blur + stumble, more = down, >7 m/s out cold (`Knockdown.hit(..., out)`, up to 8 s eyes shut).
- `@polywar/close-dark` (packages/ui/viewport): 5 short rays round the look, dark from the centre with a dithered grit edge; camera near .04 while limp.

## Tank round 1: needs in-game check (owner)
- Asset: `tools/blender/packs/tank.py` (reads model.blend, never saves) -> model.glb (texture baked to vertex colours, as before) + vehicle.json (`kind: "tank"`, x3.1 = 6.2 m, 30 t, a contact per side per wheel, `turret`, `gun` + muzzle). Camp: parked at x 16 z 22 (`VEHICLES` in main.js, not in the exported layout yet).
- Physics: `Vehicle` tank mode: track throttle -+ steer, yaw torque to `pivotTurn` (turns on the spot), sideways grip from the hull's velocity (skid steer), `rolling` drag. `Vehicle.kick(at, impulse, time)`. Camp `TANK` setting (~40 km/h top, 4 gears).
- `Turret` (`@polywar/vehicle`): slow traverse (18°/s) + elevation (5°/s, -8..20°), barrel run back, `muzzle()` / `direction()`.
- Camp `views/camp/tank.js`: E climb in / out (< 2 km/h), mouse aims, V gunner sight / chase, click fires (6 s reload). Shell 6.8 kg 790 m/s (`GUN`), recoil kick, muzzle blast (explosion 1.2 kg) + dust ring, hit = 2.5 kg shatter blast, cars hit get shoved. Crew inside gets 15% of any blast (`armour` in grenades.js): daze / muffle, no knock down.
- Sound: `ENGINES.tank` (V12, track clatter + squeal, `clatter` / `revs` settings). Explosions louder + carry further, less hidden when deafened, `ExplosionAudio.thump` (sub bass) for 1 kg+.

## Tank round 2: needs in-game check (owner)
- Gun up / down: elevation 9°/s, -10..25° (math checked headless, no bug found: was just slow + narrow).
- Sound: replaced by `TankSound` + `TANK_SOUND` look (`@polywar/vehicle-audio`, rebuilt from the owner's two reference mp3s by measured spectrum + rhythm): engine harmonics of a ~42-70 Hz firing rate (uneven, muffled, rasp), track clicks 3.7 / m (2.6 kHz broad) + slaps + rumble, hull turn scrub, turret motor whine (800 + 1600 Hz, 50 Hz rough, gear hiss) from `Turret.rate`. `ENGINES.tank` + EngineSound clatter removed. Console: `TANK_SOUND`.
- Tank blasts `deep` (`ExplosionAudio.play(..., { deep })`): pitched down, bigger sub thump + 3 s rumble. `ExplodeOptions.mark` (muzzle: no mark, impact: mark) + `tag` back on the blast.
- Recoil x3 (hull slides ~10 cm, rocks ~3°), softer suspension (1 Hz, damping .32, travel .38, roll 1: squats / dives).

## City round 1: needs in-game check (owner)
- `@polywar/city` rewritten (old hex grid + style registry gone): `city(area, ground, { seed, size, kind, farms, skip })` -> streets / lots / landmarks / pieces / props / edits / farm sites, castle format. `cityGround(ground, edits)` (bucketed, fast).
- Sizes hamlet / village / town / city; kinds whole / centre / oldtown / village (castle: `area.poly` = a `fill` zone, `entries`, `skip: ["church", "market"]`).
- Main roads wander out from a wobbly square along the contour, rings (town 1, city 2), lanes / alleys branch + join back. Houses on every street side: joined rows in the centre, gaps outward, villas with gardens; wealth (noise + centre + high ground) -> size, storeys, stone, windows. Shops (awning + stall), inns (tables), washing lines over poor alleys, lamps, banners.
- Landmarks: church (cathedral x1.35 in a city) + graves, hall, library, university courtyard at the edge, monument (PointyTower), stage (guillotine + benches), parks, market stalls in the square.
- View `city/views/experiment`: hilly terrain, farms via @polywar/farm, "show wealth" overlay. Not seen by me (sandbox blocks the browser).
- Rough: no stage model (guillotine stand-in), city size = 214k pieces in one model (perf), castle not wired to it yet.

## City round 2: buildings + LOD: needs in-game check (owner)
- LOD files: all village kit + castle pieces (`lod.py` .5 / .2 -> `.lod1` / `.lod2`).
- `@polywar/renderer`: `drawMatrices` (full matrix per instance: mirrored / stretched kit pieces), wall `PAINTS` (10 colours, kit plaster recoloured per instance); instanced props: extra.w < 0 mirrors, >= 1000 paints.
- `@polywar/kit-draw` (ui/viewport): kit pieces instanced, 48 m chunks, frustum cull, lod by distance, kinds shell 450 m / detail 140 m / far 430-3000 m (stand-ins). View `kit-draw/views/experiment`.
- Stand-ins: `standin/Block` + `standin/Roof` (unit glbs, `node tools/standins.mjs`), one stretched pair per house box (`Building.standin`).
- building-builder v2: `sides` roles (front / back / blank / party: nothing built), `ridge: "gable"` (gable to the street), `exact` size (no more width >= depth: the overlap bug), back door, `Building.footprint`. Party walls ~halve the pieces.
- City: lots first then houses: joined neighbours get party walls (blank if the neighbour is lower), narrow tall gable houses in the dense parts, paint by wealth, passages (tunnels) to yards, monument = big old tree + lanterns + benches (tower gone).
- `@polywar/backyard` (world): yard mask + edges (walls / ways in) + wealth -> paths in, tree / well / coop in the open middle, clutter on the walls, washing lines, lamps. View `backyard/views/experiment` (2D). City rasterises the free ground behind houses into yards.
- Rough: dev server needs a restart (new packages), detail kinds by name regex in the view, no shadows on kit pieces, stage still a guillotine.

## Settlements round: needs in-game check (owner)
- Roofs never thin out (`kitLodUrl`: no lod for `Roof_*`, stand-ins, baked; castle kit to lod 3, rest lod 2); `kitKind` shared (building-builder).
- City: `walls` auto (hamlet / village none, town one ring, city two: old inner + outer) just outside the ring roads, gates where mains cross (`wallGate` / `wallStep` = the kit's), walls block lanes + houses; `avoid` circles, `maxSlope` (steep lots stay green), `streets` already there (roads, a castle street: lined, not painted).
- Castle: `fill` callback (the composer builds the zone), `standins`, `Placement.paint`.
- `@polywar/settlement` (world): hamlet / village / town / city / castle (old town in the fill zones, village at the gate outside, farms) / hill (fortress on the top, town on the slopes, main road climbs to the gate). Walls from the castle kit (`walls()`), `settlementGround`. View `settlement/views/experiment` (kind, hill, walls).
- World: castles-everywhere gone; each town site gets a settlement (village sites: hamlet / village; city sites: hill town when a hill is near (35%), castle town (30%), else town / city), roads through become streets, pressed into the grid (moat via `pressCastle`), farms on its farm sites, nature + grass keep off, all pieces in one `KitDraw`. Setting `settlements: { castle, hill, off }` (replaces `castles`).
- Rough: world view not looked at (headless too slow), roads still run through castle walls, the view's raised hill turns the ground pale (biome by height).

## Notes
- Steel targets from 200 m (`STEEL_FROM` in training-camp.ts), metal sparks seen to 900 m.
- Grass look = `assets/grass/range.json` (120 m, falloff 3).
- Smoke look: low poly icosahedron puffs + tubes, curl noise; Marching cubes + puff clouds rejected (owner: the sky's noise cloud layer is the look).

## Farm (`@polywar/farm`, on main): needs in-game check (owner)
All 7 done (first pass) + owner round 1 (gates, doors, chicken run, crops, props, view spot). Views: `farm/views/experiment` (top down, show = edits), `world/views/farm` (one farm on a 640 m real world, buttons top / yard / bench). World: `settings.farms` adds farm areas; farm sites get a farm (up to 220 m, heaviest first, clear of towns). Flatten pads into the height grid, paint into the ways paint grid, no grass / no trees on yard / fields / pastures, hedgerows + bank trees (`FARM_TREES`), crops (`CROPS`, `cropRows`), fences generated (bridges `fence`, follow the slope), buildings + props in `world.farmBuilt` (farm lods via `assets/models/buildings/farm/lod.json`).
Known rough: yard + fields paint all brown, edits per field cell, few fields on steep maps, no animals, props/village has no lods.

## Terrain cover: needs in-game check (owner)
Terrain owns the grass ground: `material.cover(map)` (RGBA8: R grass, G dry, B height 0..2, A flowers; `coverMap` / `coverAt` in `@polywar/terrain-material`), look `grass` (color, patches, dry, blend to the terrain colour, darken, edge; edge -1 = grassy everywhere). Tufts plant from the same map and take the ground colour from `bakeAlbedo` (`grass.ground(albedo)`). `drawPart(mesh, matrix)` draws any model's earth as terrain (camp: model earth drawn once, no grass floor copy). `Grass.drawGround/setGround` gone. Debug `cover`. World / farm / terrain / grass / camp views wired.

## Weather: needs in-game check (owner)
Clouds = the sky shader layer only (puff clouds removed). weather changes over minutes, world view first.
- `@polywar/weather` (world/nature, headless): humidity = biome moisture + wind-blown noise + slow swing (`bias` knob); `at(x, z)` -> cover, grey, kind (clear / cirrus / fair / towering / storm / overcast), base / top, precipitation, snow (cold), storm. Seed + time only (same on every client). View `weather`: 60 km map, desert left -> wet cold right.
- `@polywar/sky` (world/nature): gradient dome + sun, toon cloud layer to the horizon (noise always there, cover shows it, banded light, grey undersides), cirrus streaks. `sky.light(clear, out)` dims sun / greys ambient / fog = horizon. Draw right after `renderer.begin`. View `sky`: sliders.
- Day / night: `sky.setTime(hour, phase)` (sun + moon, moon trails by phase), `sky.day`. Dusk glow round the setting sun, warm low sun; night gradient, twinkling stars + faint milky band (behind cloud, gone by day), moon disc lit from the sun's side; clouds lit by sun / moon. `sky.light` at night: moon is the key light (cold, by phase), ambient sinks. View: hour, day speed, moon phase. Heavy cover shades from the raw noise (lumpy dark bases), darker storm greys.
- `@polywar/lightning` (world/fx): `strike(x, z, { kind })`: `ground` = stepped leader with dying branches (~.1-.2 s), return stroke + 1-4 re-strokes flicker; `spider` = 5-18 km channel crawling near level along the cloud base (~18-33 km/s), forking. `storm` random strikes round the eye, `onstrike`, `flash` / `flashAt` -> `sky.state.flash` (clouds lit from inside round the bolt, ambient kick). Additive glow ribbons (halo to 0 at the edge), jagged at every scale (each step split in 3 kinks), trunk thick + bright, branches fork sideways / taper / fork again (3 levels); spider: bright crawling tip, path stays lit + flickers. `Strike.hit` = when it lands. View `lightning` (strike buttons, click the ground = strike there, thunder with sound).
- Strike sound: recorded close strikes (7, freesound CC0, cut to start on the crack; thunder + strikes 44.1 kHz 128 kbps so the crack survives, beds 22 kHz) < 800 m, near claps to 1.5 km, far rolls beyond; thunder louder, rain ducks under near strikes. (Synth crack removed.) Ground strike < 350 m = our explosion at the hit (camp: `nades.explosion.explode(at, { power: 8, tag: 'lightning' })` -> force / knockdown / daze / deep sound; explosion power 8, its sound 80 ms after the strike recording (crack leads); WeatherAudio has its own limiter (-6 dB) since papit has no master limiter / ducking; lightning view: Explosion + ExplosionAudio; world view: sound only).
- World view: weather panel (on, sound, hour, day speed, wetness, weather speed, storm auto / off / some / heavy): `terrain.climateAt` feeds `Weather`; sky drawn first, lightning + rain after the world, audio surfaces from the biome (forest = leaves, water). Ground wetness not on the terrain material yet.
- `@polywar/precipitation` (world/nature): `state` intensity 0..1 (mild = few faint drops, dense = 24k streaks), snow (wobbling flakes), wind slant. Drops all GPU (wrapping box round the eye), splashes CPU (ring + crown, `ground` height, rate by intensity²). `wetness` / `snowCover` rise + dry slowly (not on materials yet). Draw after the world. View `rain` (+ sound button).
- `@polywar/weather-audio` (packages/audio): CC0 recordings (bigsoundbank.com, `tools/weather-sounds.mjs` fetches, cuts steadiest 30 s loops, AAC -> `assets/audio/weather/`, 3.8 MB): beds ground light / heavy, water, leaves, tent (tarp), roof (tin), vehicle light / heavy, wind light / strong / inside. `state.surfaces` (outside, muffled by `inside`), `state.under` (close). Thunder `thunder(distance, pan)`: near cracks < 1.5 km / far rolls, late by 343 m/s, duller with distance; `state.storm` = random strikes + `onstrike` (for the flash). Live synth worklet kept as `state.detail` (default 0). View `weather-audio` (presets + thunder buttons).

- Camp: `views/camp/weather.js` (`campWeather`): sky first, rain + lightning after the world, sound on the player's mixer, in a car = under vehicle + inside .8. `?hour=22`, `?night`, `?weather=rain|storm|clear|snow`; console `weather.set({ hour, day, wetness, storm, speed })`. Old `?night` sun dimming replaced.

## Fighter round 1: needs in-game check (owner)
- Asset: `tools/blender/packs/fighter.py` (reads model.blend, never saves) -> model.glb (vertex colours, no texture), x5.1 = 11.3 m span, vehicle.json (`kind: "plane"`, 4 t, `centre`, `wing` span / area / tips, `propeller`, 6 `guns`, seat / eye eyeballed).
- Camp layout: owner's placed tank + fighters are real vehicles now (`ASSET_VEHICLES` in training-camp.py: ww2-tank nose -pi/2, ww2-fighter +pi/2); hardcoded camp tank gone. Truck + bomber still props.
- `@polywar/aircraft` (packages/play): `Aircraft` on the Vehicle (`onstep` hook, `spec.centre`, `freeRoll`, `airDrag` added to Vehicle): thrust (1.1 MW, 20 kN static), lift / drag by angle of attack, thin air up high, stall (wing drop, spin), flaps (down on getting in, F toggles), sideslip, pitch / roll / yaw by dynamic pressure, stability + damping, wind + gusts (`planes.wind`, gust 2.5 m/s). Headless check: lift off ~440 m at ~57 m/s, 4 g pulls show vapour.
- `Guns`: 6 x M2 .50, 800 rpm each, 400 / 270 rounds (1880), 870 m/s, converge 300 m, tracer every 4th, recoil. Sound: `double-deuce` set (every 3rd round).
- Camp `views/camp/plane.js`: E in / out (stopped), Shift / Ctrl throttle, mouse or S / W pitch, A / D roll, Z / C rudder, B brakes, I engine, hold click fires, V cockpit / chase (banks). HUD: speed, height, throttle, g, stall, ammo. Crash > 14 m/s: blast + thrown out.
- Sound: `PlaneSound` (`@polywar/vehicle-audio`): V12 + 3 blade buzz + wind roar.
- Next: bomber (bomb whistle + big blasts), star textures, enemy plane, damage.

## Challenger A30: needs in-game check (owner)
- `tools/blender/packs/challenger.py` -> `vehicles/tanks/challenger-a30/` (model.glb + vehicle.json, 33 t, 16 wheels, turret + gun). No materials in the blend: olive drab / dark tracks / gun metal given. `Human` figure dropped.
- Camp: placeable as an asset empty `vehicles/tanks/challenger-a30/model` (`ASSET_VEHICLES`); until placed it parks at x -96 z 28 (main.js). Drives like the ww2 tank (same TANK setting, gun, sound). Headless: ~38 km/h.
- Later: ww2-tank into `tanks/`.

## Fighter round 2: needs in-game check (owner)
- Controls: mouse aim (`instruct` in `@polywar/aircraft`: banks / pulls / rudders the flight path onto the aim, levels the wings near it, eases off near the stall). Ground: W go, S brake then back up, A / D steer. Air: W / S throttle, A / D roll by hand. Flaps auto (down on the ground / low and slow). I engine. Chase cam on the aim, level horizon (V cockpit); a ring shows where the nose / guns point.
- Gusts 1 m/s (was 2.5). Headless: 90° turn in ~7 s, no wing rocking, holds height after.
- Round 3: `assist` (arcade, camp: 1): controls are turn rates (pitch 1.4 / roll 3 / yaw .5 rad/s, reached fast), the flight path follows the nose (`grip` 2.5/s), lift holds it up above ~50 m/s. Tail wheel steer fixed (was mirrored going forward). Chase cam fixed to the plane (no lag). Headless: off the ground ~200 m, 90° turn in ~3 s. Wheels / folding gear: owner fixes the model. Touch controls for phone: later.

## Bomber round: needs in-game check (owner)
- Perf: `Bullets(cast, stride)` (cast per n steps over the chord); plane guns stride 8 (~1/8 the casts).
- Guns: wing muzzle flashes (fly with the plane), tracers seen from outside too, hits x2 (`impacts.hit(.., scale)`), .50 rounds (46 g) go through the camp hit (breakables, vehicle damage).
- Wings: solids gathered round the hard points (`Vehicle.reach`), swept point test = crash at speed.
- Vapour also from the tip cut (tip speed across the wing), eased.
- `handling` (rates / stick / spool) + `air` (Aircraft overrides) + `chase` [back, up] in vehicle.json; throttle spools (W no jump). Chase 24 m, sinks to centre with speed.
- Bomber: `packs/bomber.py` (31.6 m, 25 t, 4 rotors: right two mirrored), placed bomber props fly (main.js, + ASSET_VEHICLES). G drops a stick (6 x 900 kg, 250 kg TNT). `BombWhistle` (@polywar/explosion-audio): heard on the ground under it, falls in pitch.
- Prop blur disc (blended, by rpm), all propellers spin.
- Store planes: `packs/planes.py -- <id>` -> `vehicles/planes/{a6m2-zero,a6m3-zero,ki-43}` (parked by the fighters until placed). Rough: guns / seat / wheels eyeballed, gear static. Spitfire is a .rar (unpack), biplane / Fighters.dae not done.

## Jeep (notes)
- Owner tests 1-5 in the browser (sound unheard so far; dust looked streaky over the bank in the range: maybe SSAO).
- Pieces: `tools/blender/packs/jeep.py` -> `assets/models/vehicles/willys-jeep/` (model.glb, vehicle.json: wheels, seat, eye, exit, steeringWheel axis). `@polywar/vehicle` (Vehicle, Vehicles shared world + bullet cast, NearSolids, Dust; view `drive`), `@polywar/vehicle-audio` (EngineSound; view `engine`), `@polywar/impacts` `emit`.
- Range glue: `packages/games/camp/views/camp/main.js` bottom (fleet, enter / leave on E, seat / chase cam via one camera controller wrapping `player.controller`, engine per car, dust). Jeeps in range.json `vehicles` (exporter role "vehicle"; camp jeep mesh nose is -y, yaw + pi).
- Math on `@papit/vector` / `quaternion` / `matrix`; own helpers only where they save allocations.
- 6: `Player.drawSeated` + `SteeringHands` (vehicle pkg); seat / eye lowered 12 cm (window frame in view), pedal / knee offsets in range main.js `FEET` / `KNEES`.

## Menu (`@polywar/menu`, packages/games/menu)
- `pw-menu` screens start / mode / net / setup / online / room; holds `pw-lobby`, `pw-room`, `pw-share` (moved from ui/). Look: `src/style.css` only (paper). View `views/menu` (also the site root page).
- 3.1: lobby / room / share moved into `@polywar/menu` (still `pw-lobby`, `pw-room`, `pw-share`); `frontline/views/online` + `frontline/package.json` now import `@polywar/menu` (one-line change, so frontline keeps working until 4.5).
- 3.2: `node tools/menu-scene.mjs [seed]` bakes `assets/menu/scene.glb` + `scene.json` (props, 5 cameras for start / warfare / hunt / explore). Runtime: `menu/views/menu/scene.js` (`menuScene(viewport)`, `pick(key)`). Rough: soldier idle clip holds arms out (no rifle), trees sparse.
- 3.5: setup -> `<page>?mode=..&<changed fields>#<terrain code>~e1`. Size / preset / seed / town count are in the code and take effect now. Roads, rail, towns off, animals and the mode tweaks (bots, skill, vehicles, planes, amount, predators, hour) are URL params only: **phase 4 mode pages** read them with `readSetup()` + `worldSettings(setup, MAPS, DEFAULTS)` from `@polywar/menu` (roads / settlements go into `World` settings). Menu "play" goes to frontline play (`mode=war|hunter|walk`) until the phase 4 pages exist: `PAGES` in `menu/views/menu/main.js`. Terrain: added `grassland`, `mountains`, `forest`, `islands` to `MAPS` (option sets only).
- 3.6: online create = setup + `host=` on the play page (hosts when its world stands); join from the list = suspend + play page with `game=<code>#<host world>`. The room screen is unused in this flow (players join while the game runs); lobby's own Host form sends you to setup.
- 3.7: `npm run site` (`bin/site.mjs`) -> `dist/`: menu at the root, camp under `camp/`, root `assets/` copied (no .blend / source, ~285 MB). Not yet: a Pages deploy workflow (owner: push / Actions), frontline play / phase 4 mode pages in the site. Game code fetches root-absolute `/assets/...`, so it only works at base `/` (custom domain or user page), not under `/polywars/`.

## Notes from phase 5
- Headless camp / warfare runs ~1 fps (swiftshader): foot sliding (50 ms frames) can't be judged; needs a frame-stepped view (pose a bot at fixed gait phases) or a real GPU. Cut arm: the bot walks off before the shot; freeze it (`bot.state = 'idle'`, speed 0) next time.
- Bleed-out verified by stepping `health.update(.1)`: bleed 5 -> dead in 25 s. `tools/camp-eval.mjs` runs page steps (camp or `export const path` for modes); `window.hurt` in camp + session.
- Mode pages: `?hour=` turns on @polywar/sky (session). Fires / flares are not point lights yet, so only lamps + sun / moon + blasts reach the reflex.

## Bots alive (phase 5)
- Skill: `Bots({ skill })` / `BotSpec.skill` 0..1 -> reaction 1.3..0.35 s, spread x2..x.5, cover use 30..100%; warfare passes the menu's `setup.skill`.
- Gait (`session/src/soldier.js`): `look.step(gait, speed, yaw, dt)` moves the walk / run phase by distance (stride measured from the clip's foot swing at load, ~1.1 m walk, 1.8 m run); idle / walk / run blended by speed; turning in place takes small steps. `draw(..., { gait, hurt, limp, died, front, aim, lost, disarmed, doll, ground })`.
- Clips: `tools/blender/packs/soldier-clips.py` builds rifle-walk / rifle-run / crouch-idle / crouch-walk / aim-stand / aim-crouch / turn-left / turn-right / hit-react / death-back / death-front / limp-walk from the rig's idle / walk / run (moves hips / head / hands / foot IK in armature space), never saves the blend; `-- --export` writes the glb via export.py `--bake`. Run on every soldier: `blender -b assets/models/characters/<slug>/model.blend -P tools/blender/packs/soldier-clips.py -- --export` (ww2-soldier-us / -german / -allied, ww2-wehrmacht, army-soldier-cartoon, soldier-low-poly). Owner edits: change the script's edit functions (or `--save <copy.blend>` to look).
- Death: `look.fall(bot, feet, yaw, { push, ground, cast })` -> `bot.doll` (HumanRagdoll), drawn by the doll; warfare: round push = direction x (1.5 + J / 1500) m/s, `fight.blast(at, power)` flings; dolls sleep after 20 s, max 30 move. Host -> guests `botdeath { bot, push }`; remote players go limp on their own.
- Wounds (`Bots.wounds`): `bot.arms` (shake x3, fire slower), `disarmed` (both arms out), `limp` (legs), `down` (both legs / feet: crouch + crawl speed), `slump` 1 sits / 2 lies (bleeding < 40 / < 20 hp, no fighting). Warfare: severed zones -> `bot.cut` (soldier hides bones from forearm / shin / foot down, a cut arm dangles), chunks fly (impacts.emit), blood drips + pools (impacts.mark).
- Shock vision `@polywar/shock-vision` (render): `set({ blood, dead, shield })`, `wake()`, `update`, `draw()` last; uses the frame's mips for the scene's average light + bloom. Reflex `@polywar/reflex` (gameplay, headless): `flash(at, power, view)`, `update(dt, view)` -> `raise`. Both live in camp `health.js` (`hurt.drawShock()`, `hurt.flash`, `hurt.shock`, `hurt.reflex`), the arm goes up through `player.busyHand { shield: true }`. Wake = the Knockdown lids shut > 1.2 s then open.

