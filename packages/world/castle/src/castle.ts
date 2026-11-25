import { IrregularGrid } from "@papit/irregular-grid";
import { Random } from "@papit/random";
import { BAKED, DEFAULTS as HOUSE, building } from "@polywar/building-builder";
import { C, D, F, KITS, N, V } from "./kit";
import { distance, facing, inside, mul, place } from "./math";
import type { CastleArea, CastleCell, CastleEdit, CastleLayout, CastleOptions, CastleStyle, CellUse, Ground, Line, Placement, Prop } from "./types";
import { gateSpan, walls } from "./walls";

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
    const pieces: Placement[] = [], props: Prop[] = [], edits: CastleEdit[] = [];
    // uniform props (village, nature, animals, small castle bits) go to `props` (instanced, LOD), the rest are pieces
    const PROP = /^(props\/|nature\/|animals\/|buildings\/dungeon\/|buildings\/castle\/(Target|TargetWithArrows|Dummy|Well|Cannon|MarketTent)$)/;
    const put = (piece: string, x: number, y: number, z: number, deg = 0, sx = 1, sy = sx, sz = sx) => {
        if (sx === sy && sy === sz && PROP.test(piece)) props.push({ asset: piece, x, y, z, yaw: deg, scale: sx });
        else pieces.push({ piece, matrix: place(x, y, z, deg, sx, sy, sz) });
    };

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
    // the gate segment is exactly one gate piece between its two towers
    {
        const a = outline[gate], b = outline[(gate + 1) % n], mx = (a[0] + b[0]) / 2, mz = (a[1] + b[1]) / 2, l = Math.hypot(b[0] - a[0], b[1] - a[1]), half = gateSpan(kit.outer) / 2;
        outline[gate] = [mx - (b[0] - a[0]) / l * half, mz - (b[1] - a[1]) / l * half];
        outline[(gate + 1) % n] = [mx + (b[0] - a[0]) / l * half, mz + (b[1] - a[1]) / l * half];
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
    const ring = walls(outline, ground, kit.outer, { towers, gates: new Set([gate]), closed: true, heaps: style === "ruin" ? .7 : .3 }, rng.fork("walls"));
    pieces.push(...ring.pieces);
    props.push(...ring.props);

    const [gax, gaz] = outline[gate], [gbx, gbz] = outline[(gate + 1) % n];
    const gx = (gax + gbx) / 2, gz = (gaz + gbz) / 2, gl = Math.hypot(gbx - gax, gbz - gaz);
    const gnx = (gbz - gaz) / gl, gnz = -(gbx - gax) / gl; // outward
    const gates = [{ x: gx, z: gz, yaw: facing(gnx, gnz) }];

    // ---- moat + drawbridge, road out of the gate ----
    const out = (k: number) => outline.map(([x, z]) => { const dx = x - area.x, dz = z - area.z, l = Math.hypot(dx, dz); return [x + dx / l * k, z + dz / l * k] as [number, number]; });
    if (o.moat)
    {
        edits.push({ kind: "moat", line: out(5), width: 4, depth: 2.2 });
        put(C + "Bridge", gx + gnx * .3 * S, ground.height(gx, gz) - .1, gz + gnz * .3 * S, facing(gnx, gnz), S * 1.1, S, 7 / .9);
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

    if (!cells.length) return { seed: o.seed, style, outline, gates, cells, pieces, props, edits };

    // keep: highest inner cell (away from the wall when possible)
    const inner = cells.filter(c => !c.edge);
    // highest cell with room for the hall + inner wall, else the one furthest from the wall
    const roomy = cells.filter(c => distance(outline, c.x, c.z) > 22);
    const keep = roomy.length ? roomy.reduce((a, b) => b.y > a.y ? b : a) : cells.reduce((a, b) => distance(outline, b.x, b.z) > distance(outline, a.x, a.z) ? b : a);
    keep.use = "keep";
    flatten(keep);
    edits.push({ kind: "paint", poly: keep.corners, paint: "cobble" });
    {
        // the castle: hall facing the gate, round towers on its corners, the keep tower behind
        const kl = Math.hypot(gx - keep.x, gz - keep.z) || 1, fx = (gx - keep.x) / kl, fz = (gz - keep.z) / kl, deg = facing(fx, fz);
        const at = (a: number, b: number): [number, number] => [keep.x + fz * a + fx * b, keep.z - fx * a + fz * b]; // a: along the front, b: toward the gate
        put(C + "Hall", keep.x, keep.y - .1, keep.z, deg);
        const corner = kit.inner.towers[0];
        for (const [a, b] of [[-7.3, -4.7], [7.3, -4.7], [-7.3, 4.7], [7.3, 4.7]]) { const [x, z] = at(a, b); put(corner, x, keep.y - .2, z, deg, S * 1.5); }
        const [kx, kz] = at(rng.fork("keep").pick([-4, 4])!, -9);
        put(kit.keep, kx, keep.y - .2, kz, deg, S * 1.7);
    }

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
    if (o.inner && inner.length && distance(outline, keep.x, keep.z) > 24)
    {
        const r = 15, m = 8, ir = rng.fork("inner");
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
        for (const c of cells) if (free(c) && c.corners.some(([x, z]) => Math.hypot(x - keep.x, z - keep.z) < r + 1)) { c.use = "keep"; flatten(c, keep.y); }
    }

    // ---- uses ----
    const ur = rng.fork("uses");
    const byGate = (list: CastleCell[]) => list.sort((a, b) => Math.hypot(a.x - gx, a.z - gz) - Math.hypot(b.x - gx, b.z - gz));
    // gate quarter: market on the road, the stable by the wall, houses close by
    const onRoad = (c: CastleCell) => near(c).some(m => m.use === "road");
    if (o.market) for (const c of byGate(cells.filter(c => free(c) && onRoad(c))).slice(0, 2)) c.use = "market";
    if (o.stables) { const c = byGate(cells.filter(c => free(c) && c.edge))[0]; if (c) c.use = "stables"; }
    const want = ur.int(o.houses[0], o.houses[1] + 1);
    for (const c of byGate(cells.filter(c => free(c) && (onRoad(c) || near(c).some(m => m.use === "market" || m.use === "stables")))).slice(0, want)) c.use = "house";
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
            else if (!c.edge && r.chance(.35)) { const [x, z] = jitter(c, half * .5, r); put(N + r.pick(["CommonTree_1", "CommonTree_3", "BirchTree_1"])!, x, h(x, z) - .1, z, r.float(0, 360), r.float(2.2, 3)); }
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

    return { seed: o.seed, style, outline, gates, cells, pieces, props, edits };

    function house(c: CastleCell, front: number, half: number, r: Random) {
        const w = Math.max(4, Math.min(8, Math.floor(half * 1.5))), d = Math.max(4, Math.min(6, Math.floor(half * 1.3) & ~1));
        const b = building({ ...HOUSE, width: [w - 1, w], depth: [d, d], floors: [1, 3], windmill: "off", waterwheel: "off", tunnel: "off", props: "on", ground: "off" }, r.uint() >>> 0);
        flatten(c);
        const m = mul(place(c.x, c.y, c.z, front), place(-(w - 1) / 2, 0, -(d - 1) / 2));
        for (const p of b.pieces) pieces.push({ piece: villagePiece(p.piece), matrix: mul(m, p.matrix) });
    }
    function stables(c: CastleCell, half: number, r: Random) {
        // stable building with its back to the wall, horses + hay + a trough in front
        flatten(c);
        edits.push({ kind: "paint", poly: c.corners, paint: "dirt" });
        const k = nearestOnOutline(c.x, c.z), bx = k[0] - c.x, bz = k[1] - c.z, bl = Math.hypot(bx, bz) || 1;
        const ux = bx / bl, uz = bz / bl, tx = -uz, tz = ux, back = Math.max(0, bl - 6.5);
        const sx = c.x + ux * back, sz = c.z + uz * back;
        put(C + "Stable", sx, c.y - .1, sz, facing(-ux, -uz));
        for (let i = 0; i < 3; i++)
        {
            const s = (i - 1) * 4.5, x = sx + tx * s - ux * 5, z = sz + tz * s - uz * 5;
            if (r.chance(.7)) put("animals/farm/Horse", x, c.y, z, facing(-ux, -uz) + r.float(-40, 40), .28);
            put(V + r.pick(["hay", "bale", "bucket"])!, x + tx * 1.8, c.y, z + tz * 1.8, r.float(0, 360), .7);
        }
        put(V + "cart-hay", sx - ux * 8 + tx * 5, c.y, sz - uz * 8 + tz * 5, facing(tx, tz));
    }
    function market(c: CastleCell, front: number, half: number, r: Random) {
        edits.push({ kind: "paint", poly: c.corners, paint: "cobble" });
        flatten(c);
        // a row of tents facing the road, the odd village stall between
        const stalls = ["fruit-stall", "bread-stall", "fish-stall", "cloth-stall", "pottery-stall"];
        const n = Math.max(1, Math.floor(half * 2 / 3.6)), a = front * Math.PI / 180, fx = Math.sin(a), fz = Math.cos(a);
        for (let i = 0; i < n; i++)
        {
            const s = (i + .5 - n / 2) * 3.6;
            put(r.chance(.7) ? C + "MarketTent" : V + r.pick(stalls)!, c.x + fz * s + fx * half * .4, c.y, c.z - fx * s + fz * half * .4, front);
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
        // cannons aimed out over the wall, shot heaps
        flatten(c);
        const k = nearestOnOutline(c.x, c.z), ux = k[0] - c.x, uz = k[1] - c.z, l = Math.hypot(ux, uz) || 1, deg = facing(ux / l, uz / l);
        for (const s of [-2.2, 2.2])
        {
            const x = c.x - uz / l * s + ux / l * Math.max(0, l - 4), z = c.z + ux / l * s + uz / l * Math.max(0, l - 4);
            put(C + "Cannon", x, c.y, z, deg + r.float(-6, 6));
            for (let i = 0; i < 3; i++) put(N + `Rock_${r.int(1, 8)}`, x - ux / l * 2 + r.float(-.5, .5), c.y - .05, z - uz / l * 2 + r.float(-.5, .5), r.float(0, 360), .3);
        }
        put(V + "barrel", c.x - ux / l * .5, c.y, c.z - uz / l * .5);
    }
    function garden(c: CastleCell, half: number, r: Random) {
        const trees = r.int(1, 4);
        for (let i = 0; i < trees; i++) { const [x, z] = jitter(c, half * .6, r); put(N + r.pick(["CommonTree_1", "CommonTree_2", "CommonTree_3", "CommonTree_4", "BirchTree_1"])!, x, h(x, z) - .1, z, r.float(0, 360), r.float(2.2, 3)); }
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
