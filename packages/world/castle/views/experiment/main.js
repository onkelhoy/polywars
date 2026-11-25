import '@polywar/viewport';
import { upload, loadGLTF } from '@papit/game-mesh';
import { fencePieces, fenceGeometry, fenceModel, fenceUrl } from '@polywar/fence';
import { Random } from '@papit/random';
import { Model, Renderer } from '@polywar/renderer';
import { compose } from '@polywar/building-builder';
import { castle, castleGround } from '@polywar/castle';
import { Scatter } from '@polywar/scatter';

// a castle on a quick fake hill: ground edits baked into the patch, the castle as one composed model
const $ = s => document.querySelector(s);
const demo = $('pw-viewport');
await demo.ready;
const gl = demo.layer.gl;
const renderer = new Renderer(demo.layer);
renderer.light.fogDensity = .002;
renderer.light.fogColor = [.66, .75, .85];
// props: nature has LOD files, the rest is one glb
const url = (name, lod) => lod && !name.startsWith('nature/') ? undefined : `/assets/models/${name}${lod ? `.lod${lod}` : ''}.glb`;
const KIND = a => a.startsWith('nature/Rock') ? 'rock' : a.startsWith('nature/') ? 'tree' : 'prop';
const scatter = new Scatter(renderer, url, { distance: { tree: 900, rock: 400, prop: 300, default: 300 } });
const PATCH = 300, STEP = 1;
const PAINT = { dirt: [.5, .4, .27], gravel: [.55, .53, .5], cobble: [.48, .47, .45], water: [.22, .4, .55] };
let ground = null, model = null, fenceGPU = null, stats = '', ticket = 0;

function fakeGround(seed, hill, radius) {
    const r = new Random(seed), waves = [];
    for (let i = 0; i < 5; i++) waves.push({ a: r.float(0, 6.28), f: r.float(.01, .04), p: r.float(0, 7), h: 1.2 / (1 + i) });
    const s = (radius * 1.3) ** 2;
    return { height: (x, z) => { let h = hill * Math.exp(-(x * x + z * z) / s); for (const w of waves) h += Math.sin((x * Math.cos(w.a) + z * Math.sin(w.a)) * w.f + w.p) * w.h; return h; } };
}

function terrain(height, paint, lines) {
    const n = PATCH / STEP + 1, pos = new Float32Array(n * n * 3), nor = new Float32Array(n * n * 3), col = new Float32Array(n * n * 4);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
        const k = j * n + i, x = -PATCH / 2 + i * STEP, z = -PATCH / 2 + j * STEP, y = height(x, z);
        pos.set([x, y, z], k * 3);
        const dx = height(x + .5, z) - height(x - .5, z), dz = height(x, z + .5) - height(x, z - .5), l = Math.hypot(dx, 1, dz);
        nor.set([-dx / l, 1 / l, -dz / l], k * 3);
        const p = paint(x, z), v = ((i * 7 + j * 13) % 5) * .008;
        const c = p ? PAINT[p] : [.32 + v, .47 + v, .22];
        col.set([...(lines?.(x, z) ? [.9, .2, .2] : c), 1], k * 4);
    }
    const idx = new Uint32Array((n - 1) * (n - 1) * 6);
    let t = 0;
    for (let j = 0; j < n - 1; j++) for (let i = 0; i < n - 1; i++) { const a = j * n + i, b = a + 1, c = a + n, d = c + 1; idx.set([a, c, b, b, c, d], t); t += 6; }
    return upload(gl, { positions: pos, normals: nor, colors: col, indices: idx });
}

async function build() {
    const mine = ++ticket, t = performance.now(), radius = +$('#radius').value;
    const fake = fakeGround(+$('#seed').value, +$('#hill').value, radius);
    const on = id => $('#' + id).checked;
    const c = castle({ x: 0, z: 0, radius }, fake, {
        seed: +$('#seed').value, style: $('#style').value, wobble: +$('#wobble').value, type: $('#type').value, moat: on('moat'), inner: on('inner'), cannons: on('cannons'), banners: on('banners'),
    });
    window.castleLayout = c;
    const g = castleGround(fake, c.edits);
    const t1 = performance.now();
    // grid edges in red (debug)
    const lines = on('grid') ? (x, z) => c.zones.some(cell => cell.poly.some((a, i) => { const b = cell.poly[(i + 1) % cell.poly.length], ex = b[0] - a[0], ez = b[1] - a[1], q = Math.max(0, Math.min(1, ((x - a[0]) * ex + (z - a[1]) * ez) / (ex * ex + ez * ez))); return Math.hypot(a[0] + ex * q - x, a[1] + ez * q - z) < .25; })) : null;
    const mesh = terrain(g.height, g.paint, lines);
    const gltf = await compose(c.pieces, p => `/assets/models/${p}.glb`);
    const m = new Model(gl, gltf);
    await m.ready;
    // fences: @polywar/fence pieces on the edited ground
    const fp = fencePieces(c.fences);
    const fm = new Map();
    for (const p of fp) for (const kind of [p.kind, 'close']) if (!fm.has(p.style + kind)) fm.set(p.style + kind, await loadGLTF(fenceUrl('/assets/models/buildings/farm/fences', p.style, kind)).then(g => fenceModel(g.meshes.flatMap(m => m.primitives))).catch(() => null));
    const fg = fenceGeometry(fp, (st, k) => fm.get(st + k) ?? null, g.height);
    if (mine !== ticket) return;
    fenceGPU?.destroy?.();
    fenceGPU = fg.indices.length ? upload(gl, { positions: fg.positions, normals: fg.normals, colors: fg.colors, indices: fg.indices }) : null;
    // props instanced: x y z scale yaw tint sway _ (shader yaw turns the other way)
    const batches = new Map();
    for (const p of c.props) {
        let b = batches.get(p.asset);
        if (!b) batches.set(p.asset, b = { model: p.asset, kind: KIND(p.asset), list: [] });
        b.list.push(p.x, p.y, p.z, p.scale, -p.yaw * Math.PI / 180, 1, KIND(p.asset) === 'tree' ? .4 : 0, 0);
    }
    await scatter.place([...batches.values()].map(b => ({ ...b, data: new Float32Array(b.list), count: b.list.length / 8 })));
    if (mine !== ticket) return;
    ground?.destroy?.(); ground = mesh;
    model = m;
        stats = `${c.type} ${c.style} · ${c.pieces.length} pieces, ${c.props.length} props\nlayout+ground ${(t1 - t).toFixed(0)} ms\n${c.zones.map(z => z.name).join(', ')}` + (gltf.missing.length ? `\nmissing: ${gltf.missing.join(', ')}` : '');
}

for (const el of document.querySelectorAll('aside input, aside select')) el.onchange = build;
await build();

let frames = 0, clock = 0;
demo.tick = dt => {
    frames++; clock += dt;
    if (clock < .5) return;
    $('#info').value = `${stats}\n${(frames / clock).toFixed(0)} fps`;
    frames = clock = 0;
};
const I = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
demo.draw = camera => {
    renderer.begin(camera, [...renderer.light.fogColor.map(c => Math.pow(c, 1 / 2.2)), 1]);
    renderer.draw(ground, I);
    model?.draw(renderer);
    if (fenceGPU) renderer.draw(fenceGPU, I);
    scatter.draw(camera, demo.time);
};
demo.look([-70, 45, 90], [0, 5, 0]);
