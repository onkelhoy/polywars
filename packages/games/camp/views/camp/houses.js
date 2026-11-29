// A hamlet in the camp: kit houses (@polywar/building-builder) you can walk into. Walls / floors / props are mover
// colliders (turned boxes: houses sit at any yaw), the doors (@polywar/doors) swing on E, some are locked.
import { building, compose, kitSource, solids, place, leaves, DEFAULTS, PIECES } from '@polywar/building-builder';
import { Box } from '@papit/rigidbody';
import { Doors } from '@polywar/doors';
import { Props } from '@polywar/props';
import { Model } from '@polywar/renderer';
import { Matrix4 } from '@papit/matrix';

const KIT = '/assets/models/buildings/modular-village';
const PROP = '/assets/models/props/village/';
/** village props: size (glb bounds), hp (rifle round ~35), mass */
const KINDS = {
    table: { size: [1.6, .79, .88], hp: 70, mass: 30, surface: 'wood' },
    chair: { size: [.44, 1, .44], hp: 25, mass: 5, surface: 'wood' },
    barrel: { size: [.64, .9, .64], hp: 90, mass: 60, surface: 'wood' },
    crate: { size: [.62, .6, .62], hp: 40, mass: 15, surface: 'wood' },
    sack: { size: [.46, .6, .38], hp: 30, mass: 25, surface: 'cloth' },
    pumpkin: { size: [.43, .38, .44], hp: 8, mass: 4, surface: 'flesh' },
    'flower-pot': { size: [.44, .63, .44], hp: 5, mass: 3, surface: 'stone' },
};
/** inside a w x d house (building space, cells 0..w-1 / 0..d-1, door on +Z): kind, u, v, yaw */
const FURNISH = (w, d) => [
    ['table', (w - 1) / 2, (d - 1) / 2 - .4, 0], ['chair', (w - 1) / 2 - .5, (d - 1) / 2 + .35, 0], ['chair', (w - 1) / 2 + .5, (d - 1) / 2 + .35, .3],
    ['barrel', .5, .5, 0], ['crate', w - 1.5, .5, .2], ['crate', w - 1.5, 1.2, -.1], ['sack', .5, d - 2, .5], ['pumpkin', w - 1.4, d - 2.2, 0],
    ['pumpkin', (w - 1) / 2 + .3, (d - 1) / 2 - .45, 0, .79], ['flower-pot', .5, 1.4, 0],
];
/** joules of a round -> prop damage */
const PER_JOULE = 1 / 100;
/** x, z, yaw (deg), width, depth, floors, seed, locked doors */
/** the kit is built for 2 m storeys: scaled up so doors fit a person (2.6 m) */
const SCALE = 1.3;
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

const apply = (m, x, y, z) => [m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13], m[2] * x + m[6] * y + m[10] * z + m[14]];
/** a body's transform (position + quaternion) as a column-major 4x4 */
const bodyMatrix = b => {
    const { x, y, z, w } = b.rotation, p = b.position;
    return [1 - 2 * (y * y + z * z), 2 * (x * y + z * w), 2 * (x * z - y * w), 0, 2 * (x * y - z * w), 1 - 2 * (x * x + z * z), 2 * (y * z + x * w), 0,
        2 * (x * z + y * w), 2 * (y * z - x * w), 1 - 2 * (x * x + y * y), 0, p.x, p.y, p.z, 1];
};
/** piece hit points (1 = a blast at its face just breaks it) */
const pieceHp = name => /^Roof/.test(name) ? .5 : /^Stone/.test(name) ? 1.6 : /Window|Doorway|Wood_|Prop/.test(name) ? .6 : 1;
/** a house falls in once this share of its walls is gone */
const COLLAPSE = .4;

export async function houses({ gl, renderer, ground }) {
    const source = kitSource(KIT), doors = new Doors(), props = new Props(KINDS);
    const list = [], leafDraws = [], pieceModels = new Map();
    /** one kit piece on its own (debris), loaded once */
    const pieceModel = name => {
        if (!pieceModels.has(name)) pieceModels.set(name, compose([{ piece: name, matrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1] }], source).then(g => new Model(gl, g)));
        return pieceModels.get(name);
    };
    for (const [x, z, deg, w, d, floors, seed, locked] of SPOTS)
    {
        const b = building({ ...DEFAULTS, width: [w, w], depth: [d, d], floors: [floors, floors], shape: 'rect', exact: true, windmill: 'off', waterwheel: 'off', tunnel: 'off', ground: 'off' }, seed);
        // lowest ground under the walls, so no wall floats
        // highest ground under the walls (a little sunk), so the floor is never under the ground
        let y = -Infinity;
        for (const [u, v] of [[0, 0], [w, 0], [0, d], [w, d], [w / 2, d / 2]]) { const p = mul(yawMatrix(x, 0, z, deg), [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, (u - (w - 1) / 2 - .5) * SCALE, 0, (v - (d - 1) / 2 - .5) * SCALE, 1]); y = Math.max(y, ground(p[12], p[14])); }
        y -= .05;
        const m = mul(yawMatrix(x, y, z, deg), [SCALE, 0, 0, 0, 0, SCALE, 0, 0, 0, 0, SCALE, 0, -(w - 1) / 2 * SCALE, 0, -(d - 1) / 2 * SCALE, 1]);
        const s = solids(b);
        // furniture + food inside (on the ground there, or on the table: 5th value = height)
        for (const [kind, u, v, yaw, on] of FURNISH(w, d))
        {
            const px = m[0] * u + m[8] * v + m[12], pz = m[2] * u + m[10] * v + m[14];
            props.add(kind, [px, (on ?? 0) + Math.max(y, ground(px, pz)), pz], yaw + deg * Math.PI / 180);
        }
        // every piece: world matrix, centre, size (its kit bounds), hp, its solid boxes
        const pieces = b.pieces.map((p, i) => {
            const bb = PIECES[p.piece] ?? [-.5, 0, -.5, .5, 1, .5], world = mul(m, p.matrix);
            const centre = apply(world, (bb[0] + bb[3]) / 2, (bb[1] + bb[4]) / 2, (bb[2] + bb[5]) / 2);
            return { i, name: p.piece, matrix: p.matrix, world, centre, size: [bb[3] - bb[0], bb[4] - bb[1], bb[5] - bb[2]], local: p.matrix[13], hp: pieceHp(p.piece), gone: false, boxes: [] };
        });
        for (const bx of place(s.boxes, m)) pieces[bx.piece].boxes.push({ kind: 'box', min: bx.min, max: bx.max, yaw: bx.yaw, surface: bx.kind === 'wall' ? 'plaster' : 'wood' });
        const house = { b, m, pieces, model: undefined, matrix: Matrix4.create(m), walls: pieces.filter(p => p.boxes.length && /Block|Window|Wall|Doorway/.test(p.name)).length, fallen: false };
        house.reshell = async () => {
            // the shell without the door leaves (they swing on their own) and without broken pieces
            house.model = new Model(gl, await compose(b.pieces.filter((p, i) => !p.piece.startsWith('Wall_Prop_Door') && !pieces[i].gone), source));
        };
        await house.reshell();
        list.push(house);
        for (const l of leaves(s.doors, m))
        {
            const door = doors.add({ hinge: l.hinge, end: l.end, height: l.height, thick: l.thick, locked });
            leafDraws.push({ door, model: await pieceModel(l.piece), closed: l.matrix });
        }
    }
    const propModels = Object.fromEntries(await Promise.all(Object.keys(KINDS).map(async k => [k, await Model.load(gl, PROP + k + '.glb')])));
    // a grid of the live pieces' boxes (4 m cells), like the camp's own solids; re-made when pieces break
    const CELL = 4, grid = new Map(), cell = (i, j) => `${i},${j}`;
    const regrid = () => {
        grid.clear();
        for (const h of list) for (const p of h.pieces) if (!p.gone) for (const bx of p.boxes)
        {
            const r = Math.hypot(bx.max[0] - bx.min[0], bx.max[2] - bx.min[2]) / 2, cx = (bx.min[0] + bx.max[0]) / 2, cz = (bx.min[2] + bx.max[2]) / 2;
            for (let i = Math.floor((cx - r) / CELL); i <= Math.floor((cx + r) / CELL); i++)
                for (let j = Math.floor((cz - r) / CELL); j <= Math.floor((cz + r) / CELL); j++)
                { const k = cell(i, j); if (!grid.has(k)) grid.set(k, []); grid.get(k).push(bx); }
        }
    };
    regrid();
    /** flying kit pieces: [debris piece, model] */
    const flying = [];
    const api = {
        doors, list, props,
        /** set by the host once the player's world exists: a `Debris` on that world (house pieces, own cap) */
        debris: undefined,
        get boxes() { return list.flatMap(h => h.pieces.filter(p => !p.gone).flatMap(p => p.boxes)); },
        /** bullets: the nearest live prop (`solid` = 'prop <id>') */
        cast(from, to) {
            const h = props.cast(from, to);
            return h && { t: h.t, point: h.point, normal: h.normal, surface: KINDS[h.prop.kind].surface, solid: 'prop ' + h.prop.id };
        },
        /** a round landed: a prop takes it by the round's energy */
        hit(bullet, hit) {
            if (!hit.solid?.startsWith('prop ')) return false;
            const p = props.byId.get(hit.solid.slice(5)), v = bullet.velocity, speed = Math.hypot(...v), mass = bullet.data?.mass ?? .0115;
            if (p) props.hit(p, .5 * mass * speed * speed * PER_JOULE);
            return true;
        },
        /** a blast (kg TNT): props near take it, light ones slide away; house pieces near break, what loses its support falls */
        blast(at, power) {
            const r = 5 * Math.cbrt(Math.max(.05, power));
            props.blast(at, r, 400 * Math.sqrt(power), 900 * Math.cbrt(power));
            // pieces: hurt by distance (a 250 kg bomb flattens ~15 m, a grenade knocks a hole in a wall it lies against)
            const reach = 2.2 * Math.cbrt(Math.max(.05, power)) * 1.6;
            for (const h of list)
            {
                if (h.fallen || Math.hypot(h.m[12] - at[0], h.m[14] - at[2]) > reach + 12) continue;
                const broke = [];
                for (const p of h.pieces) if (!p.gone)
                {
                    const d = Math.hypot(p.centre[0] - at[0], p.centre[1] - at[1], p.centre[2] - at[2]);
                    if (d >= reach) continue;
                    p.hp -= (1 - d / reach) * 2.2;
                    if (p.hp <= 0) broke.push(p);
                }
                if (broke.length) this.breakPieces(h, broke, at, power);
            }
        },
        /** pieces out: debris flies, what stood on them follows, too many walls gone = the house falls in */
        breakPieces(h, broke, at, power) {
            for (const p of broke) p.gone = true;
            // support: a piece needs one under it in its own cell column (walls / roof above a lost storey fall)
            const key = p => `${Math.round(p.matrix[12])},${Math.round(p.matrix[14])}`;
            let more = true;
            while (more)
            {
                more = false;
                const standing = new Set(h.pieces.filter(p => !p.gone && p.boxes.length).map(p => key(p) + ':' + Math.round(p.local)));
                for (const p of h.pieces) if (!p.gone && p.local >= 1 && p.boxes.length && !standing.has(key(p) + ':' + (Math.round(p.local) - 1)) && !standing.has(key(p) + ':' + (Math.round(p.local) - 2)))
                { p.gone = true; broke.push(p); more = true; }
            }
            const wallsLeft = h.pieces.filter(p => !p.gone && p.boxes.length && /Block|Window|Wall|Doorway/.test(p.name)).length;
            if (wallsLeft < h.walls * (1 - COLLAPSE)) { h.fallen = true; for (const p of h.pieces) if (!p.gone) { p.gone = true; broke.push(p); } }
            // roofs go once the house fell or walls round them did
            if (!h.fallen && broke.some(p => p.local >= 1)) for (const p of h.pieces) if (!p.gone && /^Roof/.test(p.name) && broke.some(q => Math.hypot(q.centre[0] - p.centre[0], q.centre[2] - p.centre[2]) < 1.5)) { p.gone = true; broke.push(p); }
            // the doors in lost doorways: open for good
            for (const d of doors.list) if (broke.some(p => /Doorway/.test(p.name) && Math.hypot(p.centre[0] - d.hinge[0], p.centre[2] - d.hinge[2]) < 1.6)) { d.locked = false; d.target = d.angle = 1.65; d.height = 0; }
            // debris: the nearest ones fly (capped), the rest just vanish into the dust
            const deb = this.debris;
            if (deb) for (const p of broke.sort((a, b) => Math.hypot(...a.centre.map((v, k) => v - at[k])) - Math.hypot(...b.centre.map((v, k) => v - at[k]))).slice(0, 40))
            {
                const d = p.centre.map((v, k) => v - at[k]), len = Math.hypot(...d) || 1, kick = Math.min(14, 6 * Math.cbrt(power) / Math.max(.6, len * .5));
                const size = p.size.map(v => Math.max(.08, v));
                // model space -> body space: the piece's world matrix less the body centre
                const local = [...p.world]; local[12] -= p.centre[0]; local[13] -= p.centre[1]; local[14] -= p.centre[2];
                const piece = deb.spawn('house', { shape: new Box(...size), mass: 40 * size[0] * size[1] * size[2] + 5, position: [...p.centre], local,
                    velocity: [d[0] / len * kick, d[1] / len * kick + 2, d[2] / len * kick], angularVelocity: [Math.random() * 4 - 2, Math.random() * 4 - 2, Math.random() * 4 - 2] });
                pieceModel(p.name).then(model => flying.push([piece, model]));
            }
            regrid();
            h.reshell();
        },
        /** walls, floors and door leaves near x / z (the mover's colliders) */
        colliders(x, z) {
            const near = grid.get(cell(Math.floor(x / CELL), Math.floor(z / CELL))) ?? [];
            return [...near, ...doors.colliders(x, z), ...props.colliders(x, z)];
        },
        /** E: the door in reach, opened away from the feet; true when one was there */
        use(feet) {
            const d = doors.near(feet[0], feet[1] + 1, feet[2]);
            if (!d) return false;
            doors.use(d, feet[0], feet[2]);
            return true;
        },
        update(dt) { doors.update(dt); this.debris?.update(dt); },
        draw() {
            for (const h of list) h.model?.draw(renderer, h.matrix);
            for (let i = flying.length - 1; i >= 0; i--)
            {
                const [piece, model] = flying[i];
                if (!this.debris?.pieces.includes(piece)) { flying.splice(i, 1); continue; }
                const w = mul(bodyMatrix(piece.body), piece.local);
                if (piece.scale < 1) for (let k = 0; k < 11; k++) if (k % 4 !== 3) w[k] *= piece.scale;
                model.draw(renderer, Matrix4.create(w));
            }
            for (const p of props.list) if (!p.gone) propModels[p.kind].draw(renderer, Matrix4.create(yawMatrix(p.at[0], p.at[1], p.at[2], p.yaw * 180 / Math.PI)));
            for (const l of leafDraws) l.model.draw(renderer, Matrix4.create(mul(doors.swing(l.door), l.closed)));
        },
    };
    return api;
}
