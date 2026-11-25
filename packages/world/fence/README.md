# @polywar/fence

Fence lines from piece models (close / close.L / close.R / open): pieces per line, ground-following geometry

![Logo](https://raw.githubusercontent.com/henry/polywar/refs/heads/main/asset/logo.svg)

---

![Type](https://img.shields.io/badge/Type-world-orange)
[![Tests](https://github.com/henry/polywar/actions/workflows/pull-request.yml/badge.svg)](https://github.com/henry/polywar/actions/workflows/pull-request.yml)
[![NPM version](https://img.shields.io/npm/v/@polywar/fence.svg?logo=npm)](https://www.npmjs.com/package/@polywar/fence)

---

## usage

```js
import { fencePieces, fenceGeometry, fenceModel, fenceUrl } from "@polywar/fence";
const pieces = fencePieces([{ points, closed: true, style: "1", gaps: [[4, 7]] }]); // { style, kind, a, b }[]
const geo = fenceGeometry(pieces, (style, kind) => loaded.get(style + kind), height); // positions, normals, colors, uvs, indices
```

Kit: `assets/models/buildings/farm/fences/fence.<style>.<kind>.glb`, styles `1 2 fancy poor simple`, kinds `close` (both posts), `close.L` (post at x1), `close.R` (post at x0), `open` (rails only), modelled along x (-3..0).
Posts are never doubled: a run starts with `close`, then `close.L`; the piece closing a loop is `open`; a gap ends a run.
Geometry: posts upright (sheared, not rotated), on the ground at both ends, lifted where the ground between bulges. Used by the farm view and the castle.

## installation

```bash
npm install @polywar/fence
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
