import '@polywar/viewport';
import { Renderer, Model } from '@polywar/renderer';
import { MeshBuilder, upload } from '@papit/game-mesh';
import { Matrix4 } from '@papit/matrix';
import { World, Hull } from '@papit/rigidbody';
import { Debris } from '@polywar/debris';
import { Structure, MATERIALS, split, modelParts } from '@polywar/destruction';

const $ = s => document.querySelector(s);
const demo = $('pw-viewport');
await demo.ready;
const gl = demo.gl, renderer = new Renderer(demo.layer);

const ground = () => 0;
const world = new World();
const debris = new Debris({ world, ground, cap: 200, life: 90 });
window.world = world; window.debris = debris;

const b = new MeshBuilder();
for (let i = -15; i < 15; i++) for (let j = -15; j < 15; j++) b.quad([i * 2, 0, j * 2 + 2], [i * 2 + 2, 0, j * 2 + 2], [i * 2 + 2, 0, j * 2], [i * 2, 0, j * 2], (i + j) % 2 ? '#6f8f4e' : '#6a8a4a');
const groundMesh = upload(gl, b.build()), identity = Matrix4.create();
const cube = c => upload(gl, new MeshBuilder().box(c).build());
const BOX = { wood: cube('#8a6a44'), fresh: cube('#c9a26b'), concrete: cube('#9a9890'), metal: cube('#5f6a72') };

// the 4 towers in a row, a barbed metal fence (5 sections) in front
const PROPS = ['watchtower-01', 'watchtower-02', 'watchtower-03', 'watchtower-04', 'fence-metal-barbed-closed'];
const PLACES = [[-12, 0, 0], [-4, 0, 1], [4, 0, 2], [12, 0, 3], ...[-5, -3, -1, 1, 3].map(x => [x, 7, 4])];
const kinds = await Promise.all(PROPS.map(async id => {
    const base = `/assets/models/props/camp/${id}`;
    // cut into its loose parts at load (split: ~2 ms)
    const model = await Model.load(gl, `${base}.glb`);
    const pieces = split(modelParts(model.parts), { grey: id.startsWith('fence') ? 'metal' : 'concrete' });
    const mesh = new Map(), maps = model.parts.map(p => p.maps);
    const json = { pieces: pieces.map((p, i) => { mesh.set(`piece${i}`, [{ mesh: upload(gl, p.mesh), maps: maps[p.mesh.part] }]); const { mesh: _, ...rest } = p; return { node: `piece${i}`, ...rest }; }) };
    return { json, mesh };
}));
console.log('part names', [...kinds[0].mesh.keys()].slice(0, 4));

let structures = [], whole = new Set();
function build() {
    for (const p of [...debris.pieces]) debris.remove(p);
    whole = new Set();
    structures = PLACES.map(([x, z, kind]) => {
        const k = kinds[kind];
        const specs = k.json.pieces.map(p => {
            const vol = p.size[0] * p.size[1] * p.size[2];
            return {
                at: [p.at[0] + x, p.at[1], p.at[2] + z], size: p.size, rotation: p.rotation, material: p.material,
                // a hull's box is bigger than it: a pyramid roof is a third of it, a tapered post about half
                mass: p.hull ? MATERIALS[p.material].density * vol * (p.hull.length <= 5 ? .33 : .5) : undefined,
                data: { mesh: k.mesh.get(p.node), role: p.role },
            };
        });
        const st = new Structure(specs, { ground, onloose });
        for (const p of st.pieces) whole.add(p);
        return st;
    });
    window.structures = structures;
}
function onloose(chunk) {
    debris.spawn(chunk.kind, {
        shape: new Hull(chunk.corners.map(c => ({ x: c[0], y: c[1], z: c[2] }))), mass: Math.max(.05, chunk.mass),
        position: chunk.at, velocity: chunk.velocity, angularVelocity: chunk.angularVelocity, friction: .7, restitution: .1, roll: chunk.kind === 'fall' ? .3 : undefined,
        data: chunk,
    });
}
build();

function shoot(e) {
    const r = demo.ray(e.clientX, e.clientY);
    if (!r) return;
    const from = r.origin, to = r.origin.map((v, k) => v + r.direction[k] * 300);
    let best = null;
    for (const st of structures) { const h = st.cast(from, to); if (h && (!best || h.t < best.hit.t)) best = { st, hit: h }; }
    if (e.shiftKey) {
        let at = best?.hit.point;
        if (!at && r.direction[1] < 0) { const t = -from[1] / r.direction[1]; at = from.map((v, k) => v + r.direction[k] * t); }
        if (at) for (const st of structures) st.blast(at, +$('#power').value);
        return;
    }
    if (best) best.st.hit(best.hit.piece, +$('#damage').value, best.hit.point, r.direction.map(v => v * 1.5));
}
demo.addEventListener('pointerdown', e => { if (e.button === 0 && !e.target.closest?.('aside')) shoot(e); });
$('#reset').onclick = build;
demo.look([0, 6, 22], [0, 3.5, 0]);

// column-major a * b
const mul = (a, c, o) => { for (let k = 0; k < 4; k++) for (let r = 0; r < 4; r++) o[k * 4 + r] = a[r] * c[k * 4] + a[4 + r] * c[k * 4 + 1] + a[8 + r] * c[k * 4 + 2] + a[12 + r] * c[k * 4 + 3]; return o; };
const m = Matrix4.create(), body = Matrix4.create(), part = Matrix4.create();
// a whole piece: its own mesh (unscaled); a half / splinter: a box in its material
function piece(p, at, rotation, out) {
    if (whole.has(p) && p.data.mesh) return [p.data.mesh, Structure.matrix(at, [1, 1, 1], rotation, out)];
    return [[{ mesh: BOX[p.material] ?? BOX.wood }], Structure.matrix(at, p.size, rotation, out)];
}
demo.tick = dt => {
    dt = Math.min(dt, .05);
    world.update(dt);
    debris.update(dt);
    const left = structures.reduce((n, s) => n + s.pieces.size, 0);
    $('#info').value = `${left} pieces standing · ${debris.pieces.length} loose (${debris.pieces.filter(p => !p.settled).length} moving)`;
};
demo.draw = camera => {
    renderer.begin(camera, demo.background);
    renderer.draw(groundMesh, identity);
    const draw = (list, mx) => { for (const q of list) renderer.draw(q.mesh, mx, { maps: q.maps }); };
    for (const st of structures) for (const p of st.pieces) { const [list, mx] = piece(p, p.at, p.rotation, m); draw(list, mx); }
    for (const d of debris.pieces) {
        debris.matrix(d, body);
        for (const pt of d.data.parts) {
            const [mesh, mx] = piece(pt.piece, pt.at, pt.rotation, part);
            draw(d.kind === 'splinter' && !whole.has(pt.piece) ? [{ mesh: BOX.fresh }] : mesh, mul(body, mx, m));
        }
    }
    renderer.reset();
};
