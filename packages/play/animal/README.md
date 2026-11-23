# @polywar/animal

Animal brain, headless: presets with min / max ranges, each animal rolls its own; live traits = base + rules over its state (hunger, fear, age, rain, night, ...); needs, senses, herds / packs / schools / swarms, a scored choice of what to do, steering, events (gunshot, distress, death). Detail by distance. Insects to t-rex: same machinery, size / mass / pace set the tempo.

## Usage

```js
import { Animals, PRESETS } from "@polywar/animal";

const sim = new Animals(world, { hours: 1 / 60 });       // world: height (+ water, biome, temperature, rain, night, food, shelter, perch, inside, season)
const herd = sim.spawn(PRESETS.cattle, x, z);           // group: bull first, calves linked to mothers
sim.add({ preset: PRESETS.dog, x, z, owner: "you" });   // one animal; pinned traits via `traits`
sim.entities = [{ id: "you", kind: "human", x, y, z, danger: .7 }];
sim.focus = camera;                                     // detail centre
sim.update(dt);
sim.emit({ kind: "gunshot", x, y, z, loud: 900, source: "you" });
sim.hurt(animal, .4, "you");
sim.setObstacles({ circles: trees, segments: fences });  // walked round, never crossed
animal.action; animal.phase; animal.describe();
```

## Model

| layer | what |
| --- | --- |
| base | `TRAITS` rolled once from the preset ranges (aggression, flock, curiosity, fear, empathy, playful, intelligence, territorial, berserk, wary, wild, pet, loyal, focus, patience, stealth, risk) |
| state | `STATES` live: hunger, thirst, tired, full (digesting), cold, heat, pain, fear, stress, boredom, rage, desperation |
| signals | what rules read: state + hurt, young, old, male / female, night, rain, wet, mating, parent, alone, crowd, threat, used (habituation), owner |
| rules | `{ from, to, amount, at?, sex? }`: `DEFAULT_RULES` + preset rules (same from + to + sex replaces). Each animal reacts to each rule with its own gain (.6..1.4). `to` = trait, ability (speed, sight, hearing, smell, stamina) or a state (rate) |

Actions (scored each think, the current one sticks a little): eat, hunt, drink, sleep, rest, shelter, flee, defend, attack, play, follow, investigate, scan, wander, wait. `phase` tells the detail (graze, stalk / flank / chase / bite, to cover, perched, charge, wander off, ...).

## Groups

Packs: one member hunts -> the group's `hunt` (all join, spread round the prey, close in); a kill -> `feast` (all eat it). Herds: young follow mothers, kin defend on distress. `world.drink` = troughs (penned animals).

## Detail

A group shares a tier by its closest member to `focus`: `near` thinks every .2 s, `mid` every .7 s, `far`: only the leader thinks and moves, the rest ride on their offsets (needs still tick). Options `near`, `mid`, `think`.

## View

`views/sandbox`: a real `@polywar/world` (terrain, grass, forests, a farm: fences / buildings / pastures -> obstacles, trees -> cover + branches), real meshes + clips by speed / action (cube when no model); spawner (count, pinned sex / age / hunger / traits), live base sliders on the selected one; play = walk + shoot (`@polywar/player`), `sim.onstrike` hurts / knocks you down (`Daze`, `Knockdown`), hover / click for the state card, hour / rain / season / pace, spawn per preset, click to shoot.
