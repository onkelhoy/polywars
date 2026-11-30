import { Random } from "@papit/random";
import { BAKED, DEFAULTS as HOUSE, building } from "@polywar/building-builder";
import { C, D, KITS, N, V } from "./kit";
import { distance, facing, inside, mul, place } from "./math";
import type { AreaName, CastleArea, CastleEdit, CastleLayout, CastleOptions, CastleStyle, CastleType, CastleZone, Ground, Line, Placement, Prop } from "./types";
import { gateSpan, walls } from "./walls";

export const CASTLE_STYLES = ["stone", "gothic", "ruin", "bastion", "random"] as const;
export const CASTLE_TYPES = ["town", "fortress", "palace", "random"] as const;
export const DEFAULTS: CastleOptions = {
    seed: 1, style: "bastion", type: "random", towerEvery: 4, wobble: .4,
    moat: true, inner: true, cannons: true, banners: true,
};

const VILLAGE = "buildings/modular-village/";
const villagePiece = (p: string) => BAKED.has(p) ? `${VILLAGE}baked/${p}/model` : VILLAGE + p;
const TREES = ["CommonTree_1", "CommonTree_2", "CommonTree_3", "CommonTree_4", "CommonTree_5"].map(t => N + t);
const STREET = 5, LANE = 3, LANE_IN = 5.5;
/** areas per type, as rows front -> back, [left, right] (the seed may swap a row) */
const PLANS: Record<CastleType, AreaName[][]> = {
    town: [["market", "stables"], ["church", "fill"], ["garden", "barracks"]],
    fortress: [["barracks", "stables"], ["training", "fill"], ["garden", "fill"]],
    palace: [["garden", "orchard"], ["garden", "garden"], ["orchard", "garden"]],
};
/** an area slot: rect beside the street; u = centre across, v = centre along; the street edge is at |u| - w/2 */
type Slot = { side: number; u: number; v: number; w: number; d: number; corners: Line };

/**
 * A planned castle on a ground area: it marks areas, the city fills the rest (`fill` zones).
 * - wall ring (wobbly, towers on corners, one gate toward `entry`), moat + drawbridge
 * - main street gate -> castle (cobble), lane round the inside of the wall (trees on its inner edge)
 * - areas in rows beside the street, per `type`: market square (houses round it, stalls in front of them),
 *   church + graveyard, barracks + training yard, stables + paddock, formal garden, orchard; `fill` gets a house row for now
 * - the castle at the back: hall, corner towers, keep tower, inner wall; cannons on show by the hall and outside the gate
 * Local frame: `v` toward the gate, `u` across. Pieces / props are asset paths under `assets/models`.
 */
export function castle(area: CastleArea, ground: Ground, options: Partial<CastleOptions> = {}): CastleLayout {
    const o = { ...DEFAULTS, ...options };
    const rng = new Random(o.seed);
    const style: CastleStyle = o.style === "random" ? rng.fork("style").pick(["stone", "gothic", "ruin", "bastion"] as const)! : o.style;
    const type: CastleType = o.type === "random" ? rng.fork("type").pick(["town", "town", "fortress", "palace"] as const)! : o.type;
    const kit = KITS[style], TOY = 2.5; // TOY: scale of the small castle kit props (bridge, targets)
    const standins: Placement[] = [];
    const pieces: Placement[] = [], props: Prop[] = [], edits: CastleEdit[] = [], zones: CastleZone[] = [], fences: CastleLayout["fences"] = [];
    const PROP = /^(props\/|nature\/|animals\/|buildings\/dungeon\/|buildings\/castle\/(Target|TargetWithArrows|Dummy|Well|Cannon|MarketTent|Gravestone|GraveCross|Guillotine)$)/;
    const put = (piece: string, x: number, y: number, z: number, deg = 0, s = 1) => {
        if (PROP.test(piece)) props.push({ asset: piece, x, y, z, yaw: deg, scale: s });
        else pieces.push({ piece, matrix: place(x, y, z, deg, s) });
    };

    // ---- outline: ccw ring, radius wobbled by a few slow waves ----
    const R = area.radius, n = Math.max(8, Math.round(2 * Math.PI * R / (o.step ?? kit.outer.step))), wr = rng.fork("outline");
    const waves = [2, 3, 5].map(k => ({ k, p: wr.float(0, 7), a: wr.float(.4, 1) / k }));
    const outline: Line = [];
    for (let i = 0; i < n; i++)
    {
        const t = i / n * Math.PI * 2;
        let r = 1;
        for (const w of waves) r += Math.sin(t * w.k + w.p) * w.a * o.wobble * .25;
        outline.push([area.x + Math.cos(t) * R * r, area.z + Math.sin(t) * R * r]);
    }
    const ex = area.entry ? area.entry.x - area.x : 0, ez = area.entry ? area.entry.z - area.z : 1;
    let gate = 0, best = -Infinity;
    for (let i = 0; i < n; i++)
    {
        const [ax, az] = outline[i], [bx, bz] = outline[(i + 1) % n], mx = (ax + bx) / 2 - area.x, mz = (az + bz) / 2 - area.z;
        const d = (mx * ex + mz * ez) / Math.hypot(mx, mz);
        if (d > best) { best = d; gate = i; }
    }
    // the gate segment is exactly one gate piece, centred on `at` (default: the segment middle)
    const fit = (i: number, at?: [number, number]) => {
        const a = outline[i], b = outline[(i + 1) % n], l = Math.hypot(b[0] - a[0], b[1] - a[1]), half = gateSpan(kit.outer) / 2;
        const [mx, mz] = at ?? [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
        outline[i] = [mx - (b[0] - a[0]) / l * half, mz - (b[1] - a[1]) / l * half];
        outline[(i + 1) % n] = [mx + (b[0] - a[0]) / l * half, mz + (b[1] - a[1]) / l * half];
    };
    fit(gate);
    // more gates where roads cross the ring (one per segment, never next to another gate)
    const gateSet = new Set([gate]);
    for (const road of area.roads ?? []) for (let k = 0; k + 1 < road.length; k++)
    {
        const [px, pz] = road[k], [qx, qz] = road[k + 1];
        for (let i = 0; i < n; i++)
        {
            const [ax, az] = outline[i], [bx, bz] = outline[(i + 1) % n];
            const ex = bx - ax, ez = bz - az, rx = qx - px, rz = qz - pz, den = rx * ez - rz * ex;
            if (Math.abs(den) < 1e-9) continue;
            const t = ((ax - px) * ez - (az - pz) * ex) / den, u = ((ax - px) * rz - (az - pz) * rx) / den;
            if (t < 0 || t > 1 || u < 0 || u > 1) continue;
            if (gateSet.has(i) || gateSet.has((i + 1) % n) || gateSet.has((i + n - 1) % n)) continue;
            // keep the gate inside the segment (a short segment: centred)
            const l = Math.hypot(ex, ez), half = gateSpan(kit.outer) / 2 + 1, c = Math.min(Math.max(u * l, half), l - half) / l;
            fit(i, l > 2 * half ? [ax + ex * c, az + ez * c] : undefined);
            gateSet.add(i);
        }
    }
    // gatehouse kits bring their own towers: keep the gate ends free
    const gateEnds = new Set([...gateSet].flatMap(g => [g, (g + 1) % n]));
    const towers = new Set<number>(kit.outer.gateLength ? [] : gateEnds);
    const ring = walls(outline, ground, kit.outer, { towers, gates: gateSet, closed: true }, rng.fork("walls"));
    pieces.push(...ring.pieces);

    // ---- frame: v toward the gate ----
    const [gax, gaz] = outline[gate], [gbx, gbz] = outline[(gate + 1) % n];
    const gx = (gax + gbx) / 2, gz = (gaz + gbz) / 2, gl = Math.hypot(gbx - gax, gbz - gaz);
    const gnx = (gbz - gaz) / gl, gnz = -(gbx - gax) / gl; // outward at the gate
    const fl = Math.hypot(gx - area.x, gz - area.z), fx = (gx - area.x) / fl, fz = (gz - area.z) / fl, sx = fz, sz = -fx;
    const at = (u: number, v: number): [number, number] => [area.x + sx * u + fx * v, area.z + sz * u + fz * v];
    const toward = (du: number, dv: number) => facing(sx * du + fx * dv, sz * du + fz * dv);
    const vg = fl;
    const gates = [{ x: gx, z: gz, yaw: facing(gnx, gnz) }];
    // road gates: centre + outward normal
    const extra = [...gateSet].filter(i => i !== gate).map(i => {
        const [ax, az] = outline[i], [bx, bz] = outline[(i + 1) % n], l = Math.hypot(bx - ax, bz - az);
        return { x: (ax + bx) / 2, z: (az + bz) / 2, nx: (bz - az) / l, nz: -(bx - ax) / l };
    });
    for (const g of extra) gates.push({ x: g.x, z: g.z, yaw: facing(g.nx, g.nz) });
    let back = 0; // wall distance behind the centre
    while (back < R * 2 && inside(outline, ...at(0, -back - 1))) back++;

    // ---- moat, drawbridge, road out ----
    const grow = (k: number) => outline.map(([x, z]) => { const dx = x - area.x, dz = z - area.z, l = Math.hypot(dx, dz); return [x + dx / l * k, z + dz / l * k] as [number, number]; });
    if (o.moat)
    {
        // moat starts past the gate's outer face; a plank bridge from the gate floor to the ground beyond, sheared to both heights
        const gd = kit.outer.gateDepth, mo = gd + 4.5;
        edits.push({ kind: "moat", line: grow(mo), width: 3.5, depth: 2.2 });
        for (const g of [{ x: gx, z: gz, nx: gnx, nz: gnz }, ...extra])
        {
            const ax = g.x + g.nx * (gd - .3), az = g.z + g.nz * (gd - .3), bx = g.x + g.nx * (mo + 5), bz = g.z + g.nz * (mo + 5);
            const ya = ground.height(g.x, g.z), yb = ground.height(bx, bz), len = Math.hypot(bx - ax, bz - az);
            const m = place(ax, ya, az, facing(g.nx, g.nz), 1, 1, len);
            m[9] = yb - ya;
            pieces.push({ piece: C + "PlankBridge", matrix: m });
        }
    }
    edits.push({ kind: "path", line: [[gx + gnx * (kit.outer.gateDepth + 9), gz + gnz * (kit.outer.gateDepth + 9)], [gx + gnx * 35, gz + gnz * 35]], width: 3.5, paint: "dirt", closed: false });

    // ---- helpers ----
    const taken: { x: number; z: number; r: number }[] = [];
    const take = (x: number, z: number, r: number) => taken.push({ x, z, r });
    const h = (x: number, z: number) => ground.height(x, z);
    const flatPoly = (poly: Line, y: number, blend = 3) => edits.push({ kind: "flatten", poly, y, blend });
    const rect = (u: number, v: number, w: number, d: number): Line => [at(u - w / 2, v - d / 2), at(u + w / 2, v - d / 2), at(u + w / 2, v + d / 2), at(u - w / 2, v + d / 2)];
    const circle = (cx: number, cz: number, r: number, m = 16): Line => Array.from({ length: m }, (_, i) => [cx + Math.cos(i / m * Math.PI * 2) * r, cz + Math.sin(i / m * Math.PI * 2) * r]);
    const clearOfLane = (x: number, z: number, r = 0) => inside(outline, x, z) && distance(outline, x, z) > r + LANE_IN + LANE / 2 + .5;
    /** a fence round a rect (u, v, w, d) with an opening (metres wide) in the middle of edge `gapEdge` (0: -v, 1: +u, 2: +v, 3: -u) */
    const fenceRect = (u: number, v: number, w: number, d: number, style: string, gapEdge = -1, gap = 3) => {
        const points = rect(u, v, w, d), lens = [w, d, w, d];
        const s0 = lens.slice(0, Math.max(0, gapEdge)).reduce((a, b) => a + b, 0) + (lens[gapEdge] ?? 0) / 2;
        fences.push({ points, closed: true, style, gaps: gapEdge >= 0 ? [[s0 - gap / 2, s0 + gap / 2]] : [] });
    };

    // ---- the castle at the back: hall, corner towers, keep, inner wall ----
    const RI = 16, roomy = back > RI + 10 && o.inner;
    const vh = roomy ? -(back - RI - 8) : -(back - 12);
    const [hx, hz] = at(0, vh), hy = h(hx, hz);
    flatPoly(circle(hx, hz, roomy ? RI + 1 : 11), hy, 5);
    edits.push({ kind: "paint", poly: circle(hx, hz, roomy ? RI - 1 : 10), paint: "cobble" });
    zones.push({ name: "castle", poly: circle(hx, hz, roomy ? RI : 11) });
    const front = toward(0, 1);
    put(C + "Hall", hx, hy - .1, hz, front);
    for (const [cu, cv] of [[-7.4, -4.9], [7.4, -4.9], [-7.4, 5], [7.4, 5]]) { const [x, z] = at(cu, vh + cv); put(kit.corner, x, hy - .2, z, front, kit.cornerScale); }
    { const [x, z] = at(rng.fork("keep").pick([-5, 5])!, vh - 9); put(kit.keep, x, hy - .2, z, front, kit.keepScale); }
    take(hx, hz, roomy ? RI + 1 : 12);
    if (roomy)
    {
        const m = 8, line: Line = [], a0 = Math.atan2(fz, fx) - Math.PI / m; // ccw, segment 0 centred toward the gate
        for (let i = 0; i < m; i++) { const t = a0 + i * 2 * Math.PI / m; line.push([hx + Math.cos(t) * RI, hz + Math.sin(t) * RI]); }
        {
            // the gate segment fits the gate piece
            const a = line[0], b = line[1], mx = (a[0] + b[0]) / 2, mz = (a[1] + b[1]) / 2, l = Math.hypot(b[0] - a[0], b[1] - a[1]), half = gateSpan(kit.inner) / 2;
            line[0] = [mx - (b[0] - a[0]) / l * half, mz - (b[1] - a[1]) / l * half];
            line[1] = [mx + (b[0] - a[0]) / l * half, mz + (b[1] - a[1]) / l * half];
        }
        pieces.push(...walls(line, { height: () => hy }, kit.inner, { towers: new Set(kit.inner.gateLength ? [3, 5] : [0, 1, 3, 5, 7]), gates: new Set([0]), closed: true }, rng.fork("inner")).pieces);
    }
    if (o.cannons) for (const side of [-1, 1]) { const [x, z] = at(side * 3.2, vh + 8); put(C + "Cannon", x, hy, z, front); }

    // ---- main street + lane ----
    const vStart = vg - 2, vEnd = vh + (roomy ? RI : 7);
    const street: Line = [at(0, vStart), at(0, vEnd), at(0, vh + 6)];
    edits.push({ kind: "path", line: street, width: STREET, paint: type === "palace" ? "gravel" : "cobble", closed: false });
    edits.push({ kind: "path", line: grow(-LANE_IN), width: LANE, paint: "gravel", closed: true });

    // ---- area slots: rows beside the street, each rect shrunk / shifted until it is inside (clear of the lane) ----
    const rows = PLANS[type].map(r => r.map(a => a === "fill" && o.orchard ? "orchard" as AreaName : a)), span = vStart - vEnd, rowD = span / rows.length;
    const slot = (side: number, v: number, w0: number, d0: number): Slot | null => {
        for (let k = 0; k < 16; k++)
        {
            const w = w0 * (1 - k * .05), d = d0 * (1 - k * .03);
            for (const shift of [0, -2, 2, -4, 4])
            {
                const u = side * (STREET / 2 + 1 + w / 2), vv = v + shift, corners = rect(u, vv, w, d);
                const mids = corners.map((p, i) => { const q = corners[(i + 1) % 4]; return [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2] as [number, number]; });
                if ([...corners, ...mids].every(([x, z]) => clearOfLane(x, z) && taken.every(t => Math.hypot(t.x - x, t.z - z) > t.r)))
                    return { side, u, v: vv, w, d, corners };
            }
        }
        return null;
    };
    const fills: Record<AreaName, (q: Slot, r: Random) => void> = { market, church, barracks, training, stables, garden, orchard, fill, castle: () => { } };
    rows.forEach((row, i) => {
        const sides = rng.fork(`row:${i}`).chance(.5) ? [-1, 1] : [1, -1];
        row.forEach((name, j) => {
            const q = slot(sides[j], vStart - (i + .5) * rowD, name === "church" ? 42 : 30, rowD - 1.5);
            if (!q) return;
            // front edge: the one on the street side (edge 3 is -u, edge 1 is +u)
            zones.push({ name, poly: q.corners, front: q.side > 0 ? 3 : 1 });
            const [x, z] = at(q.u, q.v);
            flatPoly(q.corners, h(x, z), 3);
            fills[name](q, rng.fork(`area:${i}:${j}`));
        });
    });
    // street trees (palace: the whole way) and lamps
    const sr = rng.fork("street");
    for (let v = vStart - 6; v > vEnd + 2; v -= type === "palace" ? 6 : 9)
        for (const side of [-1, 1])
        {
            const [x, z] = at(side * (STREET / 2 + .6), v);
            if (zones.some(zn => zn.name !== "garden" && zn.name !== "orchard" && inside(zn.poly, ...at(side * (STREET / 2 + 2), v)))) continue;
            if (type === "palace") put(sr.pick(TREES)!, x, h(x, z) - .05, z, sr.float(0, 360), sr.float(2.2, 2.6));
            else if ((Math.round(v / 9) + side) % 2 === 0) put(V + "street-lamp", x, h(x, z), z, toward(-side, 0));
        }

    // ---- lane: trees on its inner edge, outside the areas ----
    {
        const lr = rng.fork("lane"), line = grow(-(LANE_IN + LANE / 2 + 2));
        let carry = 0;
        for (let i = 0; i < line.length; i++)
        {
            const [ax, az] = line[i], [bx, bz] = line[(i + 1) % line.length], len = Math.hypot(bx - ax, bz - az);
            for (let t = carry; t < len; t += 7)
            {
                const x = ax + (bx - ax) * t / len, z = az + (bz - az) * t / len;
                if (!lr.chance(.6) || Math.abs((x - area.x) * sx + (z - area.z) * sz) < STREET / 2 + 2) continue;
                if (zones.some(zn => inside(zn.poly, x, z) || distance(zn.poly, x, z) < 3) || !taken.every(tk => Math.hypot(tk.x - x, tk.z - z) > tk.r + 1.5)) continue;
                put(lr.pick(TREES)!, x, h(x, z) - .05, z, lr.float(0, 360), lr.float(2.2, 2.8));
            }
            carry = ((carry - len) % 7 + 7) % 7;
        }
    }

    // ---- gate: torches inside, cannons on show outside, banners on flat towers ----
    for (const side of [-1, 1]) { const [x, z] = at(side * 2.6, vg - 2.5); put(D + "Torch", x, h(x, z) + .77, z); }
    if (o.cannons)
        for (const side of [-1, 1])
        {
            const d = o.moat ? kit.outer.gateDepth + 12 : kit.outer.gateDepth + 4, x = gx + gnx * d - gnz * side * 4, z = gz + gnz * d + gnx * side * 4;
            put(C + "Cannon", x, h(x, z), z, facing(gnx, gnz) + side * 12);
        }
    if (o.banners) for (const t of ring.towers) if (kit.outer.flat.includes(t.piece)) put(V + "banner", t.x, t.top - .2, t.z, t.yaw - 90);

    return { seed: o.seed, style, type, outline, gates, zones, pieces, standins, props, fences, street, edits };

    // ---- areas: q.side = which side of the street; "in" = -side (toward the street), "out" = +side ----
    function yOf(q: Slot) { return h(...at(q.u, q.v)); }
    function house(u: number, v: number, faceU: number, faceV: number, w: number, d: number, r: Random) {
        const [x, z] = at(u, v), y = h(x, z), deg = toward(faceU, faceV), K = 1.5, wm = w, dm = d;
        // kit cells of K m (human size: storeys 3 m)
        w = Math.max(3, Math.round(wm / K)); d = Math.max(3, Math.round(dm / K));
        const b = building({ ...HOUSE, width: [w, w], depth: [d, d], floors: [2, 3], windmill: "off", waterwheel: "off", tunnel: "off", props: "off", ground: "off" }, r.uint() >>> 0);
        const m = mul(place(x, y, z, deg, K), place(-(w - 1) / 2, 0, -(d - 1) / 2));
        for (const p of b.pieces) pieces.push({ piece: villagePiece(p.piece), matrix: mul(m, p.matrix) });
        // its pad (footprint + 1 m): the house stands on the ground, the land round it keeps its shape
        { const r = deg * Math.PI / 180, c = Math.cos(r), sn = Math.sin(r), hw = wm / 2 + 1, hd = dm / 2 + 1;
          flatPoly([[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]].map(([a, e]) => [x + c * a + sn * e, z - sn * a + c * e] as [number, number]), y, 2); }
    }
    /** a row of houses along v at `u`, fronts toward faceU */
    function houseRow(u: number, v0: number, v1: number, faceU: number, d: number, r: Random) {
        const out: [number, number][] = [];
        for (let v = v0; v < v1 - 4;)
        {
            const w = Math.min(r.pick([5, 6, 7])!, Math.floor(v1 - v));
            if (w < 5) break;
            house(u, v + w / 2, faceU, 0, w, d, r);
            out.push([v + w / 2, w]);
            v += w + r.pick([0, 0, 1.5])!;
        }
        return out;
    }
    function market(q: Slot, r: Random) {
        // a square open to the street: houses along its far side and both ends, stalls in front of them, a centre piece
        const y = yOf(q);
        edits.push({ kind: "paint", poly: q.corners, paint: "cobble" });
        const d = 6, uFar = q.u + q.side * (q.w / 2 - d / 2);
        const doors = houseRow(uFar, q.v - q.d / 2, q.v + q.d / 2, -q.side, d, r);
        const stalls = ["fruit-stall", "bread-stall", "fish-stall", "cloth-stall", "pottery-stall"];
        for (const [v, w] of doors)
        {
            if (!r.chance(.8)) continue;
            const [x, z] = at(uFar - q.side * (d / 2 + 2.2), v + r.float(-w / 4, w / 4));
            put(r.chance(.5) ? C + "MarketTent" : V + r.pick(stalls)!, x, y, z, toward(-q.side, 0));
            const [bx, bz] = at(uFar - q.side * (d / 2 + 1.2), v + w / 2 - .6);
            put(V + r.pick(["barrel", "crate", "sack", "basket"])!, bx, y, bz, r.float(0, 360));
        }
        // stalls along both short ends, facing in
        for (const end of [-1, 1])
        {
            const k = Math.max(1, Math.floor((q.w - d - 4) / 3.6));
            for (let i = 0; i < k; i++)
            {
                const [x, z] = at(q.u - q.side * (q.w / 2 - 2.5) + q.side * i * 3.6, q.v + end * (q.d / 2 - 1.8));
                put(r.chance(.6) ? C + "MarketTent" : V + r.pick(stalls)!, x, y, z, toward(0, -end));
            }
        }
        const [cx, cz] = at(q.u - q.side * 1, q.v);
        if (type === "town" && r.chance(.5)) put(C + "Guillotine", cx, y, cz, toward(-q.side, 0));
        else put(V + "well", cx, y, cz, toward(-q.side, 0));
        const [kx, kz] = at(q.u - q.side * (q.w / 2 - 3), q.v + r.float(-q.d / 4, q.d / 4));
        put(V + r.pick(["food-cart", "cart-pumpkins", "cart-sacks"])!, kx, y, kz, toward(0, 1));
    }
    function church(q: Slot, r: Random) {
        // church toward the street end, graveyard behind / beside it, fenced, a few trees
        const y = yOf(q);
        const cv = q.v, cu = q.u - q.side * (q.w / 2 - 11); // the church runs along u: tower (front) 10.4 m toward the street, apse 13.3 m back
        const [x, z] = at(cu, cv);
        put(C + "Church", x, y - .1, z, toward(-q.side, 0));
        edits.push({ kind: "path", line: [at(q.u - q.side * q.w / 2, cv), at(cu - q.side * 4, cv)], width: 2.5, paint: "gravel", closed: false });
        // graveyard: the rest of the slot behind the church
        const gu0 = cu + q.side * 14, gu1 = q.u + q.side * (q.w / 2 - 1);
        const gw = Math.abs(gu1 - gu0);
        if (gw < 5) return;
        const gu = (gu0 + gu1) / 2, gd = q.d - 2;
        fenceRect(gu, q.v, gw, gd, "fancy", q.side > 0 ? 3 : 1, 2);
        edits.push({ kind: "paint", poly: rect(gu, q.v, gw - .4, gd - .4), paint: "dirt" });
        for (let a = gu0 + q.side * 1.5; Math.abs(a - gu1) > 1; a += q.side * 2)
            for (let v = q.v - gd / 2 + 1.5; v < q.v + gd / 2 - 1.5; v += 1.6)
            {
                if (r.chance(.25)) continue;
                const [px, pz] = at(a + r.float(-.15, .15), v);
                put(C + (r.chance(.6) ? "Gravestone" : "GraveCross"), px, y, pz, toward(-q.side, 0) + r.float(-8, 8));
            }
        for (let i = 0; i < 2; i++) { const [tx, tz] = at(gu + r.float(-gw / 3, gw / 3), q.v + (i ? 1 : -1) * gd / 2.6); put(N + r.pick(["CommonTree_2", "CommonTree_4"])!, tx, y - .05, tz, r.float(0, 360), 2.4); }
    }
    function barracks(q: Slot, r: Random) {
        // barracks on the far side, its training yard in front toward the street
        const y = yOf(q);
        const bu = q.u + q.side * (q.w / 2 - 4.5);
        {
            // 19 m long along v: shrink a little in short rows
            const [x, z] = at(bu, q.v), s = Math.min(1, (q.d - 1) / 19);
            if (s > .7) pieces.push({ piece: C + "Barracks", matrix: place(x, y - .1, z, toward(-q.side, 0), s) });
        }
        const w = q.w - 10;
        if (w >= 6) training({ ...q, u: q.u - q.side * (q.w / 2 - w / 2 - .5), w, corners: rect(q.u - q.side * (q.w / 2 - w / 2 - .5), q.v, w, q.d) }, r);
        const [cx, cz] = at(bu - q.side * 5, q.v + q.d / 2 - 1.5);
        put(V + "crate", cx, y, cz, r.float(0, 360));
        put(V + "barrel", cx + sx * q.side, y, cz + sz * q.side);
    }
    function training(q: Slot, r: Random) {
        // fenced dirt yard: targets along the far v end facing the near end, dummies in a row, bench at the opening
        const y = yOf(q);
        const w = q.w - 1, d = q.d - 1;
        edits.push({ kind: "paint", poly: rect(q.u, q.v, w, d), paint: "dirt" });
        fenceRect(q.u, q.v, w, d, "simple", q.side > 0 ? 3 : 1, 3);
        const k = Math.max(2, Math.floor(w / 2.6));
        for (let i = 0; i < k; i++)
        {
            const u = q.u - w / 2 + (i + .5) * w / k;
            const [tx, tz] = at(u, q.v - d / 2 + 1.2);
            put(C + (r.chance(.5) ? "TargetWithArrows" : "Target"), tx, y, tz, toward(0, -1), TOY);
            if (i % 2 === 0) { const [dx, dz] = at(u, q.v + 1); put(C + "Dummy", dx, y, dz, toward(0, 1), TOY * .8); }
        }
        const [bx, bz] = at(q.u, q.v + d / 2 - 1.2);
        put(V + "bench", bx, y, bz, toward(0, -1));
        const [cx, cz] = at(q.u + w / 2 - 1.2, q.v + d / 2 - 1.2);
        put(V + "barrel", cx, y, cz);
    }
    function stables(q: Slot, r: Random) {
        // stable on the far side (along v, doors toward the street), fenced paddock in front
        const y = yOf(q);
        edits.push({ kind: "paint", poly: q.corners, paint: "dirt" });
        let pw = q.w - 1;
        if (q.d >= 16.7)
        {
            const [x, z] = at(q.u + q.side * (q.w / 2 - 3.6), q.v);
            pieces.push({ piece: C + "Stable", matrix: place(x, y - .1, z, toward(-q.side, 0)) });
            pw = q.w - 9;
        }
        if (pw < 5) return;
        const pd = Math.min(q.d - 2, 16), pu = q.u - q.side * (q.w / 2 - pw / 2 - .5);
        fenceRect(pu, q.v, pw, pd, "1", q.side > 0 ? 1 : 3, 3);
        const horses = r.int(2, 4);
        for (let i = 0; i < horses; i++) { const [x, z] = at(pu + r.float(-pw / 2 + 1.5, pw / 2 - 1.5), q.v + r.float(-pd / 2 + 2, pd / 2 - 2)); put("animals/farm/Horse", x, y, z, r.float(0, 360), .28); }
        const [ax, az] = at(pu - q.side * (pw / 2 - 1.2), q.v + pd / 2 - 1.5);
        put(V + "hay", ax, y, az, 0, .7);
        const [bx, bz] = at(pu - q.side * (pw / 2 - 1.2), q.v - pd / 2 + 1.5);
        put(V + "bucket", bx, y, bz);
    }
    function garden(q: Slot, r: Random) {
        // hedged square: gravel cross, a tree per bed, lantern in the middle, benches on the paths
        const y = yOf(q);
        edits.push({ kind: "path", line: [at(q.u - q.w / 2, q.v), at(q.u + q.w / 2, q.v)], width: 2, paint: "gravel", closed: false });
        edits.push({ kind: "path", line: [at(q.u, q.v - q.d / 2), at(q.u, q.v + q.d / 2)], width: 2, paint: "gravel", closed: false });
        const c = rect(q.u, q.v, q.w - 1, q.d - 1);
        for (let i = 0; i < 4; i++)
        {
            const [ax, az] = c[i], [bx, bz] = c[(i + 1) % 4], len = Math.hypot(bx - ax, bz - az), k = Math.floor(len / 1.3);
            for (let j = 0; j <= k; j++)
            {
                const t = j / k;
                if (Math.abs(t - .5) * len < 1.6) continue;
                put(N + "Bush_1", ax + (bx - ax) * t, y, az + (bz - az) * t, r.float(0, 360), .8);
            }
        }
        for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]])
        {
            const [x, z] = at(q.u + a * q.w / 4, q.v + b * q.d / 4);
            put(r.pick(TREES)!, x, y - .05, z, r.float(0, 360), r.float(2, 2.4));
            const [px, pz] = at(q.u + a * 1.7, q.v + b * 1.7);
            put(V + "flower-pot", px, y, pz, 0);
        }
        const [lx, lz] = at(q.u, q.v);
        put(V + "stone-lantern", lx, y, lz, 0);
        for (const [a, b] of [[0, 1], [0, -1], [1, 0], [-1, 0]])
        {
            const [x, z] = at(q.u + a * (q.w / 2 - 3) + b * 1.7, q.v + b * (q.d / 2 - 3) - a * 1.7);
            put(V + "bench", x, y, z, toward(-a, -b));
        }
    }
    function orchard(q: Slot, r: Random) {
        const cols = Math.max(2, Math.floor(q.w / 4.5)), rowsN = Math.max(2, Math.floor(q.d / 4.5));
        for (let i = 0; i < cols; i++)
            for (let j = 0; j < rowsN; j++)
            {
                const [x, z] = at(q.u - q.w / 2 + (i + .5) * q.w / cols, q.v - q.d / 2 + (j + .5) * q.d / rowsN);
                put(N + (r.chance(.8) ? "CommonTree_1" : "CommonTree_3"), x, h(x, z) - .05, z, r.float(0, 360), r.float(1.6, 1.9));
            }
        for (let i = 0; i + 1 < cols; i++) { const [x, z] = at(q.u - q.w / 2 + (i + 1) * q.w / cols, q.v); put(V + "basket", x, h(x, z), z, r.float(0, 360)); }
        const [wx, wz] = at(q.u + q.side * (q.w / 2 - 1), q.v - q.d / 2 + 1);
        put(V + "woodpile", wx, h(wx, wz), wz, toward(-q.side, 0));
    }
    function fill(q: Slot, r: Random) {
        if (o.fill)
        {
            const [x, z] = at(q.u, q.v), out = o.fill({ poly: q.corners, street: { line: street, width: STREET }, y: h(x, z), seed: r.uint() >>> 0 });
            pieces.push(...out.pieces); standins.push(...(out.standins ?? [])); props.push(...out.props); edits.push(...out.edits);
            return;
        }
        // left for the city; until then a house row on the street edge
        const d = 6;
        houseRow(q.u - q.side * (q.w / 2 - d / 2 - .5), q.v - q.d / 2, q.v + q.d / 2, -q.side, d, r);
    }
}
