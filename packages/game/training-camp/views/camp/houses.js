// A hamlet in the camp: kit houses (@polywar/building-builder) you can walk into. Walls / floors / props are mover
// colliders (turned boxes: houses sit at any yaw), the doors (@polywar/doors) swing on E, some are locked.
import { building, compose, kitSource, solids, place, leaves, DEFAULTS } from '@polywar/building-builder';
import { Doors } from '@polywar/doors';
import { Model } from '@polywar/renderer';
import { Matrix4 } from '@papit/matrix';

const KIT = '/assets/models/buildings/modular-village';
/** x, z, yaw (deg), width, depth, floors, seed, locked doors */
const SPOTS = [
    [14, -36, 0, 6, 6, 1, 11, false],
    [25, -35, 20, 8, 6, 2, 27, false],
    [19, -23, 180, 6, 6, 1, 5, true],
];

const yawMatrix = (x, y, z, deg) => {
    const r = deg * Math.PI / 180, c = Math.cos(r), s = Math.sin(r);
    return [c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, x, y, z, 1];
};
const mul = (a, b) => { const o = new Array(16).fill(0); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k]; return o; };

export async function houses({ gl, renderer, ground }) {
    const source = kitSource(KIT), doors = new Doors();
    const list = [], boxes = [], leafDraws = [];
    for (const [x, z, deg, w, d, floors, seed, locked] of SPOTS)
    {
        const b = building({ ...DEFAULTS, width: [w, w], depth: [d, d], floors: [floors, floors], shape: 'rect', exact: true, windmill: 'off', waterwheel: 'off', tunnel: 'off', ground: 'off' }, seed);
        // lowest ground under the walls, so no wall floats
        let y = Infinity;
        for (const [u, v] of [[0, 0], [w, 0], [0, d], [w, d], [w / 2, d / 2]]) { const p = mul(yawMatrix(x, 0, z, deg), [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, u - (w - 1) / 2 - .5, 0, v - (d - 1) / 2 - .5, 1]); y = Math.min(y, ground(p[12], p[14])); }
        const m = mul(yawMatrix(x, y, z, deg), [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -(w - 1) / 2, 0, -(d - 1) / 2, 1]);
        const s = solids(b);
        boxes.push(...place(s.boxes, m).map(p => ({ kind: 'box', min: p.min, max: p.max, yaw: p.yaw, surface: p.kind === 'wall' ? 'plaster' : 'wood' })));
        // the shell without the door leaves (they swing on their own)
        const shell = await compose(b.pieces.filter(p => !p.piece.startsWith('Wall_Prop_Door')), source);
        list.push({ model: new Model(gl, shell), matrix: Matrix4.create(m) });
        for (const l of leaves(s.doors, m))
        {
            const door = doors.add({ hinge: l.hinge, end: l.end, height: l.height, thick: l.thick, locked });
            const leaf = await compose([{ piece: l.piece, matrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1] }], source);
            leafDraws.push({ door, model: new Model(gl, leaf), closed: l.matrix });
        }
    }
    // a grid of the boxes (4 m cells), like the camp's own solids
    const CELL = 4, grid = new Map(), cell = (i, j) => `${i},${j}`;
    for (const bx of boxes)
    {
        const r = Math.hypot(bx.max[0] - bx.min[0], bx.max[2] - bx.min[2]) / 2, cx = (bx.min[0] + bx.max[0]) / 2, cz = (bx.min[2] + bx.max[2]) / 2;
        for (let i = Math.floor((cx - r) / CELL); i <= Math.floor((cx + r) / CELL); i++)
            for (let j = Math.floor((cz - r) / CELL); j <= Math.floor((cz + r) / CELL); j++)
            { const k = cell(i, j); if (!grid.has(k)) grid.set(k, []); grid.get(k).push(bx); }
    }
    return {
        doors, boxes, list,
        /** walls, floors and door leaves near x / z (the mover's colliders) */
        colliders(x, z) {
            const near = grid.get(cell(Math.floor(x / CELL), Math.floor(z / CELL))) ?? [];
            return near.length || doors.list.length ? [...near, ...doors.colliders(x, z)] : near;
        },
        /** E: the door in reach, opened away from the feet; true when one was there */
        use(feet) {
            const d = doors.near(feet[0], feet[1] + 1, feet[2]);
            if (!d) return false;
            doors.use(d, feet[0], feet[2]);
            return true;
        },
        update(dt) { doors.update(dt); },
        draw() {
            for (const h of list) h.model.draw(renderer, h.matrix);
            for (const l of leafDraws) l.model.draw(renderer, Matrix4.create(mul(doors.swing(l.door), l.closed)));
        },
    };
}
