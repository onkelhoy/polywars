# Packages

One line per package: name, folder, headless or client, what it does.

## packages/animation/
- `@polywar/gun-hands` `packages/animation/gun-hands` (headless): Hand paths for gun actions: grip, mag swap, clips, rounds, bolt / slide, from cues + gun points; baked owner clips win; stress fumbles.
- `@polywar/ragdoll` `packages/animation/ragdoll` (headless): Heavy verlet ragdoll (points + sticks on a ground height) and a humanoid rig mapping: start from the bones, pose the bones from the points.
- `@polywar/skeleton` `packages/animation/skeleton` (headless): glTF skin as a @papit/armature rig (IK, copy rotation from rig.json, clip blending, joint matrices) and RigGizmo, Blender style bone drawing.

## packages/audio/
- `@polywar/ambience-audio` `packages/audio/ambience-audio` (client): Crickets, frogs: nearest looping emitters by time of day and rain
- `@polywar/animal-audio` `packages/audio/animal-audio` (client): Animal calls in 3D: moos, bleats, roars from the animal sim's oncall, over @papit/audio.
- `@polywar/explosion-audio` `packages/audio/explosion-audio` (client): Explosion sounds in 3D: blast by distance and cover, ear ring and stun after a close one, over @papit/audio.
- `@polywar/footstep-audio` `packages/audio/footstep-audio` (client): Footsteps: random step sounds, wet set in rain
- `@polywar/vehicle-audio` `packages/audio/vehicle-audio` (client): Engine sound for a vehicle: a live synth following rpm / throttle, shift dips, tyre skid; 3D on a @papit/audio mixer.
- `@polywar/weapon-audio` `packages/audio/weapon-audio` (client): Weapon sounds in 3D: guesses the scene by rays, random variant and pitch, plays through @papit/audio.
- `@polywar/weather-audio` `packages/audio/weather-audio` (client): Procedural rain (patter to roar, by surface), drips and wind through @papit/audio

## packages/content/
- `@polywar/assets` `packages/content/catalog` (client): The asset library: one view, the gallery of every file in the root assets/ folder (characters with bones and IK).
- `@polywar/characters` `packages/content/characters` (headless): Every character of the game: base rig specs (humanoid, quadruped, bird) and the character.json loader (sockets, parts, skins).
- `@polywar/nature-assets` `packages/content/nature-assets` (headless): Nature asset list: kinds, biomes, footprints, variants (assets/models/nature/nature.json)

## packages/effects/
- `@polywar/cloth` `packages/effects/cloth` (headless): Basic cloth (Verlet points + springs) that sleeps until touched: tents, tarps, flags (headless)
- `@polywar/debris` `packages/effects/debris` (client): Spent shells and other small bits as @papit/rigidbody bodies: settle to static, capped, fade out.
- `@polywar/destruction` `packages/effects/destruction` (headless): Breakable structures: pieces (planks, posts, walls) linked by contact, hp per piece, wood splits at the hit, pieces cut off from the ground fall as clusters.
- `@polywar/explosion` `packages/effects/explosion` (client): Fast scary low poly explosions: flash, fireball, shock wave, swirling ground surge, suck back, mushroom, volcano debris.
- `@polywar/impacts` `packages/effects/impacts` (client): Bullet tracers, hit particles (distance culled) and decal hit marks.
- `@polywar/lightning` `packages/effects/lightning` (client): Lightning: cloud to ground strikes and long spider bolts along the cloud base, glowing, flickering, with a flash
- `@polywar/craters` `packages/effects/craters` (headless): Blast craters: dents in a triangle ground, re-tessellated locally (headless)
- `@polywar/fireflies` `packages/effects/fireflies` (client): Fireflies: drifting blinking glows over grass at night
- `@polywar/precipitation` `packages/effects/precipitation` (client): Rain (mild to dense streaks + splash points) and snow round the camera, plus a ground wetness value
- `@polywar/sky` `packages/effects/sky` (client): Gradient sky dome with a toon cloud layer to the horizon, cover driven (weather), and overcast light
- `@polywar/smoke` `packages/effects/smoke` (client): Stylized toon smoke: puffs that burst, billow, stretch into wisps and shrink out. Campfire, exhaust, dust; still puffs for clouds; painted low poly clouds and skies.

## packages/gameplay/
- `@polywar/aircraft` `packages/gameplay/aircraft` (headless): Fixed wing flight model on @papit/rigidbody: thrust, lift, drag, stall, control surfaces, wind
- `@polywar/animal` `packages/gameplay/animal` (headless): Animal brain: presets with ranges, live modifiers, needs, senses, herds / packs / schools, steering, distance detail
- `@polywar/ballistics` `packages/gameplay/ballistics` (headless): Stepped bullets with gravity and drag, raycast against the world, hit callbacks.
- `@polywar/bots` `packages/gameplay/bots` (headless): Soldier bots (headless): guards, patrols, scouts, allies; see / hear, chase, take cover, shoot; areas to hold
- `@polywar/doors` `packages/gameplay/doors` (headless): Door leaves: open / closed / locked, swing, collider while shut
- `@polywar/health` `packages/gameplay/health` (headless): Body health: zones (head, torso, arms, legs, feet), damage, bleeding, lost limbs, death, mobility
- `@polywar/mover` `packages/gameplay/mover` (headless): Capsule character controller: walk, run, jump, slope limit (slide), steps, on any ground height + colliders.
- `@polywar/player` `packages/gameplay/player` (client): Playable character: mover + viewmodel + weapons tied together, first person, and the range view.
- `@polywar/stress` `packages/gameplay/stress` (headless): Stress / panic meter: near blasts, bullet snaps, hits, close enemies push it up, it drains; config weights, onpanic callback.
- `@polywar/vehicle` `packages/gameplay/vehicle` (headless): Raycast wheel vehicle on a rigidbody chassis: soft suspension, tyre grip, engine, brakes, steering.
- `@polywar/viewmodel` `packages/gameplay/viewmodel` (client): First person held gun: spring sway, walk bob, recoil kick, aim down sights, scope lens.
- `@polywar/weapons` `packages/gameplay/weapons` (headless): Gun specs and state: magazine, fire rate, reload, spread (hip, aimed, moving, bloom), recoil, zeroing.

## packages/games/
- `@polywar/session` `packages/games/session` (client): shared game session: world, player, planes, doors, HUD, pause menu, online sync, wildlife, map
- `@polywar/explore` `packages/games/explore` (client): explore mode: free walk / fly, M map
- `@polywar/hunt` `packages/games/hunt` (client): hunt mode: goals, tally, trophies, binoculars
- `@polywar/warfare` `packages/games/warfare` (client): warfare mode: capture areas, tickets, bots with orders
- `@polywar/training-camp` `packages/games/camp` (client): Shooting range: the model (glb + range.json points), ground, colliders, bullet hits and gun stands.

## packages/network/
- `@polywar/net` `packages/network/net` (headless): Polywar's network: one connect() over @papit/game-network, status, retry, invite links.
- `@polywar/ping` `packages/network/ping` (headless): Round trip per player in a game, over game messages. Flags weak links.

## packages/render/
- `@polywar/3d-asset-preview` `packages/render/3d-asset-preview` (client): Web component that shows a 3D asset by path: rotating, orbit/pan/zoom or FPS walk, animation picker.
- `@polywar/close-dark` `packages/render/close-dark` (client): The view goes dark from the centre when the eye is right up against something (a wall, the ground), with a dithered grit edge.
- `@polywar/gallery` `packages/render/gallery` (client): Gallery web component: every asset under a location (manifest) grouped by folder, plus generated items; 3D tiles share one canvas, click opens pw-3d-asset-preview.
- `@polywar/kit-draw` `packages/render/kit-draw` (client): Draws kit pieces (full matrices) instanced: chunks, frustum culling, lod by distance, per-piece kinds with own draw distances, wall paint per instance.
- `@polywar/light` `packages/render/light` (client): Point lights: a set, nearest few to the eye, GLSL for shaders
- `@polywar/painterly` `packages/render/painterly` (client): Painterly post pass: Kuwahara (plain or anisotropic) + colour shift
- `@polywar/renderer` `packages/render/renderer` (client): WebGL2 renderer for game-mesh meshes and glTF: one light (sun, hemisphere, lamp, fog, toon), skins, maps, line grid.
- `@polywar/scatter` `packages/render/scatter` (client): Instanced, culled drawing of many glTF props in chunks
- `@polywar/shadows` `packages/render/shadows` (client): Toon sun shadows: a pixelated shadow map round the camera, a GLSL chunk to read it, a binder
- `@polywar/ssao` `packages/render/ssao` (client): Screen space ambient occlusion pass for WebGL2: depth only, normals rebuilt from depth, half res, blurred, multiplied over the frame.
- `@polywar/viewport-camera` `packages/render/viewport-camera` (client): Camera controllers: full 3D orbit / pan / zoom and free flight
- `@polywar/viewport` `packages/render/viewport` (client): Demo stage for 3D package views: engine canvas, fly + pan-zoom camera (switchable, keeps the pose), theme background, overlay panel that never drives the camera.

## packages/render/materials/
- `@polywar/fog` `packages/render/materials/fog` (client): Distance + height fog: a GLSL chunk, its uniforms and a binder for every polywar material
- `@polywar/grass-material` `packages/render/materials/grass-material` (client): Grass material for WebGL2: tuft and ground shaders, wind / sway / push, patches, toon light, cloud shadows, generated sprites.
- `@polywar/shading` `packages/render/materials/shading` (client): Shading materials on the renderer: lit, toon, unlit, normal-mapped, shown on a preview ball.
- `@polywar/terrain-material` `packages/render/materials/terrain-material` (client): Terrain rendering: shaders, biome colours, flat shading
- `@polywar/textured` `packages/render/materials/textured` (client): Textured material for WebGL2: albedo, normal and spec maps (all optional) as GLSL chunks, texture loading and glTF material reading.

## packages/tools/
- `@polywar/destructible-bake` `packages/tools/destructible-bake` (headless): Bakes a model's breakable pieces offline (split, materials from material names, piece meshes) into <name>.destructible.json + .bin
- `@polywar/mesh-bake` `packages/tools/mesh-bake` (client): Bakes a relief mesh into one quad plus colour, normal, ambient occlusion and spec maps. Core for node and browser, CLI and GUI.
- `@polywar/noise` `packages/tools/noise` (headless): Seeded noise: value, simplex, fbm, ridged, warp, tileable
- `@polywar/pathfinding` `packages/tools/pathfinding` (headless): Grid and graph search: A*, headings, alternative routes
- `@polywar/placements` `packages/tools/placements` (headless): One record of placed things (props, bridges, ...) for save and network
- `@polywar/sfx-gen` `packages/tools/sfx-gen` (headless): Generated weapon sounds: shots per scene, reload parts, brass per surface, written as WAVs with a sounds.json.
- `@polywar/sweep` `packages/tools/sweep` (headless): Low poly mesh swept along a 3D curve (roads, rivers, rails)

## packages/ui/
- `@polywar/gun-menu` `packages/ui/gun-menu` (client): Pick a gun from a grid: thumbnails, names, grouped by kind.
- `@polywar/menu` `packages/games/menu` (client): Game menu: start, mode, online / offline, setup, online list, room (pw-lobby, pw-room, pw-share inside).

## packages/world/
- `@polywar/backyard` `packages/world/backyard` (headless): Dresses a backyard area: grass patch, path from the entrances, washing lines, barrels, woodpile, tree, bench, lamp, shed, well; rich / poor.
- `@polywar/bridges` `packages/world/bridges` (headless): Generated low poly bridges and tunnel portals
- `@polywar/building-builder` `packages/world/building-builder` (headless): Medieval buildings from the Modular Village kit: floors, roofs, tunnels, windmills, waterwheels, balconies. Seeded.
- `@polywar/castle` `packages/world/castle` (headless): Castles on a ground area: walls on an irregular grid, towers, gates, keep, town inside
- `@polywar/city` `packages/world/city` (headless): Organic town layout on a ground: wandering streets, joined house rows to sparse edges, wealth quarters, landmarks, farm sites.
- `@polywar/farm` `packages/world/farm` (headless): Farm layouts on a terrain area: yard, fields, pastures, fences, paths, ground edits
- `@polywar/fence` `packages/world/fence` (headless): Fence lines from piece models (close / close.L / close.R / open): pieces per line, ground-following geometry
- `@polywar/military` `packages/world/military` (headless): Military sites on a ground area: camps, airfields, hill bunker lines, coastal batteries (layout + ground edits)
- `@polywar/props` `packages/world/props` (headless): World props as data: placed list (id, kind, position, rotation) + change list (moved / broken), hit / blast, colliders, ray cast
- `@polywar/rail` `packages/world/rail` (headless): Railway track laid along a curve with LODs
- `@polywar/settlement` `packages/world/settlement` (headless): Composes a place from city + castle + walls: hamlet, village, town, city (wall rings), castle town (old town inside, suburb outside), hill town (castle on top).
- `@polywar/sites` `packages/world/sites` (headless): Map sites: villages, farms, landmarks
- `@polywar/ways` `packages/world/ways` (headless): Road, rail and path networks: routing between sites (highways to paths, rail), meshes (surfaces, tracks, bridges, tunnel mouths) and trail furniture (benches, lamps, signposts, fences).
- `@polywar/world` `packages/world/world` (headless): Terrain + water + ecosystem + grass + props as one world with one share code

## packages/world/nature/
- `@polywar/ecosystem` `packages/world/nature/ecosystem` (headless): Cover maps and prop placement from terrain data: trees, rocks, plants, grass fields
- `@polywar/grass` `packages/world/nature/grass` (client): GPU grass: instanced tufts (pixel sprites, crossed planes or meshes), two-noise wind, stepped sway, colour patches, toon light, quality presets.
- `@polywar/hydrology` `packages/world/nature/hydrology` (headless): Rivers, streams, lakes, waterfalls and deltas carved into a height grid
- `@polywar/terrain` `packages/world/nature/terrain` (headless): Terrain generator and editor: noise, droplet erosion, lakes, biomes, city spots
- `@polywar/water` `packages/world/nature/water` (client): Low poly water: flat depth colour, toon glints, shore foam, river streaks, underwater fog and screen effects
- `@polywar/weather` `packages/world/nature/weather` (headless): Headless weather field: humidity drifting on the wind over the biome moisture, cloud cover / kind, rain or snow
