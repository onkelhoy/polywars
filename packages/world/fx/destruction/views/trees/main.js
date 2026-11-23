import '@polywar/viewport';
import { Renderer } from '@polywar/renderer';
import { MeshBuilder, upload } from '@papit/game-mesh';
import { Matrix4 } from '@papit/matrix';
import { World, Hull } from '@papit/rigidbody';
import { Debris } from '@polywar/debris';
import { Trunk } from '@polywar/destruction';

const $ = s => document.querySelector(s);
const demo = $('pw-viewport');
await demo.ready;
const gl = demo.gl, renderer = new Renderer(demo.layer);
const ground = () => 0;
const world = new World();
const debris = new Debris({ world, ground, cap: 40, life: 120 });
window.world = world; window.debris = debris;

const g = new MeshBuilder();
for (let i = -12; i < 12; i++) for (let j = -12; j < 12; j++) g.quad([i * 2, 0, j * 2 + 2], [i * 2 + 2, 0, j * 2 + 2], [i * 2 + 2, 0, j * 2], [i * 2, 0, j * 2], (i + j) % 2 ? '#6f8f4e' : '#6a8a4a');
const groundMesh = upload(gl, g.build()), identity = Matrix4.create();

// a low poly tree from y `from` up: trunk cylinder, crown cone; foot at the origin
function treeMesh(t, from = 0, to = Infinity) {
    const o = t.options, b = new MeshBuilder(), r = o.radius, top = o.top ?? o.height * 1.4, crown = o.crown ?? o.height * .25;
    const y1 = Math.min(o.height, to);
    if (y1 > from) b.cylinder('#5e4630', { at: [0, from, 0], scale: [2, y1 - from, 2] }, 7, t.radiusAt(from), t.radiusAt(y1));
    if (to === Infinity) b.cylinder('#3f6b35', { at: [0, Math.max(from, o.height - crown * 1.2), 0], scale: [1, top - Math.max(from, o.height - crown * 1.2), 1] }, 8, crown, 0);
    return upload(gl, b.build());
}

const SIZES = [[.05, 2.5], [.1, 4], [.18, 6], [.32, 8], [.6, 10]];
let trees = [];
function build() {
    for (const p of [...debris.pieces]) debris.remove(p);
    trees = SIZES.map(([radius, height], i) => {
        const t = { trunk: null, mesh: null, stump: null, top: null };
        t.trunk = new Trunk({ at: [(i - 2) * 5, 0, 0], radius, height, data: t, onsnap: (cut, chunk) => {
            t.stump = treeMesh(t.trunk, 0, cut);
            t.top = treeMesh(t.trunk, cut);
            t.cut = cut;
            debris.spawn('tree', { shape: new Hull(chunk.corners.map(c => ({ x: c[0], y: c[1], z: c[2] }))), mass: chunk.mass, position: chunk.at,
                velocity: chunk.velocity, angularVelocity: chunk.angularVelocity, friction: .9, restitution: .02, roll: .4, data: { t, chunk } });
        } });
        t.mesh = treeMesh(t.trunk);
        return t;
    });
    window.trees = trees;
}
build();

function shoot(e) {
    const r = demo.ray(e.clientX, e.clientY);
    if (!r) return;
    const from = r.origin, to = r.origin.map((v, k) => v + r.direction[k] * 200);
    let best = null;
    for (const t of trees) { const h = t.trunk.cast(from, to); if (h && (!best || h.t < best.h.t)) best = { t, h }; }
    if (e.shiftKey) {
        let at = best?.h.point;
        if (!at && r.direction[1] < 0) { const s = -from[1] / r.direction[1]; at = from.map((v, k) => v + r.direction[k] * s); }
        if (at) for (const t of trees) t.trunk.blast(at, +$('#power').value);
        return;
    }
    if (best) best.t.trunk.hit(best.h.point, +$('#damage').value, r.direction.map(v => v * 2));
}
demo.addEventListener('pointerdown', e => { if (e.button === 0 && !e.target.closest?.('aside')) shoot(e); });
$('#reset').onclick = build;
demo.look([0, 4, 22], [0, 3, 0]);

const T = (x, y, z) => { const m = Matrix4.create(); m[12] = x; m[13] = y; m[14] = z; return m; };
const mul = (a, c, o) => { for (let k = 0; k < 4; k++) for (let r = 0; r < 4; r++) o[k * 4 + r] = a[r] * c[k * 4] + a[4 + r] * c[k * 4 + 1] + a[8 + r] * c[k * 4 + 2] + a[12 + r] * c[k * 4 + 3]; return o; };
const m = Matrix4.create(), body = Matrix4.create();
demo.tick = dt => {
    dt = Math.min(dt, .05);
    world.update(dt);
    debris.update(dt);
    $('#info').value = trees.map(t => `r ${t.trunk.options.radius}: ${t.trunk.standing ? 'up' : 'cut ' + t.cut.toFixed(2)}`).join(' · ');
};
demo.draw = camera => {
    renderer.begin(camera, demo.background);
    renderer.draw(groundMesh, identity);
    for (const t of trees) renderer.draw(t.trunk.standing ? t.mesh : t.stump, T(...t.trunk.options.at));
    for (const d of debris.pieces) {
        const { t, chunk } = d.data;
        // the top mesh has its foot at the tree's foot: back from the body's centre to there
        debris.matrix(d, body);
        renderer.draw(t.top, mul(body, T(t.trunk.options.at[0] - chunk.at[0], t.trunk.options.at[1] - chunk.at[1], t.trunk.options.at[2] - chunk.at[2]), m));
    }
    renderer.reset();
};
