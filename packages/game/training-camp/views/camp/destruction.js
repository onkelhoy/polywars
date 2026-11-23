// Breakable props in the camp (@polywar/destruction): watch towers and barbed fences. Each stays an instanced prop
// until it's first hurt (a round on its boxes, a blast near): then it becomes a Structure of its pieces
// (assets/models/props/camp/<name>.pieces.*, tools/blender/packs/pieces.py), its range solids give way to the
// pieces' boxes, and it's drawn piece by piece. Loose bits fall as @polywar/debris bodies in the player's world.
import { Model } from '@polywar/renderer';
import { MeshBuilder, upload } from '@papit/game-mesh';
import { Hull, World } from '@papit/rigidbody';
import { Debris } from '@polywar/debris';
import { Structure, MATERIALS, castBox } from '@polywar/destruction';

// prop -> the range solids (by name prefix) that stand for it now
const BREAKABLE = {
    'assets/models/props/camp/watchtower-01': ['Watch tower'],
    'assets/models/props/camp/watchtower-02': ['Watch tower'],
    'assets/models/props/camp/watchtower-03': ['Watch tower'],
    'assets/models/props/camp/watchtower-04': ['Watch tower'],
    'assets/models/props/camp/fence-metal-barbed-closed': ['Fence barbed'],
    'assets/models/props/camp/fence-metal-barbed-close-l': ['Fence barbed'],
};
const COLOURS = { wood: '#8a6a44', fresh: '#c9a26b', concrete: '#9a9890', metal: '#5f6a72' };
/** a round's damage per joule (a .30-06 ~3.5 kJ -> ~400: a fence rail in 3, a tower post in ~40) */
const PER_JOULE = .12;

export async function campDestruction({ gl, renderer, range, props }) {
    // its own world: falling bits against the ground (tiles under moving ones), stepped here
    const world = new World();
    const debris = new Debris({ world, ground: range.ground, cap: 300, life: 120 });
    const box = Object.fromEntries(Object.entries(COLOURS).map(([k, c]) => [k, upload(gl, new MeshBuilder().box(c).build())]));
    const kinds = new Map(await Promise.all(Object.keys(BREAKABLE).filter(k => range.data.props?.[k]).map(async name => {
        const [json, model] = await Promise.all([fetch(`/${name}.pieces.json`).then(r => r.json()), Model.load(gl, `/${name}.pieces.glb`)]);
        const mesh = new Map();
        for (const p of model.parts) { if (!mesh.has(p.name)) mesh.set(p.name, []); mesh.get(p.name).push(p); }
        // the pieces' reach round the prop's origin (finding which copy a hit / blast belongs to)
        const r = Math.max(...json.pieces.map(p => Math.hypot(p.at[0], p.at[2]) + Math.max(...p.size) / 2));
        return [name, { json, mesh, r }];
    })));
    // every copy of a breakable prop: where, and its Structure once hurt
    const copies = [];
    for (const [name, kind] of kinds) range.data.props[name].forEach(([x, y, z, yaw, scale], i) => copies.push({ name, kind, i, at: [x, y, z], yaw, scale, st: null }));
    const whole = new Set();
    let hidden = new Set(), replace = false;

    const turn = (yaw, v) => { const c = Math.cos(yaw), s = Math.sin(yaw); return [v[0] * c + v[2] * s, v[1], -v[0] * s + v[2] * c]; };
    const mulq = (a, b) => [a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0], a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]];

    function onloose(chunk) {
        debris.spawn(chunk.kind, {
            shape: new Hull(chunk.corners.map(c => ({ x: c[0], y: c[1], z: c[2] }))), mass: Math.max(.05, chunk.mass),
            position: chunk.at, velocity: chunk.velocity, angularVelocity: chunk.angularVelocity, friction: .8, restitution: .05,
            roll: chunk.kind === 'fall' ? .3 : undefined, data: chunk,
        });
    }

    /** a copy becomes pieces: its solids out, the pieces' boxes in, hidden from the instanced props */
    function wake(c) {
        if (c.st) return c.st;
        const q = [0, Math.sin(c.yaw / 2), 0, Math.cos(c.yaw / 2)], k = c.scale;
        const specs = c.kind.json.pieces.map(p => {
            const at = turn(c.yaw, p.at.map(v => v * k));
            const size = p.size.map(v => v * k), vol = size[0] * size[1] * size[2];
            return {
                at: [at[0] + c.at[0], at[1] + c.at[1], at[2] + c.at[2]], size, rotation: mulq(q, p.rotation), material: p.material,
                // a mesh panel resting on the ground holds nothing up: only posts / footings anchor
                anchored: Math.min(...size) < .01 ? false : undefined,
                mass: p.hull ? MATERIALS[p.material].density * vol * (p.hull.length <= 5 ? .33 : .5) : undefined,
                data: { mesh: c.kind.mesh.get(p.node), scale: k },
            };
        });
        c.st = new Structure(specs, { ground: range.ground, onloose });
        for (const p of c.st.pieces) whole.add(p);
        const r = c.kind.r * k + .3, prefixes = BREAKABLE[c.name];
        range.removeSolids(s => prefixes.some(p => s.name.startsWith(p)) && s.max[0] > c.at[0] - r && s.min[0] < c.at[0] + r && s.max[2] > c.at[2] - r && s.min[2] < c.at[2] + r);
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
        for (const p of c.st.pieces) {
            if (Math.max(...p.size) < .08) continue;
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
    }
    const rot = (q, v) => {
        const [x, y, z, w] = q, tx = 2 * (y * v[2] - z * v[1]), ty = 2 * (z * v[0] - x * v[2]), tz = 2 * (x * v[1] - y * v[0]);
        return [v[0] + w * tx + (y * tz - z * ty), v[1] + w * ty + (z * tx - x * tz), v[2] + w * tz + (x * ty - y * tx)];
    };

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

    return {
        debris,
        /** a round landed: on a breakable prop's solid (or a woken copy's box) -> the piece there takes it */
        hit(bullet, hit) {
            const name = hit.solid ?? '';
            if (!Object.values(BREAKABLE).flat().some(p => name.startsWith(p)) && !name.startsWith('wreck ')) return;
            const c = near(hit.point, .5).sort((a, b) => Math.hypot(a.at[0] - hit.point[0], a.at[2] - hit.point[2]) - Math.hypot(b.at[0] - hit.point[0], b.at[2] - hit.point[2]))[0];
            if (!c) return;
            const v = bullet.velocity, speed = Math.hypot(...v), mass = bullet.data?.mass ?? .0115;
            const st = wake(c), piece = pieceAt(st, hit.point, v.map(x => x / Math.max(speed, 1)));
            if (!piece) return;
            const energy = .5 * mass * speed * speed;
            st.hit(piece, energy * PER_JOULE, hit.point, v.map(x => x / Math.max(speed, 1) * mass * speed * .5));
        },
        /** a vehicle about to run into something at `at` (its nose, a bit ahead): fences / towers there take the hit
         * (posts bend, rails snap) and their boxes go, so a car or bike goes through a fence instead of crashing */
        ram(at, velocity, mass) {
            const speed = Math.hypot(...velocity);
            if (speed < 3) return;
            const cs = near(at, 1.5);
            if (!cs.length) return;
            const energy = .5 * mass * speed * speed, push = velocity.map(v => v / speed * mass * speed * .05);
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
        },
        update(dt) {
            if (debris.pieces.some(d => !d.settled)) world.update(dt);
            debris.update(dt);
            for (const c of hidden) resolid(c);
            if (replace) {
                replace = false;
                // the woken copies out of the instanced props
                const batches = range.propBatches().map(b => {
                    if (!kinds.has(b.model)) return b;
                    const keep = copies.filter(c => c.name === b.model && !hidden.has(c)).map(c => c.i);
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
                return [[{ mesh: box[p.material] ?? box.wood }], Structure.matrix(at, p.size, rotation, out)];
            };
            const draw = (list, mx) => { for (const q of list) renderer.draw(q.mesh, mx, { maps: q.maps }); };
            for (const c of hidden) for (const p of c.st.pieces) { const [l, mx] = piece(p, p.at, p.rotation, m); draw(l, mx); }
            for (const d of debris.pieces) {
                debris.matrix(d, body);
                for (const pt of d.data.parts) {
                    const [l, mx] = piece(pt.piece, pt.at, pt.rotation, part);
                    draw(d.kind === 'splinter' && !whole.has(pt.piece) ? [{ mesh: box.fresh }] : l, mul(body, mx, m));
                }
            }
        },
    };
}

const mul = (a, c, o) => { for (let k = 0; k < 4; k++) for (let r = 0; r < 4; r++) o[k * 4 + r] = a[r] * c[k * 4] + a[4 + r] * c[k * 4 + 1] + a[8 + r] * c[k * 4 + 2] + a[12 + r] * c[k * 4 + 3]; return o; };
