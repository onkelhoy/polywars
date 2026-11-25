# @polywar/castle

Castles on a ground area: walls on an irregular grid, towers, gates, keep, town inside

![Logo](https://raw.githubusercontent.com/henry/polywar/refs/heads/main/asset/logo.svg)

---

![Type](https://img.shields.io/badge/Type-world-orange)
[![Tests](https://github.com/henry/polywar/actions/workflows/pull-request.yml/badge.svg)](https://github.com/henry/polywar/actions/workflows/pull-request.yml)
[![NPM version](https://img.shields.io/npm/v/@polywar/castle.svg?logo=npm)](https://www.npmjs.com/package/@polywar/castle)

---

## usage

```js
import { castle, castleGround } from "@polywar/castle";
const c = castle({ x: 0, z: 0, radius: 45, entry: { x: 0, z: 100 } }, ground, { seed: 4, style: "stone" });
const g = castleGround(ground, c.edits); // height + paint with pads, moat, roads
// c.pieces: { piece: "buildings/castle/WallBricks", matrix }[] (paths under assets/models), compose with @polywar/building-builder
```

The world (later the city) hands over an area + ground. Steps:
1. Outline: smooth wobbly ring (`wobble`, corners every `step` m), gate on the segment facing `entry`.
2. `walls(line, ground, kit, { towers, gates, closed })`: pieces stretched to fill each segment, towers on the gate pair + sharp corners + every `towerEvery`, sunk into slopes. Reusable for city walls.
3. Moat (edit) + drawbridge, dirt road out of the gate.
4. Irregular grid inside (`cell` m): keep on the highest inner cell (inner wall ring round it), cobble road gate -> keep (BFS over cells).
5. Uses per cell: market (by the gate, on the road), stables (stalls backed on the wall, hay, horses), a few houses on the road (`@polywar/building-builder`), artillery (far wall), training (targets, dummies), garden (trees), yard (well, clusters against the wall, trees).

Styles: `stone`, `gothic`, `ruin` (`KITS` in `kit.ts`). View: `views/experiment` (fake hill, all options, grid debug).
Rough: cannons are a log on a crate (no asset), no wooden palisade style, yard paths only via the main road.

## installation

```bash
npm install @polywar/castle
```

## License

Licensed under the @Papit License 1.0 - Copyright (c) 2024 Henry Pap (@onkelhoy)

**Key points:**

- ✅ Free to use in commercial projects
- ✅ Free to modify and distribute
- ✅ Attribution required
- ❌ Cannot resell the component itself as a standalone product

See the [LICENSE](https://github.com/onkelhoy/papit/blob/main/LICENSE) file for full details.

## Related Components

- [@papit/web-component](https://github.com/onkelhoy/papit/tree/main/packages/web/engines/web-component): Core utilities, decorators, and base component class
