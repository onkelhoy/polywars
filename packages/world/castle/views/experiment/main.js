import '@polywar/viewport';
import { upload, loadGLTF } from '@papit/game-mesh';
import { fencePieces, fenceGeometry, fenceModel, fenceUrl } from '@polywar/fence';
import { Model, Renderer } from '@polywar/renderer';
import { compose } from '@polywar/building-builder';
import { castle, castleGround } from '@polywar/castle';
import { Scatter } from '@polywar/scatter';
import { Terrain, MAPS } from '@polywar/terrain';
import { BIOMES, linear, coverMap } from '@polywar/terrain-material';
import { Grass } from '@polywar/grass';
import { Ecosystem } from '@polywar/ecosystem';
import { loadNature, modelUrl } from '@polywar/nature-assets';
import { Painterly } from '@polywar/painterly';

// a castle on a small real terrain (biomes, ecosystem nature, grass); the castle is laid out inside the terrain pipeline
const $ = s => document.querySelector(s);
const demo = $('pw-viewport');
await demo.ready;
const layer = demo.layer, gl = layer.gl;
const renderer = new Renderer(layer);
// painterly post pass over the scene; grass is drawn after it (stays crisp)
const paint = new Painterly(layer, { mode: 'plain', radius: 3, shift: .8 });
renderer.light.fogDensity = .0012;
renderer.light.fogColor = linear('#a9bfd3');
renderer.light.sunDirection = [.45, .64, .62];
// warmer, more contrast: less flat blue ambient, stronger warm sun
Object.assign(renderer.light, { sunColor: [1, .86, .66], sunStrength: 1.3, ambient: .42, sky: [.5, .58, .72], ground: [.36, .3, .22] });
// castle stone: warm and a bit darker, toon bands + grit like the props
const STONE = { tint: [.88, .83, .75, 1], surface: { bands: 3, soft: .4, grit: .09 } };

// castle props (paths under models; nature has LOD files)
const url = (name, lod) => lod && !name.startsWith('nature/') ? undefined : `/assets/models/${name}${lod ? `.lod${lod}` : ''}.glb`;
const KIND = a => a.startsWith('nature/Rock') ? 'rock' : a.startsWith('nature/') ? 'tree' : 'prop';
const scatter = new Scatter(renderer, url, { quality: $('#quality').value, surface: { grit: .08 }, distance: { tree: 900, rock: 400, prop: 300, default: 300 } });
// the land round it: the world's ecosystem
const nature = await loadNature();
const wild = new Scatter(renderer, (name, lod) => modelUrl(nature, name, lod), { quality: $('#quality').value, surface: { grit: .08 } });
const eco = new Ecosystem(nature, { seed: 1 });
const GRASS = { settings: { density: 32, sizeScale: 2.6, softBands: .25, lod: 0, falloff: 2 }, look: { bands: 3 }, bladeShare: .25, variation: .16 };
const grass = new Grass(layer, { ...GRASS, settings: { ...GRASS.settings, distance: 200, maxTufts: 700_000 }, quality: $('#quality').value });

// castle pieces: one composed model per LOD level (kit pieces with .lodN files use them, the rest stay full)
const LOD_AT = [140, 320, 650];
const HAS_LOD = p => p.includes('/simplepolygon/');
let terrain, layout, edits, levels = [], fenceGPU = null, stats = '', ticket = 0, data = null;
const on = id => $('#' + id).checked;

const settings = () => {
    const base = MAPS.inland, size = +$('#size').value;
    return {
        ...base, seed: +$('#tseed').value, size, height: Math.max(1, +$('#height').value), quality: 'low',
        settings: { resolution: 256 },
        base: { ...(base.base ?? {}), scale: size, height: .32, octaves: 4, gain: .5, lacunarity: 2, warp: .4 },
        hills: { scale: size / 3, height: .15 },
        mountains: { coverage: 0, scale: 1400, ridge: 1000, height: 0, sharpness: 1.4, octaves: 3 },
        cities: { count: 0, radius: 40, spacing: 100, maxSlope: .12, flatten: .7, water: .4 },
        // calm moat: a thin soft shore line instead of the wide white rim
        water: { foam: { color: '#e8efe9', contact: .08, rim: .25, wobble: .35, wobbleScale: 7, lines: 1, width: .08, spacing: 1.2, speed: .2, pieces: .5, amount: .5, far: 200 } },
    };
};

function build() {
    terrain?.destroy();
    const t0 = performance.now(), mine = ++ticket;
    terrain = new Terrain(layer, settings(), {
        key: `castle${$('#seed').value}-${$('#radius').value}-${$('#hill').value}`, fix: d => {
            const h0 = d.size / 2, R = Math.min(+$('#radius').value, d.size / 2 - 40), hill = +$('#hill').value;
            // the castle hill
            for (let j = 0; j < d.n; j++) for (let i = 0; i < d.n; i++) {
                const x = i * d.cell - h0, z = j * d.cell - h0;
                d.height[j * d.n + i] += hill * Math.exp(-(x * x + z * z) / (R * 1.3) ** 2);
            }
            const base = d.height.slice();
            const at = (x, z) => {
                const fx = Math.max(0, Math.min(d.n - 1.001, (x + h0) / d.cell)), fz = Math.max(0, Math.min(d.n - 1.001, (z + h0) / d.cell));
                const i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j, k = j * d.n + i;
                return (base[k] * (1 - u) + base[k + 1] * u) * (1 - v) + (base[k + d.n] * (1 - u) + base[k + d.n + 1] * u) * v;
            };
            layout = castle({ x: 0, z: 0, radius: R }, { height: at }, {
                seed: +$('#seed').value, style: $('#style').value, wobble: +$('#wobble').value, type: $('#type').value,
                moat: on('moat'), inner: on('inner'), cannons: on('cannons'), banners: on('banners'), orchard: on('orchard'),
            });
            window.castleLayout = layout;
            edits = castleGround({ height: at }, layout.edits);
            // the castle's ground into the grid (out to the moat + road); the moat is a lake
            const reach = R + 30;
            for (let j = 0; j < d.n; j++) for (let i = 0; i < d.n; i++) {
                const x = i * d.cell - h0, z = j * d.cell - h0;
                if (Math.hypot(x, z) <= reach + 20) d.height[j * d.n + i] = edits.height(x, z);
            }
            // the moat: one water level all round, a smooth bed (deep in the middle, dry at its edge) so the shore is one clean line
            const m = layout.edits.find(e => e.kind === 'moat');
            if (m) {
                const line = m.line, W = m.width + 1.5;
                const dist = (x, z) => {
                    let best = Infinity;
                    for (let q = 0; q < line.length; q++) {
                        const [ax, az] = line[q], [bx, bz] = line[(q + 1) % line.length], ex = bx - ax, ez = bz - az;
                        const t = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / (ex * ex + ez * ez || 1)));
                        best = Math.min(best, Math.hypot(ax + ex * t - x, az + ez * t - z));
                    }
                    return best;
                };
                let level = Infinity;
                for (const [x, z] of line) level = Math.min(level, at(x, z));
                level -= .6;
                for (let j = 0; j < d.n; j++) for (let i = 0; i < d.n; i++) {
                    const x = i * d.cell - h0, z = j * d.cell - h0, k = j * d.n + i;
                    if (Math.abs(Math.hypot(x, z) - R) > R * .6 + 20) continue;
                    const dd = dist(x, z);
                    if (dd > W) continue;
                    const t = 1 - dd / W, s = t * t * (3 - 2 * t), bed = level + .5 - 2.2 * s;
                    d.height[k] = Math.min(d.height[k], bed);
                    if (bed < level) { d.water[k] = 2; d.surface[k] = level; }
                }
            }
        },
    });
    terrain.onchange = d => dress(d, t0, mine);
    eco.onchange = () => { wild.place(eco.batches); plant(); };
}

/** metres outside the castle (walls, moat, gate road): the ecosystem keeps its props there */
const clear = (x, z) => {
    const c = layout, o = c.outline;
    let inside = false, d = Infinity;
    for (let i = 0, j = o.length - 1; i < o.length; j = i++) {
        const [ax, az] = o[i], [bx, bz] = o[j];
        if ((az > z) !== (bz > z) && x < (bx - ax) * (z - az) / (bz - az) + ax) inside = !inside;
        const ex = bx - ax, ez = bz - az, t = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / (ex * ex + ez * ez)));
        d = Math.min(d, Math.hypot(ax + ex * t - x, az + ez * t - z));
    }
    if (inside) return -1;
    const p = edits.paint(x, z);
    return p ? -1 : d - 30; // open fields round the walls
};

async function dress(d, t0, mine) {
    data = d;
    const t1 = performance.now();
    // paint: dirt / gravel / cobble into the terrain's path grid (R cover, G 0 dirt .. 255 gravel)
    const n = 512, cell = d.size / n, h0 = d.size / 2, paint = new Uint8Array(n * n * 2), G = { dirt: 0, cobble: 170, gravel: 255 };
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
        const p = edits.paint((i + .5) * cell - h0, (j + .5) * cell - h0);
        if (p && p !== 'water') { paint[(j * n + i) * 2] = 255; paint[(j * n + i) * 2 + 1] = G[p]; }
    }
    terrain.material.paths({ data: paint, n, size: d.size });
    eco.grow({ ...d, biomes: BIOMES, rockSlope: .55, snowHeight: 400, groundAt: (x, z) => terrain.groundAt(x, z), road: clear });
    // castle pieces per LOD level
    const lv = [];
    for (let l = 0; l < 4; l++) {
        const gltf = await compose(layout.pieces, p => `/assets/models/${p}${l && HAS_LOD(p) ? `.lod${l}` : ''}.glb`);
        const m = new Model(gl, gltf);
        await m.ready;
        lv.push({ m, missing: gltf.missing });
    }
    // fences
    const fp = fencePieces(layout.fences), fm = new Map();
    for (const p of fp) for (const kind of [p.kind, 'close']) if (!fm.has(p.style + kind)) fm.set(p.style + kind, await loadGLTF(fenceUrl('/assets/models/buildings/farm/fences', p.style, kind)).then(g => fenceModel(g.meshes.flatMap(m => m.primitives))).catch(() => null));
    const fg = fenceGeometry(fp, (st, k) => fm.get(st + k) ?? null, (x, z) => terrain.groundAt(x, z));
    // castle props instanced: x y z scale yaw tint sway _ (shader yaw turns the other way), on the drawn ground
    const batches = new Map();
    for (const p of layout.props) {
        let b = batches.get(p.asset);
        if (!b) batches.set(p.asset, b = { model: p.asset, kind: KIND(p.asset), list: [] });
        b.list.push(p.x, p.y, p.z, p.scale, -p.yaw * Math.PI / 180, 1, KIND(p.asset) === 'tree' ? .4 : 0, 0);
    }
    await scatter.place([...batches.values()].map(b => ({ ...b, data: new Float32Array(b.list), count: b.list.length / 8 })));
    if (mine !== ticket) return;
    fenceGPU?.destroy?.();
    fenceGPU = fg.indices.length ? upload(gl, { positions: fg.positions, normals: fg.normals, colors: fg.colors, indices: fg.indices }) : null;
    levels = lv;
    const missing = lv[0].missing;
    stats = `${layout.type} ${layout.style} · ${layout.pieces.length} pieces, ${layout.props.length} props\nterrain ${(t1 - t0) | 0} ms, dress ${(performance.now() - t1) | 0} ms\n${layout.zones.map(z => z.name).join(', ')}` + (missing.length ? `\nmissing: ${missing.join(', ')}` : '');
}

let bake = false;
function plant() {
    const d = data; if (!d) return;
    const h0 = d.size / 2;
    // grass: the ecosystem outside, full inside the walls except paths / water
    const cover = (x, z, out) => {
        if (data.water[Math.round((z + h0) / data.cell) * data.n + Math.round((x + h0) / data.cell)]) { out.density = 0; return; }
        if (clear(x, z) < 0) {
            const p = edits.paint(x, z);
            out.density = p ? 0 : 1; out.height = .8; out.dry = .1; out.flowers = .04;
        }
        else eco.grassAt(x, z, out);
    };
    terrain.cover(coverMap(d.size, Math.min(2048, Math.ceil(d.size * 2)), cover));
    bake = true;
    const out = { density: 0, height: 1, dry: 0, flowers: 0 };
    grass.plant({
        area: { x: -h0, z: -h0, width: d.size, depth: d.size }, seed: 1,
        height: (x, z) => terrain.groundAt(x, z),
        grow: (x, z) => terrain.coverAt(x, z, out),
        window: 215,
    });
}

for (const el of document.querySelectorAll('aside input, aside select')) if (!['grass', 'quality', 'grid', 'paint', 'pmode', 'pradius', 'pshift'].includes(el.id)) el.onchange = build;
$('#quality').onchange = e => { for (const s of [scatter, wild]) s.set({ quality: e.target.value }); grass.set({ quality: e.target.value }); };
build();

let frames = 0, clock = 0;
demo.tick = dt => {
    frames++; clock += dt;
    if (clock < .5) return;
    $('#info').value = `${stats}\n${(frames / clock).toFixed(0)} fps`;
    frames = clock = 0;
};
const I = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
demo.draw = camera => {
    const painted = on('paint');
    if (painted) {
        Object.assign(paint.options, { mode: $('#pmode').value, radius: +$('#pradius').value, shift: +$('#pshift').value });
        paint.begin();
    }
    renderer.begin(camera, [...renderer.light.fogColor.map(c => Math.pow(c, 1 / 2.2)), 1]);
    if (!terrain) { if (painted) paint.end(); return; }
    if (bake) { const a = terrain.bakeAlbedo(2048, renderer.light); if (a) { grass.ground(a); bake = false; } }
    terrain.draw(camera, renderer.light, demo.time);
    const e = camera.worldPosition, ex = e ? e.x ?? e[0] : 0, ez = e ? e.z ?? e[2] : 0, ey = e ? e.y ?? e[1] : 0;
    if (levels.length) {
        const dist = Math.hypot(ex, ey, ez) - (layout?.outline ? +$('#radius').value : 0);
        let l = 0; while (l < LOD_AT.length && dist > LOD_AT[l]) l++;
        levels[l].m.draw(renderer, undefined, STONE);
    }
    if (fenceGPU) renderer.draw(fenceGPU, I);
    scatter.draw(camera, demo.time);
    wild.draw(camera, demo.time);
    if (painted) paint.end();
    if (e) grass.follow(ex, ez);
    if (on('grass')) grass.draw(camera, renderer.light, demo.time);
};
demo.look([-120, 70, 140], [0, 5, 0]);
