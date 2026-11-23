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
const debris = new Debris({ world, ground, cap: 250, life: 120 });
window.world = world; window.debris = debris;

const g = new MeshBuilder();
for (let i = -12; i < 12; i++) for (let j = -12; j < 12; j++) g.quad([i * 2, 0, j * 2 + 2], [i * 2 + 2, 0, j * 2 + 2], [i * 2 + 2, 0, j * 2], [i * 2, 0, j * 2], (i + j) % 2 ? '#6f8f4e' : '#6a8a4a');
const groundMesh = upload(gl, g.build()), identity = Matrix4.create();
const LOOK = { concrete: { face: '#a19d94', inner: '#c8c2b4' }, wood: { face: '#7a5a3a', inner: '#c9a26b' }, roof: { face: '#6b3b2b', inner: '#c9a26b' } };
const cube = c => upload(gl, new MeshBuilder().box(c).build());
const CHIP = Object.fromEntries(Object.entries(LOOK).map(([k, v]) => [k, cube(v.inner)]));
const FACE = Object.fromEntries(Object.entries(LOOK).map(([k, v]) => [k, cube(v.face)]));

const yaw = a => [0, Math.sin(a / 2), 0, Math.cos(a / 2)];
const roll = a => [Math.sin(a / 2), 0, 0, Math.cos(a / 2)];
let houses = [];
function house(x, look, material, w, d, h, t, cell, roof) {
    const walls = [
        new Wall({ at: [x, h / 2, -d / 2], size: [w, h, t], material, cell, onloose, data: look }),
        new Wall({ at: [x, h / 2, d / 2], size: [w, h, t], material, cell, onloose, data: look }),
        new Wall({ at: [x - w / 2, h / 2, 0], size: [d - t, h, t], rotation: yaw(Math.PI / 2), material, cell, onloose, data: look }),
        new Wall({ at: [x + w / 2, h / 2, 0], size: [d - t, h, t], rotation: yaw(Math.PI / 2), material, cell, onloose, data: look }),
    ].map(wall => ({ wall, look, version: -1, mesh: null }));
    const holds = p => walls.some(w => w.wall.holds(p));
    const st = new Structure(roof, { ground, holds, onloose, link: .06 });
    return { walls, st };
}
function build() {
    for (const p of [...debris.pieces]) debris.remove(p);
    // the barn: plank walls, a gable roof of two slabs meeting at the ridge
    const a = Math.PI / 6, half = 2.4, rx = -5;
    const barnRoof = [-1, 1].map(s => ({ at: [rx, 3 + Math.sin(a) * half / 2 + .05, s * (Math.cos(a) * half / 2 + .02)], size: [6.6, .08, half], rotation: roll(s * a), material: 'wood', anchored: false, data: 'roof' }));
    // the blockhouse: concrete walls, a flat slab
    const blockRoof = [{ at: [5, 2.6 + .125, 0], size: [5.4, .25, 5.4], material: 'concrete', anchored: false, data: 'concrete' }];
    houses = [house(rx, 'wood', 'wood', 6, 4, 3, .08, .3, barnRoof), house(5, 'concrete', 'concrete', 5, 5, 2.6, .3, .25, blockRoof)];
    window.houses = houses;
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
    w.mesh = upload(gl, b.build());
    w.version = w.wall.version;
}
// a wall changed: the roof on it may have lost its hold
const changed = h => h.st.recheck();

function shoot(e) {
    const r = demo.ray(e.clientX, e.clientY);
    if (!r) return;
    const from = r.origin, to = r.origin.map((v, k) => v + r.direction[k] * 200);
    let best = null;
    for (const h of houses) {
        for (const w of h.walls) { const hit = w.wall.cast(from, to); if (hit && (!best || hit.t < best.t)) best = { t: hit.t, point: hit.point, go: d => { w.wall.hit(hit.point, d, r.direction.map(v => v * 2)); changed(h); } }; }
        const hit = h.st.cast(from, to); if (hit && (!best || hit.t < best.t)) best = { t: hit.t, point: hit.point, go: d => h.st.hit(hit.piece, d, hit.point, r.direction.map(v => v * 2)) };
    }
    if (e.shiftKey) {
        let at = best?.point;
        if (!at && r.direction[1] < 0) { const t = -from[1] / r.direction[1]; at = from.map((v, k) => v + r.direction[k] * t); }
        if (at) blast(at, +$('#power').value);
        return;
    }
    best?.go(+$('#damage').value);
}
function blast(at, kg) { for (const h of houses) { for (const w of h.walls) w.wall.blast(at, kg); h.st.blast(at, kg); changed(h); } }
window.blast = blast;
demo.addEventListener('pointerdown', e => { if (e.button === 0 && !e.target.closest?.('aside')) shoot(e); });
$('#reset').onclick = build;
demo.look([0, 5, 16], [0, 1.5, 0]);

const mul = (a, c, o) => { for (let k = 0; k < 4; k++) for (let r = 0; r < 4; r++) o[k * 4 + r] = a[r] * c[k * 4] + a[4 + r] * c[k * 4 + 1] + a[8 + r] * c[k * 4 + 2] + a[12 + r] * c[k * 4 + 3]; return o; };
const m = Matrix4.create(), body = Matrix4.create(), part = Matrix4.create();
demo.tick = dt => {
    dt = Math.min(dt, .05);
    world.update(dt);
    debris.update(dt);
    $('#info').value = houses.map(h => `walls ${h.walls.map(w => w.wall.alive).join('/')} roof ${h.st.pieces.size}`).join(' · ') + `\n${debris.pieces.length} loose`;
};
demo.draw = camera => {
    renderer.begin(camera, demo.background);
    renderer.draw(groundMesh, identity);
    for (const h of houses) {
        for (const w of h.walls) { if (w.version !== w.wall.version) remesh(w); renderer.draw(w.mesh, identity); }
        for (const p of h.st.pieces) renderer.draw(FACE[p.data] ?? FACE.wood, Structure.matrix(p.at, p.size, p.rotation, m));
    }
    for (const d of debris.pieces) {
        debris.matrix(d, body);
        for (const pt of d.data.parts) {
            Structure.matrix(pt.at, pt.piece.size, pt.rotation, part);
            renderer.draw((d.kind === 'splinter' ? CHIP : FACE)[pt.piece.data] ?? CHIP.wood, mul(body, part, m));
        }
    }
    renderer.reset();
};
