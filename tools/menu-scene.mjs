// Bakes the menu background once: a 512 m low poly valley (@polywar/terrain) with a dirt road painted in,
// written as assets/menu/scene.glb (flat shaded, vertex colours) + scene.json (props, camera presets).
//   node tools/menu-scene.mjs [seed]
import fs from 'fs';
import { generate, DEFAULTS } from '../packages/world/nature/terrain/lib/bundle.js';

const seed = +(process.argv[2] ?? 7);
const SIZE = 512, GRID = 96, out = 'assets/menu';
const data = await generate({
    seed, quality: 'low', size: SIZE, height: 70, sea: 0,
    edge: { ...DEFAULTS.edge, type: 'fields', width: .1 },
    mountains: { ...DEFAULTS.mountains, coverage: 0 }, plateaus: { ...DEFAULTS.plateaus, coverage: 0 },
    base: { ...DEFAULTS.base, scale: 400 }, hills: { scale: 140, height: .25 },
    cities: { ...DEFAULTS.cities, count: 0 }, lakes: { ...DEFAULTS.lakes, depth: 999 },
    erosion: { ...DEFAULTS.erosion, enabled: false },
});
const { n, size, height } = data;
const sample = (x, z) => {
    const fx = Math.min(n - 1.001, Math.max(0, (x / size + .5) * (n - 1))), fz = Math.min(n - 1.001, Math.max(0, (z / size + .5) * (n - 1)));
    const i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j, h = (a, b) => height[b * n + a];
    return (h(i, j) * (1 - u) + h(i + 1, j) * u) * (1 - v) + (h(i, j + 1) * (1 - u) + h(i + 1, j + 1) * u) * v;
};
// lower the whole valley so the middle sits at 0
const base = sample(0, 0);
const ground = (x, z) => sample(x, z) - base;

// ---- road: a gentle S curve through the middle ----
const road = [];
for (let t = -1; t <= 1.001; t += .02) road.push([t * SIZE * .55, Math.sin(t * 2.4) * 60 + 20]);
const roadDist = (x, z) => {
    let best = 1e9;
    for (let k = 1; k < road.length; k++)
    {
        const [ax, az] = road[k - 1], [bx, bz] = road[k], dx = bx - ax, dz = bz - az;
        const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)));
        best = Math.min(best, Math.hypot(x - ax - dx * t, z - az - dz * t));
    }
    return best;
};

// ---- colours (sRGB -> linear) ----
const hex = h => [1, 3, 5].map(k => Math.pow(parseInt(h.slice(k, k + 2), 16) / 255, 2.2));
const GRASS = hex('#88a94b'), FOREST = hex('#587f3b'), DRY = hex('#a59a5a'), DIRT = hex('#8a6e4e'), ROCK = hex('#847670');
const rnd = (() => { let s = seed * 9301 + 49297; return () => (s = (s * 233280 + 49297) % 2147483647) / 2147483647; })();
const colour = (x, z, slope) => {
    if (roadDist(x, z) < 3.5) return DIRT;
    if (slope > .6) return ROCK;
    const f = (Math.sin(x * .021 + z * .013) + Math.sin(z * .031 - x * .007)) * .5;
    return f > .45 ? FOREST : f < -.55 ? DRY : GRASS;
};

// ---- flat shaded mesh ----
const pos = [], nor = [], col = [], step = SIZE / GRID;
const P = (i, j) => { const x = -SIZE / 2 + i * step, z = -SIZE / 2 + j * step; return [x, ground(x, z), z]; };
const tri = (a, b, c) => {
    const u = b.map((v, k) => v - a[k]), w = c.map((v, k) => v - a[k]);
    let nn = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
    const l = Math.hypot(...nn); nn = nn.map(v => v / l);
    if (nn[1] < 0) { nn = nn.map(v => -v); [b, c] = [c, b]; }
    const cx = (a[0] + b[0] + c[0]) / 3, cz = (a[2] + b[2] + c[2]) / 3, shade = .94 + rnd() * .1;
    const cc = colour(cx, cz, 1 - nn[1]).map(v => v * shade);
    for (const p of [a, b, c]) { pos.push(...p); nor.push(...nn); col.push(...cc, 1); }
};
for (let j = 0; j < GRID; j++) for (let i = 0; i < GRID; i++)
{
    const a = P(i, j), b = P(i + 1, j), c = P(i + 1, j + 1), d = P(i, j + 1);
    // glTF front faces are counter clockwise seen from above (+y): a, d, c
    if ((i + j) % 2) { tri(a, d, c); tri(a, c, b); } else { tri(a, d, b); tri(b, d, c); }
}

function glb() {
    const bin = [], views = [];
    let offset = 0;
    const push = (arr, comps) => { const b = Buffer.from(new Float32Array(arr).buffer); views.push({ buffer: 0, byteOffset: offset, byteLength: b.length, target: 34962 }); bin.push(b); offset += b.length; return views.length - 1; };
    const min = [0, 1, 2].map(k => Math.min(...pos.filter((_, j) => j % 3 === k))), max = [0, 1, 2].map(k => Math.max(...pos.filter((_, j) => j % 3 === k)));
    const accessors = [
        { bufferView: push(pos), componentType: 5126, count: pos.length / 3, type: 'VEC3', min, max },
        { bufferView: push(nor), componentType: 5126, count: nor.length / 3, type: 'VEC3' },
        { bufferView: push(col), componentType: 5126, count: col.length / 4, type: 'VEC4' },
    ];
    const json = {
        asset: { version: '2.0', generator: 'tools/menu-scene.mjs' }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ name: 'ground', mesh: 0 }],
        meshes: [{ primitives: [{ attributes: { POSITION: 0, NORMAL: 1, COLOR_0: 2 }, material: 0 }] }],
        materials: [{ name: 'ground', pbrMetallicRoughness: { baseColorFactor: [1, 1, 1, 1], metallicFactor: 0, roughnessFactor: 1 } }],
        accessors, bufferViews: views, buffers: [{ byteLength: offset }],
    };
    let j = Buffer.from(JSON.stringify(json)); j = Buffer.concat([j, Buffer.alloc((4 - j.length % 4) % 4, 32)]);
    const b = Buffer.concat(bin), head = Buffer.alloc(12), jh = Buffer.alloc(8), bh = Buffer.alloc(8);
    head.writeUInt32LE(0x46546C67, 0); head.writeUInt32LE(2, 4); head.writeUInt32LE(12 + 8 + j.length + 8 + b.length, 8);
    jh.writeUInt32LE(j.length, 0); jh.writeUInt32LE(0x4E4F534A, 4); bh.writeUInt32LE(b.length, 0); bh.writeUInt32LE(0x004E4942, 4);
    return Buffer.concat([head, jh, j, bh, b]);
}

// ---- props: [model url, x, z, yaw, scale, clip?] ----
const props = [];
const put = (model, x, z, yaw = 0, scale = 1, clip) => props.push({ model, at: [+x.toFixed(2), +ground(x, z).toFixed(2), +z.toFixed(2)], yaw: +yaw.toFixed(3), scale, ...(clip ? { clip } : {}) });
const N = '/assets/models/nature/';
// the camp by the road: soldier, sandbags, two tanks, a jeep
const camp = [-40, road.reduce((b, p) => Math.abs(p[0] + 40) < Math.abs(b[0] + 40) ? p : b)[1] + 14];
put('/assets/models/characters/ww2-soldier-us/model.glb', camp[0], camp[1], 2.6, 1, 'idle');
put('/assets/models/military/sandbag-wall.glb', camp[0] - 3, camp[1] + 4, .3);
put('/assets/models/military/sandbag-wall.glb', camp[0] + 3, camp[1] + 5, -.4);
put('/assets/models/vehicles/ww2-tank/model.glb', camp[0] + 14, camp[1] - 6, 1.9);
put('/assets/models/vehicles/ww2-tank/model.glb', camp[0] + 30, camp[1] - 14, 2.1);
put('/assets/models/vehicles/willys-jeep/model.glb', camp[0] - 12, camp[1] - 10, .8);
// deer in the meadow
const deer = [90, -70];
put('/assets/models/animals/ultimate/Deer.glb', deer[0], deer[1], 1.2, 1, 'Eating');
put('/assets/models/animals/ultimate/Deer.glb', deer[0] + 6, deer[1] + 4, 2.4, .9, 'Idle');
// trees: clumps off the road
const TREES = ['PineTree_1', 'PineTree_2', 'BirchTree_1', 'BirchTree_2', 'CommonTree_1', 'CommonTree_2'].filter(m => fs.existsSync(`assets/models/nature/${m}.glb`));
for (let k = 0; k < 160; k++)
{
    const cx = (rnd() - .5) * SIZE * .9, cz = (rnd() - .5) * SIZE * .9;
    if (roadDist(cx, cz) < 10 || Math.hypot(cx - camp[0], cz - camp[1]) < 30 || Math.hypot(cx - deer[0], cz - deer[1]) < 20) continue;
    const f = (Math.sin(cx * .021 + cz * .013) + Math.sin(cz * .031 - cx * .007)) * .5;
    if (f < .1 && rnd() > .25) continue;
    put(N + TREES[Math.floor(rnd() * TREES.length)] + '.glb', cx, cz, rnd() * 6.28, 2 + rnd() * 1.5);
}

// ---- camera presets: { eye, at } per key ----
const lift = (x, z, h) => +(ground(x, z) + h).toFixed(1);
const shot = (ex, ez, eh, ax, az, ah) => ({ eye: [ex, lift(ex, ez, eh), ez], at: [ax, lift(ax, az, ah), az] });
const [sx, sz] = camp, [dx, dz] = deer;
const cameras = {
    start: [shot(-230, 220, 60, 0, 0, 5), shot(230, 200, 70, -20, 10, 5), shot(-200, -220, 50, 0, 20, 0), shot(0, 250, 90, 0, -40, 0), shot(240, -150, 55, -40, 40, 5)],
    warfare: [shot(sx - 4, sz - 5, 1.7, sx, sz, 1.5), shot(sx + 5, sz + 3, 2, sx, sz, 1.3), shot(sx - 20, sz + 12, 3, sx + 14, sz - 6, 2), shot(sx + 40, sz + 10, 6, sx + 14, sz - 6, 1), shot(sx - 8, sz + 8, 1.2, sx + 30, sz - 14, 2)],
    hunt: [shot(dx - 20, dz + 14, 1.6, dx, dz, 1), shot(dx + 25, dz - 15, 3, dx, dz, 1), shot(dx - 6, dz - 12, 1.2, dx + 3, dz + 2, 1), shot(dx + 40, dz + 30, 8, dx, dz, 0), shot(dx - 50, dz, 2, dx, dz, 1)],
    explore: [shot(-240, 0, 25, 100, 0, 15), shot(0, -240, 30, 0, 100, 10), shot(200, 200, 15, -80, -80, 20), shot(-150, -150, 8, 50, 60, 10), shot(150, -230, 45, -60, 120, 5)],
};

fs.mkdirSync(out, { recursive: true });
fs.writeFileSync(`${out}/scene.glb`, glb());
fs.writeFileSync(`${out}/scene.json`, JSON.stringify({ seed, size: SIZE, road, props, cameras }));
console.log(`menu scene: ${pos.length / 9} tris, ${props.length} props, ${(fs.statSync(`${out}/scene.glb`).size / 1024).toFixed(0)} KB`);
