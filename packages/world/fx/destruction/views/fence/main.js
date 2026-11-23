import '@polywar/viewport';
import { Renderer } from '@polywar/renderer';
import { MeshBuilder, upload } from '@papit/game-mesh';
import { Matrix4 } from '@papit/matrix';
import { World, Hull } from '@papit/rigidbody';
import { Debris } from '@polywar/debris';
import { Structure, fence } from '@polywar/destruction';

const $ = s => document.querySelector(s);
const demo = $('pw-viewport');
await demo.ready;
const gl = demo.gl, renderer = new Renderer(demo.layer);

const ground = (x, z) => Math.sin(x * .4) * .25 + Math.cos(z * .3) * .2;
const world = new World();
const debris = new Debris({ world, ground, cap: 160, life: 60 });
window.world = world; window.debris = debris;

// ground mesh
const b = new MeshBuilder(), n = 40, s = 1, p = (i, j) => { const x = -20 + i * s, z = -20 + j * s; return [x, ground(x, z), z]; };
for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) b.quad(p(i, j + 1), p(i + 1, j + 1), p(i + 1, j), p(i, j), (i + j) % 2 ? '#6f8f4e' : '#6a8a4a');
const groundMesh = upload(gl, b.build()), identity = Matrix4.create();
// one unit box per wood tone (posts darker, rails lighter, splinters fresh wood)
const cube = c => upload(gl, new MeshBuilder().box(c).build());
const COLOURS = { post: cube('#6b4a2e'), rail: cube('#9a7448'), fresh: cube('#c9a26b') };

let structures = [];
function build() {
    for (const p of [...debris.pieces]) debris.remove(p);
    structures = [
        fence({ from: [-8, 0, 0], to: [8, 0, 0], ground, data: { post: 'post', rail: 'rail' } }),
        fence({ from: [-8, 0, -5], to: [8, 0, -9], ground, rails: 3, data: { post: 'post', rail: 'rail' } }),
    ].map(specs => new Structure(specs, { ground, onloose }));
    window.structures = structures;
}
function onloose(chunk) {
    debris.spawn(chunk.kind, {
        shape: new Hull(chunk.corners.map(c => ({ x: c[0], y: c[1], z: c[2] }))), mass: Math.max(.05, chunk.mass),
        position: chunk.at, velocity: chunk.velocity, angularVelocity: chunk.angularVelocity, friction: .7, restitution: .15,
        data: chunk,
    });
}
build();

function shoot(e) {
    const r = demo.ray(e.clientX, e.clientY);
    if (!r) return;
    const from = r.origin, to = r.origin.map((v, k) => v + r.direction[k] * 200);
    let best = null;
    for (const st of structures) { const h = st.cast(from, to); if (h && (!best || h.t < best.hit.t)) best = { st, hit: h }; }
    if (e.shiftKey) {
        // the blast: on what was hit, else on the ground along the ray
        let at = best?.hit.point;
        if (!at) for (let t = 0; t < 200; t += .25) { const q = from.map((v, k) => v + r.direction[k] * t); if (q[1] < ground(q[0], q[2])) { at = q; break; } }
        if (at) for (const st of structures) st.blast(at, +$('#power').value);
        return;
    }
    if (best) best.st.hit(best.hit.piece, +$('#damage').value, best.hit.point, r.direction.map(v => v * 1.5));
}
demo.addEventListener('pointerdown', e => { if (e.button === 0 && !e.target.closest?.('aside')) shoot(e); });
$('#reset').onclick = build;
demo.look([0, 3, 10], [0, .6, -3]);

// column-major a * b
const mul = (a, b, o) => { for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3]; return o; };
const m = Matrix4.create(), body = Matrix4.create(), part = Matrix4.create();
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
    for (const st of structures) for (const p of st.pieces) renderer.draw(COLOURS[p.data] ?? COLOURS.rail, Structure.matrix(p.at, p.size, p.rotation, m));
    for (const d of debris.pieces) {
        debris.matrix(d, body);
        for (const pt of d.data.parts) {
            Structure.matrix(pt.at, pt.piece.size, pt.rotation, part);
            mul(body, part, m);
            renderer.draw(d.kind === 'splinter' ? COLOURS.fresh : COLOURS[pt.piece.data] ?? COLOURS.rail, m);
        }
    }
    renderer.reset();
};
