# Known bugs

## building-builder: tall / narrow houses (owner screenshots 2026-11-12, Desktop 00.08-00.10)
For a stronger model to pick up. Check loop: `node tools/blender/render-house.mjs` (see plan-city.md), browser: building-builder view.
- L/T wing on narrow/tall main box: wing box sticks out as a plain stucco block with no roof visible from some sides (screenshot 00.09.55, 00.10.09). 2.8 pass: not reproduced in Blender renders (12 L/T seeds, also windmill towers, all roofed); screenshots gone. Suspect browser side (mirrored roof edge pieces culled, see next line).
- Preview: mirrored pieces now lit right (`mirrored` uniform in 3d-asset-preview); the game renderer (papit) needs the same rule.
- papit: `@papit/game-mesh` has no glTF/GLB writer; `writeGLB` lives in `building-builder/src/glb.ts` until it moves there.
