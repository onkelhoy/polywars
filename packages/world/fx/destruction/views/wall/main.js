import '@polywar/viewport';
import { Renderer } from '@polywar/renderer';
import { MeshBuilder, upload } from '@papit/game-mesh';
import { Matrix4 } from '@papit/matrix';
import { World, Hull } from '@papit/rigidbody';
import { Debris } from '@polywar/debris';
import { Wall, Structure } from '@polywar/destruction';

const $ = s => document.querySelector(s);
const demo = $('pw-viewport');
await demo.ready;
const gl = demo.gl, renderer = new Renderer(demo.layer);
const ground = () => 0;
const world = new World();
const debris = new Debris({ world, ground, cap: 250, life: 90 });
window.world = world; window.debris = debris;

const g = new MeshBuilder();
for (let i = -12; i < 12; i++) for (let j = -12; j < 12; j++) g.quad([i * 2, 0, j * 2 + 2], [i * 2 + 2, 0, j * 2 + 2], [i * 2 + 2, 0, j * 2], [i * 2, 0, j * 2], (i + j) % 2 ? '#6f8f4e' : '#6a8a4a');
const groundMesh = upload(gl, g.build()), identity = Matrix4.create();
const LOOK = {
    concrete: { face: '#a19d94', inner: '#c8c2b4' },
    brick: { face: '#9a4f3a', inner: '#c07a5c' },
    wood: { face: '#8a6a44', inner: '#c9a26b' },
};
const cube = c => upload(gl, new MeshBuilder().box(c).build());
const CHIP = Object.fromEntries(Object.entries(LOOK).map(([k, v]) => [k, cube(v.inner)]));
const FACE = Object.fromEntries(Object.entries(LOOK).map(([k, v]) => [k, cube(v.face)]));

let walls = [];
function build() {
    for (const p of [...debris.pieces]) debris.remove(p);
    walls = [
        { look: 'concrete', wall: new Wall({ at: [-7, 1.5, 0], size: [6, 3, .3], material: 'concrete', onloose, data: 'concrete' }) },
        { look: 'brick', wall: new Wall({ at: [0, 1.5, 0], size: [6, 3, .2], material: 'concrete', cell: .2, onloose, data: 'brick' }) },
        { look: 'wood', wall: new Wall({ at: [7, 1.4, 0], size: [5, 2.8, .05], material: 'wood', cell: .3, onloose, data: 'wood' }) },
    ].map(w => ({ ...w, version: -1, mesh: null }));
    window.walls = walls;
}
function onloose(chunk) {
    debris.spawn(chunk.kind, {
        shape: new Hull(chunk.corners.map(c => ({ x: c[0], y: c[1], z: c[2] }))), mass: Math.max(.05, chunk.mass),
        position: chunk.at, velocity: chunk.velocity, angularVelocity: chunk.angularVelocity, friction: .8, restitution: .05,
        roll: chunk.kind === 'fall' ? .3 : undefined, data: chunk,
    });
}
build();

function remesh(w) {
    const b = new MeshBuilder(), look = LOOK[w.look];
    for (const q of w.wall.quads()) b.quad(...q.corners, q.inner ? look.inner : look.face);
    w.mesh?.destroy?.();
    w.mesh = upload(gl, b.build());
    w.version = w.wall.version;
}

function shoot(e) {
    const r = demo.ray(e.clientX, e.clientY);
    if (!r) return;
    const from = r.origin, to = r.origin.map((v, k) => v + r.direction[k] * 200);
    let best = null;
    for (const w of walls) { const h = w.wall.cast(from, to); if (h && (!best || h.t < best.h.t)) best = { w, h }; }
    if (e.shiftKey) {
        let at = best?.h.point;
        if (!at && r.direction[1] < 0) { const t = -from[1] / r.direction[1]; at = from.map((v, k) => v + r.direction[k] * t); }
        if (at) for (const w of walls) w.wall.blast(at, +$('#power').value);
        return;
    }
    if (best) best.w.wall.hit(best.h.point, +$('#damage').value, r.direction.map(v => v * 2));
}
demo.addEventListener('pointerdown', e => { if (e.button === 0 && !e.target.closest?.('aside')) shoot(e); });
$('#reset').onclick = build;
demo.look([0, 3, 12], [0, 1.5, 0]);

const mul = (a, c, o) => { for (let k = 0; k < 4; k++) for (let r = 0; r < 4; r++) o[k * 4 + r] = a[r] * c[k * 4] + a[4 + r] * c[k * 4 + 1] + a[8 + r] * c[k * 4 + 2] + a[12 + r] * c[k * 4 + 3]; return o; };
const m = Matrix4.create(), body = Matrix4.create(), part = Matrix4.create();
demo.tick = dt => {
    dt = Math.min(dt, .05);
    world.update(dt);
    debris.update(dt);
    $('#info').value = walls.map(w => `${w.look} ${w.wall.alive}/${w.wall.hp.length}`).join(' · ') + `\n${debris.pieces.length} loose`;
};
demo.draw = camera => {
    renderer.begin(camera, demo.background);
    renderer.draw(groundMesh, identity);
    for (const w of walls) { if (w.version !== w.wall.version) remesh(w); renderer.draw(w.mesh, identity); }
    for (const d of debris.pieces) {
        debris.matrix(d, body);
        for (const pt of d.data.parts) {
            Structure.matrix(pt.at, pt.piece.size, pt.rotation, part);
            renderer.draw((d.kind === 'splinter' ? CHIP : FACE)[pt.piece.data] ?? CHIP.concrete, mul(body, part, m));
        }
    }
    renderer.reset();
};
