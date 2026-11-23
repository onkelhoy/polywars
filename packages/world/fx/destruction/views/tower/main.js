import '@polywar/viewport';
import { Renderer, Model } from '@polywar/renderer';
import { MeshBuilder, upload } from '@papit/game-mesh';
import { Matrix4 } from '@papit/matrix';
import { World, Hull } from '@papit/rigidbody';
import { Debris } from '@polywar/debris';
import { Structure, MATERIALS } from '@polywar/destruction';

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

const TOWERS = ['01', '02', '03', '04'];
const kinds = await Promise.all(TOWERS.map(async id => {
    const base = `/assets/models/props/camp/watchtower-${id}`;
    const [json, model] = await Promise.all([fetch(`${base}.pieces.json`).then(r => r.json()), Model.load(gl, `${base}.pieces.glb`)]);
    const mesh = new Map(model.parts.map(p => [p.name, p.mesh]));
    return { json, mesh };
}));
console.log('part names', [...kinds[0].mesh.keys()].slice(0, 4));

let structures = [], whole = new Set();
function build() {
    for (const p of [...debris.pieces]) debris.remove(p);
    whole = new Set();
    structures = kinds.map((k, i) => {
        const x = (i - 1.5) * 8;
        const specs = k.json.pieces.map(p => {
            const vol = p.size[0] * p.size[1] * p.size[2];
            return {
                at: [p.at[0] + x, p.at[1], p.at[2]], size: p.size, rotation: p.rotation, material: p.material,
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
        position: chunk.at, velocity: chunk.velocity, angularVelocity: chunk.angularVelocity, friction: .7, restitution: .1,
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
    return [BOX[p.material] ?? BOX.wood, Structure.matrix(at, p.size, rotation, out)];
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
    for (const st of structures) for (const p of st.pieces) { const [mesh, mx] = piece(p, p.at, p.rotation, m); renderer.draw(mesh, mx); }
    for (const d of debris.pieces) {
        debris.matrix(d, body);
        for (const pt of d.data.parts) {
            const [mesh, mx] = piece(pt.piece, pt.at, pt.rotation, part);
            renderer.draw(d.kind === 'splinter' && !whole.has(pt.piece) ? BOX.fresh : mesh, mul(body, mx, m));
        }
    }
    renderer.reset();
};
