import '@polywar/viewport';
import { upload, loadGLTF } from '@papit/game-mesh';
import { fencePieces, fenceGeometry, fenceModel, fenceUrl } from '@polywar/fence';
import { Renderer } from '@polywar/renderer';
import { KitDraw } from '@polywar/kit-draw';
import { kitKind, kitLodUrl } from '@polywar/building-builder';
import { settlement, settlementGround } from '@polywar/settlement';
import { generateFarm, groundEdits, cropRows } from '@polywar/farm';
import { Scatter } from '@polywar/scatter';
import { Terrain, MAPS } from '@polywar/terrain';
import { BIOMES, linear, coverMap } from '@polywar/terrain-material';
import { Grass } from '@polywar/grass';
import { Ecosystem } from '@polywar/ecosystem';
import { loadNature, modelUrl } from '@polywar/nature-assets';
import { Painterly } from '@polywar/painterly';

// a settlement (hamlet .. city, castle town, hill town) on a hilly terrain; `hill` raises a hill in the middle
const $ = s => document.querySelector(s);
const demo = $('pw-viewport');
await demo.ready;
const layer = demo.layer, gl = layer.gl;
const renderer = new Renderer(layer);
const paint = new Painterly(layer, { shift: .8, posterize: 4 });
renderer.light.fogDensity = .0011;
renderer.light.fogColor = linear('#a9bfd3');
renderer.light.sunDirection = [.45, .64, .62];
Object.assign(renderer.light, { sunColor: [1, .86, .66], sunStrength: 1.3, ambient: .42, sky: [.5, .58, .72], ground: [.36, .3, .22] });
// houses: kit pieces instanced; walls + roofs (shell) far, small bits (detail) near, one stretched block + roof (far) past the shell
const kit = new KitDraw(renderer, kitLodUrl('/assets/models/'), kitKind);

const url = (name, lod) => lod && !name.startsWith('nature/') && !name.startsWith('buildings/farm/') ? undefined : `/assets/models/${name}${lod ? `.lod${lod}` : ''}.glb`;
const KIND = a => a.startsWith('nature/Rock') ? 'rock' : a.startsWith('nature/') ? 'tree' : 'prop';
const scatter = new Scatter(renderer, url, { quality: $('#quality').value, distance: { building: 1500, tree: 900, rock: 400, prop: 300, crop: 120, default: 300 } });
const nature = await loadNature();
const wild = new Scatter(renderer, (name, lod) => modelUrl(nature, name, lod), { quality: $('#quality').value });
const eco = new Ecosystem(nature, { seed: 1 });
const GRASS = { settings: { density: 32, sizeScale: 2.6, softBands: .25, lod: 0, falloff: 2, distance: 200, maxTufts: 700_000 }, look: { bands: 3 }, bladeShare: .25, variation: .16 };
const grass = new Grass(layer, { ...GRASS, quality: $('#quality').value });

let farms = [], terrain, layout, ground, fenceGPU = null, stats = '', ticket = 0, data = null;
const on = id => $('#' + id).checked;
const SIZE = { hamlet: 300, village: 400, town: 560, city: 800, castle: 480, hill: 600 };

const settings = () => {
    const base = MAPS.inland, size = SIZE[$('#csize').value];
    return {
        ...base, seed: +$('#tseed').value, size, height: Math.max(1, +$('#height').value), quality: 'low',
        settings: { resolution: 256 },
        base: { ...(base.base ?? {}), scale: size, height: .32, octaves: 4, gain: .5, lacunarity: 2, warp: .4 },
        hills: { scale: size / 3, height: .2 },
        mountains: { coverage: 0, scale: 1400, ridge: 1000, height: 0, sharpness: 1.4, octaves: 3 },
        cities: { count: 0, radius: 40, spacing: 100, maxSlope: .12, flatten: .7, water: .4 },
    };
};
const sampler = (d, h) => (x, z) => {
    const h0 = d.size / 2, fx = Math.max(0, Math.min(d.n - 1.001, (x + h0) / d.cell)), fz = Math.max(0, Math.min(d.n - 1.001, (z + h0) / d.cell));
    const i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j, k = j * d.n + i;
    return (h[k] * (1 - u) + h[k + 1] * u) * (1 - v) + (h[k + d.n] * (1 - u) + h[k + d.n + 1] * u) * v;
};

function build() {
    terrain?.destroy();
    const t0 = performance.now(), mine = ++ticket;
    terrain = new Terrain(layer, settings(), {
        key: `site${$('#seed').value}-${$('#csize').value}-${$('#walls').value}-${$('#hill').value}-${on('farms')}`, fix: d => {
            const h0 = d.size / 2, hill = +$('#hill').value || ($('#csize').value === 'hill' ? 20 : 0);
            for (let j = 0; j < d.n; j++) for (let i = 0; i < d.n; i++) { const x = i * d.cell - h0, z = j * d.cell - h0; d.height[j * d.n + i] += hill * Math.exp(-(x * x + z * z) / (h0 * .45) ** 2); }
            const at = sampler(d, d.height.slice());
            const site = settlement({ x: 0, z: 0, radius: h0 - 60, entry: { x: 0, z: h0 } }, { height: at }, { seed: +$('#seed').value, kind: $('#csize').value, farms: on('farms'), walls: $('#walls').value });
            window.settlementLayout = site;
            ground = settlementGround({ height: at }, site);
            // the view reads one layout: lots, yards, fields of the first city; pieces / props of all
            const c0 = site.cities[0];
            layout = { ...c0, x: site.x, z: site.z, radius: site.radius, pieces: site.pieces, standins: site.standins, props: site.props, farms: site.farms, landmarks: site.cities.flatMap(c => c.landmarks), lots: site.cities.flatMap(c => c.lots), yards: site.cities.reduce((a, c) => a + c.yards, 0), size: site.kind, kind: site.castle ? site.castle.style : '' };
            const R = layout.radius * 1.3 + 10;
            for (let j = 0; j < d.n; j++) for (let i = 0; i < d.n; i++) {
                const x = i * d.cell - h0, z = j * d.cell - h0;
                if (Math.hypot(x, z) < R) d.height[j * d.n + i] = ground.height(x, z);
            }
            farms = [];
            const fat = sampler(d, d.height.slice());
            const water = (x, z) => d.water[Math.round((z + h0) / d.cell) * d.n + Math.round((x + h0) / d.cell)] > 0;
            layout.farms.forEach((f, n) => {
                if (Math.abs(f.x) > h0 - f.radius || Math.abs(f.z) > h0 - f.radius) return;
                const farm = generateFarm({ x: f.x, z: f.z, radius: f.radius, entry: f.entry }, { height: fat, water }, { seed: +$('#seed').value * 31 + n });
                const fe = groundEdits({ height: fat, water }, farm.edits);
                for (const e of farm.edits) {
                    if (e.kind !== 'flatten') continue;
                    const rr = Math.hypot(e.w, e.d) / 2 + e.blend;
                    for (let j = Math.max(0, Math.floor((e.z - rr + h0) / d.cell)); j <= Math.min(d.n - 1, Math.ceil((e.z + rr + h0) / d.cell)); j++)
                        for (let i = Math.max(0, Math.floor((e.x - rr + h0) / d.cell)); i <= Math.min(d.n - 1, Math.ceil((e.x + rr + h0) / d.cell)); i++)
                            d.height[j * d.n + i] = fe.height(i * d.cell - h0, j * d.cell - h0);
                }
                farms.push({ layout: farm, edits: fe });
            });
        },
    });
    terrain.onchange = d => dress(d, t0, mine);
    eco.onchange = () => {
        // nature keeps off the town (built lots, streets) and the farms' worked land
        const taken = (x, z) => Math.hypot(x - layout.x, z - layout.z) < layout.radius * (layout.density(x, z) > .15 ? 1.15 : .6) || ground.paint(x, z)
            || farms.some(f => Math.hypot(x - f.layout.area.x, z - f.layout.area.z) < f.layout.area.radius * .9);
        wild.place(eco.batches.map(b => {
            const out = new Float32Array(b.data.length); let n = 0;
            for (let i = 0; i < b.count; i++) { if (taken(b.data[i * 8], b.data[i * 8 + 2])) continue; out.set(b.data.subarray(i * 8, i * 8 + 8), n * 8); n++; }
            return { ...b, data: out.subarray(0, n * 8), count: n };
        }));
        plant();
    };
}

function paintGround(d) {
    const n = 1024, cell = d.size / n, h0 = d.size / 2, px = new Uint8Array(n * n * 2), G = { dirt: 0, soil: 40, cobble: 170, gravel: 255 }, overlay = on('overlay');
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
        const x = (i + .5) * cell - h0, z = (j + .5) * cell - h0, k = (j * n + i) * 2;
        if (overlay) { if (layout.density(x, z) > .1) { px[k] = 255; px[k + 1] = layout.wealth(x, z) * 255; } continue; }
        let p = Math.hypot(x, z) < layout.radius * 1.3 ? ground.paint(x, z) : null;
        for (const f of farms) p = p || f.edits.paint(x, z);
        if (p && p !== 'water') { px[k] = 255; px[k + 1] = G[p]; }
    }
    terrain.material.paths({ data: px, n, size: d.size });
}

async function dress(d, t0, mine) {
    data = d;
    const t1 = performance.now();
    paintGround(d);
    eco.grow({ ...d, biomes: BIOMES, rockSlope: .55, snowHeight: 400, groundAt: (x, z) => terrain.groundAt(x, z), cities: [] });
    await kit.place([...layout.pieces, ...layout.standins]);
    const fp = fencePieces([...(window.settlementLayout?.fences ?? []), ...farms.flatMap(({ layout: f }) => f.fences.map((points, i) => ({ points, style: f.fenceStyles[i] ?? '1' })))]), fm = new Map();
    for (const p of fp) for (const kind of [p.kind, 'close']) if (!fm.has(p.style + kind)) fm.set(p.style + kind, await loadGLTF(fenceUrl('/assets/models/buildings/farm/fences', p.style, kind)).then(g => fenceModel(g.meshes.flatMap(m => m.primitives))).catch(() => null));
    const fg = fenceGeometry(fp, (st, k) => fm.get(st + k) ?? null, (x, z) => terrain.groundAt(x, z));
    const batches = new Map();
    const add = (model, kind, x, y, z, sc, yaw, sway = 0) => {
        let b = batches.get(model);
        if (!b) batches.set(model, b = { model, kind, list: [] });
        b.list.push(x, y, z, sc, -yaw, 1, sway, 0);
    };
    for (const p of layout.props) add(p.asset, KIND(p.asset), p.x, p.y, p.z, p.scale, p.yaw * Math.PI / 180, KIND(p.asset) === 'tree' ? .4 : 0);
    let rs = 7; const rand = () => (rs = (rs * 16807) % 2147483647) / 2147483647;
    const FT = ['nature/CommonTree_1', 'nature/CommonTree_2', 'nature/BirchTree_1', 'nature/Bush_1'];
    const CROP = { wheat: ['nature/Wheat'], corn: ['nature/Corn_1', 'nature/Corn_2'] };
    const g = (x, z) => terrain.groundAt(x, z);
    for (const { layout: f } of farms) {
        for (const b of f.buildings) add(`buildings/farm/${b.asset}`, 'building', b.x, g(b.x, b.z), b.z, 1, b.yaw);
        for (const p of f.props) add(p.asset.includes('/') ? p.asset : `buildings/farm/${p.asset}`, 'prop', p.x, g(p.x, p.z) + (p.lift ?? 0), p.z, p.scale, p.yaw);
        for (const t of f.trees) add(FT[Math.floor(rand() * FT.length)], 'tree', t.x, g(t.x, t.z), t.z, 2 + rand(), rand() * 6.28, .4);
        for (const [crop, xz] of cropRows(f, { wheat: [1.4, 1], corn: [1.6, 1.2] })) for (let i = 0; i < xz.length; i += 3) {
            if (rand() < .5) continue;
            const c = CROP[crop] ?? CROP.wheat, x = xz[i] + (rand() - .5) * .6, z = xz[i + 1] + (rand() - .5) * .6;
            add(c[Math.floor(rand() * c.length)], 'crop', x, g(x, z), z, crop === 'wheat' ? 1.4 : 1, rand() * 6.28, 1.5);
        }
    }
    await scatter.place([...batches.values()].map(b => ({ ...b, data: new Float32Array(b.list), count: b.list.length / 8 })));
    if (mine !== ticket) return;
    fenceGPU?.destroy?.();
    fenceGPU = fg.indices.length ? upload(gl, { positions: fg.positions, normals: fg.normals, colors: fg.colors, indices: fg.indices }) : null;
    const uses = {}; for (const l of layout.lots) uses[l.use] = (uses[l.use] ?? 0) + 1;
    stats = `${layout.size} ${layout.kind} · ${layout.streets.length} streets, ${layout.lots.length} lots\n${Object.entries(uses).map(([k, v]) => `${k} ${v}`).join(', ')}\n${layout.landmarks.map(l => l.kind).join(', ')}\n${layout.pieces.length} pieces, ${layout.yards} yards, ${layout.props.length} props, ${farms.length} farms\nterrain ${(t1 - t0) | 0} ms, dress ${(performance.now() - t1) | 0} ms`;
}

let bake = false;
function plant() {
    const d = data; if (!d) return;
    const h0 = d.size / 2;
    // grass: the biome decides; streets, squares, lots and the farms' yards say where not
    const cover = (x, z, out) => {
        eco.grassAt(x, z, out);
        if (out.density <= 0) return;
        if (Math.hypot(x, z) < layout.radius * 1.3 && ground.paint(x, z)) { out.density = 0; return; }
        for (const f of farms) if (Math.hypot(x - f.layout.area.x, z - f.layout.area.z) < f.layout.area.radius + 10) out.density *= f.edits.grass(x, z);
    };
    terrain.cover(coverMap(d.size, Math.min(2048, Math.ceil(d.size * 2)), cover));
    bake = true;
    const out = { density: 0, height: 1, dry: 0, flowers: 0 };
    grass.plant({ area: { x: -h0, z: -h0, width: d.size, depth: d.size }, seed: 1, height: (x, z) => terrain.groundAt(x, z), grow: (x, z) => terrain.coverAt(x, z, out), window: 215 });
}

for (const el of document.querySelectorAll('aside input, aside select')) if (!['grass', 'quality', 'paint', 'overlay'].includes(el.id)) el.onchange = build;
$('#overlay').onchange = () => data && paintGround(data);
$('#dice').onclick = () => { $('#seed').value = Math.floor(Math.random() * 1e6); build(); };
$('#quality').onchange = e => { for (const s of [scatter, wild]) s.set({ quality: e.target.value }); grass.set({ quality: e.target.value }); };
build();

let frames = 0, clock = 0;
demo.tick = dt => {
    frames++; clock += dt;
    if (clock < .5) return;
    $('#info').value = `${stats}\nkit ${kit.drawn} drawn, ${kit.calls} calls\n${(frames / clock).toFixed(0)} fps`;
    frames = clock = 0;
};
const I = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
demo.draw = camera => {
    const painted = on('paint');
    if (painted) paint.begin();
    renderer.begin(camera, [...renderer.light.fogColor.map(c => Math.pow(c, 1 / 2.2)), 1]);
    if (!terrain) { if (painted) paint.end(camera); return; }
    if (bake) { const a = terrain.bakeAlbedo(2048, renderer.light); if (a) { grass.ground(a); bake = false; } }
    terrain.draw(camera, renderer.light, demo.time);
    kit.draw(camera);
    if (fenceGPU) renderer.draw(fenceGPU, I);
    scatter.draw(camera, demo.time);
    wild.draw(camera, demo.time);
    if (painted) paint.end(camera);
    const e = camera.worldPosition;
    if (e) grass.follow(e.x ?? e[0], e.z ?? e[2]);
    if (on('grass')) grass.draw(camera, renderer.light, demo.time);
};
demo.look([-160, 110, 180], [0, 5, 0]);
