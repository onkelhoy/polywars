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
// c.pieces: walls / towers / buildings { piece, matrix } (may stretch), compose with @polywar/building-builder
// c.props: trees / rocks / props / animals { asset, x, y, z, yaw°, scale }, scatter them (LOD)
```

The world (later the city) hands over an area + ground. A fixed plan, the seed varies the details (local frame: `v` toward the gate):
1. Wall ring: wobbly outline, towers on the gate pair + sharp corners + every `towerEvery`, turned with the wall, always closed. `walls(line, ground, kit, ...)` is reusable for city walls.
2. Gate toward `entry`: one gate piece, drawbridge over the moat, dirt road out.
3. Main street (cobble) gate -> castle, plaza halfway (well, 4 market tents facing in, goods), houses beside the plaza and along the street (doors to the street, life at the door), lamps, tree alley plaza -> castle.
4. Lane (gravel) round the inside of the wall: trees on its inner edge, stores (barrels, wood, hay) against the wall, cannons aimed out.
5. Quarters beside the street, shrunk / shifted to fit: stable yard (`Stable` + fenced paddock, horses), training yard (fenced, targets, dummies), formal garden (hedges, gravel cross, trees, benches, lantern), orchard (trees in rows).
6. Castle at the back: `Hall`, towers on its corners, keep tower, inner wall with its own gate.
Everything placed checks a simple occupancy (circles + roads), nothing lands on a road or another thing.

Styles: `stone`, `gothic`, `ruin` (`KITS` in `kit.ts`). View: `views/experiment` (fake hill, all options, zone outlines).
Own models (`tools/blender/packs/castle_props.py`, in `assets/models/buildings/castle/`): `Cannon`, `Stable`, `Hall`, `MarketTent`, stand-ins to edit + re-export.
Rough: no wooden palisade style; quarters are rectangles.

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
