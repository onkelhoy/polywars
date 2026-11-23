# @polywar/destruction

Breakable structures: pieces (planks, posts, walls) linked by contact, hp per piece, wood splits at the hit, pieces cut off from the ground fall as clusters.

![Logo](https://raw.githubusercontent.com/henry/polywar/refs/heads/main/asset/logo.svg)

---

![Type](https://img.shields.io/badge/Type-fx-orange)
[![Tests](https://github.com/henry/polywar/actions/workflows/pull-request.yml/badge.svg)](https://github.com/henry/polywar/actions/workflows/pull-request.yml)
[![NPM version](https://img.shields.io/npm/v/@polywar/destruction.svg?logo=npm)](https://www.npmjs.com/package/@polywar/destruction)

---

## installation

```bash
npm install @polywar/destruction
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

## Usage

```ts
import { Structure, fence } from "@polywar/destruction";

const st = new Structure(fence({ from: [0, 0, 0], to: [8, 0, 0], ground }), {
    ground,
    onloose: chunk => debris.spawn(chunk.kind, { shape: new Hull(chunk.corners), mass: chunk.mass, position: chunk.at, velocity: chunk.velocity, data: chunk }),
});
const hit = st.cast(from, to);
if (hit) st.hit(hit.piece, 400, hit.point, push);   // a rifle round
st.blast(at, .06);                                    // a grenade (kg TNT)
// draw: st.pieces with Structure.matrix(p.at, p.size, p.rotation); a chunk's parts ride its body
```
