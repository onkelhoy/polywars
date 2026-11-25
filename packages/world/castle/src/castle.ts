import { IrregularGrid } from "@papit/irregular-grid";
import { Random } from "@papit/random";
import { BAKED, DEFAULTS as HOUSE, building } from "@polywar/building-builder";
import { C, D, F, KITS, N, V } from "./kit";
import { distance, facing, inside, mul, place } from "./math";
import type { CastleArea, CastleCell, CastleEdit, CastleLayout, CastleOptions, CastleStyle, CellUse, Ground, Line, Placement } from "./types";
import { walls } from "./walls";

export const CASTLE_STYLES = ["stone", "gothic", "ruin", "random"] as const;
export const DEFAULTS: CastleOptions = {
    seed: 1, style: "random", cell: 9, step: 7, towerEvery: 4, wobble: .5, houses: [3, 6],
    moat: true, inner: true, stables: true, training: true, artillery: true, garden: true, market: true, banners: true,
};

const VILLAGE = "buildings/modular-village/";
const villagePiece = (p: string) => BAKED.has(p) ? `${VILLAGE}baked/${p}/model` : VILLAGE + p;

/**
 * A castle on a ground area: smooth wobbly wall ring (towers on the sharp corners, gate toward the entry),
 * moat + drawbridge, keep on the highest spot (inner wall round it), road gate -> keep,
 * and an irregular grid inside: a few houses on the road, stables along the wall, market by the gate,
 * training yard, artillery on the wall, garden, open yard with a well.
 * Pieces are asset paths under `assets/models`; `castleGround` applies the edits to the ground.
 */
export function castle(area: CastleArea, ground: Ground, options: Partial<CastleOptions> = {}): CastleLayout {
    const o = { ...DEFAULTS, ...options };
    const rng = new Random(o.seed);
    const style: CastleStyle = o.style === "random" ? rng.fork("style").pick(["stone", "gothic", "ruin"] as const)! : o.style;
    const kit = KITS[style], S = kit.outer.scale;
    const pieces: Placement[] = [], edits: CastleEdit[] = [];
    const put = (piece: string, x: number, y: number, z: number, deg = 0, sx = 1, sy = sx, sz = sx) => pieces.push({ piece, matrix: place(x, y, z, deg, sx, sy, sz) });

    // ---- outline: ccw ring, radius wobbled by a few slow waves ----
    const R = area.radius, n = Math.max(8, Math.round(2 * Math.PI * R / o.step)), wr = rng.fork("outline");
    const waves = [2, 3, 5].map(k => ({ k, p: wr.float(0, 7), a: wr.float(.4, 1) / k }));
    const outline: Line = [];
    for (let i = 0; i < n; i++)
    {
        const t = i / n * Math.PI * 2;
        let r = 1;
        for (const w of waves) r += Math.sin(t * w.k + w.p) * w.a * o.wobble * .25;
        outline.push([area.x + Math.cos(t) * R * r, area.z + Math.sin(t) * R * r]);
    }
    // gate: segment facing the entry
    const ex = area.entry ? area.entry.x - area.x : 0, ez = area.entry ? area.entry.z - area.z : 1;
    let gate = 0, best = -Infinity;
    for (let i = 0; i < n; i++)
    {
        const [ax, az] = outline[i], [bx, bz] = outline[(i + 1) % n], mx = (ax + bx) / 2 - area.x, mz = (az + bz) / 2 - area.z;
        const d = (mx * ex + mz * ez) / Math.hypot(mx, mz);
        if (d > best) { best = d; gate = i; }
    }
    // towers: gate pair, sharp corners, every `towerEvery`, never two side by side (except the gate)
    const towers = new Set<number>([gate, (gate + 1) % n]);
    const turn = (i: number) => {
        const a = outline[(i + n - 1) % n], b = outline[i], c = outline[(i + 1) % n];
        const d1 = Math.atan2(b[1] - a[1], b[0] - a[0]), d2 = Math.atan2(c[1] - b[1], c[0] - b[0]);
        return Math.abs(((d2 - d1 + 3 * Math.PI) % (2 * Math.PI)) - Math.PI);
    };
    for (let k = 0; k < n; k++)
    {
        const i = (gate + 1 + k) % n;
        if (towers.has(i) || towers.has((i + n - 1) % n) || towers.has((i + 1) % n)) continue;
        let since = 0;
        while (since < n && !towers.has((i + n - 1 - since) % n)) since++;
        if (turn(i) > .45 || since + 1 >= o.towerEvery) towers.add(i);
    }
    const ring = walls(outline, ground, kit.outer, { towers, gates: new Set([gate]), closed: true }, rng.fork("walls"));
    pieces.push(...ring.pieces);

    const [gax, gaz] = outline[gate], [gbx, gbz] = outline[(gate + 1) % n];
    const gx = (gax + gbx) / 2, gz = (gaz + gbz) / 2, gl = Math.hypot(gbx - gax, gbz - gaz);
    const gnx = (gbz - gaz) / gl, gnz = -(gbx - gax) / gl; // outward
    const gates = [{ x: gx, z: gz, yaw: facing(gnx, gnz) }];

    // ---- moat + drawbridge, road out of the gate ----
    const out = (k: number) => outline.map(([x, z]) => { const dx = x - area.x, dz = z - area.z, l = Math.hypot(dx, dz); return [x + dx / l * k, z + dz / l * k] as [number, number]; });
    if (o.moat)
    {
        edits.push({ kind: "moat", line: out(5), width: 4, depth: 2.2 });
        put(C + "Bridge", gx + gnx * .4, ground.height(gx, gz) - .1, gz + gnz * .4, facing(gnx, gnz), S * 1.1, S, 7.5 / .9);
    }
    const roadOut: Line = [[gx, gz], [gx + gnx * 22, gz + gnz * 22]];
    edits.push({ kind: "paint", poly: strip(roadOut, 3), paint: "dirt" });

    // ---- grid inside ----
    const size = o.cell * 2, g = IrregularGrid.hex({ radius: Math.ceil(R * 1.4 / size) + 1, seed: rng.fork("grid").uint(), size });
    const cells: CastleCell[] = [];
    const index = new Map<number, number>();
    for (let c = 0; c < g.cellCount; c++)
    {
        const corners: Line = [...g.cornersOf(c)].map(v => [area.x + g.positions[v * 2], area.z + g.positions[v * 2 + 1]]);
        if (!corners.every(([x, z]) => inside(outline, x, z) && distance(outline, x, z) > 2.5)) continue;
        const ct = g.center(c), x = area.x + ct.x, z = area.z + ct.y;
        index.set(c, cells.length);
        cells.push({ id: c, corners, x, z, y: ground.height(x, z), use: "yard", edge: corners.some(([cx, cz]) => distance(outline, cx, cz) < 6) });
    }
    const near = (c: CastleCell) => [...g.neighboursOf(c.id)].filter(i => i >= 0 && index.has(i)).map(i => cells[index.get(i)!]);
    const free = (c: CastleCell) => c.use === "yard";
    const flatten = (c: CastleCell, y = c.y) => { c.y = y; edits.push({ kind: "flatten", poly: c.corners, y, blend: 3 }); };
    const h = (x: number, z: number) => {
        for (const c of cells) if (c.use !== "yard" && c.use !== "garden" && inside(c.corners, x, z)) return c.y;
        return ground.height(x, z);
    };

    if (!cells.length) return { seed: o.seed, style, outline, gates, cells, pieces, edits };

    // keep: highest inner cell (away from the wall when possible)
    const inner = cells.filter(c => !c.edge);
    const keep = (inner.length ? inner : cells).reduce((a, b) => b.y > a.y ? b : a);
    keep.use = "keep";
    flatten(keep);
    put(kit.keep, keep.x, keep.y - .2, keep.z, facing(gx - keep.x, gz - keep.z), S * 1.7);
    edits.push({ kind: "paint", poly: keep.corners, paint: "cobble" });

    // road gate -> keep (breadth first over cells)
    const start = cells.reduce((a, b) => Math.hypot(b.x - gx, b.z - gz) < Math.hypot(a.x - gx, a.z - gz) ? b : a);
    const from = new Map<CastleCell, CastleCell | null>([[start, null]]), queue = [start];
    while (queue.length) { const c = queue.shift()!; if (c === keep) break; for (const m of near(c)) if (!from.has(m)) { from.set(m, c); queue.push(m); } }
    const road: CastleCell[] = [];
    for (let c: CastleCell | null | undefined = from.has(keep) ? from.get(keep) : null; c; c = from.get(c)) road.unshift(c);
    const roadLine: Line = [[gx, gz], ...road.map(c => [c.x, c.z] as [number, number]), [keep.x, keep.z]];
    for (const c of road) c.use = "road";
    edits.push({ kind: "paint", poly: strip(roadLine, 3.2), paint: "cobble" });

    // inner wall round the keep
    if (o.inner && inner.length && distance(outline, keep.x, keep.z) > o.cell * 1.6)
    {
        const r = o.cell * .95, m = 8, ir = rng.fork("inner");
        const kd = facing(gx - keep.x, gz - keep.z) * Math.PI / 180;
        const line: Line = [];
        // ccw, first segment centred toward the gate
        for (let i = 0; i < m; i++) { const t = Math.PI / 2 - kd - Math.PI / m + i * 2 * Math.PI / m + Math.PI; line.push([keep.x + Math.cos(t) * r, keep.z + Math.sin(t) * r]); }
        // pick the segment whose middle faces the gate
        let ig = 0, ib = -Infinity;
        for (let i = 0; i < m; i++) { const mx = (line[i][0] + line[(i + 1) % m][0]) / 2 - keep.x, mz = (line[i][1] + line[(i + 1) % m][1]) / 2 - keep.z, d = mx * (gx - keep.x) + mz * (gz - keep.z); if (d > ib) { ib = d; ig = i; } }
        const it = new Set([0, 2, 4, 6]);
        const iw = walls(line, { height: () => keep.y }, kit.inner, { towers: it, gates: new Set([ig]), closed: true }, ir);
        pieces.push(...iw.pieces);
        for (const c of near(keep)) if (free(c) && inside(line, c.x, c.z)) { c.use = "keep"; flatten(c, keep.y); }
    }

    // ---- uses ----
    const ur = rng.fork("uses");
    const byGate = (list: CastleCell[]) => list.sort((a, b) => Math.hypot(a.x - gx, a.z - gz) - Math.hypot(b.x - gx, b.z - gz));
    if (o.market) for (const c of byGate(cells.filter(c => free(c) && near(c).some(m => m.use === "road"))).slice(0, 2)) c.use = "market";
    if (o.stables) { const c = byGate(cells.filter(c => free(c) && c.edge))[ur.int(0, 3)]; if (c) c.use = "stables"; }
    const want = ur.int(o.houses[0], o.houses[1] + 1);
    for (const c of ur.shuffle(cells.filter(c => free(c) && near(c).some(m => m.use === "road" || m.use === "keep"))).slice(0, want)) c.use = "house";
    if (o.artillery) for (const c of byGate(cells.filter(c => free(c) && c.edge)).reverse().slice(0, 2)) c.use = "artillery";
    if (o.training) { const c = ur.pick(cells.filter(c => free(c) && !c.edge)) ?? ur.pick(cells.filter(free)); if (c) c.use = "training"; }
    if (o.garden) for (const c of ur.shuffle(cells.filter(free)).slice(0, 2)) c.use = "garden";

    // ---- fill ----
    const fr = rng.fork("fill");
    let well = false;
    for (const c of cells)
    {
        const r = fr.fork(c.id);
        // toward the road (front) and toward the wall (back)
        const rn = near(c).find(m => m.use === "road");
        const fx = rn ? rn.x - c.x : gx - c.x, fz = rn ? rn.z - c.z : gz - c.z, fl = Math.hypot(fx, fz) || 1;
        const front = facing(fx / fl, fz / fl);
        const half = Math.min(...c.corners.map((p, i) => edgeDistance(p, c.corners[(i + 1) % 4], c.x, c.z)));
        if (c.use === "house") house(c, front, half, r);
        else if (c.use === "stables") stables(c, half, r);
        else if (c.use === "market") market(c, front, half, r);
        else if (c.use === "training") training(c, front, half, r);
        else if (c.use === "artillery") artillery(c, r);
        else if (c.use === "garden") garden(c, half, r);
        else if (c.use === "yard")
        {
            if (!well && !c.edge) { well = true; put(V + "well", c.x, h(c.x, c.z), c.z, r.float(0, 360)); continue; }
            if (c.edge && r.chance(.7))
            {
                // a cluster against the wall: wood, barrels, crates, a cart
                const k = nearestOnOutline(c.x, c.z), ux = k[0] - c.x, uz = k[1] - c.z, l = Math.hypot(ux, uz) || 1, back = Math.min(half, l - 2.2);
                const count = r.int(2, 5);
                for (let i = 0; i < count; i++)
                {
                    const s = (i - count / 2) * 1.3, x = c.x + ux / l * back - uz / l * s, z = c.z + uz / l * back + ux / l * s;
                    put(V + r.pick(["woodpile", "barrel", "barrel", "crate", "sack", "log", "bale"])!, x, h(x, z), z, facing(-ux, -uz) + r.float(-20, 20));
                }
                if (r.chance(.3)) put(V + r.pick(["cart-sacks", "cart-hay", "food-cart"])!, c.x, h(c.x, c.z), c.z, facing(-uz, ux) + r.float(-30, 30));
            }
            else if (!c.edge && r.chance(.35)) { const [x, z] = jitter(c, half * .5, r); put(N + r.pick(["CommonTree_1", "CommonTree_3", "BirchTree_1"])! + ".lod2", x, h(x, z) - .1, z, r.float(0, 360), r.float(2.2, 3)); }
            else if (r.chance(.4)) { const [x, z] = jitter(c, half * .6, r); put(V + r.pick(["brazier", "bench", "street-lamp", "washing-line", "firepit"])!, x, h(x, z), z, r.float(0, 360)); }
        }
    }
    // torches by the gate, banners on flat towers
    for (const s of [-1, 1])
    {
        const tx = gx - gnx * 2.5 + gnz * s * 2.8, tz = gz - gnz * 2.5 - gnx * s * 2.8;
        put(D + "Torch", tx, h(tx, tz) + .77, tz);
    }
    if (o.banners) for (const t of ring.towers) if (kit.outer.flat.includes(t.piece)) put(V + "banner", t.x, t.top - .2, t.z, facing(t.x - area.x, t.z - area.z) - 90);

    return { seed: o.seed, style, outline, gates, cells, pieces, edits };

    function house(c: CastleCell, front: number, half: number, r: Random) {
        const w = Math.max(4, Math.min(8, Math.floor(half * 1.5))), d = Math.max(4, Math.min(6, Math.floor(half * 1.3) & ~1));
        const b = building({ ...HOUSE, width: [w - 1, w], depth: [d, d], floors: [1, 3], windmill: "off", waterwheel: "off", tunnel: "off", props: "on", ground: "off" }, r.uint() >>> 0);
        flatten(c);
        const m = mul(place(c.x, c.y, c.z, front), place(-(w - 1) / 2, 0, -(d - 1) / 2));
        for (const p of b.pieces) pieces.push({ piece: villagePiece(p.piece), matrix: mul(m, p.matrix) });
    }
    function stables(c: CastleCell, half: number, r: Random) {
        // stalls in a row with their backs to the wall: dividers, hay, buckets, horses
        flatten(c);
        edits.push({ kind: "paint", poly: c.corners, paint: "dirt" });
        const k = nearestOnOutline(c.x, c.z), bx = k[0] - c.x, bz = k[1] - c.z, bl = Math.hypot(bx, bz) || 1;
        const ux = bx / bl, uz = bz / bl, tx = -uz, tz = ux; // u: toward the wall, t: along it
        const stalls = 3, wide = 3, depth = 4, back = Math.min(half, bl - 2.5);
        for (let i = 0; i <= stalls; i++)
        {
            const s = (i - stalls / 2) * wide, x = c.x + tx * s + ux * (back - depth / 2), z = c.z + tz * s + uz * (back - depth / 2);
            put(F + "Fence", x, c.y, z, facing(tx, tz), depth / 5.9, 1, 1);
        }
        for (let i = 0; i < stalls; i++)
        {
            const s = (i + .5 - stalls / 2) * wide, x = c.x + tx * s + ux * (back - .7), z = c.z + tz * s + uz * (back - .7);
            put(V + r.pick(["hay", "bale"])!, x, c.y, z, r.float(0, 360), .6);
            put(V + "bucket", x + tx * .8, c.y, z + tz * .8);
            if (r.chance(.75)) put("animals/farm/Horse", c.x + tx * s + ux * (back - depth / 2 - .3), c.y, c.z + tz * s + uz * (back - depth / 2 - .3), facing(-ux, -uz) + r.float(-15, 15), .28);
        }
        put(V + "cart-hay", c.x - ux * 2.5, c.y, c.z - uz * 2.5, facing(tx, tz));
    }
    function market(c: CastleCell, front: number, half: number, r: Random) {
        edits.push({ kind: "paint", poly: c.corners, paint: "cobble" });
        flatten(c);
        const stalls = ["fruit-stall", "bread-stall", "fish-stall", "cloth-stall", "pottery-stall"];
        const n = Math.max(1, Math.floor(half * 2 / 3.2)), a = front * Math.PI / 180, fx = Math.sin(a), fz = Math.cos(a);
        for (let i = 0; i < n; i++)
        {
            const s = (i + .5 - n / 2) * 3.2;
            put(V + r.pick(stalls)!, c.x + fz * s + fx * half * .5, c.y, c.z - fx * s + fz * half * .5, front);
        }
        for (let i = 0; i < 3; i++) { const [x, z] = jitter(c, half * .5, r); put(V + r.pick(["barrel", "crate", "sack", "basket"])!, x, c.y, z, r.float(0, 360)); }
    }
    function training(c: CastleCell, front: number, half: number, r: Random) {
        flatten(c);
        edits.push({ kind: "paint", poly: c.corners, paint: "dirt" });
        const a = front * Math.PI / 180, fx = Math.sin(a), fz = Math.cos(a), n = 3;
        for (let i = 0; i < n; i++)
        {
            const s = (i + .5 - n / 2) * 2.2;
            put(C + (r.chance(.5) ? "TargetWithArrows" : "Target"), c.x + fz * s - fx * half * .7, c.y, c.z - fx * s - fz * half * .7, front, S);
            put(C + "Dummy", c.x + fz * s * 1.2, c.y, c.z - fx * s * 1.2, front + r.float(-15, 15), S * .8);
        }
        put(V + "bench", c.x + fx * half * .6, c.y, c.z + fz * half * .6, front + 180);
        put(V + "crate", c.x + fx * half * .6 + fz * 1.6, c.y, c.z + fz * half * .6 - fx * 1.6, r.float(0, 360));
    }
    function artillery(c: CastleCell, r: Random) {
        // cannon stand-ins aimed out over the wall, shot piles
        flatten(c);
        const k = nearestOnOutline(c.x, c.z), ux = k[0] - c.x, uz = k[1] - c.z, l = Math.hypot(ux, uz) || 1, deg = facing(ux / l, uz / l);
        for (const s of [-1.6, 1.6])
        {
            const x = c.x - uz / l * s + ux / l * 1.5, z = c.z + ux / l * s + uz / l * 1.5;
            put(V + "crate", x, c.y, z, deg);
            put(V + "log", x, c.y + .6, z, deg + 90, .7);
            for (let i = 0; i < 3; i++) put(D + r.pick(["Rock1", "Rock3", "Rock5"])!, x - ux / l * 1.4 + r.float(-.4, .4), c.y, z - uz / l * 1.4 + r.float(-.4, .4), r.float(0, 360), .35);
        }
    }
    function garden(c: CastleCell, half: number, r: Random) {
        const trees = r.int(1, 4);
        for (let i = 0; i < trees; i++) { const [x, z] = jitter(c, half * .6, r); put(N + r.pick(["CommonTree_1", "CommonTree_2", "CommonTree_3", "CommonTree_4", "BirchTree_1"])! + ".lod2", x, h(x, z) - .1, z, r.float(0, 360), r.float(2.2, 3)); }
        put(V + r.pick(["bench", "stone-lantern", "flower-pot"])!, c.x, h(c.x, c.z), c.z, r.float(0, 360));
    }
    function jitter(c: CastleCell, r: number, rr: Random): [number, number] {
        const a = rr.float(0, Math.PI * 2), d = rr.float(0, r);
        return [c.x + Math.cos(a) * d, c.z + Math.sin(a) * d];
    }
    function nearestOnOutline(x: number, z: number): [number, number] {
        let best: [number, number] = outline[0], bd = Infinity;
        for (let i = 0; i < n; i++)
        {
            const [ax, az] = outline[i], [bx, bz] = outline[(i + 1) % n], ex = bx - ax, ez = bz - az;
            const t = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / (ex * ex + ez * ez))), px = ax + ex * t, pz = az + ez * t, d = Math.hypot(px - x, pz - z);
            if (d < bd) { bd = d; best = [px, pz]; }
        }
        return best;
    }
}

function edgeDistance(a: [number, number], b: [number, number], x: number, z: number) {
    const ex = b[0] - a[0], ez = b[1] - a[1];
    return Math.abs(ex * (z - a[1]) - ez * (x - a[0])) / Math.hypot(ex, ez);
}
/** polyline -> polygon strip of a width (quads joined, rough) */
function strip(line: Line, width: number): Line {
    const left: Line = [], right: Line = [];
    for (let i = 0; i < line.length; i++)
    {
        const a = line[Math.max(0, i - 1)], b = line[Math.min(line.length - 1, i + 1)];
        const dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz) || 1, nx = -dz / l * width / 2, nz = dx / l * width / 2;
        left.push([line[i][0] + nx, line[i][1] + nz]);
        right.unshift([line[i][0] - nx, line[i][1] - nz]);
    }
    return [...left, ...right];
}
export type { CellUse };
