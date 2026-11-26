import '@polywar/viewport';
import { Renderer } from '@polywar/renderer';
import { military, militaryGround, pressMilitary } from '@polywar/military';
import { Scatter } from '@polywar/scatter';
import { Terrain, MAPS } from '@polywar/terrain';
import { linear, coverMap } from '@polywar/terrain-material';
import { Grass } from '@polywar/grass';

// one military site on a small terrain: pick the kind, the layout presses its pads into the ground
const $ = s => document.querySelector(s);
const demo = $('pw-viewport');
await demo.ready;
const layer = demo.layer;
const renderer = new Renderer(layer);
renderer.light.fogDensity = .0008;
renderer.light.fogColor = linear('#a9bfd3');
renderer.light.sunDirection = [.45, .64, .62];
Object.assign(renderer.light, { sunColor: [1, .86, .66], sunStrength: 1.3, ambient: .42, sky: [.5, .58, .72], ground: [.36, .3, .22] });

const scatter = new Scatter(renderer, (name, lod) => lod ? undefined : `/assets/models/${name}.glb`, { quality: 'medium', lods: [], distance: { building: 2000, pad: 2000, prop: 600, default: 600 } });
const grass = new Grass(layer, { settings: { density: 32, sizeScale: 2.6, softBands: .25, lod: 0, falloff: 2, distance: 200, maxTufts: 700_000 }, look: { bands: 3 }, bladeShare: .25, variation: .16, quality: 'medium' });
let terrain, layout, mg, data, stats = '', bake = false;

function settings() {
    const kind = $('#kind').value, R = +$('#radius').value;
    const size = Math.max(600, Math.ceil(R * 3 / 100) * 100 + 200);
    const base = kind === 'coast' ? MAPS.coast : MAPS.inland;
    return {
        ...base, seed: +$('#tseed').value, size, height: Math.max(1, +$('#height').value), quality: 'low', settings: { resolution: 256 },
        base: { ...(base.base ?? {}), scale: size, height: .32, octaves: 4, gain: .5, lacunarity: 2, warp: .4 },
        hills: { scale: size / 3, height: .2 },
        mountains: { coverage: 0, scale: 1400, ridge: 1000, height: 0, sharpness: 1.4, octaves: 3 },
        cities: { count: 0, radius: 40, spacing: 100, maxSlope: .12, flatten: .7, water: .4 },
    };
}

function build() {
    terrain?.destroy();
    const kind = $('#kind').value, R = +$('#radius').value;
    terrain = new Terrain(layer, settings(), {
        key: `mil-${kind}-${$('#seed').value}-${R}`, fix: d => {
            const h0 = d.size / 2, base = d.height.slice();
            const height = (x, z) => {
                const fx = Math.max(0, Math.min(d.n - 1.001, (x + h0) / d.cell)), fz = Math.max(0, Math.min(d.n - 1.001, (z + h0) / d.cell));
                const i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j, k = j * d.n + i;
                return (base[k] * (1 - u) + base[k + 1] * u) * (1 - v) + (base[k + d.n] * (1 - u) + base[k + d.n + 1] * u) * v;
            };
            const water = (x, z) => d.water?.[Math.round((z + h0) / d.cell) * d.n + Math.round((x + h0) / d.cell)] > 0;
            // coast: the dry spot nearest the middle with water 60..140 m away
            let at = { x: 0, z: 0 };
            if (kind === 'coast') {
                let best = Infinity;
                for (let z = -h0 + 80; z < h0 - 80; z += 20) for (let x = -h0 + 80; x < h0 - 80; x += 20) {
                    if (water(x, z)) continue;
                    let near = Infinity;
                    for (let k = 0; k < 16; k++) for (let r = 20; r < 160; r += 10) if (water(x + Math.cos(k / 16 * 6.28) * r, z + Math.sin(k / 16 * 6.28) * r)) { near = Math.min(near, r); break; }
                    const s = Math.abs(near - 90) + Math.hypot(x, z) * .05;
                    if (near < 160 && s < best) { best = s; at = { x, z }; }
                }
            }
            const ground = { height, water };
            layout = military({ ...at, radius: R, entry: { x: at.x, z: at.z + R + 30 } }, ground, { seed: +$('#seed').value, kind });
            mg = militaryGround(ground, layout);
            pressMilitary(d, layout, mg);
            window.militaryLayout = layout;
        },
    });
    terrain.onchange = d => dress(d);
}

async function dress(d) {
    data = d;
    const n = 1024, cell = d.size / n, h0 = d.size / 2, paint = new Uint8Array(n * n * 2), G = { dirt: 0, gravel: 255 };
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
        const p = mg.paint((i + .5) * cell - h0, (j + .5) * cell - h0);
        if (p) { paint[(j * n + i) * 2] = 255; paint[(j * n + i) * 2 + 1] = G[p]; }
    }
    terrain.material.paths({ data: paint, n, size: d.size });
    const batches = new Map();
    for (const p of layout.pieces) {
        let b = batches.get(p.asset);
        if (!b) batches.set(p.asset, b = { model: p.asset, kind: p.kind, list: [] });
        // shader yaw turns the other way
        b.list.push(p.x, p.y ?? terrain.groundAt(p.x, p.z), p.z, p.scale, -p.yaw, 1, 0, 0);
    }
    await scatter.place([...batches.values()].map(b => ({ model: b.model, kind: b.kind, data: new Float32Array(b.list), count: b.list.length / 8 })));
    stats = `${layout.kind} · ${layout.pieces.length} pieces, ${layout.pads.length} pads`;
    plant();
    const a = layout.area;
    demo.look([a.x - a.radius * .9, terrain.groundAt(a.x, a.z) + a.radius * .6, a.z + a.radius * 1.1], [a.x, terrain.groundAt(a.x, a.z), a.z]);
}

function plant() {
    const d = data; if (!d) return;
    const h0 = d.size / 2;
    terrain.cover(coverMap(d.size, 1024, (x, z, out) => { out.density = mg.grass(x, z); out.height = 1; out.dry = .2; out.flowers = 0; }));
    bake = true;
    const out = { density: 0, height: 1, dry: 0, flowers: 0 };
    grass.plant({ area: { x: -h0, z: -h0, width: d.size, depth: d.size }, seed: 1, height: (x, z) => terrain.groundAt(x, z), grow: (x, z) => terrain.coverAt(x, z, out), window: 215 });
}

// `#airfield&radius=300`: start with these
for (const [k, v] of new URLSearchParams(location.hash.slice(1))) { const el = $('#' + k) ?? (v === '' ? null : null); if (el) el.value = v; else if ($('#kind').querySelector(`option[value=${k}], option:not([value])`) && ['camp', 'airfield', 'hill', 'coast'].includes(k)) $('#kind').value = k; }
for (const el of document.querySelectorAll('aside input, aside select')) if (el.id !== 'grass') el.onchange = build;
build();

let frames = 0, clock = 0;
demo.tick = dt => {
    frames++; clock += dt;
    if (clock < .5) return;
    $('#info').value = `${stats}\n${(frames / clock).toFixed(0)} fps`;
    frames = clock = 0;
};
demo.draw = camera => {
    renderer.begin(camera, [...renderer.light.fogColor.map(c => Math.pow(c, 1 / 2.2)), 1]);
    if (!terrain) return;
    if (bake) { const a = terrain.bakeAlbedo(2048, renderer.light); if (a) { grass.ground(a); bake = false; } }
    terrain.draw(camera, renderer.light, demo.time);
    scatter.draw(camera, demo.time);
    const e = camera.worldPosition;
    if (e) grass.follow(e.x ?? e[0], e.z ?? e[2]);
    if ($('#grass').checked) grass.draw(camera, renderer.light, demo.time);
};
