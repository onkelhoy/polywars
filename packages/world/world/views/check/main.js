// World checker: grows a world (code in the hash, like the world view) and lists what doesn't make sense: floating /
// buried buildings, lots on steep ground, cliffs pressed round towns, steep / wide / floating roads, road spikes, steep
// road banks, roads through walls / houses, rail towns without a station, dead ends, camps by towns, buildings in water.
// Markers in the view, counts in the panel; `window.check()` returns the counts (headless: `node tools/world-check.mjs`).
import '@polywar/viewport';
import { Renderer } from '@polywar/renderer';
import { loadNature } from '@polywar/nature-assets';
import { linear } from '@polywar/terrain-material';
import { World } from '@polywar/world';
import { buildWays } from '@polywar/ways';
import { upload } from '@papit/game-mesh';

const $ = s => document.querySelector(s);
const demo = $('pw-viewport');
await demo.ready;
const layer = demo.layer, renderer = new Renderer(layer);
renderer.light.fogDensity = .00025;
renderer.light.fogColor = linear('#a9bfd3');
renderer.light.sunDirection = [.45, .64, .62];
const nature = await loadNature();
const world = new World(layer, renderer, nature, decodeURIComponent(location.hash.slice(1)) || {}, { quality: 'low', grass: false, check: true });
window.world = world;
const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

/** [id, label, marker colour] */
const CHECKS = [
    ['floating', 'buildings floating (> .3 m under a wall)', [1, .15, .15]],
    ['castleFloat', 'castle pieces floating (lowest piece in a 3 m cell > .5 m over the ground)', [1, .4, .4]],
    ['towns', 'settlements (a count, not a problem)', [.3, .3, 1]],
    ['pressed', 'ground in towns moved > .5 m (one per 400 m²)', [.5, .5, .5]],
    ['buried', 'buildings buried (> .3 m over the floor)', [.85, .1, .55]],
    ['steepLot', 'lots / landmarks on ground > maxSlope', [1, .55, .1]],
    ['townCliff', 'cliffs round towns (> 3 m in 6 m, pressed)', [1, 0, 0]],
    ['bank', 'road banks > 35° (cut / fill made them)', [.95, .35, 0]],
    ['steepRoad', 'roads > 12% (highway / road / lane)', [1, 1, .2]],
    ['steepRail', 'rail > 3%', [.9, .9, .55]],
    ['wideRoad', 'roads wider than 9 m', [.2, .6, 1]],
    ['floatRoad', 'road slabs > 1.2 m over the ground', [.35, .85, 1]],
    ['spike', 'road spikes (flipped / sticking out)', [1, 0, 1]],
    ['wallCross', 'roads through town / castle walls', [.6, .25, 1]],
    ['houseCross', 'roads through houses', [.45, 0, .8]],
    ['noStation', 'rail towns without a station', [.2, 1, .4]],
    ['deadEnd', 'lane / trail dead ends', [.4, 1, .9]],
    ['campNearTown', 'military camps < 300 m from a town', [.65, .65, .2]],
    ['inWater', 'buildings in water', [0, .45, 1]],
];
/** landmarks that are buildings (the rest are open pads: square, park, monument, stage) */
const BUILT = new Set(['church', 'hall', 'library', 'university']);
/** cell size (m) problems of one kind are merged in */
const CELL = 12;

let items = Object.fromEntries(CHECKS.map(([id]) => [id, []])), ms = 0, done, ready = new Promise(r => done = r);
window.check = async () => { await ready; return { code: world.code, ms: Math.round(ms), counts: Object.fromEntries(CHECKS.map(([id]) => [id, items[id].length])) }; };
window.items = id => items[id];

// ---- geometry helpers ----
/** a lot rect: centre, yaw (degrees, local +Z toward (sin, cos)), w along local X, d along local Z (`@polywar/city` `rect`) */
const rect = (x, z, yaw, w, d) => { const r = yaw * Math.PI / 180, c = Math.cos(r), s = Math.sin(r); return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => [x + c * a * w / 2 + s * b * d / 2, z - s * a * w / 2 + c * b * d / 2]); };
const centroid = poly => poly.reduce((c, p) => [c[0] + p[0] / poly.length, c[1] + p[1] / poly.length], [0, 0]);
/** points along a polygon's edge every ~`step` m, pulled `inset` m toward its middle */
function edge(poly, inset = .15, step = 1) {
    const [cx, cz] = centroid(poly), out = [];
    for (let i = 0; i < poly.length; i++)
    {
        const [ax, az] = poly[i], [bx, bz] = poly[(i + 1) % poly.length], m = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / step));
        for (let k = 0; k < m; k++) { const x = ax + (bx - ax) * k / m, z = az + (bz - az) * k / m, l = Math.hypot(cx - x, cz - z) || 1; out.push([x + (cx - x) / l * inset, z + (cz - z) / l * inset]); }
    }
    return out;
}
const inside = (poly, x, z) => { let hit = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const [xi, zi] = poly[i], [xj, zj] = poly[j]; if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) hit = !hit; } return hit; };
const shrink = (poly, by) => { const [cx, cz] = centroid(poly); return poly.map(([x, z]) => { const l = Math.hypot(x - cx, z - cz) || 1; return [x - (x - cx) / l * by, z - (z - cz) / l * by]; }); };
const crosses = (a, b, c, d) => {
    const den = (b[0] - a[0]) * (d[1] - c[1]) - (b[1] - a[1]) * (d[0] - c[0]);
    if (Math.abs(den) < 1e-9) return null;
    const s = ((c[0] - a[0]) * (d[1] - c[1]) - (c[1] - a[1]) * (d[0] - c[0])) / den, t = ((c[0] - a[0]) * (b[1] - a[1]) - (c[1] - a[1]) * (b[0] - a[0])) / den;
    return s >= 0 && s <= 1 && t >= 0 && t <= 1 ? [a[0] + (b[0] - a[0]) * s, a[1] + (b[1] - a[1]) * s] : null;
};
/** items in buckets of `c` metres */
class Buckets {
    constructor(c = 32) { this.c = c; this.map = new Map(); }
    key(i, j) { return (i + 4096) * 8192 + j + 4096; }
    add(item, x0, z0, x1, z1) { for (let j = Math.floor(z0 / this.c); j <= Math.floor(z1 / this.c); j++) for (let i = Math.floor(x0 / this.c); i <= Math.floor(x1 / this.c); i++) { const k = this.key(i, j); (this.map.get(k) ?? this.map.set(k, []).get(k)).push(item); } }
    near(x, z) { return this.map.get(this.key(Math.floor(x / this.c), Math.floor(z / this.c))) ?? []; }
}

function run() {
    const t0 = performance.now(), d = world.terrain.data, n = d.n, size = d.size, h0 = size / 2, cell = size / (n - 1);
    items = Object.fromEntries(CHECKS.map(([id]) => [id, []]));
    const H = (x, z) => world.terrain.groundAt(x, z);
    const grid = a => (x, z) => {
        const fx = Math.max(0, Math.min(n - 1.001, (x + h0) / cell)), fz = Math.max(0, Math.min(n - 1.001, (z + h0) / cell));
        const i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j, k = j * n + i;
        return (a[k] * (1 - u) + a[k + 1] * u) * (1 - v) + (a[k + n] * (1 - u) + a[k + n + 1] * u) * v;
    };
    const N = world.natural ? grid(world.natural) : H, U = world.unpressed ? grid(world.unpressed) : H;
    const wet = (x, z) => { const i = Math.round((x + h0) / cell), j = Math.round((z + h0) / cell); return i >= 0 && j >= 0 && i < n && j < n && d.water[j * n + i] > 0; };
    const add = (id, x, z, note, score = 1) => items[id].push({ x, y: H(x, z), z, note, score });
    /** one item per CELL m cell (the worst `score` kept) */
    const merged = () => { const m = new Map(); return { put(x, z, note, score) { const k = `${Math.floor(x / CELL)},${Math.floor(z / CELL)}`, o = m.get(k); if (!o || score > o.score) m.set(k, { x, z, note, score }); }, flush(id) { for (const o of m.values()) add(id, o.x, o.z, o.note, o.score); } }; };

    // ---- buildings: houses (lots), landmarks, farm buildings ----
    const buildings = [];
    for (const s of world.settlements)
    {
        const slope = s.layout.kind === 'hill' ? .34 : .28;
        for (const c of s.layout.cities)
        {
            for (const l of c.lots) buildings.push({ what: l.use, poly: rect(l.x, l.z, l.yaw, l.w, l.d), y: l.y, slope, solid: true });
            for (const m of c.landmarks) if (m.poly && m.kind !== 'square') buildings.push({ what: m.kind, poly: m.poly, y: m.y, slope, solid: BUILT.has(m.kind), landmark: true });
        }
    }
    for (const f of world.farms) for (const b of f.layout.buildings)
    {
        // farm buildings stand on the ground at their centre: a circle under them
        const r = Math.max(1, Math.min(b.w, b.d) / 2 - .2), poly = Array.from({ length: 12 }, (_, k) => [b.x + Math.cos(k / 12 * 6.283) * r, b.z + Math.sin(k / 12 * 6.283) * r]);
        buildings.push({ what: 'farm ' + b.asset.split('/').pop(), poly, y: H(b.x, b.z), slope: .28, solid: true, farm: true });
    }
    // a wall point inside a neighbouring building (party walls of row houses) is hidden: not counted
    const near = new Buckets(16);
    for (const b of buildings) if (b.solid) { b.grown = shrink(b.poly, -.6); let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity; for (const [x, z] of b.grown) { x0 = Math.min(x0, x); z0 = Math.min(z0, z); x1 = Math.max(x1, x); z1 = Math.max(z1, z); } near.add(b, x0, z0, x1, z1); }
    const hidden = (b, x, z) => near.near(x, z).some(o => o !== b && inside(o.grown, x, z));
    for (const b of buildings)
    {
        const pts = edge(b.poly).filter(([x, z]) => !hidden(b, x, z)), [cx, cz] = centroid(b.poly);
        if (!pts.length) continue;
        if (b.solid)
        {
            let lo = Infinity, hi = -Infinity, loAt = null, hiAt = null;
            for (const [x, z] of pts) { const e = H(x, z) - b.y; if (e < lo) { lo = e; loAt = [x, z]; } if (e > hi) { hi = e; hiAt = [x, z]; } }
            if (lo < -.3) add('floating', loAt[0], loAt[1], `${b.what}: ${(-lo).toFixed(2)} m gap`, -lo);
            if (hi > .3) add('buried', hiAt[0], hiAt[1], `${b.what}: ${hi.toFixed(2)} m over the floor`, hi);
            if (pts.some(([x, z]) => wet(x, z))) add('inWater', cx, cz, b.what);
        }
        if (!b.farm)
        {
            let lo = Infinity, hi = -Infinity, span = 0;
            for (const [x, z] of pts) { const y = U(x, z); lo = Math.min(lo, y); hi = Math.max(hi, y); }
            for (const p of b.poly) for (const q of b.poly) span = Math.max(span, Math.hypot(p[0] - q[0], p[1] - q[1]));
            if (hi - lo > b.slope * span / Math.SQRT2 + .4) add('steepLot', cx, cz, `${b.what}: ${(hi - lo).toFixed(1)} m rise over ${(span / Math.SQRT2).toFixed(0)} m`, (hi - lo) / span);
        }
    }
    for (const s of world.settlements) add('towns', s.x, s.z, s.layout.kind);
    // castle pieces: the lowest piece per 3 m cell stands on the ground
    for (const s of world.settlements) if (s.layout.castle)
    {
        const low = new Map();
        for (const p of s.layout.castle.pieces) { const x = p.matrix[12], y = p.matrix[13], z = p.matrix[14], k = `${Math.floor(x / 3)},${Math.floor(z / 3)}`, o = low.get(k); if (!o || y < o[1]) low.set(k, [x, y, z, p.piece]); }
        for (const [x, y, z, piece] of low.values()) { const gap = y - H(x, z); if (gap > .5) add('castleFloat', x, z, `${piece}: ${gap.toFixed(1)} m gap`, gap); }
    }
    if (world.unpressed) { const u = world.unpressed, g = d.height, step = Math.max(1, Math.round(20 / cell)); for (let j = 0; j < n; j += step) for (let i = 0; i < n; i += step) { const k = j * n + i; const px = i * cell - d.size / 2, pz = j * cell - d.size / 2; if (Math.abs(g[k] - u[k]) > .5 && world.settlements.some(s => Math.hypot(s.x - px, s.z - pz) < s.radius * 1.3 + 10)) add('pressed', i * cell - d.size / 2, j * cell - d.size / 2, `${(g[k] - u[k]).toFixed(1)} m`, Math.abs(g[k] - u[k])); } }
    for (const m of world.military) for (const p of m.layout.pieces) if (p.kind !== 'prop' && wet(p.x, p.z)) add('inWater', p.x, p.z, `military ${p.asset.split('/').pop()}`);

    // ---- cliffs the towns pressed in: > 3 m between nodes 6 m apart, where the press moved the ground ----
    if (world.unpressed)
    {
        const u = world.unpressed, g = d.height, k2 = Math.max(1, Math.round(6 / cell));
        for (const s of world.settlements)
        {
            const m = merged(), R = s.radius * 1.3 + 10 + 60;
            for (let j = Math.max(0, Math.floor((s.z - R + h0) / cell)); j <= Math.min(n - 1 - k2, Math.ceil((s.z + R + h0) / cell)); j++)
                for (let i = Math.max(0, Math.floor((s.x - R + h0) / cell)); i <= Math.min(n - 1 - k2, Math.ceil((s.x + R + h0) / cell)); i++)
                {
                    const x = i * cell - h0, z = j * cell - h0, k = j * n + i;
                    if (Math.hypot(x - s.x, z - s.z) > R || d.water[k]) continue;
                    for (const o of [k2, k2 * n])
                    {
                        const q = k + o, step = Math.abs(g[k] - g[q]);
                        if (d.water[q] || step <= 3) continue;
                        // only steps the press made (or made steeper by > 1 m): natural slopes are not the town's fault
                        if (step - Math.abs(u[k] - u[q]) < 1) continue;
                        // the seal's own banks (water levels) where no press moved the ground are hydrology, not the town
                        if (world.unsealed && Math.abs(world.unsealed[k] - u[k]) < .5 && Math.abs(world.unsealed[q] - u[q]) < .5) continue;
                        m.put(x, z, `${step.toFixed(1)} m in ${(k2 * cell).toFixed(0)} m (${s.layout.kind})`, step);
                    }
                }
            m.flush('townCliff');
        }
    }

    // ---- roads ----
    const net = world.roads.roads?.network ?? { roads: [], junctions: [] };
    const kindAt = (r, i) => r.spans.find(s => i >= s.from && i < s.to)?.kind ?? 'ground';
    const MESH = { highway: true, road: true };
    const mouths = world.structures.filter(s => s.kind === 'portal');
    const nearMouth = (x, z, r = 16) => mouths.some(m => Math.hypot(m.x - x, m.z - z) < r);
    const banks = merged(), floats = merged();
    for (const r of net.roads)
    {
        const P = r.points, last = P.length - 1;
        const ground = i => (i < last && kindAt(r, i) === 'ground') || (i > 0 && kindAt(r, i - 1) === 'ground');
        // the height a wheel rolls on: mesh roads on their bed (lifted onto the ground where it is higher), painted ways on the ground
        const top = P.map((p, i) => !ground(i) ? p[1] : !MESH[r.class] && r.class !== 'rail' ? H(p[0], p[2]) : nearMouth(p[0], p[2]) ? p[1] : Math.max(p[1], H(p[0], p[2])));
        // steep: grade over two steps (~8 m), runs of steep points are one problem
        const max = r.class === 'rail' ? .03 : r.class === 'path' ? Infinity : .12;
        let run = null;
        const close = () => { if (run) add(r.class === 'rail' ? 'steepRail' : 'steepRoad', run.x, run.z, `${r.class} ${(run.g * 100).toFixed(0)}% over ${run.len.toFixed(0)} m`, run.g); run = null; };
        for (let i = 0; i + 2 <= last; i++)
        {
            const a = P[i], b = P[i + 2], L = Math.hypot(b[0] - a[0], b[2] - a[2]), g = L > 1 ? Math.abs(top[i + 2] - top[i]) / L : 0;
            if (g > max) { if (!run) run = { x: P[i + 1][0], z: P[i + 1][2], g, len: 0 }; run.len += L / 2; if (g > run.g) { run.g = g; run.x = P[i + 1][0]; run.z = P[i + 1][2]; } }
            else close();
        }
        close();
        if (r.width > 9) { const p = P[last >> 1]; add('wideRoad', p[0], p[2], `${r.class} ${r.width} m`, r.width); }
        for (let i = 0; i <= last; i++)
        {
            if (!ground(i)) continue;
            const p = P[i], gy = H(p[0], p[2]);
            if (MESH[r.class] && p[1] - gy > 1.2 && !nearMouth(p[0], p[2])) floats.put(p[0], p[2], `${r.class} ${(p[1] - gy).toFixed(1)} m over the ground`, p[1] - gy);
            // banks: across the way, 1 m steps out to 12 m past the edge; steeper than 35° where the carve / press moved the ground
            if (i % 2) continue;
            const a = P[Math.max(0, i - 1)], b = P[Math.min(last, i + 1)], l = Math.hypot(b[0] - a[0], b[2] - a[2]) || 1, nx = -(b[2] - a[2]) / l, nz = (b[0] - a[0]) / l;
            for (const side of [1, -1])
            {
                let worst = 0, wx = 0, wz = 0;
                for (let t = r.width / 2 + .5; t < r.width / 2 + 12.5; t++)
                {
                    const x0 = p[0] + nx * side * t, z0 = p[2] + nz * side * t, x1 = x0 + nx * side, z1 = z0 + nz * side;
                    const y0 = H(x0, z0), y1 = H(x1, z1), s = Math.abs(y1 - y0);
                    if (s > worst && (Math.abs(y0 - N(x0, z0)) > .5 || Math.abs(y1 - N(x1, z1)) > .5)) { worst = s; wx = x1; wz = z1; }
                }
                if (worst > .73) banks.put(wx, wz, `${r.class} bank ${(Math.atan(worst) * 57.3).toFixed(0)}°`, worst);
            }
        }
    }
    banks.flush('bank'); floats.flush('floatRoad');

    // ---- spikes: road surface / junction pad triangles facing down, or with a corner far off every way ----
    {
        const parts = [], roads = world.roads.roads, spikes = merged();
        if (roads) buildWays({ roads: net.roads, junctions: net.junctions, ground: H, parts });
        const off = (x, z, J) => {
            const q = roads.nearest(x, z, 40);
            if (q && q.distance < q.road.width / 2 * 1.4 + 1) return 0;
            if (J && Math.hypot(x - J.x, z - J.z) < J.reach) return 0;
            return q ? q.distance - q.road.width / 2 : 40;
        };
        for (const part of parts)
        {
            if (part.kind !== 'surface' && part.kind !== 'pad') continue;
            let J = null;
            if (part.kind === 'pad')
            {
                const j = net.junctions.find(j => j.id === part.id);
                // a pad reaches its widest arm + a corner radius out (`@polywar/ways` junctionPads)
                J = j && { x: j.x, z: j.z, reach: Math.max(...j.roads.map(a => (net.roads[a.road]?.width ?? 4) / 2)) + ({ highway: 9, road: 6, lane: 4, path: 1.5 }[j.roads.reduce((b, a) => (RANK[a.class] ?? 0) > (RANK[b.class] ?? 0) ? a : b).class] ?? 6) * .8 + 1 };
            }
            const p = part.mesh.positions;
            for (let t = 0; t + 9 <= p.length; t += 9)
            {
                const ux = p[t + 3] - p[t], uy = p[t + 4] - p[t + 1], uz = p[t + 5] - p[t + 2], wx = p[t + 6] - p[t], wy = p[t + 7] - p[t + 1], wz = p[t + 8] - p[t + 2];
                const nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx, l = Math.hypot(nx, ny, nz);
                if (l < 1e-6) continue;
                const cx = (p[t] + p[t + 3] + p[t + 6]) / 3, cz = (p[t + 2] + p[t + 5] + p[t + 8]) / 3;
                if (ny / l < -.05) { spikes.put(cx, cz, `${part.kind} triangle faces down`, 1 - ny / l); continue; }
                let worst = 0, at = null;
                for (let v = 0; v < 9; v += 3) { const e = off(p[t + v], p[t + v + 2], J); if (e > worst) { worst = e; at = [p[t + v], p[t + v + 2]]; } }
                if (at) spikes.put(at[0], at[1], `${part.kind} corner ${worst.toFixed(1)} m off the way`, worst);
            }
        }
        spikes.flush('spike');
    }

    // ---- roads through walls (city rings, castle outlines; gates open) and houses ----
    {
        const walls = new Buckets(32), solids = new Buckets(16);
        for (const s of world.settlements)
        {
            for (const c of s.layout.cities) for (const w of c.walls) for (let i = 0; i < w.line.length; i++)
            {
                if (w.gates.includes(i)) continue;
                const a = w.line[i], b = w.line[(i + 1) % w.line.length];
                walls.add([a, b], Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1]));
            }
            const cs = s.layout.castle;
            if (cs) for (let i = 0; i < cs.outline.length; i++)
            {
                const a = cs.outline[i], b = cs.outline[(i + 1) % cs.outline.length], mx = (a[0] + b[0]) / 2, mz = (a[1] + b[1]) / 2;
                if (cs.gates.some(g => Math.hypot(g.x - mx, g.z - mz) < 8)) continue;
                walls.add([a, b], Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1]));
            }
        }
        for (const b of buildings) if (b.solid && !b.farm) { const poly = shrink(b.poly, .3); let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity; for (const [x, z] of poly) { x0 = Math.min(x0, x); z0 = Math.min(z0, z); x1 = Math.max(x1, x); z1 = Math.max(z1, z); } solids.add({ b, poly }, x0, z0, x1, z1); }
        const hitWall = new Set(), hitHouse = new Set();
        for (const r of net.roads)
        {
            const P = r.points;
            for (let i = 0; i + 1 < P.length; i++)
            {
                if (kindAt(r, i) !== 'ground') continue;
                const a = [P[i][0], P[i][2]], b = [P[i + 1][0], P[i + 1][2]];
                const seen = new Set();
                for (const [x, z] of [a, b]) for (const w of walls.near(x, z))
                {
                    if (seen.has(w)) continue;
                    seen.add(w);
                    const at = crosses(a, b, w[0], w[1]);
                    const key = at && `${r.id}:${Math.round(at[0] / 8)},${Math.round(at[1] / 8)}`;
                    if (at && !hitWall.has(key)) { hitWall.add(key); add('wallCross', at[0], at[1], `${r.class} through a wall`); }
                }
                // the strip (centre + both edges) every ~1.5 m against house footprints
                const L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, nx = -(b[1] - a[1]) / L, nz = (b[0] - a[0]) / L, e = Math.max(0, r.width / 2 - .3);
                for (let s = 0; s < L; s += 1.5) for (const o of [0, e, -e])
                {
                    const x = a[0] + (b[0] - a[0]) * s / L + nx * o, z = a[1] + (b[1] - a[1]) * s / L + nz * o;
                    for (const h of solids.near(x, z))
                    {
                        const key = r.id + ':' + buildings.indexOf(h.b);
                        if (hitHouse.has(key) || !inside(h.poly, x, z)) continue;
                        hitHouse.add(key); add('houseCross', x, z, `${r.class} through ${h.b.what}`);
                    }
                }
            }
        }
    }

    // ---- rail towns without a station, dead ends ----
    {
        const degree = new Map();
        for (const r of net.roads) for (const j of [r.from, r.to]) degree.set(j, (degree.get(j) ?? 0) + 1);
        const stations = [...world.structures, ...world.placements.all()].filter(s => String(s.kind).startsWith('station'));
        const byId = new Map(net.junctions.map(j => [j.id, j]));
        for (const j of net.junctions)
            if (j.site !== undefined && net.roads.some(r => r.class === 'rail' && (r.from === j.id || r.to === j.id)) && !stations.some(s => Math.hypot(s.x - j.x, s.z - j.z) < 200))
                add('noStation', j.x, j.z, `site ${j.site}`);
        // a site that should have something built (town, village, farm) but has nothing: ways there lead nowhere
        const sites = new Map(world.roads.sites.map(s => [s.id, s]));
        const built = s => s.kind === 'farm' ? world.farms.some(f => Math.hypot(f.layout.area.x - s.x, f.layout.area.z - s.z) < f.layout.area.radius + 40)
            : s.kind === 'city' || s.kind === 'village' ? world.settlements.some(c => Math.hypot(c.x - s.x, c.z - s.z) < c.radius * 1.3 + 60) : true;
        for (const r of net.roads)
        {
            if (r.class !== 'lane' && r.class !== 'path') continue;
            for (const id of [r.from, r.to])
            {
                const j = byId.get(id);
                if (!j) continue;
                const site = j.site !== undefined ? sites.get(j.site) : undefined;
                if (degree.get(id) === 1 && !site) add('deadEnd', j.x, j.z, `${r.class} ends in nothing`);
                else if (site && !built(site)) add('deadEnd', j.x, j.z, `${r.class} to an empty ${site.kind} site`);
            }
        }
    }

    // ---- camps by towns ----
    for (const m of world.military)
    {
        if (m.layout.kind !== 'camp') continue;
        const a = m.layout.area, near = Math.min(...world.settlements.map(s => Math.hypot(s.x - a.x, s.z - a.z) - s.radius * 1.3));
        if (near < 300) add('campNearTown', a.x, a.z, `${near.toFixed(0)} m from a town`, 300 - near);
    }

    for (const list of Object.values(items)) list.sort((a, b) => b.score - a.score);
    ms = performance.now() - t0;
    markers();
    panel();
}

// ---- markers: a pole + a ring per problem, coloured by check ----
let markerMesh;
function markers() {
    markerMesh?.destroy?.();
    markerMesh = undefined;
    const pos = [], col = [];
    for (const [id, , c] of CHECKS) for (const it of items[id])
    {
        pos.push(it.x, it.y, it.z, it.x, it.y + 30, it.z); col.push(...c, 1, ...c, 1);
        for (let k = 0; k < 10; k++)
        {
            const a = k / 10 * Math.PI * 2, b = (k + 1) / 10 * Math.PI * 2;
            pos.push(it.x + Math.cos(a) * 3, it.y + .6, it.z + Math.sin(a) * 3, it.x + Math.cos(b) * 3, it.y + .6, it.z + Math.sin(b) * 3); col.push(...c, 1, ...c, 1);
        }
    }
    if (!pos.length) return;
    const positions = new Float32Array(pos), normals = new Float32Array(pos.length), h = world.terrain.data.size;
    for (let i = 1; i < normals.length; i += 3) normals[i] = 1;
    markerMesh = upload(layer.gl, { positions, normals, colors: new Float32Array(col), bounds: { min: { x: -h, y: -h, z: -h }, max: { x: h, y: h, z: h }, radius: h * 2 } });
}

// ---- panel ----
const cursor = {};
let current = null;
const RANK = { path: 1, lane: 2, road: 3, highway: 4, rail: 0 };
function panel() {
    const s = world.settlements, net = world.roads.roads?.network;
    $('#info').value = `${world.code}\n${s.length} towns (${s.map(c => c.layout.kind).join(', ')}) · ${world.farms.length} farms · ${world.military.length} military\n${net?.roads.length ?? 0} ways · checked in ${ms.toFixed(0)} ms`;
    $('#list').replaceChildren(...CHECKS.map(([id, label, c]) => {
        const b = document.createElement('button'), count = items[id].length;
        b.innerHTML = `<i style="background: rgb(${c.map(v => v * 255).join(',')})"></i><span>${label}</span><b>${count}</b>`;
        b.classList.toggle('zero', !count);
        b.onclick = () => { if (!count) return; cursor[id] = ((cursor[id] ?? -1) + 1) % count; go(items[id][cursor[id]], `${label}: ${cursor[id] + 1} / ${count}`); };
        return b;
    }));
}
function go(it, title) {
    current = it;
    $('#item').value = `${title}\n${it.note}\nat ${it.x.toFixed(0)} ${it.z.toFixed(0)} (y ${it.y.toFixed(1)})`;
    demo.look([it.x + 40, it.y + 45, it.z + 40], [it.x, it.y, it.z]);
}
const size = () => world.terrain.data?.size ?? world.terrain.options.size;
$('#overview').onclick = () => demo.look([size() * .45, size() * .5, size() * .7], [0, 0, 0]);
$('#top').onclick = () => { if (current) demo.look([current.x, current.y + 220, current.z + .01], [current.x, current.y, current.z]); };
$('#side').onclick = () => { if (current) demo.look([current.x + 90, current.y + 20, current.z + 10], [current.x, current.y, current.z]); };
$('#markers').onchange = () => { };
$('#props').onchange = () => world.setView({ props: $('#props').checked });
$('#menu').onclick = () => document.body.classList.toggle('folded');
$('#code').value = world.code;
$('#apply').onclick = () => { location.hash = $('#code').value; location.reload(); };
$('#go-seed').onclick = () => { world.terrain.set({ seed: Math.max(0, Math.floor(+$('#seed').value)) }); };

let first = true;
world.onchange = () => {
    run();
    $('#code').value = world.code; $('#seed').value = world.terrain.seed;
    history.replaceState(null, '', '#' + world.code);
    if (first) { first = false; $('#overview').onclick(); }
    window.checked = true;
    done();
};
world.terrain.onprogress = p => { $('#info').value = `terrain · ${p.stage} ${(p.done * 100).toFixed(0)}%`; };

demo.draw = camera => {
    renderer.begin(camera, [...renderer.light.fogColor.map(c => Math.pow(c, 1 / 2.2)), 1]);
    world.draw(camera, renderer.light, demo.time);
    if (markerMesh && $('#markers').checked) renderer.draw(markerMesh, IDENTITY, { unlit: true }, renderer.gl.LINES);
    renderer.reset();
};
