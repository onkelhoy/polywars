// Breakable props in the camp (@polywar/destruction): watch towers and barbed fences. Each stays an instanced prop
// until it's first hurt (a round on its boxes, a blast near): then it becomes a Structure of its pieces
// (split from the prop's model at load: @polywar/destruction `split`), its range solids give way to the
// pieces' boxes, and it's drawn piece by piece. Loose bits: chips are thrown particles, big chunks tumbling boxes on
// the ground (no rigid bodies: a tower's worth of hulls cost ~90 ms a frame).
import { Model } from '@polywar/renderer';
import { Cloth } from '@polywar/cloth';
import { MeshBuilder, upload } from '@papit/game-mesh';
import { Structure, MATERIALS, castBox, split, modelParts, Trunk, Wall, loadDestructible, fitBoxes } from '@polywar/destruction';

// prop -> the range solids (by name prefix) that stand for it now, and what its grey parts are
const BREAKABLE = {
    'assets/models/props/camp/watchtower-01': { solids: ['Watch tower'], grey: 'concrete' },
    'assets/models/props/camp/watchtower-02': { solids: ['Watch tower'], grey: 'concrete' },
    'assets/models/props/camp/watchtower-03': { solids: ['Watch tower'], grey: 'concrete' },
    'assets/models/props/camp/watchtower-04': { solids: ['Watch tower'], grey: 'concrete' },
    'assets/models/props/camp/fence-metal-barbed-closed': { solids: ['Fence barbed'], grey: 'metal' },
    'assets/models/props/camp/fence-metal-barbed-close-l': { solids: ['Fence barbed'], grey: 'metal' },
    // tents: wood poles + rope + canvas; the canvas turns to cloth only when the tent comes down
    'tent-canvas': { solids: [], tent: true },
    'assets/models/props/camp/bigtent': { solids: [], tent: true },
    'assets/models/props/camp/bunker': { solids: ['Bunker C'], grey: 'concrete', building: true },
};
const COLOURS = { wood: '#8a6a44', fresh: '#c9a26b', concrete: '#9a9890', metal: '#5f6a72' };
/** a round's damage per joule (a .30-06 ~3.5 kJ -> ~400: a fence rail in 3, a tower post in ~40) */
const PER_JOULE = .12;

const mulq = (a, b) => [a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0], a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]];
function worldPointsQ(shape, at, q, k, out) {
    const [x, y, z, w] = q;
    for (let i = 0; i + 2 < shape.length; i += 3) {
        const v = [shape[i] * k, shape[i + 1] * k, shape[i + 2] * k], tx = 2 * (y * v[2] - z * v[1]), ty = 2 * (z * v[0] - x * v[2]), tz = 2 * (x * v[1] - y * v[0]);
        out.push(v[0] + w * tx + (y * tz - z * ty) + at[0], v[1] + w * ty + (z * tx - x * tz) + at[1], v[2] + w * tz + (x * ty - y * tx) + at[2]);
    }
}

/** mean vertex colour as #rrggbb (undefined without colours) */
function meanColour(C) {
    if (!C?.length) return undefined;
    const c = [0, 0, 0];
    for (let i = 0; i < C.length; i += 4) for (let k = 0; k < 3; k++) c[k] += C[i + k] * 4 / C.length;
    return '#' + c.map(v => Math.round(Math.max(0, Math.min(1, v)) * 255).toString(16).padStart(2, '0')).join('');
}

export async function campDestruction({ gl, renderer, range, props, model, hide, dig }) {
    const rotq = (q, v) => { const [x, y, z, w] = q, tx = 2 * (y * v[2] - z * v[1]), ty = 2 * (z * v[0] - x * v[2]), tz = 2 * (x * v[1] - y * v[0]); return [v[0] + w * tx + (y * tz - z * ty), v[1] + w * ty + (z * tx - x * tz), v[2] + w * tz + (x * ty - y * tx)]; };
    const turn = (yaw, v) => { const c = Math.cos(yaw), s = Math.sin(yaw); return [v[0] * c + v[2] * s, v[1], -v[0] * s + v[2] * c]; };
    // a box per colour (halves / bits of a coloured piece)
    const boxes = new Map(), boxOf = c => { if (!boxes.has(c)) boxes.set(c, upload(gl, new MeshBuilder().box(c).build())); return boxes.get(c); };
    const box = Object.fromEntries(Object.entries(COLOURS).map(([k, c]) => [k, upload(gl, new MeshBuilder().box(c).build())]));
    // each kind's pieces: baked offline (npm run destructible: <asset>.destructible.json + .bin), else split here
    const kindOf = (pieces, maps = []) => {
        const mesh = new Map();
        const json = { pieces: pieces.map((p, i) => {
            const node = `piece${i}`;
            mesh.set(node, [{ mesh: upload(gl, p.mesh), maps: maps[p.mesh.part], cpu: p.material === 'cloth' ? p.mesh : undefined, src: p.mesh }]);
            const { mesh: _, ...rest } = p;
            return { node, ...rest, colour: meanColour(p.mesh.colors) };
        }) };
        // the pieces' reach round the prop's origin (finding which copy a hit / blast belongs to)
        const r = Math.max(...json.pieces.map(p => Math.hypot(p.at[0], p.at[2]) + Math.max(...p.size) / 2));
        return { json, mesh, r };
    };
    const kinds = new Map(await Promise.all(Object.keys(BREAKABLE).filter(k => range.data.props?.[k]).map(async name => {
        const url = range.propUrl(name), baked = await loadDestructible(url.replace(/\.glb$/, ''));
        if (baked) {
            const pieces = [...baked.values()].flat();
            // textured parts (a chain-link panel): their maps from the glb (the same file the scatter draws)
            const maps = pieces.some(p => p.mesh.uvs) ? (await Model.load(gl, url)).parts.map(pt => pt.maps) : [];
            return [name, kindOf(pieces, maps)];
        }
        const m = await Model.load(gl, url);
        return [name, kindOf(split(modelParts(m.parts), { grey: BREAKABLE[name].grey }), m.parts.map(pt => pt.maps))];
    })));
    // the camp model's own breakables (buildings, tents), baked per node
    const modelBaked = await loadDestructible(range.model.replace(/\.glb$/, ''));
    // every copy of a breakable prop: where, and its Structure once hurt
    const copies = [];
    for (const [name, kind] of kinds) range.data.props[name].forEach(([x, y, z, yaw, scale], i) => copies.push({ name, kind, spec: BREAKABLE[name], i, at: [x, y, z], yaw, scale, st: null }));
    // the model's tents: each node a copy of its own kind (pieces about the node's middle)
    for (const [node, pieces] of modelBaked ?? []) {
        if (!/^(Tent |Fence square$)/.test(node)) continue;
        const c = [0, 2].map(k => pieces.reduce((a, p) => a + p.at[k], 0) / pieces.length);
        const moved = pieces.map(p => ({ ...p, at: [p.at[0] - c[0], p.at[1], p.at[2] - c[1]] }));
        copies.push({ name: node, node, kind: kindOf(moved), spec: /^Tent /.test(node) ? { solids: [], tent: true } : { solids: [node] }, i: 0, at: [c[0], 0, c[1]], yaw: 0, scale: 1, st: null });
    }
    // tents stand solid before they're hurt: boxes fitted to their canvas / poles (the door stays open)
    for (const c of copies) {
        if (!c.spec.tent) continue;
        c.pre = [];
        const q = [0, Math.sin(c.yaw / 2), 0, Math.cos(c.yaw / 2)], pts = [];
        for (const p of c.kind.json.pieces) {
            if (p.material === 'rope' || !p.shape) continue;
            const at = turn(c.yaw, p.at.map(v => v * c.scale));
            worldPointsQ(p.shape, [at[0] + c.at[0], at[1] + c.at[1], at[2] + c.at[2]], mulq(q, p.rotation), c.scale, pts);
        }
        // only what you walk into (to 2.4 m): the roof above is for rounds, not feet
        const g0 = range.ground(c.at[0], c.at[2]), low = [];
        for (let i = 0; i < pts.length; i += 3) if (pts[i + 1] < g0 + 2.4) low.push(pts[i], pts[i + 1], pts[i + 2]);
        for (const b of fitBoxes(low, .2)) {
            const sd = { kind: 'box', name: `Tent ${copies.indexOf(c)}`, min: b.min, max: b.max, surface: 'cloth' };
            c.pre.push(sd);
            range.addSolid(sd);
        }
    }
    const whole = new Set();
    // ---- the rubble mesh: every resting box / shard in world space, one draw ----
    const IDENTITY = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
    const resting = [];
    let rubble = null, pending = 0, built = 0;
    // whole pieces at rest (their own look) merged per texture: one draw each, not one per piece
    const statics = new Map();
    const mergeable = list => list?.length && list.every(q => q.src);
    /** a mesh's triangles moved by mx into a batch's arrays (no colour: white, no uvs: 0) */
    function append(s, src, mx) {
        const P = src.positions, N = src.normals, C = src.colors, U = src.uvs, n = P.length / 3;
        const sc = Math.hypot(mx[0], mx[1], mx[2]) || 1;
        for (let v = 0; v < n; v++) {
            const x = P[v * 3], y = P[v * 3 + 1], z = P[v * 3 + 2];
            s.pos.push(mx[0] * x + mx[4] * y + mx[8] * z + mx[12], mx[1] * x + mx[5] * y + mx[9] * z + mx[13], mx[2] * x + mx[6] * y + mx[10] * z + mx[14]);
            const a = N[v * 3], b = N[v * 3 + 1], c = N[v * 3 + 2];
            s.nor.push((mx[0] * a + mx[4] * b + mx[8] * c) / sc, (mx[1] * a + mx[5] * b + mx[9] * c) / sc, (mx[2] * a + mx[6] * b + mx[10] * c) / sc);
            if (C) s.col.push(C[v * 4], C[v * 4 + 1], C[v * 4 + 2], C[v * 4 + 3]); else s.col.push(1, 1, 1, 1);
            if (U) s.uv.push(U[v * 2], U[v * 2 + 1]); else s.uv.push(0, 0);
        }
    }
    function settleWhole(list, mx) {
        for (const { maps, src } of list) {
            let s = statics.get(maps ?? null);
            if (!s) statics.set(maps ?? null, s = { maps, pos: [], nor: [], col: [], uv: [], mesh: null, dirty: false });
            append(s, src, mx);
            s.dirty = true;
        }
        pending++;
    }
    /**
     * a woken structure's pieces still standing (they don't move): merged per texture, rebuilt when its pieces change;
     * the ones without a CPU mesh (shards, boxes) drawn one by one
     */
    function standing(o, piece, draw, m) {
        if (o.mergedAt !== o.st.version) {
            for (const g of o.merged?.values() ?? []) g.mesh?.destroy();
            o.merged = new Map(); o.single = [];
            for (const p of o.st.pieces) {
                const [l, mx] = piece(p, p.at, p.rotation, m);
                if (!whole.has(p) || !mergeable(l)) { o.single.push(p); continue; }
                for (const { maps, src } of l) {
                    let g = o.merged.get(maps ?? null);
                    if (!g) o.merged.set(maps ?? null, g = { maps, pos: [], nor: [], col: [], uv: [] });
                    append(g, src, mx);
                }
            }
            for (const g of o.merged.values()) g.mesh = upload(gl, { positions: new Float32Array(g.pos), normals: new Float32Array(g.nor), colors: new Float32Array(g.col), uvs: g.maps ? new Float32Array(g.uv) : undefined });
            o.mergedAt = o.st.version;
        }
        for (const g of o.merged.values()) renderer.draw(g.mesh, IDENTITY, { maps: g.maps });
        for (const p of o.single) { const [l, mx] = piece(p, p.at, p.rotation, m); draw(l, mx); }
    }
    function restatic() {
        for (const s of statics.values()) {
            if (!s.dirty) continue;
            s.mesh?.destroy();
            s.mesh = upload(gl, { positions: new Float32Array(s.pos), normals: new Float32Array(s.nor), colors: new Float32Array(s.col), uvs: s.maps ? new Float32Array(s.uv) : undefined });
            s.dirty = false;
        }
    }
    const UNIT = [[[1, -1, -1], [1, 1, -1], [1, 1, 1], [1, -1, 1]], [[-1, -1, 1], [-1, 1, 1], [-1, 1, -1], [-1, -1, -1]], [[-1, 1, -1], [-1, 1, 1], [1, 1, 1], [1, 1, -1]], [[-1, -1, 1], [-1, -1, -1], [1, -1, -1], [1, -1, 1]], [[-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]], [[1, -1, -1], [-1, -1, -1], [-1, 1, -1], [1, 1, -1]]].map(f => ({ cut: false, points: f.map(v => v.map(x => x / 2)) }));
    function rest(p, mx, colour) {
        resting.push({ p, mx: Float32Array.from(mx), colour });
        if (resting.length > 4000) resting.shift();
        pending++;
    }
    function rebuild() {
        const b = new MeshBuilder();
        const tf = (mx, v) => [mx[0] * v[0] + mx[4] * v[1] + mx[8] * v[2] + mx[12], mx[1] * v[0] + mx[5] * v[1] + mx[9] * v[2] + mx[13], mx[2] * v[0] + mx[6] * v[1] + mx[10] * v[2] + mx[14]];
        for (const { p, mx, colour } of resting) {
            const outside = colour ?? p.data?.colour ?? COLOURS[p.material] ?? COLOURS.wood, inside = p.material === 'wood' ? COLOURS.fresh : '#b8b4aa';
            for (const f of p.shape ?? UNIT) {
                const w = f.points.map(v => tf(mx, v));
                for (let k = 1; k + 1 < w.length; k++) b.triangle(w[0], w[k], w[k + 1], f.cut ? inside : outside);
            }
        }
        rubble?.destroy();
        rubble = upload(gl, b.build());
        pending = 0; built = performance.now();
    }
    // a Voronoi shard's mesh (made once): the old outside in its material, the fresh break faces light
    const shards = new WeakMap();
    const shard = p => {
        let m = shards.get(p);
        if (m) return m;
        const b = new MeshBuilder(), outside = COLOURS[p.material] ?? COLOURS.wood, inside = p.material === 'wood' ? COLOURS.fresh : '#b8b4aa';
        for (const f of p.shape) for (let k = 1; k + 1 < f.points.length; k++) b.triangle(f.points[0], f.points[k], f.points[k + 1], f.cut ? inside : outside);
        m = upload(gl, b.build());
        shards.set(p, m);
        return m;
    };
    let hidden = new Set(), replace = false;
    // CPU triangles of a box in a colour / a shard (merging a chunk's parts)
    const boxSrcs = new Map(), boxSrc = c => { if (!boxSrcs.has(c)) boxSrcs.set(c, new MeshBuilder().box(c).build()); return boxSrcs.get(c); };
    const shardSrc = p => {
        const b = new MeshBuilder(), outside = COLOURS[p.material] ?? COLOURS.wood, inside = p.material === 'wood' ? COLOURS.fresh : '#b8b4aa';
        for (const f of p.shape) for (let k = 1; k + 1 < f.points.length; k++) b.triangle(f.points[0], f.points[k], f.points[k + 1], f.cut ? inside : outside);
        return b.build();
    };


    // splinters / chips: no physics bodies (hundreds of them cost a frame), just thrown bits that land on the ground
    const chips = [];
    const CHIPS = 400;
    function onloose(chunk) {
        // no piece flies off: a blast throws it a few m/s, up a little (a roof slab doesn't go to the sky)
        {
            const v = chunk.velocity, hs = Math.hypot(v[0], v[2]), H = 9;
            if (hs > H) { v[0] *= H / hs; v[2] *= H / hs; }
            v[1] = Math.min(v[1], 4);
            const w = chunk.angularVelocity, ws = Math.hypot(...w);
            if (ws > 5) for (let k = 0; k < 3; k++) w[k] *= 5 / ws;
        }
        if (chunk.kind === 'splinter' && chunk.mass < 40) {
            for (const pt of chunk.parts) {
                chips.push({ piece: pt.piece, at: [...pt.piece.at], v: [...chunk.velocity], q: [...pt.rotation], w: [...chunk.angularVelocity], still: false, age: 0 });
            }
            if (chips.length > CHIPS) chips.splice(0, chips.length - CHIPS);
            return;
        }
        // many whole parts (a fence panel: 32 posts, wires, a mesh): one part, one merged mesh per texture
        if (chunk.parts.length > 4) {
            const pm = new Float32Array(16), mm = new Map(), keep = [];
            for (const pt of chunk.parts) {
                const p = pt.piece;
                // its look as CPU triangles: its own mesh, a shard, or its box in its colour
                let list, mx;
                if (whole.has(p) && p.data?.mesh) { if (!mergeable(p.data.mesh)) { keep.push(pt); continue; } list = p.data.mesh; mx = Structure.matrix(pt.at, [p.data.scale, p.data.scale, p.data.scale], pt.rotation, pm); }
                else if (p.shape) { list = [{ src: shardSrc(p) }]; mx = Structure.matrix(pt.at, [1, 1, 1], pt.rotation, pm); }
                else { list = [{ src: boxSrc(p.data?.colour ?? COLOURS[p.material] ?? COLOURS.wood) }]; mx = Structure.matrix(pt.at, p.size, pt.rotation, pm); }
                for (const { maps, src } of list) {
                    let g = mm.get(maps ?? null);
                    if (!g) mm.set(maps ?? null, g = { maps, pos: [], nor: [], col: [], uv: [] });
                    append(g, src, mx);
                }
            }
            if (mm.size && keep.length < chunk.parts.length - 1) {
                const mesh = [...mm.values()].map(g => {
                    const src = { positions: new Float32Array(g.pos), normals: new Float32Array(g.nor), colors: new Float32Array(g.col), uvs: g.maps ? new Float32Array(g.uv) : undefined };
                    return { mesh: upload(gl, src), maps: g.maps, src };
                });
                const first = chunk.parts.find(pt => !keep.includes(pt)).piece;
                const piece = { ...first, id: -1, at: [...chunk.at], rotation: [0, 0, 0, 1], links: new Set(), data: { mesh, scale: 1, keep: true } };
                whole.add(piece);
                chunk.parts = [...keep, { piece, at: [0, 0, 0], rotation: [0, 0, 0, 1] }];
            }
        }
        // a big chunk: a tumbling box on the ground (its 8 corners against the height, no body to body contacts)
        const lo = [0, 1, 2].map(k => Math.min(...chunk.corners.map(c => c[k]))), hi = [0, 1, 2].map(k => Math.max(...chunk.corners.map(c => c[k])));
        const corners = [];
        if (chunk.kind === "fall") corners.push(...chunk.corners.map(c => [...c])); // a tree: its own shape (narrow foot, wide crown)
        else for (const x of [lo[0], hi[0]]) for (const y of [lo[1], hi[1]]) for (const z of [lo[2], hi[2]]) corners.push([x, y, z]);
        const size = hi.map((v, k) => Math.max(.1, v - lo[k]));
        // box inertia (per mass) about the centre
        const I = [(size[1] ** 2 + size[2] ** 2) / 12, (size[0] ** 2 + size[2] ** 2) / 12, (size[0] ** 2 + size[1] ** 2) / 12];
        falls.push({ chunk, at: [...chunk.at], q: [0, 0, 0, 1], v: [...chunk.velocity], w: [...chunk.angularVelocity], corners, I, still: 0, done: false });
        // resting whole pieces stay (their own mesh): a big cap, the oldest go first
        if (falls.length > 300) falls.shift();
    }
    const falls = [];
    const rot = (q, v) => {
        const [x, y, z, w] = q, tx = 2 * (y * v[2] - z * v[1]), ty = 2 * (z * v[0] - x * v[2]), tz = 2 * (x * v[1] - y * v[0]);
        return [v[0] + w * tx + (y * tz - z * ty), v[1] + w * ty + (z * tx - x * tz), v[2] + w * tz + (x * ty - y * tx)];
    };
    /** penalty springs at the corners in the ground, friction, sub stepped; asleep once slow */
    function fallsUpdate(dt) {
        const n = Math.min(8, Math.ceil(Math.min(dt, 1 / 20) / (1 / 120))), h = Math.min(dt, 1 / 20) / n;
        for (const f of falls) {
            if (f.done) continue;
            f.age = (f.age ?? 0) + dt;
            // one inertia for all axes (the box's largest): a thin plank's tiny one made it jitter on its corners
            const I = Math.max(...f.I);
            let touching = 0;
            for (let s = 0; s < n; s++) {
                const F = [0, -9.8, 0], T = [0, 0, 0];
                touching = 0;
                for (const c of f.corners) {
                    const r = rot(f.q, c), p = [f.at[0] + r[0], f.at[1] + r[1], f.at[2] + r[2]];
                    // (a deep start, a piece born in the ground, pushes out gently: no launch)
                    const depth = Math.min(.08, range.ground(p[0], p[2], p[1] + .5) - p[1]);
                    if (depth <= 0) continue;
                    touching++;
                    // the corner's velocity: v + w x r
                    const pv = [f.v[0] + f.w[1] * r[2] - f.w[2] * r[1], f.v[1] + f.w[2] * r[0] - f.w[0] * r[2], f.v[2] + f.w[0] * r[1] - f.w[1] * r[0]];
                    // spring + strong damping into the ground only (no bounce back up)
                    const fy = Math.max(0, 900 * depth - (pv[1] < 0 ? 90 : 20) * pv[1]) / f.corners.length;
                    const mu = Math.min(fy * .7, 40) / Math.max(Math.hypot(pv[0], pv[2]), .05);
                    const f3 = [-pv[0] * mu * .02, fy, -pv[2] * mu * .02];
                    F[0] += f3[0]; F[1] += f3[1]; F[2] += f3[2];
                    T[0] += r[1] * f3[2] - r[2] * f3[1]; T[1] += r[2] * f3[0] - r[0] * f3[2]; T[2] += r[0] * f3[1] - r[1] * f3[0];
                }
                for (let k = 0; k < 3; k++) { f.v[k] += F[k] * h; f.at[k] += f.v[k] * h; }
                // torque in world; inertia taken as the box's (rough: unturned), damped
                // lying on the ground it loses speed fast (weight, no bounce)
                // (a falling tree: standing on its cut it must still tip over, so only light drag while it goes)
                const tipping = f.chunk.kind === 'fall' && f.age < 2.5;
                const drag = touching && !tipping ? 1 - Math.min(.5, 3 * h * touching) : 1 - .8 * h;
                for (let k = 0; k < 3; k++) f.w[k] = (f.w[k] + T[k] / I * h) * drag;
                if (touching >= 2) { f.v[0] *= 1 - 2 * h; f.v[2] *= 1 - 2 * h; }
                f.q = spin(f.q, f.w, h);
            }
            // a tree lying down on the ground breaks in a few big pieces (trunk, crown) where it hit
            const tr = f.chunk.kind === 'fall' && f.chunk.parts[0].piece.data?.tree;
            // (split trees later: the owner splits them in pieces; until then it falls whole)
            if (tr && SPLIT_TREES && touching && rot(f.q, [0, 1, 0])[1] < .45) { breakTree(f, tr); continue; }
            const slow = touching && !(f.chunk.kind === 'fall' && f.age < 2.5) && Math.hypot(...f.v) < .35 && Math.hypot(...f.w) < .6;
            f.still = slow ? f.still + dt : 0;
            // rests once slow on the ground a moment; never longer than 8 s moving
            if (f.still > .3 || f.age > 8) f.done = true;
        }
    }
    /** a fallen tree in 2-3 pieces by height (from its cut: trunk, crown low, crown top), each tumbling on */
    function breakTree(f, { tree, cut, origin }) {
        const foot = tree.at[1], from = foot + Math.max(cut, -.6), to = foot + tree.pr.top * tree.k, len = to - from;
        f.done = f.baked = true;
        f.chunk.parts[0].piece.data.tree = null;
        const cuts = len > 4 ? [from, from + len * .45, from + len * .75, to + 1] : [from, from + len * .5, to + 1];
        const crown = tree.pr.crown * tree.k, r = tree.trunk.options.radius;
        for (let i = 0; i + 1 < cuts.length; i++) {
            const lo = i ? cuts[i] : -Infinity, hi = cuts[i + 1], mid = (cuts[i] + Math.min(hi, to)) / 2;
            const c = [tree.at[0], mid, tree.at[2]], mesh = band(tree, lo, hi, c);
            // the root plate goes with the foot piece
            if (!i && cut < 0) mesh.push(clod([0, foot - mid, 0], Math.max(r * 4, .5)));
            if (!mesh.length) continue;
            const rel = [c[0] - origin[0], c[1] - origin[1], c[2] - origin[2]], d = rot(f.q, rel), at = [f.at[0] + d[0], f.at[1] + d[1], f.at[2] + d[2]];
            const w = i ? Math.max(r * 2, crown * (i === 1 ? 1.4 : 1)) : Math.max(r * 2, cut < 0 ? Math.max(r * 4, .5) : r * 2), size = [w, Math.min(hi, to) - cuts[i], w];
            const piece = { id: -1, at, size, rotation: f.q, material: 'wood', hp: 1, maxHp: 1, mass: 50, anchored: false, links: new Set(), data: { mesh, scale: 1, keep: true }, design: 0 };
            whole.add(piece);
            const corners = [];
            for (const x of [-.5, .5]) for (const y of [-.5, .5]) for (const z of [-.5, .5]) corners.push(rotq(f.q, [x * size[0] * .8, y * size[1], z * size[2] * .8]));
            // its point's velocity (v + w x r), the landing knocks it about a bit
            const v = [f.v[0] + f.w[1] * d[2] - f.w[2] * d[1], f.v[1] + f.w[2] * d[0] - f.w[0] * d[2] + 1 + Math.random(), f.v[2] + f.w[0] * d[1] - f.w[1] * d[0]];
            const sp = [f.w[0] * .5 + (Math.random() - .5), f.w[1] * .5 + (Math.random() - .5), f.w[2] * .5 + (Math.random() - .5)];
            onloose({ parts: [{ piece, at: [0, 0, 0], rotation: f.q }], at, corners, mass: 50, kind: 'fling', velocity: v, angularVelocity: sp });
        }
    }
    const spin = (q, w, dt) => {
        const [x, y, z, s] = q, h = dt / 2;
        const r = [s * 0 + x + h * (w[0] * s + w[1] * z - w[2] * y), y + h * (w[1] * s + w[2] * x - w[0] * z), z + h * (w[2] * s + w[0] * y - w[1] * x), s - h * (w[0] * x + w[1] * y + w[2] * z)];
        const l = Math.hypot(...r); return r.map(v => v / l);
    };
    function chipsUpdate(dt) {
        for (const c of chips) {
            if (c.still) continue;
            c.age += dt;
            c.v[1] -= 9.8 * dt;
            for (let k = 0; k < 3; k++) c.at[k] += c.v[k] * dt;
            c.q = spin(c.q, c.w, dt);
            const g = range.ground(c.at[0], c.at[2], c.at[1] + .5) + Math.min(...c.piece.size) / 2;
            if (c.at[1] < g) {
                c.at[1] = g;
                // a thud: most of it gone, a little skid; flat on the ground once slow
                c.v = [c.v[0] * .3, Math.abs(c.v[1]) * .15, c.v[2] * .3];
                c.w = c.w.map(v => v * .3);
                if (Math.hypot(...c.v) < .6 || c.age > 6) {
                    c.still = true;
                    // lie flat: keep the turn round up only
                    const yaw = Math.atan2(2 * (c.q[3] * c.q[1] + c.q[0] * c.q[2]), 1 - 2 * (c.q[1] * c.q[1] + c.q[0] * c.q[0]));
                    const long = c.piece.size.indexOf(Math.max(...c.piece.size));
                    c.q = long === 1 ? [Math.SQRT1_2 * Math.cos(yaw / 2), Math.SQRT1_2 * Math.sin(yaw / 2), Math.SQRT1_2 * Math.sin(yaw / 2), Math.SQRT1_2 * Math.cos(yaw / 2)] : [0, Math.sin(yaw / 2), 0, Math.cos(yaw / 2)];
                }
            }
        }
    }

    /** a copy becomes pieces: its solids out, the pieces' boxes in, hidden from the instanced props */
    function wake(c) {
        if (c.st) return c.st;
        const q = [0, Math.sin(c.yaw / 2), 0, Math.cos(c.yaw / 2)], k = c.scale;
        // canvas: not structure, a sheet drawn as it is until the tent comes down (then cloth)
        c.sheets = c.kind.json.pieces.filter(p => p.material === 'cloth').map(p => {
            const at = turn(c.yaw, p.at.map(v => v * k));
            return { at: [at[0] + c.at[0], at[1] + c.at[1], at[2] + c.at[2]], rotation: mulq(q, p.rotation), mesh: c.kind.mesh.get(p.node), k, cloth: null, drawn: null, version: -1 };
        });
        c.canvasHits = 0;
        const specs = c.kind.json.pieces.filter(p => p.material !== 'cloth').map(p => {
            const at = turn(c.yaw, p.at.map(v => v * k));
            const size = p.size.map(v => v * k), vol = size[0] * size[1] * size[2];
            return {
                at: [at[0] + c.at[0], at[1] + c.at[1], at[2] + c.at[2]], size, rotation: mulq(q, p.rotation), material: p.material,
                // a mesh panel resting on the ground holds nothing up: only posts / footings anchor
                anchored: Math.min(...size) < .01 ? false : undefined,
                // a frame mostly air in its box (welded rails, a lattice): off whole, its own mesh
                whole: (p.fill ?? 1) < .6,
                mass: p.hull ? MATERIALS[p.material].density * vol * (p.hull.length <= 5 ? .33 : .5) : undefined,
                data: { mesh: c.kind.mesh.get(p.node), scale: k, shape: p.shape, size: size.join(), colour: p.colour },
            };
        });
        c.st = new Structure(specs, { ground: range.ground, onloose });
        for (const p of c.st.pieces) whole.add(p);
        // a tent's frame: how many wood pieces hold it (it comes down once a third of them are gone)
        c.frame = [...c.st.pieces].filter(p => p.material === 'wood').length;
        const r = c.kind.r * k + .3, prefixes = c.spec.solids, pre = new Set(c.pre ?? []);
        range.removeSolids(s => (pre.has(s) && s.surface !== 'cloth') || (prefixes.some(p => s.name.startsWith(p)) && s.max[0] > c.at[0] - r && s.min[0] < c.at[0] + r && s.max[2] > c.at[2] - r && s.min[2] < c.at[2] + r));
        if (c.node) hide?.(c.node);
        c.solids = [];
        c.version = -1;
        hidden.add(c);
        resolid(c);
        replace = true;
        return c.st;
    }

    /** the pieces' boxes as range solids (posts, floors, panels; not thin braces at a slant) */
    function resolid(c) {
        if (c.version === c.st.version) return;
        c.version = c.st.version;
        const mine = new Set(c.solids);
        range.removeSolids(s => mine.has(s));
        c.solids = [];
        const pts = [];
        for (const p of c.st.pieces) {
            if (Math.max(...p.size) < .08 || p.material === 'rope') continue;
            // whole (not split) and baked: its own surface, fitted (slopes step, openings stay open)
            if (p.data?.shape && p.data.size === p.size.join()) { worldPoints(p.data.shape, p.at, p.rotation, p.data.scale, pts); continue; }
            const corners = [];
            for (const x of [-.5, .5]) for (const y of [-.5, .5]) for (const z of [-.5, .5]) {
                const v = rot(p.rotation, [x * p.size[0], y * p.size[1], z * p.size[2]]);
                corners.push([v[0] + p.at[0], v[1] + p.at[1], v[2] + p.at[2]]);
            }
            const min = [0, 1, 2].map(i => Math.min(...corners.map(v => v[i]))), max = [0, 1, 2].map(i => Math.max(...corners.map(v => v[i])));
            // a slanted brace's box would be a wall: leave it out
            const vol = (max[0] - min[0]) * (max[1] - min[1]) * (max[2] - min[2]);
            if (vol > p.size[0] * p.size[1] * Math.max(p.size[2], .05) * 6) continue;
            const s = { kind: 'box', name: `wreck ${c.name}`, min, max, surface: p.material === 'metal' ? 'metal' : p.material === 'concrete' ? 'stone' : 'wood' };
            c.solids.push(s);
            range.addSolid(s);
        }
        for (const b of fitBoxes(pts, c.spec.tent ? .2 : .3)) {
            const s = { kind: 'box', name: `wreck ${c.name}`, min: b.min, max: b.max, surface: c.spec.tent ? 'cloth' : 'wood' };
            c.solids.push(s);
            range.addSolid(s);
        }
    }
    /** baked surface points (piece frame) -> world, pushed onto `out` */
    function worldPoints(shape, at, q, k, out) {
        for (let i = 0; i + 2 < shape.length; i += 3) {
            const v = rot(q, [shape[i] * k, shape[i + 1] * k, shape[i + 2] * k]);
            out.push(v[0] + at[0], v[1] + at[1], v[2] + at[2]);
        }
    }

    const near = (at, r) => copies.filter(c => Math.hypot(c.at[0] - at[0], c.at[2] - at[2]) < c.kind.r * c.scale + r);
    /** the piece a round went into: the first along its path round the hit (mesh panels let it through), else the nearest */
    const pieceAt = (st, at, dir) => {
        const from = at.map((v, k) => v - dir[k] * .6), to = at.map((v, k) => v + dir[k] * .6);
        let best = null, bt = Infinity;
        for (const p of st.pieces) {
            if (Math.min(...p.size) < .01) continue;
            const h = castBox(p.at, p.size.map(v => v + .04), p.rotation, from, to);
            if (h && h.t < bt) { bt = h.t; best = p; }
        }
        if (best) return best;
        let bd = Infinity;
        for (const p of st.pieces) { const d = Math.hypot(p.at[0] - at[0], p.at[1] - at[1], p.at[2] - at[2]) - Math.max(...p.size) / 2; if (d < bd) { bd = d; best = p; } }
        return best;
    };

    // ---- trees: the camp's own props (range.json local props) that look like a tree: a brown trunk under a crown ----
    const trees = [], stumps = [], gone = new Set();
    const protos = new Map();
    await Promise.all(Object.keys(range.data.props ?? {}).filter(n => !n.includes('/') && !BREAKABLE[n]).map(async name => {
        const m = await Model.load(gl, range.propUrl(name));
        const geo = modelParts(m.parts).map((g, i) => ({ ...g, maps: m.parts[i].maps }));
        const bark = [], all = [];
        let leaves = 0;
        for (const g of geo) {
            const idx = g.indices ?? Uint32Array.from({ length: g.positions.length / 3 }, (_, i) => i), P = g.positions, C = g.colors;
            for (let t = 0; t < idx.length; t++) {
                const v = idx[t], p = [P[v * 3], P[v * 3 + 1], P[v * 3 + 2]];
                all.push(p);
                // bark: red over green and blue (leaves are green)
                if (C && C[v * 4] >= C[v * 4 + 1] && C[v * 4] > C[v * 4 + 2]) bark.push(p);
                if (C && C[v * 4 + 1] > C[v * 4] && C[v * 4 + 1] > C[v * 4 + 2]) leaves++;
            }
        }
        // a crown: a good share green (a tent is all canvas)
        if (leaves < all.length * .2) return;
        const foot = Math.min(...all.map(p => p[1])), top = Math.max(...all.map(p => p[1]));
        const low = bark.filter(p => p[1] < foot + .6);
        // no trunk (a bush, a crate) or too short: not a tree
        if (low.length < 3 || top - foot < 2 || bark.length === all.length) return;
        const ax = low.reduce((a, p) => a + p[0], 0) / low.length, az = low.reduce((a, p) => a + p[2], 0) / low.length;
        // the trunk's width at chest height (not the flared roots), the middle of its corners' distances
        const band = bark.filter(p => p[1] > foot + .5 && p[1] < foot + 1.8 && Math.hypot(p[0] - ax, p[2] - az) < (top - foot) * .1);
        const ds = (band.length >= 3 ? band : low).map(p => Math.hypot(p[0] - ax, p[2] - az)).sort((a, b) => a - b);
        // a trunk is narrow for its height (a tent's poles stand far apart)
        if (ds[ds.length >> 1] > Math.min(.6, (top - foot) * .1)) return;
        protos.set(name, {
            geo, foot, ax, az, top: top - foot,
            radius: Math.max(.04, ds[ds.length >> 1]),
            height: Math.max(.5, Math.max(...bark.map(p => p[1])) - foot),
            crown: Math.max(...all.map(p => Math.hypot(p[0] - ax, p[2] - az))),
        });
    }));
    for (const [name, pr] of protos) range.data.props[name].forEach(([x, y, z, yaw, k], i) => {
        const o = turn(yaw, [pr.ax * k, 0, pr.az * k]), at = [x + o[0], y + pr.foot * k, z + o[2]], r = pr.radius * k;
        const tree = { name, i, pr, x: [x, y, z], yaw, k, at, key: `${name}#${i}`, id: trees.length };
        tree.trunk = new Trunk({ at, height: pr.height * k, radius: r, top: pr.top * k, crown: pr.crown * k, onsnap: (cut, chunk, up) => snapped(tree, cut, chunk, up) });
        tree.solid = { name: `Tree trunk ${tree.id}`, min: [at[0] - r, at[1], at[2] - r], max: [at[0] + r, at[1] + pr.height * k, at[2] + r], surface: 'wood' };
        range.addSolid(tree.solid);
        trees.push(tree);
    });
    /** the copy's triangles (world) whose middle is below / above y, moved by -origin */
    const cutMesh = (tree, y, above, origin = [0, 0, 0]) => above ? band(tree, y, Infinity, origin) : band(tree, -Infinity, y, origin);
    /** the copy's triangles (world) whose middle is in lo..hi high, moved by -origin (`extra` meshes added: a root plate) */
    function band(tree, lo, hi, origin = [0, 0, 0]) {
        const out = [], { k, yaw, x: X } = tree;
        for (const g of tree.pr.geo) {
            const idx = g.indices ?? Uint32Array.from({ length: g.positions.length / 3 }, (_, i) => i), P = g.positions, N = g.normals, C = g.colors;
            const w = v => { const t = turn(yaw, [P[v * 3] * k, P[v * 3 + 1] * k, P[v * 3 + 2] * k]); return [t[0] + X[0], t[1] + X[1], t[2] + X[2]]; };
            const pos = [], nor = [], col = [];
            for (let t = 0; t < idx.length; t += 3) {
                const a = w(idx[t]), b = w(idx[t + 1]), c = w(idx[t + 2]), m = (a[1] + b[1] + c[1]) / 3;
                if (m < lo || m >= hi) continue;
                [a, b, c].forEach((p, j) => {
                    const v = idx[t + j], n = turn(yaw, [N[v * 3], N[v * 3 + 1], N[v * 3 + 2]]);
                    pos.push(p[0] - origin[0], p[1] - origin[1], p[2] - origin[2]);
                    nor.push(...n);
                    if (C) col.push(C[v * 4], C[v * 4 + 1], C[v * 4 + 2], C[v * 4 + 3]);
                });
            }
            if (!pos.length) continue;
            const src = { positions: new Float32Array(pos), normals: new Float32Array(nor), colors: C ? new Float32Array(col) : undefined };
            out.push({ mesh: upload(gl, src), maps: g.maps, src });
        }
        return out;
    }
    /** a torn out root plate: a low ragged clod of earth, top at `at` (radius r), roots poking out under it */
    function clod(at, r) {
        const b = new MeshBuilder(), n = 7, top = [], bot = [], earth = '#4a3a2b', root = '#6b5238';
        for (let i = 0; i < n; i++) {
            const a = i / n * Math.PI * 2, rr = r * (.8 + Math.random() * .35);
            top.push([at[0] + Math.cos(a) * rr, at[1] + (Math.random() - .5) * .08, at[2] + Math.sin(a) * rr]);
            bot.push([at[0] + Math.cos(a) * rr * .55, at[1] - .3 - Math.random() * .15, at[2] + Math.sin(a) * rr * .55]);
        }
        const tip = [at[0], at[1] - .55, at[2]];
        for (let i = 0; i < n; i++) {
            const j = (i + 1) % n;
            b.triangle(top[i], top[j], [at[0], at[1] + .03, at[2]], earth);
            b.quad(top[j], top[i], bot[i], bot[j], earth);
            b.triangle(bot[j], bot[i], tip, root);
        }
        const src = b.build();
        return { mesh: upload(gl, src), src };
    }
    function snapped(tree, cut, chunk, uprooted) {
        const y = tree.at[1] + cut;
        gone.add(tree.key);
        replace = true;
        // torn out: no stump, a dent where it stood; else the stump stays
        if (uprooted) dig?.(tree.at[0], tree.at[2], tree.at[1], Math.max(tree.trunk.options.radius * 4, .5));
        else stumps.push(...cutMesh(tree, y, false));
        // the top: a falling body drawn with the tree's own triangles (kept, never baked into the rubble)
        const piece = chunk.parts[0].piece, origin = chunk.at;
        const mesh = cutMesh(tree, uprooted ? -Infinity : y, true, origin);
        if (uprooted) mesh.push(clod([tree.at[0] - origin[0], tree.at[1] - origin[1], tree.at[2] - origin[2]], Math.max(tree.trunk.options.radius * 4, .5)));
        piece.data = { mesh, scale: 1, keep: true, tree: { tree, cut: uprooted ? -1 : cut, origin } };
        whole.add(piece);
        range.removeSolids(s => s === tree.solid);
        if (!uprooted) {
            tree.solid = { ...tree.solid, max: [tree.solid.max[0], y, tree.solid.max[2]] };
            range.addSolid(tree.solid);
        }
        onloose(chunk);
    }
    // ---- buildings: the camp model's barracks / hall / hangar nodes (a node each); on first hurt each is split, its upright blocks
    // become 4 walls round a hollow inside and its thin upright panels walls (@polywar/destruction Wall: holes), the
    // rest (roofs, windows, beams) Structure pieces the walls hold up ----
    const BUILDING = /^(Barracks \d+(\.\d+)?|Hall A|Hangar)$/;
    const buildings = [];
    {
        const by = new Map();
        for (const pt of model?.parts ?? []) {
            const m = pt.name.match(BUILDING);
            if (!m) continue;
            if (!by.has(m[1])) by.set(m[1], []);
            by.get(m[1]).push(pt);
        }
        for (const [base, parts] of by) {
            const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
            for (const g of modelParts(parts)) for (let v = 0; v < g.positions.length; v += 3) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], g.positions[v + k]); hi[k] = Math.max(hi[k], g.positions[v + k]); }
            buildings.push({ base, parts, lo, hi, id: buildings.length, walls: null, st: null, solids: [], version: '' });
        }
        // concrete props (a bunker): crumble like a building (walls with holes), not as flying slabs
        for (const c of copies.filter(c => c.spec.building)) {
            copies.splice(copies.indexOf(c), 1);
            const q = [0, Math.sin(c.yaw / 2), 0, Math.cos(c.yaw / 2)], k = c.scale;
            const pieces = c.kind.json.pieces.map(p => {
                const a = turn(c.yaw, p.at.map(v => v * k));
                return { ...p, at: [a[0] + c.at[0], a[1] + c.at[1], a[2] + c.at[2]], size: p.size.map(v => v * k), rotation: mulq(q, p.rotation), mesh: c.kind.mesh.get(p.node), k };
            });
            const lo = [0, 1, 2].map(i => Math.min(...pieces.map(p => p.at[i] - Math.max(...p.size) / 2))), hi = [0, 1, 2].map(i => Math.max(...pieces.map(p => p.at[i] + Math.max(...p.size) / 2)));
            buildings.push({ base: c.spec.solids[0], parts: [], pieces, copy: c, floor: c.at[1], lo, hi, id: buildings.length, walls: null, st: null, solids: [], version: '' });
        }
    }
    const yawQ = h => { const a = Math.atan2(-h[2], h[0]); return [0, Math.sin(a / 2), 0, Math.cos(a / 2)]; };
    const hex = c => '#' + c.map(v => Math.round(Math.max(0, Math.min(1, v)) * 255).toString(16).padStart(2, '0')).join('');
    /** cells with no surface point of the piece (within the wall's thickness) are gone from the start */
    function carve(w, { pts, at, q, k }) {
        const X = rot(w.rotation, [1, 0, 0]), Y = rot(w.rotation, [0, 1, 0]), Z = rot(w.rotation, [0, 0, 1]);
        const cw = w.size[0] / w.cols, ch = w.size[1] / w.rows, live = new Uint8Array(w.hp.length);
        let n = 0;
        for (let i = 0; i + 2 < pts.length; i += 3) {
            const v = rot(q, [pts[i] * k, pts[i + 1] * k, pts[i + 2] * k]), d = [v[0] + at[0] - w.at[0], v[1] + at[1] - w.at[1], v[2] + at[2] - w.at[2]];
            const lz = d[0] * Z[0] + d[1] * Z[1] + d[2] * Z[2];
            if (Math.abs(lz) > w.size[2] / 2 + .12) continue;
            const ci = Math.floor((d[0] * X[0] + d[1] * X[1] + d[2] * X[2] + w.size[0] / 2) / cw), cj = Math.floor((d[0] * Y[0] + d[1] * Y[1] + d[2] * Y[2] + w.size[1] / 2) / ch);
            if (ci < 0 || cj < 0 || ci >= w.cols || cj >= w.rows) continue;
            if (!live[cj * w.cols + ci]) { live[cj * w.cols + ci] = 1; n++; }
        }
        // too few points to tell (an unbaked piece): leave it whole
        if (n < w.hp.length * .2) return;
        for (let c = 0; c < w.hp.length; c++) if (!live[c]) w.hp[c] = 0;
        w.version++;
    }
    /** a flat piece lying in a wall's face (within 15 cm of its plane, inside its span) */
    function onWall(w, p) {
        const d = p.at.map((v, k) => v - w.at[k]), l = a => { const u = rot(w.rotation, a); return Math.abs(d[0] * u[0] + d[1] * u[1] + d[2] * u[2]); };
        return l([0, 0, 1]) < w.size[2] / 2 + .12 && l([1, 0, 0]) < w.size[0] / 2 + .1 && l([0, 1, 0]) < w.size[1] / 2 + .1;
    }
    function wakeB(b) {
        if (b.st) return b;
        // baked (model.destructible) when there, else split now
        const pieces = b.pieces ?? modelBaked?.get(b.base) ?? split(modelParts(b.parts), { grey: 'concrete' });
        const maps = b.parts.map(p => p.maps);
        const walls = [], rest = [];
        for (const p of pieces) {
            const ax = [rot(p.rotation, [1, 0, 0]), rot(p.rotation, [0, 1, 0]), rot(p.rotation, [0, 0, 1])];
            const v = ax.findIndex(a => Math.abs(a[1]) > .95);
            // its colour (the mean of its vertex colours) for the wall's face
            const C = p.mesh.colors, col = [0, 0, 0];
            if (C) { for (let i = 0; i < C.length; i += 4) for (let k = 0; k < 3; k++) col[k] += C[i + k] * 4 / C.length; } else col.splice(0, 3, .6, .55, .5);
            const look = { face: hex(col), inner: p.material === 'wood' ? COLOURS.fresh : '#c8c2b4' };
            const cell = p.material === 'wood' ? .35 : .3, t = p.material === 'wood' ? .06 : b.copy ? .6 : p.hull ? .5 : .2;
            const lowest = Math.min(...[-.5, .5].flatMap(x => [-.5, .5].flatMap(y => [-.5, .5].map(z => p.at[1] + rot(p.rotation, [x * p.size[0], y * p.size[1], z * p.size[2]])[1]))));
            const onGround = lowest < (b.floor ?? range.ground(p.at[0], p.at[2])) + 1;
            // big walls: coarser cells (a hangar wall 36 m wide)
            const cellOf = (a, b) => Math.max(cell, Math.min(.6, Math.max(a, b) / 45));
            // a skin (a face with no thickness) lying on a wall: the wall draws it
            if (Math.min(...p.size) < .01 && walls.some(w => onWall(w.wall, p))) continue;
            // a real box (or a hull that fills its box): walls; ramps / odd shapes stay pieces (they crumble)
            // (a model's concrete shell is hollow, low fill: still a block of walls)
            const boxy = !p.hull || (p.fill ?? 0) > .85 || (!b.copy && p.material === 'concrete');
            if (boxy && v >= 0 && (!b.copy || (p.fill ?? 1) > .85)) {
                const [h1, h2] = [0, 1, 2].filter(k => k !== v).sort((a, c) => p.size[c] - p.size[a]);
                const H = p.size[v], A = p.size[h1], B = p.size[h2];
                const wall = (at, size, h) => walls.push({ shape: p.shape && { pts: p.shape, at: p.at, q: p.rotation, k: p.k ?? 1 }, wall: new Wall({ at, size, rotation: yawQ(h), material: p.material, cell: cellOf(size[0], size[1]), onloose, grounded: onGround }), look, version: -1, mesh: null, ground: onGround });
                if (H > (b.copy ? .8 : 1.5) && A > 1.2 && B < 1) { wall(p.at, [A, H, Math.max(B, t)], ax[h1]); continue; }
                // a solid block on the ground: its four sides as walls, hollow inside (a roof block up top stays a piece)
                if (H > 1.5 && A > 1.2 && B > 1.2 && onGround) {
                    for (const sgn of [-1, 1]) {
                        wall(p.at.map((x, k) => x + ax[h2][k] * sgn * (B / 2 - t / 2)), [A, H, t], ax[h1]);
                        wall(p.at.map((x, k) => x + ax[h1][k] * sgn * (A / 2 - t / 2)), [B - 2 * t, H, t], ax[h2]);
                    }
                    continue;
                }
            }
            // any other big thin slab (a roof, a hangar's arched rib, a slanted panel): a wall in its own frame
            // (long x, middle y, thin z), held by what's under it rather than the ground
            if (!p.hull && !b.copy && p.size[2] < 1 && p.size[1] > 1.2 && p.size[0] > 1.2) {
                walls.push({ shape: p.shape && { pts: p.shape, at: p.at, q: p.rotation, k: p.k ?? 1 }, wall: new Wall({ at: p.at, size: [p.size[0], p.size[1], Math.max(p.size[2], t)], rotation: p.rotation, material: p.material, cell: cellOf(p.size[0], p.size[1]), onloose, grounded: false }), look, version: -1, mesh: null, ground: false });
                continue;
            }
            rest.push({ at: p.at, size: p.size.map(x => Math.max(x, .02)), rotation: p.rotation, material: p.material, data: { mesh: b.copy ? p.mesh : [{ mesh: upload(gl, p.mesh), maps: maps[p.mesh.part], src: p.mesh }], scale: p.k ?? 1 } });
        }
        b.walls = walls;
        // a wall keeps only the cells its piece's surface covers (a gable stays a triangle, a bunker's slits open)
        for (const w of walls) { if (w.shape) carve(w.wall, w.shape); w.wall.mark(); }
        // skins seen before the walls existed (pieces come in any order): drop those on a wall too
        for (let i = rest.length - 1; i >= 0; i--) if ((Math.min(...rest[i].size) < .03 || (b.copy && Math.max(...rest[i].size) < 1.2)) && walls.some(w => onWall(w.wall, rest[i]))) rest.splice(i, 1);
        b.st = new Structure(rest, { ground: (x, z, y) => range.ground(x, z, y === undefined ? (b.floor ?? Infinity) + .3 : y + .3), holds: q => walls.some(w => w.wall.holds(q)), onloose, link: .06 });
        for (const q of b.st.pieces) whole.add(q);
        // the model stays drawn until something really breaks (a cell or piece gone): a hit alone changes no look
        b.start = b.walls.map(w => w.wall.version).join() + '/' + b.st.version;
        // its authored solids stay as they are: holes get cut out of them later (resolidB), nothing is guessed
        const mine = s => s.name.startsWith(b.base.replace(/\.\d+$/, '')) && s.max[0] > b.lo[0] - .5 && s.min[0] < b.hi[0] + .5 && s.max[2] > b.lo[2] - .5 && s.min[2] < b.hi[2] + .5;
        b.orig = range.solids.filter(mine);
        b.solids = [...b.orig];
        b.first = new Set(b.st.pieces);
        resolidB(b);
        return b;
    }
    /**
     * a simple collapse: a standing wall under 3/4 of its cells lets go of what's on it (roofs over it fall); under
     * half of all standing walls left, the whole building comes down
     */
    function settle(b) {
        const v = b.walls.map(w => w.wall.version).join();
        if (v === b.checked) return;
        b.checked = v;
        const up = b.walls.filter(w => w.ground), left = up.reduce((a, w) => a + w.wall.alive, 0), all = up.reduce((a, w) => a + w.wall.hp.length, 0);
        if (all && left < all / 2) {
            for (const w of b.walls) w.wall.drop(3);
            b.st.recheck();
            return;
        }
        for (const w of up) {
            if (w.wall.health >= .75) continue;
            // what rests on it: roofs (not grounded walls) and pieces over its span
            const r = w.wall.size[0] / 2 + 1;
            for (const o of b.walls) if (!o.ground && o.wall.alive && Math.hypot(o.wall.at[0] - w.wall.at[0], o.wall.at[2] - w.wall.at[2]) < r + o.wall.size[0] / 2) o.wall.drop(2);
        }
        b.st.recheck();
    }

    /** the authored solids minus the holes: broken wall cells and pieces gone since wake (one box cut = up to 6 boxes) */
    function resolidB(b) {
        if (!b.shown) return;
        const v = b.walls.map(w => w.wall.version).join() + '/' + b.st.version;
        if (v === b.version) return;
        b.version = v;
        const aabb = (at, size, rotation) => {
            const c = [];
            for (const x of [-.5, .5]) for (const y of [-.5, .5]) for (const z of [-.5, .5]) { const d = rot(rotation, [x * size[0], y * size[1], z * size[2]]); c.push([d[0] + at[0], d[1] + at[1], d[2] + at[2]]); }
            return { min: [0, 1, 2].map(i => Math.min(...c.map(p => p[i]))), max: [0, 1, 2].map(i => Math.max(...c.map(p => p[i]))) };
        };
        const holes = [];
        for (const w of b.walls) for (const q of w.wall.holes()) {
            // through the whole wall's depth (an authored solid may be thicker than the cell)
            holes.push(aabb(q.at, [q.size[0], q.size[1], q.size[2] + 1.2], q.rotation));
        }
        for (const p of b.first) if (!b.st.pieces.has(p)) holes.push(aabb(p.at, p.size, p.rotation));
        let out = b.orig.map(s => ({ ...s }));
        for (const h of holes) {
            const next = [];
            for (const s of out) {
                if ([0, 1, 2].some(i => h.max[i] <= s.min[i] || h.min[i] >= s.max[i])) { next.push(s); continue; }
                // slice off what sticks out of the hole, axis by axis; the middle (inside the hole) goes
                let lo = [...s.min], hi = [...s.max];
                for (let i = 0; i < 3; i++) {
                    if (h.min[i] > lo[i]) { const m = [...hi]; m[i] = h.min[i]; next.push({ ...s, min: [...lo], max: m }); lo[i] = h.min[i]; }
                    if (h.max[i] < hi[i]) { const m = [...lo]; m[i] = h.max[i]; next.push({ ...s, min: m, max: [...hi] }); hi[i] = h.max[i]; }
                }
            }
            out = next.filter(s => [0, 1, 2].every(i => s.max[i] - s.min[i] > .01));
        }
        const old = new Set(b.solids);
        range.removeSolids(s => old.has(s));
        b.solids = out;
        for (const s of out) range.addSolid(s);
    }
    const buildingOf = (name, at) => name.startsWith('bld ') ? buildings[+name.slice(4)] :
        buildings.find(b => name.startsWith(b.base.replace(/\.\d+$/, '')) && at[0] > b.lo[0] - 1 && at[0] < b.hi[0] + 1 && at[2] > b.lo[2] - 1 && at[2] < b.hi[2] + 1);
    function hitB(b, from, to, damage, push) {
        wakeB(b);
        let best = null;
        for (const w of b.walls) { const h = w.wall.cast(from, to); if (h && (!best || h.t < best.t)) best = { t: h.t, go: () => w.wall.hit(h.point, damage, push) }; }
        const h = b.st.cast(from, to);
        if (h && (!best || h.t < best.t)) best = { t: h.t, go: () => b.st.hit(h.piece, damage, h.point, push) };
        best?.go();
        b.st.recheck();
    }
    const buildingsNear = (at, r) => buildings.filter(b => at[0] > b.lo[0] - r && at[0] < b.hi[0] + r && at[2] > b.lo[2] - r && at[2] < b.hi[2] + r && at[1] < b.hi[1] + r);

    // ---- tents coming down: the canvas becomes a coarse cloth (only its pegged foot holds), falls and settles ----
    const fallen = [];
    function collapse(c) {
        if (!c.sheets || c.down) return;
        c.down = true;
        const pre = new Set(c.pre ?? []);
        range.removeSolids(s => pre.has(s));
        for (const sh of c.sheets) {
            const cpu = sh.mesh?.[0]?.cpu;
            if (!cpu) continue;
            const P = cpu.positions, tri = new Float32Array(P.length);
            for (let v = 0; v < P.length; v += 3) {
                const w = rotq(sh.rotation, [P[v] * sh.k, P[v + 1] * sh.k, P[v + 2] * sh.k]);
                tri[v] = w[0] + sh.at[0]; tri[v + 1] = w[1] + sh.at[1]; tri[v + 2] = w[2] + sh.at[2];
            }
            const C = cpu.colors, col = [0, 0, 0];
            if (C) for (let i = 0; i < C.length; i += 4) for (let k = 0; k < 3; k++) col[k] += C[i + k] * 4 / C.length;
            sh.colour = C ? col : [.29, .3, .17];
            // its edge length: a fine sheet (a shade net, 10 cm triangles) is no cloth: it drops whole
            let L = 0;
            for (let i = 0; i < tri.length; i += 9) for (let k = 0; k < 3; k++) { const a = i + k * 3, b = i + (k + 1) % 3 * 3; L += Math.hypot(tri[a] - tri[b], tri[a + 1] - tri[b + 1], tri[a + 2] - tri[b + 2]); }
            const edge = L / (tri.length / 3);
            if (edge < .3) {
                const size = [0, 1, 2].map(k => { let lo = Infinity, hi = -Infinity; for (let v = k; v < tri.length; v += 3) { lo = Math.min(lo, tri[v]); hi = Math.max(hi, tri[v]); } return Math.max(.05, hi - lo); });
                const M = Structure.matrix(sh.at, [sh.k, sh.k, sh.k], sh.rotation, new Float32Array(16));
                flingMesh(sh.mesh, M, size, [0, 0, 0]);
                continue;
            }
            // ~.8 m cells: split only a coarse sheet
            const detail = edge > 1.6 ? 1 : 0;
            sh.cloth = new Cloth({ triangles: tri, ground: range.ground, detail, weld: .03, shape: 0, sleep: .8, pinned: (v, lo) => v[1] < lo + .12 });
            sh.cloth.collapse();
            fallen.push(sh);
        }
    }
    /** a mesh thrown off whole (a wreck's wheel, a shade net): tumbles and rests like any chunk */
    function flingMesh(meshes, matrix, size, velocity, spin = [0, 0, 0], mass = 50) {
        const M = matrix, X = [M[0], M[1], M[2]], Y = [M[4], M[5], M[6]], Z = [M[8], M[9], M[10]];
        const sx = Math.hypot(...X), sy = Math.hypot(...Y), sz = Math.hypot(...Z);
        const q = quatOf(X.map(v => v / sx), Y.map(v => v / sy), Z.map(v => v / sz));
        const at = [M[12], M[13], M[14]];
        const piece = { id: -1, at, size, rotation: q, material: 'metal', hp: 1, maxHp: 1, mass, anchored: false, links: new Set(), data: { mesh: meshes, scale: sx, keep: true }, design: 0 };
        whole.add(piece);
        const corners = [];
        for (const x of [-.5, .5]) for (const y of [-.5, .5]) for (const z of [-.5, .5]) corners.push(rotq(q, [x * size[0], y * size[1], z * size[2]]));
        onloose({ parts: [{ piece, at: [0, 0, 0], rotation: q }], at, corners, mass, kind: 'fling', velocity, angularVelocity: spin });
        // (the fall's own frame starts unturned: its part carries the turn; never baked: `keep`)
    }
    const isTent = c => c.spec?.tent;

    const treesNear = (at, r) => trees.filter(t => t.trunk.standing && Math.hypot(t.at[0] - at[0], t.at[2] - at[2]) < r);

    return {
        trees, buildings, wakeB, copies, collapse,
        get debris() { return { pieces: [...falls, ...chips] }; },
        /** debug: every breakable copy (`st` once woken), `wake(copy)` */
        copies, wake,
        /** a round landed: on a breakable prop's solid (or a woken copy's box) -> the piece there takes it */
        hit(bullet, hit) {
            const name = hit.solid ?? '';
            const bld = buildingOf(name, hit.point);
            if (bld) {
                const v = bullet.velocity, speed = Math.hypot(...v), mass = bullet.data?.mass ?? .0115, d = v.map(x => x / Math.max(speed, 1));
                hitB(bld, hit.point.map((x, k) => x - d[k] * .5), hit.point.map((x, k) => x + d[k] * 1.5), .5 * mass * speed * speed * PER_JOULE, d.map(x => x * mass * speed));
                return;
            }
            if (name.startsWith('Tree trunk ')) {
                const t = trees[+name.slice(11)], v = bullet.velocity, speed = Math.hypot(...v), mass = bullet.data?.mass ?? .0115;
                t?.trunk.hit([...hit.point], .5 * mass * speed * speed * PER_JOULE, v.map(x => x / Math.max(speed, 1) * mass * speed));
                return;
            }
            if (!Object.values(BREAKABLE).flatMap(b => b.solids).concat(['Tent ', 'Fence square']).some(p => name.startsWith(p)) && !name.startsWith('wreck ')) return;
            const c = near(hit.point, .5).sort((a, b) => Math.hypot(a.at[0] - hit.point[0], a.at[2] - hit.point[2]) - Math.hypot(b.at[0] - hit.point[0], b.at[2] - hit.point[2]))[0];
            if (!c) return;
            const v = bullet.velocity, speed = Math.hypot(...v), mass = bullet.data?.mass ?? .0115;
            const st = wake(c), piece = pieceAt(st, hit.point, v.map(x => x / Math.max(speed, 1)));
            // a round through a tent's canvas: a few and it sags down (the canvas itself doesn't hold anything)
            if (isTent(c) && (!piece || hit.surface === 'cloth') && ++c.canvasHits >= 6) collapse(c);
            if (!piece) return;
            const energy = .5 * mass * speed * speed;
            st.hit(piece, energy * PER_JOULE, hit.point, v.map(x => x / Math.max(speed, 1) * mass * speed * .5));
        },
        /** a vehicle about to run into something at `at` (its nose, a bit ahead): fences / towers there take the hit
         * (posts bend, rails snap) and their boxes go, so a car or bike goes through a fence instead of crashing */
        ram(at, velocity, mass) {
            const speed = Math.hypot(...velocity);
            if (speed < 3) return;
            for (const c of near(at, 1.2)) if (isTent(c)) { wake(c); collapse(c); }
            const cs = near(at, 1.5), ts = treesNear(at, 1.5);
            if (!cs.length && !ts.length) return;
            const energy = .5 * mass * speed * speed, push = velocity.map(v => v / speed * mass * speed * .05);
            // a thin tree goes over; a thick one stays (and the car crashes into it)
            for (const t of ts) t.trunk.hit([t.at[0], at[1], t.at[2]], energy * PER_JOULE, push);
            for (const c of cs) {
                const st = wake(c);
                for (const p of [...st.pieces]) {
                    if (!st.pieces.has(p)) continue;
                    const d = Math.hypot(p.at[0] - at[0], p.at[2] - at[2]) - Math.max(p.size[0], p.size[2]) / 2;
                    if (d < 1.2 && p.at[1] - Math.max(...p.size) / 2 < at[1] + 1) st.hit(p, energy * PER_JOULE, at, push);
                }
                resolid(c);
            }
        },
        /** a blast (kg TNT) */
        blast(at, power) {
            for (const c of near(at, Math.cbrt(Math.max(power, 1e-3)) * 6)) wake(c).blast(at, power);
            for (const t of treesNear(at, Math.cbrt(Math.max(power, 1e-3)) * 6)) t.trunk.blast(at, power);
            // a blast right at a tent brings it down (further off only if it broke the frame: update)
            for (const c of near(at, Math.cbrt(Math.max(power, 1e-3)) * 1.2)) if (isTent(c)) { wake(c); collapse(c); }
            for (const sh of fallen) sh.cloth.blast(at, power);
            for (const b of buildingsNear(at, Math.cbrt(Math.max(power, 1e-3)) * 4)) { wakeB(b); for (const w of b.walls) w.wall.blast(at, power); b.st.blast(at, power); b.st.recheck(); }
        },
        /**
         * throw a part off (a wrecked vehicle's wheel, turret): `meshes` drawn with `matrix` (world, its node's), `size`
         * its box, then it tumbles and rests like any chunk
         */
        fling(meshes, matrix, size, velocity, spin = [0, 0, 0], mass = 50) { flingMesh(meshes, matrix, size, velocity, spin, mass); },
        touch() { },
        cast() { return null; },
        update(dt) {
            for (const sh of fallen) sh.cloth.update(dt);
            // a tent whose frame lost a third of its wood comes down
            for (const c of hidden) if (isTent(c) && !c.down && [...c.st.pieces].filter(p => p.material === 'wood').length < c.frame * .67) collapse(c);
            chipsUpdate(dt);
            fallsUpdate(dt);
            for (const c of hidden) if (c.st) resolid(c);
            for (const b of buildings) if (b.st) { settle(b); resolidB(b); }
            if (replace) {
                replace = false;
                // the woken copies out of the instanced props
                const batches = range.propBatches().filter(b => !b.model.includes('/vehicles/')).map(b => {
                    if (!kinds.has(b.model) && !protos.has(b.model)) return b;
                    const keep = [...Array(b.count).keys()].filter(i => !gone.has(`${b.model}#${i}`) && ![...hidden].some(c => c.name === b.model && c.i === i));
                    const data = new Float32Array(keep.length * 8);
                    keep.forEach((i, n) => data.set(b.data.subarray(i * 8, i * 8 + 8), n * 8));
                    return { ...b, data, count: keep.length };
                });
                props.place(batches);
            }
        },
        draw() {
            const m = new Float32Array(16), body = new Float32Array(16), part = new Float32Array(16);
            const piece = (p, at, rotation, out) => {
                if (whole.has(p) && p.data.mesh) return [p.data.mesh, Structure.matrix(at, [p.data.scale, p.data.scale, p.data.scale], rotation, out)];
                if (p.shape) return [[{ mesh: shard(p) }], Structure.matrix(at, [1, 1, 1], rotation, out)];
                return [[{ mesh: p.data?.colour ? boxOf(p.data.colour) : box[p.material] ?? box.wood }], Structure.matrix(at, p.size, rotation, out)];
            };
            const draw = (list, mx) => { for (const q of list) renderer.draw(q.mesh, mx, { maps: q.maps }); };
            // a piece that came to rest goes into the one rubble mesh, drawn once: a model part as its fitted box
            // (the props are planks / posts: a box is what they are), a shard as itself
            // a whole piece keeps its own mesh (its look) at rest; only shards / boxes go into the rubble mesh
            const bakeable = p => !p.data?.keep && !(whole.has(p) && p.data?.mesh);
            for (const s of stumps) renderer.draw(s.mesh, IDENTITY, { maps: s.maps });
            for (const c of hidden) if (c.sheets && !c.down) for (const sh of c.sheets) if (sh.mesh) draw(sh.mesh, Structure.matrix(sh.at, [sh.k, sh.k, sh.k], sh.rotation, m));
            for (const sh of fallen) {
                if (sh.version !== sh.cloth.version) {
                    const c = sh.cloth.mesh(), n = c.positions.length / 3, colors = new Float32Array(n * 4);
                    for (let i = 0; i < n; i++) colors.set([...sh.colour, 1], i * 4);
                    sh.drawn?.destroy();
                    sh.drawn = n ? upload(gl, { ...c, colors }) : null;
                    sh.version = sh.cloth.version;
                }
                if (sh.drawn) renderer.draw(sh.drawn, IDENTITY);
            }
            for (const b of buildings) {
                if (!b.st) continue;
                if (!b.shown) {
                    if (b.walls.map(w => w.wall.version).join() + '/' + b.st.version === b.start) continue;
                    b.shown = true;
                    for (const pt of b.parts) hide?.(pt.name);
                    if (b.copy) { hidden.add(b.copy); replace = true; }
                }
                for (const w of b.walls) {
                    if (w.version !== w.wall.version) {
                        const mb = new MeshBuilder();
                        for (const q of w.wall.quads()) mb.quad(...q.corners, q.inner ? w.look.inner : w.look.face);
                        w.mesh?.destroy();
                        w.mesh = upload(gl, mb.build());
                        w.version = w.wall.version;
                    }
                    renderer.draw(w.mesh, IDENTITY);
                }
                standing(b, piece, draw, m);
            }
            for (const c of hidden) if (c.st) standing(c, piece, draw, m);
            for (const c of chips) {
                if (c.baked) continue;
                const [l, mx] = piece(c.piece, c.at, c.q, m);
                if (c.still && whole.has(c.piece) && mergeable(c.piece.data?.mesh)) { settleWhole(c.piece.data.mesh, mx); c.baked = true; continue; }
                if (c.still && bakeable(c.piece)) { rest(c.piece, Structure.matrix(c.at, c.piece.size, c.q, m), c.piece.shape || whole.has(c.piece) ? undefined : COLOURS.fresh); c.baked = true; continue; }
                draw(whole.has(c.piece) || c.piece.shape ? l : [{ mesh: box.fresh }], mx);
            }
            for (const f of falls) {
                if (f.baked) continue;
                // body matrix: turn q at `at`
                const [X, Y, Z] = [rot(f.q, [1, 0, 0]), rot(f.q, [0, 1, 0]), rot(f.q, [0, 0, 1])];
                body.set([...X, 0, ...Y, 0, ...Z, 0, ...f.at, 1]);
                // at rest each part settles: whole with its mesh on the CPU into the merged statics, a box / shard into
                // the rubble; only what can't (a vehicle part) is still drawn on its own
                if (f.done) {
                    f.left ??= f.chunk.parts.filter(pt => {
                        if (whole.has(pt.piece) && mergeable(pt.piece.data?.mesh)) { const [l, mx] = piece(pt.piece, pt.at, pt.rotation, part); settleWhole(l, mul(body, mx, m)); return false; }
                        if (bakeable(pt.piece)) { rest(pt.piece, mul(body, pt.piece.shape ? Structure.matrix(pt.at, [1, 1, 1], pt.rotation, part) : Structure.matrix(pt.at, pt.piece.size, pt.rotation, part), m)); return false; }
                        return true;
                    });
                    if (!f.left.length) { f.baked = true; continue; }
                }
                for (const pt of f.left ?? f.chunk.parts) {
                    const [l, mx] = piece(pt.piece, pt.at, pt.rotation, part);
                    draw(l, mul(body, mx, m));
                }
            }
            // rebuild the rubble mesh when enough came to rest (or a second went by)
            if (pending && (pending >= 20 || performance.now() - built > 1000)) { rebuild(); restatic(); }
            if (rubble) renderer.draw(rubble, IDENTITY);
            for (const s of statics.values()) if (s.mesh) renderer.draw(s.mesh, IDENTITY, { maps: s.maps });
        },
    };
}

/** a turn from its three axes (columns) */
function quatOf(X, Y, Z) {
    const tr = X[0] + Y[1] + Z[2];
    let q;
    if (tr > 0) { const s = Math.sqrt(tr + 1) * 2; q = [(Y[2] - Z[1]) / s, (Z[0] - X[2]) / s, (X[1] - Y[0]) / s, s / 4]; }
    else if (X[0] > Y[1] && X[0] > Z[2]) { const s = Math.sqrt(1 + X[0] - Y[1] - Z[2]) * 2; q = [s / 4, (Y[0] + X[1]) / s, (Z[0] + X[2]) / s, (Y[2] - Z[1]) / s]; }
    else if (Y[1] > Z[2]) { const s = Math.sqrt(1 + Y[1] - X[0] - Z[2]) * 2; q = [(Y[0] + X[1]) / s, s / 4, (Z[1] + Y[2]) / s, (Z[0] - X[2]) / s]; }
    else { const s = Math.sqrt(1 + Z[2] - X[0] - Y[1]) * 2; q = [(Z[0] + X[2]) / s, (Z[1] + Y[2]) / s, s / 4, (X[1] - Y[0]) / s]; }
    const l = Math.hypot(...q);
    return q.map(v => v / l);
}
const SPLIT_TREES = false;
const mul = (a, c, o) => { for (let k = 0; k < 4; k++) for (let r = 0; r < 4; r++) o[k * 4 + r] = a[r] * c[k * 4] + a[4 + r] * c[k * 4 + 1] + a[8 + r] * c[k * 4 + 2] + a[12 + r] * c[k * 4 + 3]; return o; };

