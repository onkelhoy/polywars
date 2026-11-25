import { Random } from "@papit/random";
import { BAKED, DEFAULTS as HOUSE, building } from "@polywar/building-builder";
import { C, D, F, KITS, N, V } from "./kit";
import { distance, facing, inside, mul, place } from "./math";
import type { CastleArea, CastleEdit, CastleLayout, CastleOptions, CastleStyle, CastleZone, Ground, Line, Placement, Prop } from "./types";
import { gateSpan, walls } from "./walls";

export const CASTLE_STYLES = ["stone", "gothic", "ruin", "random"] as const;
export const DEFAULTS: CastleOptions = {
    seed: 1, style: "random", step: 7, towerEvery: 4, wobble: .4, houses: 8,
    moat: true, inner: true, stables: true, training: true, garden: true, orchard: true, market: true, artillery: true, banners: true,
};

const VILLAGE = "buildings/modular-village/";
const villagePiece = (p: string) => BAKED.has(p) ? `${VILLAGE}baked/${p}/model` : VILLAGE + p;
const TREES = ["CommonTree_1", "CommonTree_2", "CommonTree_3", "CommonTree_4", "CommonTree_5"].map(t => N + t);
const STREET = 5, LANE = 3, LANE_IN = 5.5;
type Quarter = { u: number; v: number; w: number; d: number; corners: Line };

/**
 * A planned castle on a ground area. The seed varies the details, the plan is fixed:
 * - wall ring (wobbly, towers on corners, one gate toward `entry`), moat + drawbridge
 * - main street gate -> castle (cobble), a plaza halfway (well, market tents, houses beside it)
 * - houses along the street between gate and plaza, lamps; a tree alley plaza -> castle
 * - a lane round the inside of the wall, cannons on it aimed out
 * - quarters beside the street: stable yard + paddock, training yard (front), formal garden, orchard (back)
 * - the castle at the back: hall, corner towers, keep tower, inner wall
 * Local frame: `v` toward the gate, `u` across. Pieces are asset paths under `assets/models`.
 */
export function castle(area: CastleArea, ground: Ground, options: Partial<CastleOptions> = {}): CastleLayout {
    const o = { ...DEFAULTS, ...options };
    const rng = new Random(o.seed);
    const style: CastleStyle = o.style === "random" ? rng.fork("style").pick(["stone", "gothic", "ruin"] as const)! : o.style;
    const kit = KITS[style], S = kit.outer.scale;
    const pieces: Placement[] = [], props: Prop[] = [], edits: CastleEdit[] = [], zones: CastleZone[] = [];
    const PROP = /^(props\/|nature\/|animals\/|buildings\/dungeon\/|buildings\/castle\/(Target|TargetWithArrows|Dummy|Well|Cannon|MarketTent)$)/;
    const put = (piece: string, x: number, y: number, z: number, deg = 0, s = 1) => {
        if (PROP.test(piece)) props.push({ asset: piece, x, y, z, yaw: deg, scale: s });
        else pieces.push({ piece, matrix: place(x, y, z, deg, s) });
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
    const ex = area.entry ? area.entry.x - area.x : 0, ez = area.entry ? area.entry.z - area.z : 1;
    let gate = 0, best = -Infinity;
    for (let i = 0; i < n; i++)
    {
        const [ax, az] = outline[i], [bx, bz] = outline[(i + 1) % n], mx = (ax + bx) / 2 - area.x, mz = (az + bz) / 2 - area.z;
        const d = (mx * ex + mz * ez) / Math.hypot(mx, mz);
        if (d > best) { best = d; gate = i; }
    }
    {
        // the gate segment is exactly one gate piece between its two towers
        const a = outline[gate], b = outline[(gate + 1) % n], mx = (a[0] + b[0]) / 2, mz = (a[1] + b[1]) / 2, l = Math.hypot(b[0] - a[0], b[1] - a[1]), half = gateSpan(kit.outer) / 2;
        outline[gate] = [mx - (b[0] - a[0]) / l * half, mz - (b[1] - a[1]) / l * half];
        outline[(gate + 1) % n] = [mx + (b[0] - a[0]) / l * half, mz + (b[1] - a[1]) / l * half];
    }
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

    // ---- frame: v toward the gate ----
    const [gax, gaz] = outline[gate], [gbx, gbz] = outline[(gate + 1) % n];
    const gx = (gax + gbx) / 2, gz = (gaz + gbz) / 2, gl = Math.hypot(gbx - gax, gbz - gaz);
    const gnx = (gbz - gaz) / gl, gnz = -(gbx - gax) / gl; // outward at the gate
    const fl = Math.hypot(gx - area.x, gz - area.z), fx = (gx - area.x) / fl, fz = (gz - area.z) / fl, sx = fz, sz = -fx;
    const at = (u: number, v: number): [number, number] => [area.x + sx * u + fx * v, area.z + sz * u + fz * v];
    const toward = (du: number, dv: number) => facing(sx * du + fx * dv, sz * du + fz * dv);
    const vg = fl;
    const gates = [{ x: gx, z: gz, yaw: facing(gnx, gnz) }];
    let back = 0; // wall distance behind the centre
    while (back < R * 2 && inside(outline, ...at(0, -back - 1))) back++;

    // ---- moat, drawbridge, road out ----
    const grow = (k: number) => outline.map(([x, z]) => { const dx = x - area.x, dz = z - area.z, l = Math.hypot(dx, dz); return [x + dx / l * k, z + dz / l * k] as [number, number]; });
    if (o.moat)
    {
        edits.push({ kind: "moat", line: grow(5), width: 4, depth: 2.2 });
        pieces.push({ piece: C + "Bridge", matrix: place(gx + gnx * .3 * S, ground.height(gx, gz) - .1, gz + gnz * .3 * S, facing(gnx, gnz), S * 1.1, S, 7 / .9) });
    }
    edits.push({ kind: "path", line: [[gx, gz], [gx + gnx * 30, gz + gnz * 30]], width: 3.5, paint: "dirt", closed: false });

    // ---- occupancy: circles + roads; everything placed checks in ----
    const taken: { x: number; z: number; r: number }[] = [];
    const roads: { line: Line; half: number }[] = [];
    const lineDist = (line: Line, x: number, z: number) => {
        let d = Infinity;
        for (let i = 0; i + 1 < line.length; i++)
        {
            const [ax, az] = line[i], [bx, bz] = line[i + 1], ex2 = bx - ax, ez2 = bz - az;
            const t = Math.max(0, Math.min(1, ((x - ax) * ex2 + (z - az) * ez2) / (ex2 * ex2 + ez2 * ez2 || 1)));
            d = Math.min(d, Math.hypot(ax + ex2 * t - x, az + ez2 * t - z));
        }
        return d;
    };
    /** free spot: inside the wall (clear of the lane unless `wall`), off the roads, not on anything */
    const free = (x: number, z: number, r: number, wall = false) =>
        inside(outline, x, z) && distance(outline, x, z) > r + (wall ? 1.5 : LANE_IN + LANE / 2 + .5)
        && roads.every(rd => lineDist(rd.line, x, z) > rd.half + r)
        && taken.every(t => Math.hypot(t.x - x, t.z - z) > t.r + r);
    const take = (x: number, z: number, r: number) => taken.push({ x, z, r });
    const h = (x: number, z: number) => ground.height(x, z);
    const flatPoly = (poly: Line, y: number, blend = 3) => edits.push({ kind: "flatten", poly, y, blend });
    const rect = (u: number, v: number, w: number, d: number): Line => [at(u - w / 2, v - d / 2), at(u + w / 2, v - d / 2), at(u + w / 2, v + d / 2), at(u - w / 2, v + d / 2)];
    const circle = (cx: number, cz: number, r: number, m = 16): Line => Array.from({ length: m }, (_, i) => [cx + Math.cos(i / m * Math.PI * 2) * r, cz + Math.sin(i / m * Math.PI * 2) * r]);

    // ---- the castle at the back: hall, corner towers, keep, inner wall ----
    const RI = 16, roomy = back > RI + 10 && o.inner;
    const vh = roomy ? -(back - RI - 8) : -(back - 12);
    const [hx, hz] = at(0, vh), hy = h(hx, hz);
    flatPoly(circle(hx, hz, roomy ? RI + 1 : 11), hy, 5);
    edits.push({ kind: "paint", poly: circle(hx, hz, roomy ? RI - 1 : 10), paint: "cobble" });
    zones.push({ name: "castle", poly: circle(hx, hz, roomy ? RI : 11) });
    const front = toward(0, 1);
    put(C + "Hall", hx, hy - .1, hz, front);
    for (const [cu, cv] of [[-7.4, -4.9], [7.4, -4.9], [-7.4, 5], [7.4, 5]]) { const [x, z] = at(cu, vh + cv); put(kit.inner.towers[0], x, hy - .2, z, front, S * 1.6); }
    { const [x, z] = at(rng.fork("keep").pick([-5, 5])!, vh - 9); put(kit.keep, x, hy - .2, z, front, S * 1.7); }
    take(hx, hz, roomy ? RI + 1 : 12);
    if (roomy)
    {
        const m = 8, line: Line = [], a0 = Math.atan2(fz, fx) - Math.PI / m; // ccw, segment 0 centred toward the gate
        for (let i = 0; i < m; i++) { const t = a0 + i * 2 * Math.PI / m; line.push([hx + Math.cos(t) * RI, hz + Math.sin(t) * RI]); }
        pieces.push(...walls(line, { height: () => hy }, kit.inner, { towers: new Set([0, 1, 3, 5, 7]), gates: new Set([0]), closed: true }, rng.fork("inner")).pieces);
    }

    // ---- main street, lane, plaza ----
    const vStart = vg - 2, vEnd = vh + (roomy ? RI : 7);
    const street: Line = [at(0, vStart), at(0, vEnd), at(0, vh + 6)];
    edits.push({ kind: "path", line: street, width: STREET, paint: "cobble", closed: false });
    roads.push({ line: street, half: STREET / 2 });
    edits.push({ kind: "path", line: grow(-LANE_IN), width: LANE, paint: "gravel", closed: true });
    const rp = Math.max(6, Math.min(9, (vStart - vEnd) / 6)), vp = (vStart + vEnd) / 2 + 2;
    const [px, pz] = at(0, vp), py = h(px, pz);
    if (o.market)
    {
        zones.push({ name: "plaza", poly: circle(px, pz, rp) });
        flatPoly(circle(px, pz, rp + 1), py);
        edits.push({ kind: "paint", poly: circle(px, pz, rp, 20), paint: "cobble" });
        put(V + "well", px, py, pz, toward(0, 1));
        const mr = rng.fork("market");
        for (const deg of [50, 130, -50, -130])
        {
            const a = deg * Math.PI / 180, u = Math.sin(a) * (rp - 1.8), v = Math.cos(a) * (rp - 1.8), [x, z] = at(u, vp + v);
            put(C + "MarketTent", x, py, z, toward(-u, -v));
            const [bx, bz] = at(u * 1.15 + Math.cos(a) * 2.1, vp + v * 1.15 - Math.sin(a) * 2.1);
            put(V + mr.pick(["barrel", "crate", "sack", "basket"])!, bx, py, bz, mr.float(0, 360));
        }
    }
    take(px, pz, rp);

    // ---- houses: beside the plaza, then along the street toward the gate ----
    const hr = rng.fork("houses");
    let houses = 0;
    const house = (u: number, v: number, side: number, w: number, d: number) => {
        const [x, z] = at(u, v), r = Math.max(w, d) / 2 + .3;
        if (houses >= o.houses || !free(x, z, r)) return false;
        const y = h(x, z), deg = toward(-side, 0), t = deg * Math.PI / 180;
        const b = building({ ...HOUSE, width: [w, w], depth: [d, d], floors: [2, 3], windmill: "off", waterwheel: "off", tunnel: "off", props: "off", ground: "off" }, hr.uint() >>> 0);
        const corners = [[-w / 2, -d / 2], [w / 2, -d / 2], [w / 2, d / 2], [-w / 2, d / 2]].map(([a, c]) => [x + Math.cos(t) * a + Math.sin(t) * c, z - Math.sin(t) * a + Math.cos(t) * c] as [number, number]);
        flatPoly(corners, y, 2.5);
        const m = mul(place(x, y, z, deg), place(-(w - 1) / 2, 0, -(d - 1) / 2));
        for (const p of b.pieces) pieces.push({ piece: villagePiece(p.piece), matrix: mul(m, p.matrix) });
        take(x, z, r);
        houses++;
        // life at the door
        const [dx, dz] = at(u - side * (d / 2 + .7), v + (hr.chance(.5) ? 1 : -1) * (w / 2 - .6));
        put(V + hr.pick(["barrel", "crate", "flower-pot", "bench", "sack"])!, dx, h(dx, dz), dz, toward(-side, 0));
        return true;
    };
    for (const side of [-1, 1]) house(side * (rp + 1.5 + 3), vp, side, hr.pick([6, 7])!, 6);
    for (let v = vp + rp + 1.5, k = 0; v < vStart - 4 && k < 12; k++)
    {
        const w = hr.pick([5, 6, 7])!, d = hr.pick([5, 6])!;
        for (const side of [-1, 1]) house(side * (STREET / 2 + 1.2 + d / 2), v + w / 2, side, w, d);
        v += w + 1.5;
    }
    for (let v = vEnd + 4, k = 0; v < vStart - 3; v += 9, k++)
    {
        const side = k % 2 ? 1 : -1, [x, z] = at(side * (STREET / 2 + .4), v);
        if (!taken.some(t => Math.hypot(t.x - x, t.z - z) < t.r + .3)) put(V + "street-lamp", x, h(x, z), z, toward(-side, 0));
    }
    for (let v = vp - rp - 3; v > vEnd + 2; v -= 6)
        for (const side of [-1, 1])
        {
            const [x, z] = at(side * (STREET / 2 + 1.6), v);
            if (free(x, z, 1)) { put(hr.pick(TREES)!, x, h(x, z) - .05, z, hr.float(0, 360), hr.float(2.3, 2.7)); take(x, z, 1); }
        }

    // ---- quarters: a rect beside the street, shrunk / shifted until it is inside (clear of the lane) ----
    const quarter = (side: number, v: number, w0: number, d0: number): Quarter | null => {
        for (let k = 0; k < 14; k++)
        {
            const w = w0 * (1 - k * .05), d = d0 * (1 - k * .05);
            for (const shift of [0, -3, 3, -6, 6])
            {
                const u = side * (STREET / 2 + 8.5 + w / 2), vv = v + shift, corners = rect(u, vv, w, d);
                const mids = corners.map((p, i) => { const q = corners[(i + 1) % 4]; return [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2] as [number, number]; });
                if ([...corners, ...mids].every(([x, z]) => inside(outline, x, z) && distance(outline, x, z) > LANE_IN + LANE / 2 + .5 && taken.every(t => Math.hypot(t.x - x, t.z - z) > t.r)))
                    return { u, v: vv, w, d, corners };
            }
        }
        return null;
    };
    const vFront = (vp + rp + vStart) / 2, vBack = (vp - rp + vEnd) / 2;
    const flip = rng.fork("flip").chance(.5) ? -1 : 1;
    const plan: [boolean, number, number, (q: Quarter, side: number, r: Random) => void, CastleZone["name"]][] = [
        [o.stables, -flip, vFront, stables, "stables"], [o.training, flip, vFront, training, "training"],
        [o.garden, -flip, vBack, garden, "garden"], [o.orchard, flip, vBack, orchard, "orchard"],
    ];
    for (const [want, side, v, fill, name] of plan)
    {
        if (!want) continue;
        const q = quarter(side, v, 26, 22);
        if (!q) continue;
        zones.push({ name, poly: q.corners });
        fill(q, side, rng.fork(name));
        const [x, z] = at(q.u, q.v);
        take(x, z, Math.min(q.w, q.d) / 2);
    }

    // ---- cannons on the lane, aimed out ----
    if (o.artillery)
    {
        const ar = rng.fork("artillery");
        for (const deg of [60, -60, 150, -150])
        {
            const a = deg * Math.PI / 180, du = Math.sin(a), dv = Math.cos(a);
            let t = 0;
            while (t < R * 2 && inside(outline, ...at(du * (t + 1), dv * (t + 1)))) t++;
            const [x, z] = at(du * (t - 3), dv * (t - 3));
            if (!free(x, z, 1.3, true)) continue;
            put(C + "Cannon", x, h(x, z), z, toward(du, dv) + ar.float(-5, 5));
            take(x, z, 1.3);
        }
    }

    // ---- along the lane: trees on its inner edge, stores against the wall on its outer edge ----
    {
        const lr = rng.fork("lane"), inner = grow(-(LANE_IN + LANE / 2 + 2)), outer = grow(-(LANE_IN - LANE / 2 - 1.3));
        const walk = (line: Line, every: number, fn: (x: number, z: number, dx: number, dz: number) => void) => {
            let carry = 0;
            for (let i = 0; i < line.length; i++)
            {
                const [ax, az] = line[i], [bx, bz] = line[(i + 1) % line.length], len = Math.hypot(bx - ax, bz - az);
                for (let t = carry; t < len; t += every) fn(ax + (bx - ax) * t / len, az + (bz - az) * t / len, (bx - ax) / len, (bz - az) / len);
                carry = (carry - len) % every; if (carry < 0) carry += every;
            }
        };
        const inZone = (x: number, z: number) => zones.some(zn => inside(zn.poly, x, z) || distance(zn.poly, x, z) < 3.5);
        walk(inner, 7, (x, z) => {
            if (!lr.chance(.55) || inZone(x, z) || !roads.every(rd => lineDist(rd.line, x, z) > rd.half + 2) || !taken.every(t => Math.hypot(t.x - x, t.z - z) > t.r + 1.5)) return;
            put(lr.pick(TREES)!, x, h(x, z) - .05, z, lr.float(0, 360), lr.float(2.2, 2.8));
            take(x, z, 1.2);
        });
        walk(outer, 11, (x, z, dx, dz) => {
            if (!lr.chance(.5) || inZone(x, z) || Math.hypot(x - gx, z - gz) < 9 || !taken.every(t => Math.hypot(t.x - x, t.z - z) > t.r + 1)) return;
            // a little store against the wall: 2-4 things in a row
            const k = lr.int(2, 5), deg = facing(dz, -dx);
            for (let j = 0; j < k; j++) { const px2 = x + dx * (j - k / 2) * 1.1, pz2 = z + dz * (j - k / 2) * 1.1; put(V + lr.pick(["barrel", "barrel", "crate", "woodpile", "bale", "sack", "log"])!, px2, h(px2, pz2), pz2, deg + lr.float(-15, 15)); }
            take(x, z, k * .6);
        });
    }

    // ---- gate torches, banners on flat towers ----
    for (const side of [-1, 1]) { const [x, z] = at(side * 2.6, vg - 2.5); put(D + "Torch", x, h(x, z) + .77, z); }
    if (o.banners) for (const t of ring.towers) if (kit.outer.flat.includes(t.piece)) put(V + "banner", t.x, t.top - .2, t.z, t.yaw - 90);

    return { seed: o.seed, style, outline, gates, zones, pieces, props, edits };

    function stables(q: Quarter, side: number, r: Random) {
        // stable on the far side (long side along v, doors toward the street), fenced paddock in front
        const y = h(...at(q.u, q.v));
        flatPoly(q.corners, y);
        edits.push({ kind: "paint", poly: q.corners, paint: "dirt" });
        let pw = q.w - 1, pd = Math.min(q.d - 2, 14), pv = q.v;
        if (q.d >= 16.7)
        {
            // along v on the far side, doors toward the street
            const [x, z] = at(q.u + side * (q.w / 2 - 3.6), q.v);
            pieces.push({ piece: C + "Stable", matrix: place(x, y - .1, z, toward(-side, 0)) });
            pw = q.w - 9;
        }
        else if (q.w >= 16.7)
        {
            // across on the gate end, doors toward the plaza side
            const [x, z] = at(q.u, q.v + q.d / 2 - 3.6);
            pieces.push({ piece: C + "Stable", matrix: place(x, y - .1, z, toward(0, -1)) });
            pd = q.d - 9; pv = q.v - 4.5;
        }
        if (pw < 5 || pd < 5) return;
        const pu = q.u - side * (q.w / 2 - pw / 2 - .5), pc = rect(pu, pv, pw, pd);
        for (let i = 0; i < 4; i++) fence(pc[i], pc[(i + 1) % 4], i === 0 ? .5 : -1);
        const horses = r.int(2, 4);
        for (let i = 0; i < horses; i++) { const [x, z] = at(pu + r.float(-pw / 2 + 1.5, pw / 2 - 1.5), pv + r.float(-pd / 2 + 2, pd / 2 - 2)); put("animals/farm/Horse", x, y, z, r.float(0, 360), .28); }
        const [ax, az] = at(pu + side * (pw / 2 - 1.2), pv + pd / 2 - 1.5);
        put(V + "hay", ax, y, az, 0, .7);
        const [bx, bz] = at(pu + side * (pw / 2 - 1.2), pv - pd / 2 + 1.5);
        put(V + "bucket", bx, y, bz);
    }
    function training(q: Quarter, side: number, r: Random) {
        // fenced yard: targets on the far side, dummies between, bench + barrels by the opening
        const y = h(...at(q.u, q.v));
        flatPoly(q.corners, y);
        edits.push({ kind: "paint", poly: q.corners, paint: "dirt" });
        for (let i = 0; i < 4; i++) fence(q.corners[i], q.corners[(i + 1) % 4], i === (side > 0 ? 3 : 1) ? .5 : -1, V + "fence", 4.16);
        const rows = Math.max(2, Math.floor(q.d / 3.2));
        for (let i = 0; i < rows; i++)
        {
            const v = q.v - q.d / 2 + (i + .5) * q.d / rows;
            const [tx, tz] = at(q.u + side * (q.w / 2 - 1.5), v);
            put(C + (r.chance(.5) ? "TargetWithArrows" : "Target"), tx, y, tz, toward(-side, 0), S);
            if (i % 2 === 0) { const [dx, dz] = at(q.u, v); put(C + "Dummy", dx, y, dz, toward(-side, 0), S * .8); }
        }
        const [bx, bz] = at(q.u - side * (q.w / 2 - 1.2), q.v + q.d / 2 - 2);
        put(V + "bench", bx, y, bz, toward(side, 0));
        const [cx, cz] = at(q.u - side * (q.w / 2 - 1.2), q.v - q.d / 2 + 1.5);
        put(V + "barrel", cx, y, cz);
        put(V + "crate", cx + sx * side * .8, y, cz + sz * side * .8, r.float(0, 360));
    }
    function garden(q: Quarter, side: number, r: Random) {
        // hedged square: gravel cross, a tree per bed, lantern in the middle, benches on the paths
        const y = h(...at(q.u, q.v));
        flatPoly(q.corners, y);
        edits.push({ kind: "path", line: [at(q.u - q.w / 2, q.v), at(q.u + q.w / 2, q.v)], width: 2, paint: "gravel", closed: false });
        edits.push({ kind: "path", line: [at(q.u, q.v - q.d / 2), at(q.u, q.v + q.d / 2)], width: 2, paint: "gravel", closed: false });
        const c = q.corners;
        for (let i = 0; i < 4; i++)
        {
            const [ax, az] = c[i], [bx, bz] = c[(i + 1) % 4], len = Math.hypot(bx - ax, bz - az), k = Math.floor(len / 1.3);
            for (let j = 0; j <= k; j++)
            {
                const t = j / k;
                if (Math.abs(t - .5) * len < 1.6) continue; // opening at each path end
                put(N + "Bush_1", ax + (bx - ax) * t, y, az + (bz - az) * t, r.float(0, 360), .8);
            }
        }
        for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]])
        {
            const [x, z] = at(q.u + a * q.w / 4, q.v + b * q.d / 4);
            put(r.pick(TREES)!, x, y - .05, z, r.float(0, 360), r.float(2, 2.4));
            const [px2, pz2] = at(q.u + a * 1.7, q.v + b * 1.7);
            put(V + "flower-pot", px2, y, pz2, 0);
        }
        const [lx, lz] = at(q.u, q.v);
        put(V + "stone-lantern", lx, y, lz, 0);
        for (const [a, b] of [[0, 1], [0, -1], [1, 0], [-1, 0]])
        {
            const [x, z] = at(q.u + a * (q.w / 2 - 3) + b * 1.7, q.v + b * (q.d / 2 - 3) - a * 1.7);
            put(V + "bench", x, y, z, toward(a ? 0 : 1, b ? 0 : 1) + (a < 0 || b < 0 ? 180 : 0));
        }
    }
    function orchard(q: Quarter, side: number, r: Random) {
        // fruit trees in rows, baskets, a wood pile in the corner
        const cols = Math.max(2, Math.floor(q.w / 4.5)), rows = Math.max(2, Math.floor(q.d / 4.5));
        for (let i = 0; i < cols; i++)
            for (let j = 0; j < rows; j++)
            {
                const [x, z] = at(q.u - q.w / 2 + (i + .5) * q.w / cols, q.v - q.d / 2 + (j + .5) * q.d / rows);
                put(N + (r.chance(.8) ? "CommonTree_1" : "CommonTree_3"), x, h(x, z) - .05, z, r.float(0, 360), r.float(1.6, 1.9));
            }
        for (let i = 0; i < 3; i++) { const [x, z] = at(q.u - q.w / 2 + (i + 1) * q.w / cols, q.v); put(V + "basket", x, h(x, z), z, r.float(0, 360)); }
        const [wx, wz] = at(q.u + side * (q.w / 2 - 1), q.v - q.d / 2 + 1);
        put(V + "woodpile", wx, h(wx, wz), wz, toward(-side, 0));
    }
    function fence(a: [number, number], b: [number, number], gapAt = -1, asset = F + "Fence", length = 5.9) {
        // fence models run along their own x
        const len = Math.hypot(b[0] - a[0], b[1] - a[1]), k = Math.max(1, Math.round(len / length)), deg = facing(-(b[1] - a[1]) / len, (b[0] - a[0]) / len);
        for (let j = 0; j < k; j++)
        {
            const t = (j + .5) / k;
            if (gapAt >= 0 && Math.abs(t - gapAt) < .5 / k) continue;
            const x = a[0] + (b[0] - a[0]) * t, z = a[1] + (b[1] - a[1]) * t;
            pieces.push({ piece: asset, matrix: place(x, h(x, z), z, deg, len / (k * length), 1, 1) });
        }
    }
}
