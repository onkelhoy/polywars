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

The castle marks areas, the city fills the rest. Fixed plan, the seed varies details (local frame: `v` toward the gate):
1. Wall ring: wobbly outline, towers on the gate pair + sharp corners + every `towerEvery`, turned with the wall, always closed. `walls(line, ground, kit, ...)` is reusable for city walls.
2. Gate toward `entry`: one gate piece, drawbridge over the moat, dirt road out, cannons on show outside.
3. Main street gate -> castle, lane round the inside of the wall (trees on its inner edge), lamps (palace: tree alley).
4. Areas in rows beside the street, per `type` (`PLANS`): `town` market / stables / church / barracks / garden / fill, `fortress` barracks / stables / training / garden / fill, `palace` gardens + orchards.
   Market: houses along the far side, stalls in front of them and on the ends, well or guillotine. Church + fenced graveyard. Barracks + training yard (targets face the shooters). Stables + paddock.
   `fill` zones are for the city (lanes, house rows); for now they get a house row.
5. Castle at the back: `Hall`, corner towers, keep tower, inner wall, two cannons by the steps.
Output: `pieces` (walls, buildings), `props` (instanced), `fences` (lines for `@polywar/fence`), `zones` (areas with their street edge), `street`, `edits`.

Styles: `stone`, `gothic`, `ruin` (toy castle kit at 2.5x), `bastion` (SimplePolygon castle kit, real scale, in `assets/models/buildings/castle/simplepolygon/`: walls 12.9 / 25.3 m, round + square towers 12 m, gatehouses with their own towers, open or portcullis). `KITS` in `kit.ts`; `WallKit.turn` / `gateLength` / `step` cover kits modelled along z or with gatehouses. View: `views/experiment`.
Own models (`tools/blender/packs/castle_props.py`, in `assets/models/buildings/castle/`): `Cannon`, `Stable`, `Hall`, `MarketTent`, `Church`, `Barracks`, `Guillotine`, `Gravestone`, `GraveCross`; stand-ins to edit + re-export.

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
