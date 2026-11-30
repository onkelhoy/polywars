import { Random } from "@papit/random";
import { BAKED, DEFAULTS as HOUSE, building } from "@polywar/building-builder";
import { simplex } from "@polywar/noise";
import { cityGround } from "./ground";
import { Buckets, bounds, circle, facing, inside, lineDist, mul, overlap, place, rect, segDist } from "./math";
import { backyard } from "@polywar/backyard";
import type { Settings, SideRole } from "@polywar/building-builder";
import type { CityArea, CityEdit, CityKind, CityLayout, CityOptions, CitySize, Ground, Landmark, Line, Lot, Placement, Prop, Street, StreetKind } from "./types";

export const CITY_SIZES = ["hamlet", "village", "town", "city"] as const;
export const CITY_KINDS = ["whole", "centre", "oldtown", "village"] as const;
/** kit scale: one building-builder cell in metres (cell 1 -> storey 3 m, door ~2.1 m) */
export const KIT = 1.5;
export const CITY_DEFAULTS: CityOptions = { seed: 1, size: "town", kind: "whole", farms: true, skip: [], walls: "auto", wallStep: 13, wallGate: 24.6, avoid: [], streets: [], maxSlope: .28, maxCut: 2 };
/** walls per size when "auto": villages open, towns one ring, cities an old inner ring + an outer one */
const AUTO_WALLS: Record<CitySize, number> = { hamlet: 0, village: 0, town: 1, city: 2 };

const VILLAGE = "buildings/modular-village/", C = "buildings/castle/", V = "props/village/", N = "nature/";
const kit = (p: string) => BAKED.has(p) ? `${VILLAGE}baked/${p}/model` : VILLAGE + p;
const TREES = [1, 2, 3, 4, 5].map(i => `${N}CommonTree_${i}`);
const STALLS = ["fruit-stall", "bread-stall", "fish-stall", "cloth-stall", "pottery-stall"].map(s => V + s);

/** per size: radius, main roads, rings (fractions of R), alleys, square radius, landmarks */
const SIZES: Record<CitySize, { R: number; mains: number; rings: number[]; alleys: number; square: number; marks: Landmark[] }> = {
    hamlet: { R: 38, mains: 2, rings: [], alleys: 2, square: 6, marks: ["square"] },
    village: { R: 70, mains: 3, rings: [], alleys: 9, square: 9, marks: ["square", "church", "market"] },
    town: { R: 125, mains: 4, rings: [.5], alleys: 34, square: 13, marks: ["square", "church", "hall", "market", "library", "monument", "stage", "park"] },
    city: { R: 200, mains: 6, rings: [.33, .66], alleys: 90, square: 17, marks: ["square", "church", "hall", "market", "library", "university", "monument", "monument", "stage", "park", "park"] },
};
const WIDTH: Record<StreetKind, number> = { main: 5, ring: 4, lane: 3, alley: 2.2 };
/** landmark / square pads: at most PAD_CUT m cut or fill over the footprint + PAD_GROW m */
const PAD_CUT = 4, PAD_GROW = 4;
/** lots closer than TERRACE_GAP m step at most TERRACE_STEP m + TERRACE_BANK per metre between them (the bank the town press can slope) */
const TERRACE_GAP = 24, TERRACE_STEP = 1.5, TERRACE_BANK = .35;

/**
 * An organic town grown on the ground: main roads wander out from the square following the slope, rings join them,
 * lanes and alleys branch off and join back. Houses line every street: joined rows in the dense centre, gaps outward,
 * single houses with gardens at the edge. Wealth (noise + centre + high ground) sets size, storeys, stone, gardens.
 * Landmarks (church, hall, market, library, university at the edge, monuments, stage, parks) go where they fit.
 */
export function city(area: CityArea, ground: Ground, options: Partial<CityOptions> = {}): CityLayout {
    const o = { ...CITY_DEFAULTS, ...options };
    const S = SIZES[o.size], rng = new Random(o.seed);
    const R = area.poly ? area.radius : Math.min(area.radius, S.R), cx = area.x, cz = area.z;
    const h = (x: number, z: number) => ground.height(x, z);
    /** nothing built on water: corners, edges every ~3 m and the middle */
    const wet = ground.water && ((x: number, z: number) => ground.water!(x, z));
    const edge = (poly: Line): Line => { const out: Line = []; let cx = 0, cz = 0; for (let i = 0; i < poly.length; i++) { const [ax, az] = poly[i], [bx, bz] = poly[(i + 1) % poly.length], m = Math.ceil(Math.hypot(bx - ax, bz - az) / 3); cx += ax / poly.length; cz += az / poly.length; for (let k = 1; k < m; k++) out.push([ax + (bx - ax) * k / m, az + (bz - az) * k / m]); } out.push([cx, cz]); return out; };
    const n1 = simplex(o.seed * 7 + 1), n2 = simplex(o.seed * 7 + 2), wig = simplex(o.seed * 7 + 3);
    const hc = h(cx, cz);
    const kept = (x: number, z: number) => o.avoid.every(a => Math.hypot(x - a.x, z - a.z) > a.r);
    const allowed = (x: number, z: number) => kept(x, z) && (area.poly ? inside(area.poly, x, z) : Math.hypot(x - cx, z - cz) < R * 1.25);
    const urban = (x: number, z: number) => kept(x, z) && (area.poly ? inside(area.poly, x, z) : Math.hypot(x - cx, z - cz) < R);

    const density = (x: number, z: number) => {
        const r = Math.hypot(x - cx, z - cz) / R;
        const base = KIND[o.kind](r);
        return clamp(base + .12 * n2(x / 60, z / 60));
    };
    const wealth = (x: number, z: number) => {
        const r = Math.hypot(x - cx, z - cz) / R;
        return clamp(.45 + .38 * n1(x / 110, z / 110) + .25 * (1 - r) * (1 - r) - .1 + clamp((h(x, z) - hc) / 25, -1, 1) * .15);
    };

    const standins: Placement[] = [];
    const streets: Street[] = [], lots: Lot[] = [], pieces: Placement[] = [], props: Prop[] = [], edits: CityEdit[] = [];
    const landmarks: CityLayout["landmarks"] = [];
    const segs = new Buckets<{ ax: number; az: number; bx: number; bz: number; hw: number; street: number }>(12);
    const solids = new Buckets<Line>(16);
    const addSolid = (poly: Line) => { const b = bounds(poly); solids.add(poly, b.x0, b.z0, b.x1, b.z1); };
    const put = (asset: string, x: number, z: number, yaw = 0, scale = 1, y = h(x, z)) => props.push({ asset, x, y, z, yaw, scale });
    const piece = (p: string, x: number, z: number, yaw: number, s = 1, y = h(x, z)) => pieces.push({ piece: p, matrix: place(x, y, z, yaw, s) });

    const given = new Set<Street>();
    function addStreet(line: Line, kind: StreetKind, width = WIDTH[kind], hw = width / 2) {
        if (line.length < 2) return;
        const i = streets.length;
        streets.push({ line, width, kind });
        for (let k = 0; k + 1 < line.length; k++)
        {
            const [ax, az] = line[k], [bx, bz] = line[k + 1];
            segs.add({ ax, az, bx, bz, hw, street: i }, Math.min(ax, bx) - hw, Math.min(az, bz) - hw, Math.max(ax, bx) + hw, Math.max(az, bz) + hw);
        }
    }
    /** nearest street point within r (not street `skip`) */
    function nearest(x: number, z: number, r: number, skip = -1) {
        let best: { d: number; x: number; z: number; street: number } | null = null;
        for (const s of segs.near(x - r, z - r, x + r, z + r))
        {
            if (s.street === skip) continue;
            const ex = s.bx - s.ax, ez = s.bz - s.az, t = clamp(((x - s.ax) * ex + (z - s.az) * ez) / (ex * ex + ez * ez || 1));
            const px = s.ax + ex * t, pz = s.az + ez * t, d = Math.hypot(px - x, pz - z);
            if (d < r && (!best || d < best.d)) best = { d, x: px, z: pz, street: s.street };
        }
        return best;
    }
    /** a street that walks from (x, z) along `a` (radians, 0 = +X), keeping to the contour, joining others it meets */
    function walk(x: number, z: number, a: number, length: number, kind: StreetKind, opts: { join?: boolean; from?: number; step?: number; target?: [number, number] } = {}): Line {
        const step = opts.step ?? (kind === "alley" ? 3 : 5), line: Line = [[x, z]];
        let travelled = 0;
        while (travelled < length)
        {
            let best = a, score = Infinity;
            for (const turn of [-.45, -.22, 0, .22, .45])
            {
                const b = a + turn + wig(x / 40, z / 40 + line.length) * (kind === "main" ? .12 : .3);
                const nx = x + Math.cos(b) * step, nz = z + Math.sin(b) * step;
                let s = Math.abs(h(nx, nz) - h(x, z)) * (kind === "main" ? 1.5 : 3) + Math.abs(turn) * (kind === "main" ? 2.2 : .8);
                if (opts.target) { const [tx, tz] = opts.target; s += Math.hypot(tx - nx, tz - nz) * .25; }
                if (s < score) { score = s; best = b; }
            }
            a = best;
            const nx = x + Math.cos(a) * step, nz = z + Math.sin(a) * step;
            if (!allowed(nx, nz)) break;
            if (opts.join && travelled > 6)
            {
                const hit = nearest(nx, nz, WIDTH[kind] + 2.5, streets.length);
                if (hit) { line.push([hit.x, hit.z]); return line; }
            }
            x = nx; z = nz; line.push([x, z]); travelled += step;
            if (opts.target && Math.hypot(opts.target[0] - x, opts.target[1] - z) < step) { line.push(opts.target); break; }
        }
        return line;
    }

    // ---- the main square ----
    const skip = new Set(o.skip), marks = S.marks.filter(m => !skip.has(m));
    const sqR = S.square * (o.kind === "village" ? .7 : 1);
    // a pad needs at most PAD_CUT m cut / fill over its footprint + PAD_GROW m (else another spot, or none)
    const rise = (poly: Line, grow = PAD_GROW) => {
        let lo = Infinity, hi = -Infinity;
        const [x0, z0, x1, z1] = [Math.min(...poly.map(p => p[0])) - grow, Math.min(...poly.map(p => p[1])) - grow, Math.max(...poly.map(p => p[0])) + grow, Math.max(...poly.map(p => p[1])) + grow];
        for (let z = z0; z <= z1 + .01; z += Math.max(1.5, (z1 - z0) / 8)) for (let x = x0; x <= x1 + .01; x += Math.max(1.5, (x1 - x0) / 8))
            if (inside(poly, x, z) || lineDist(poly, x, z, true) <= grow) { const y = h(x, z); lo = Math.min(lo, y); hi = Math.max(hi, y); }
        return { lo, hi, y: (lo + hi) / 2, ok: hi - lo <= PAD_CUT * 2 };
    };
    const sqPad = rise(circle(cx, cz, sqR, 9, .12, o.seed));
    if (!sqPad.ok) marks.splice(marks.indexOf("square"), 1);
    const hs = sqPad.y;
    if (marks.includes("square"))
    {
        const sq = circle(cx, cz, sqR, 9, .12, o.seed);
        addSolid(sq);
        edits.push({ kind: "paint", poly: sq, paint: "cobble" }, { kind: "flatten", poly: sq, y: hs, blend: 6 });
        landmarks.push({ kind: "square", x: cx, z: cz, poly: sq, y: hs });
        addStreet([...sq, sq[0]], "ring");
    }

    // streets that are already there (a castle's main street): houses line them, no paint
    for (const g of o.streets) { addStreet(g.line, g.kind, g.width); given.add(streets[streets.length - 1]); }

    // ---- main roads out (and in from the entries) ----
    const a0 = rng.float(0, Math.PI * 2), mains: Line[] = [];
    for (let i = 0; i < S.mains; i++)
    {
        const a = a0 + i / S.mains * Math.PI * 2 + rng.float(-.35, .35);
        const line = walk(cx + Math.cos(a) * sqR, cz + Math.sin(a) * sqR, a, R * 1.2, "main");
        mains.push(line); addStreet(line, "main");
    }
    for (const [ex, ez] of area.entries ?? [])
    {
        const line = walk(ex, ez, Math.atan2(cz - ez, cx - ex), Math.hypot(cx - ex, cz - ez) * 1.5, "main", { join: true, target: [cx, cz] });
        mains.push(line); addStreet(line, "main");
    }
    // ---- city walls: rings just outside the ring roads, a gate where a main road crosses; segments block houses and lanes ----
    const wallCount = area.poly ? 0 : o.walls === "auto" ? AUTO_WALLS[o.size] : o.walls === "two" ? 2 : o.walls === "one" ? 1 : 0;
    const wallAt = wallCount === 2 ? [S.rings[0] ?? .33, S.rings[1] ?? .66] : wallCount === 1 ? [S.rings[S.rings.length - 1] ?? .6] : [];
    const cityWalls: CityLayout["walls"] = [];
    for (const f of wallAt) cityWalls.push(wallRing(f));
    // ---- rings: wobbly loops that keep to the contour a bit ----
    for (const f of S.rings)
    {
        const r0 = f * R, line: Line = [], m = Math.max(16, Math.round(r0 * Math.PI * 2 / 7));
        for (let i = 0; i <= m; i++)
        {
            const a = a0 + i / m * Math.PI * 2, r = r0 * (1 + .16 * n2(Math.cos(a) * 1.3 + f * 9, Math.sin(a) * 1.3));
            const x = cx + Math.cos(a) * r, z = cz + Math.sin(a) * r;
            if (allowed(x, z)) line.push([x, z]);
            else if (line.length) { addStreet(line.splice(0), "ring"); }
        }
        addStreet(line, "ring");
    }
    // ---- lanes and alleys: branch off, wander, join back; more where it's dense ----
    const branches = Math.round(S.alleys * KIND_BRANCH[o.kind]);
    for (let n = 0, tries = 0; n < branches && tries < branches * 8; tries++)
    {
        const s = streets[rng.int(0, streets.length)], k = rng.int(0, s.line.length - 1);
        const [ax, az] = s.line[k], [bx, bz] = s.line[k + 1], t = rng.float(.2, .8);
        const x = ax + (bx - ax) * t, z = az + (bz - az) * t, dens = density(x, z);
        if (!urban(x, z) || !rng.chance(.25 + dens * .75)) continue;
        const kind: StreetKind = dens > .55 && rng.chance(.7) ? "alley" : "lane";
        const side = rng.chance(.5) ? 1 : -1, along = Math.atan2(bz - az, bx - ax);
        const a = along + side * (Math.PI / 2 + rng.float(-.5, .5)), off = s.width / 2 + .5;
        const sx = x + Math.cos(a) * off, sz = z + Math.sin(a) * off;
        // no branch right beside another one
        if (nearest(sx + Math.cos(a) * 7, sz + Math.sin(a) * 7, 5)) continue;
        const line = walk(sx, sz, a, rng.float(18, 30 + (1 - dens) * 50), kind, { join: true });
        line.unshift([x, z]);
        if (line.length < 4) continue;
        addStreet(line, kind); n++;
    }
    for (const s of streets)
    {
        if (given.has(s)) continue;
        const centre = s.line.some(([x, z]) => density(x, z) > .5);
        edits.push({ kind: "path", line: s.line, width: s.width, paint: s.kind === "alley" || s.kind === "lane" ? (centre ? "cobble" : "dirt") : (centre || s.kind === "main" ? "cobble" : "gravel"), closed: false });
    }

    // ---- fitting a rect beside a street ----
    const clearOfStreets = (poly: Line) => {
        const b = bounds(poly);
        for (const s of segs.near(b.x0 - 4, b.z0 - 4, b.x1 + 4, b.z1 + 4))
        {
            for (let i = 0; i < 4; i++)
            {
                const [x0, z0] = poly[i], [x1, z1] = poly[(i + 1) % 4], len = Math.hypot(x1 - x0, z1 - z0), m = Math.max(1, Math.ceil(len));
                for (let k = 0; k <= m; k++) { const x = x0 + (x1 - x0) * k / m, z = z0 + (z1 - z0) * k / m; if (segDist(x, z, s.ax, s.az, s.bx, s.bz) < s.hw + .15) return false; }
            }
            if (inside(poly, s.ax, s.az)) return false;
        }
        return true;
    };
    const free = (poly: Line) => {
        const b = bounds(poly), shrunk = shrink(poly, .25);
        for (const p of solids.near(b.x0, b.z0, b.x1, b.z1)) if (overlap(shrunk, p)) return false;
        if (wet && (poly.some(([x, z]) => wet(x, z)) || edge(poly).some(([x, z]) => wet(x, z)))) return false;
        return poly.every(([x, z]) => urban(x, z)) && clearOfStreets(poly);
    };
    /** frontage at arc point (x, z) with tangent (tx, tz), side ±1: a w x d rect set back `gap` from the street */
    const frontage = (x: number, z: number, tx: number, tz: number, side: number, hw: number, w: number, d: number, gap = .2) => {
        const nx = -tz * side, nz = tx * side, off = hw + gap + d / 2;
        const lx = x + nx * off, lz = z + nz * off, yaw = facing(-nx, -nz);
        return { x: lx, z: lz, yaw, poly: rect(lx, lz, yaw, w, d) };
    };
    /** walk a street's sides at `step` metres: (x, z, tangent, side, street) */
    function* frontages(step: number, order: Street[] = streets) {
        for (const s of order) for (const side of [1, -1])
        {
            let carry = 0;
            for (let k = 0; k + 1 < s.line.length; k++)
            {
                const [ax, az] = s.line[k], [bx, bz] = s.line[k + 1], len = Math.hypot(bx - ax, bz - az);
                if (len < .01) continue;
                const tx = (bx - ax) / len, tz = (bz - az) / len;
                for (let u = carry; u < len; u += step) yield { x: ax + tx * u, z: az + tz * u, tx, tz, side, s };
                carry = (carry - len) % step; if (carry < 0) carry += step;
            }
        }
    }
    /** best spot for a w x d footprint beside a street, scored (lower is better) */
    function fit(w: number, d: number, score: (x: number, z: number, s: Street) => number, gap = .5) {
        let best: { x: number; z: number; yaw: number; poly: Line } | null = null, bs = Infinity;
        for (const f of frontages(3))
        {
            const p = frontage(f.x, f.z, f.tx, f.tz, f.side, f.s.width / 2, w, d, gap);
            const sc = score(p.x, p.z, f.s);
            if (sc >= bs || !free(p.poly) || !rise(p.poly).ok) continue;
            bs = sc; best = p;
        }
        return best;
    }
    const flat = (poly: Line, blend = 2.5) => { const y = Math.min(...poly.map(([x, z]) => h(x, z))); edits.push({ kind: "flatten", poly, y, blend }); return y; };
    /** a landmark's pad: the middle of its ground (half cut, half fill) */
    const pad = (poly: Line, blend = 3) => { const y = rise(poly, 0).y; edits.push({ kind: "flatten", poly, y, blend }); return y; };
    const distC = (x: number, z: number) => Math.hypot(x - cx, z - cz) / R;

    /** a kit building: exactly w x d (walls), local +Z (front) toward yaw; sides: +X, front, -X, back (see building-builder SideRole) */
    function house(x: number, z: number, y: number, yaw: number, wm: number, dm: number, floors: number, rich: number, r: Random, extra: Partial<Settings> = {}, paint?: number) {
        // lot metres -> kit cells (a cell is KIT m: storeys 3 m, doors over head height)
        const w = Math.max(3, Math.round(wm / KIT)), d = Math.max(3, Math.round(dm / KIT));
        const b = building({
            ...HOUSE, width: [w, w], depth: [d, d], floors: [floors, floors], shape: "rect", exact: true,
            windmill: "off", waterwheel: "off", tunnel: "off", ground: "off", props: "off",
            stone: rich > .55 ? "on" : rich < .3 ? "off" : "random", timber: rich > .8 && r.chance(.5) ? "off" : "on",
            chimney: rich > .4 ? "on" : "random", jetty: floors > 1 ? "random" : "off", balcony: rich > .6 ? "random" : "off", awning: "off",
            windows: rich > .7 ? "Rounded" : rich < .3 ? "Single" : "random", ...extra,
        }, r.uint() >>> 0);
        const m = mul(place(x, y, z, yaw, KIT), place(-(w - 1) / 2, 0, -(d - 1) / 2));
        for (const p of b.pieces) pieces.push({ piece: kit(p.piece), matrix: mul(m, p.matrix), paint });
        for (const p of b.standin) standins.push({ piece: VILLAGE + p.piece, matrix: mul(m, p.matrix), paint });
        return { b, m, w, d };
    }
    const local = (x: number, z: number, yaw: number, u: number, v: number): [number, number] => {
        const r = yaw * Math.PI / 180, c = Math.cos(r), s = Math.sin(r);
        return [x + c * u + s * v, z - s * u + c * v];
    };
    const landmarkPolys: Line[] = [];
    let yardCount = 0;
    const mark = (kind: Landmark, x: number, z: number, poly: Line, y: number) => { addSolid(poly); landmarkPolys.push(poly); landmarks.push({ kind, x, z, poly, y }); };

    // ---- landmarks ----
    const lr = rng.fork("landmarks");
    for (const m of marks)
    {
        if (m === "square") continue;
        if (m === "church")
        {
            // big church right by the square (cathedral in a city), front to the street
            const s = o.size === "city" ? 1.35 : 1, w = 10 * s, d = 25 * s;
            const p = fit(w, d, (x, z) => distC(x, z) * 3 + lr.float(0, .3), 1.5);
            if (!p) continue;
            const y = pad(p.poly, 4), [x, z] = local(p.x, p.z, p.yaw, 0, -1.4 * s);
            piece(C + "Church", x, z, p.yaw, s, y - .1); mark(m, p.x, p.z, p.poly, y);
            // graveyard behind
            for (let i = 0; i < 5; i++) { const [gx, gz] = local(p.x, p.z, p.yaw, lr.float(-w / 2, w / 2) * 1.4, -d / 2 - lr.float(1, 5)); if (free(rect(gx, gz, 0, 1, 1))) put(C + (lr.chance(.5) ? "Gravestone" : "GraveCross"), gx, gz, p.yaw + lr.float(-8, 8)); }
        }
        else if (m === "hall")
        {
            const p = fit(15, 11, (x, z) => distC(x, z) * 4 + lr.float(0, .2), 1);
            if (!p) continue;
            const y = pad(p.poly, 3); piece(C + "Hall", p.x, p.z, p.yaw, 1, y - .1); mark(m, p.x, p.z, p.poly, y);
            for (const side of [-1, 1]) { const [bx, bz] = local(p.x, p.z, p.yaw, side * 5, 6.5); put(V + "banner", bx, bz, p.yaw); }
        }
        else if (m === "library")
        {
            // stone, rounded windows, three storeys, rich quarter near the centre
            const p = fit(12, 9, (x, z) => distC(x, z) * 2 - wealth(x, z) * 3 + lr.float(0, .3), 1);
            if (!p) continue;
            const y = pad(p.poly); house(p.x, p.z, y, p.yaw, 12, 9, 3, 1, lr, { stone: "on", timber: "off", windows: "Rounded", jetty: "off", chimney: "off" }); mark(m, p.x, p.z, p.poly, y);
            for (const side of [-1, 1]) { const [bx, bz] = local(p.x, p.z, p.yaw, side * 3, 5.6); put(V + "bench", bx, bz, p.yaw); }
        }
        else if (m === "university")
        {
            // a courtyard of three wings at the edge, rich side, trees on the lawn
            const W = 28, D = 24;
            const p = fit(W, D, (x, z) => Math.abs(distC(x, z) - .8) * 6 - wealth(x, z) * 2 + lr.float(0, .5), 2);
            if (!p) continue;
            const y = pad(p.poly, 4), ex = { stone: "on", timber: "off", windows: "Rounded", jetty: "off" } as const;
            { const [x, z] = local(p.x, p.z, p.yaw, 0, -D / 2 + 4.5); house(x, z, y, p.yaw, 26, 9, 3, 1, lr, ex); }
            for (const side of [-1, 1]) { const [x, z] = local(p.x, p.z, p.yaw, side * (W / 2 - 4), 3); house(x, z, y, p.yaw + side * 90, 14, 8, 2, 1, lr, ex); }
            for (let i = 0; i < 4; i++) { const [x, z] = local(p.x, p.z, p.yaw, (i - 1.5) * 4.5, 6); put(TREES[lr.int(0, TREES.length)], x, z, lr.float(0, 360), lr.float(1.2, 1.5), y); }
            { const [x, z] = local(p.x, p.z, p.yaw, 0, 3); put(V + "well", x, z, 0, 1, y); }
            edits.push({ kind: "paint", poly: rect(...local(p.x, p.z, p.yaw, 0, 6), p.yaw, 3, D / 2 - 1), paint: "gravel" });
            mark(m, p.x, p.z, p.poly, y);
        }
        else if (m === "monument" || m === "park" || m === "stage")
        {
            // a small square off a street: monument (obelisk), park (trees + benches) or stage (show + benches)
            const r = m === "park" ? 9 : 7;
            const p = fit(r * 2, r * 2, (x, z) => (m === "park" ? Math.abs(distC(x, z) - .55) : distC(x, z)) * 4 - (m === "park" ? wealth(x, z) : 0) + lr.float(0, 1.2), .5);
            if (!p) continue;
            const y = pad(p.poly, 3), sq = circle(p.x, p.z, r, 9, .1, lr.float(0, 9));
            edits.push({ kind: "paint", poly: sq, paint: m === "park" ? "gravel" : "cobble" }); mark(m, p.x, p.z, p.poly, y);
            // memorial: one big old tree, stone lanterns round it, benches facing it
            if (m === "monument") { put(TREES[lr.int(0, TREES.length)], p.x, p.z, lr.float(0, 360), 2.6, y); for (let i = 0; i < 4; i++) { const [x, z] = local(p.x, p.z, i * 90 + 45, 0, 4.2); put(V + (i % 2 ? "bench" : "stone-lantern"), x, z, i * 90 + 45 + 180, 1, y); } }
            else if (m === "stage") { piece(C + "Guillotine", ...local(p.x, p.z, p.yaw, 0, -2), p.yaw, 1, y); for (let i = 0; i < 6; i++) { const [x, z] = local(p.x, p.z, p.yaw, (i % 3 - 1) * 2, 2.5 + Math.floor(i / 3) * 1.6); put(V + "bench", x, z, p.yaw + 180, 1, y); } }
            else for (let i = 0; i < 7; i++) { const a = i / 7 * Math.PI * 2, [x, z] = [p.x + Math.cos(a) * r * .65, p.z + Math.sin(a) * r * .65]; put(i % 2 ? V + "bench" : TREES[lr.int(0, TREES.length)], x, z, i % 2 ? facing(p.x - x, p.z - z) : lr.float(0, 360), i % 2 ? 1 : lr.float(1.3, 1.8), y); }
        }
    }
    // ---- the square: market stalls ring, well in the middle, lamps ----
    if (marks.includes("square"))
    {
        put(V + "well", cx, cz, rng.float(0, 360), 1.3, hs);
        const stalls = marks.includes("market") ? Math.round(sqR * .9) : 2;
        for (let i = 0; i < stalls; i++)
        {
            const a = i / stalls * Math.PI * 2 + rng.float(-.1, .1), r = sqR * rng.float(.55, .7), x = cx + Math.cos(a) * r, z = cz + Math.sin(a) * r;
            put(rng.chance(.35) ? C + "MarketTent" : STALLS[rng.int(0, STALLS.length)], x, z, facing(cx - x, cz - z), 1, hs);
            if (rng.chance(.6)) put(V + rng.pick(["barrel", "crate", "sack", "basket"])!, x + rng.float(-1.5, 1.5), z + rng.float(-1.5, 1.5), rng.float(0, 360), 1, hs);
        }
        for (let i = 0; i < 4; i++) { const a = a0 + i * Math.PI / 2 + .4, x = cx + Math.cos(a) * sqR * .9, z = cz + Math.sin(a) * sqR * .9; put(V + "street-lamp", x, z, 0, 1, hs); }
    }

    // ---- houses along every street: main roads first (they get the shops). Lots first, then the houses (they need their neighbours) ----
    type Plan = { p: ReturnType<typeof frontage>; w: number; d: number; floors: number; rich: number; dens: number; use: Lot["use"]; s: Street; side: number; gable: boolean; y: number; edit: CityEdit & { y: number }; prev?: Plan; next?: Plan };
    const order = [...streets].sort((a, b) => RANK[a.kind] - RANK[b.kind]);
    const hr = rng.fork("houses"), plans: Plan[] = [];
    for (const s of order) for (const side of [1, -1])
    {
        const line = s.line;
        // arc walk with a cursor; each lot takes its width + gap; `end` = where the last lot ended (joined if the next starts there)
        let k = 0, u = hr.float(0, 3), arc = 0, last: Plan | undefined, end = -1;
        while (k + 1 < line.length)
        {
            const [ax, az] = line[k], [bx, bz] = line[k + 1], len = Math.hypot(bx - ax, bz - az);
            if (u >= len) { u -= len; arc += len; k++; continue; }
            const tx = (bx - ax) / (len || 1), tz = (bz - az) / (len || 1), px = ax + tx * u, pz = az + tz * u;
            const dens = density(px, pz), rich = wealth(px, pz);
            if (!urban(px, pz) || !hr.chance(.15 + dens * 1.1)) { u += 2 + (1 - dens) * 6; continue; }
            const villa = dens < .35 && rich > .6;
            // narrow, tall, gable to the street in the dense parts (town houses); wide, eaves to the street elsewhere
            const gable = !villa && dens > .45 && hr.chance(.35 + dens * .3);
            let w = villa ? hr.int(7, 10) : gable ? hr.pick([4, 6, 6])! : rich > .65 ? hr.int(6, 10) : rich < .3 ? hr.int(4, 7) : hr.int(5, 9);
            let d = villa ? hr.int(7, 9) : gable ? hr.int(8, 12) : clamp(Math.round(6 + rich * 3 + dens * 2 + hr.float(-1, 1)), 4, 10);
            if (!gable) d -= d % 2;
            const setback = villa ? hr.float(2, 4) : dens > .6 ? .2 : .2 + hr.float(0, (1 - dens) * 3);
            let placed: ReturnType<typeof frontage> | null = null;
            // the lot runs w ahead of the cursor; shrink (keeping the even side even) till it fits
            for (; w >= 4 && !placed; w -= gable ? 2 : 1)
            {
                const [qx, qz] = [px + tx * w / 2, pz + tz * w / 2];
                for (let dd = d; dd >= 4 && !placed; dd -= gable ? 1 : 2) { const p = frontage(qx, qz, tx, tz, side, s.width / 2, w, dd, setback); if (free(p.poly)) { placed = p; d = dd; } }
                if (placed) break;
            }
            if (!placed) { u += 1.5; continue; }
            // too steep for a house: leave it green
            { const ys = placed.poly.map(([x, z]) => h(x, z)); if (Math.max(...ys) - Math.min(...ys) > Math.min(o.maxSlope * Math.max(w, d) + .4, o.maxCut)) { u += 2; continue; } }
            const floors = clamp(Math.round(.6 + dens * 2.2 + rich * 1.1 + (gable ? .5 : 0) + hr.float(-.6, .6)), 1, o.size === "hamlet" ? 2 : 4);
            const main = s.kind === "main" || s.kind === "ring";
            const big = o.size !== "hamlet";
            const use: Lot["use"] = villa ? "villa" : big && main && dens > .35 && hr.chance(.32) ? "shop" : main && dens > .3 && hr.chance(big ? .1 : .05) ? "inn" : "house";
            addSolid(placed.poly);
            const y = flat(placed.poly, dens > .6 ? 1.5 : 2.5), plan: Plan = { p: placed, w, d, floors, rich, dens, use, s, side, gable, y, edit: edits[edits.length - 1] as CityEdit & { y: number } };
            if (last && Math.abs(arc + u - end) < .05) { plan.prev = last; last.next = plan; }
            plans.push(plan); last = plan;
            // joined in the centre, gaps outward, wide gardens at the edge
            const gap = dens > .62 ? 0 : dens > .4 ? hr.pick([0, 0, 1, 2])! : hr.float(2, 4 + (1 - dens) * 10);
            end = arc + u + w;
            u += w + gap;
        }
    }
    // terraces: lots within TERRACE_GAP m of each other step at most TERRACE_STEP m (the lower one is raised: its pad filled)
    {
        const near = new Buckets<Plan>(16);
        for (const q of plans) { const b = bounds(q.p.poly); near.add(q, b.x0 - TERRACE_GAP, b.z0 - TERRACE_GAP, b.x1 + TERRACE_GAP, b.z1 + TERRACE_GAP); }
        const gap = (a: Plan, b: Plan) => Math.min(...a.p.poly.map(([x, z]) => lineDist(b.p.poly, x, z, true)), ...b.p.poly.map(([x, z]) => lineDist(a.p.poly, x, z, true)));
        const pairs: [Plan, Plan, number][] = [], seen = new Set<string>();
        plans.forEach((a, ai) => { const bb = bounds(a.p.poly); for (const b of near.near(bb.x0, bb.z0, bb.x1, bb.z1)) { const bi = plans.indexOf(b), key = ai + "," + bi; if (ai >= bi || seen.has(key)) continue; seen.add(key); const g = gap(a, b); if (g < TERRACE_GAP) pairs.push([a, b, TERRACE_STEP + TERRACE_BANK * g]); } });
        for (let pass = 0; pass < 12; pass++)
        {
            let moved = false;
            for (const [a, b, step] of pairs)
            {
                const [lo, hi] = a.y < b.y ? [a, b] : [b, a];
                if (hi.y - lo.y > step + .01) { lo.y = hi.y - step; lo.edit.y = lo.y; moved = true; }
            }
            if (!moved) break;
        }
    }
    // build: a side against a neighbour as tall is a party wall (nothing built), against a lower one a blank wall
    const passages: Line[] = [];
    for (const q of plans)
    {
        // the cursor runs along +t: local -X when side 1, +X when side -1 (see `frontage`)
        const ahead = q.side > 0 ? 2 : 0, behind = q.side > 0 ? 0 : 2;
        const role = (n?: Plan): SideRole => !n ? (q.dens > .55 ? "blank" : "front") : n.floors >= q.floors ? "party" : "blank";
        const sides: [SideRole, SideRole, SideRole, SideRole] = ["front", "front", "front", "back"];
        sides[ahead] = role(q.next); sides[behind] = role(q.prev);
        const palette = q.rich > .65 ? RICH : q.rich < .3 ? POOR : MID;
        const tunnel = q.dens > .5 && q.w >= 6 && q.floors >= 2 && hr.chance(.15);
        const { b, m, w: cw, d: cd } = house(q.p.x, q.p.z, q.y, q.p.yaw, q.w, q.d, q.floors, q.rich, hr, {
            sides, ridge: q.gable ? "gable" : "along", awning: q.use === "shop" ? "on" : "off", tunnel: tunnel ? "on" : "off",
            jetty: q.floors > 1 && q.dens > .4 ? "random" : "off", roof: q.rich > .7 ? "random" : "Straight",
        }, palette[hr.int(0, palette.length)]);
        lots.push({ x: q.p.x, z: q.p.z, y: q.y, yaw: q.p.yaw, w: q.w, d: q.d, floors: q.floors, wealth: q.rich, density: q.dens, use: q.use });
        if (b.features.tunnel)
        {
            // the passage, front to back, in building cells: x = w - 1.5 - tunnelAt
            const ti = b.features.tunnelAt as number, xc = cw - 1.5 - ti, at = (zc: number): [number, number] => [m[0] * xc + m[8] * zc + m[12], m[2] * xc + m[10] * zc + m[14]];
            passages.push([at(cd + .5), at(-1.5)]);
        }
        dress(q.p, q.w, q.d, q.y, q.use, q.rich, q.dens, q.s, hr);
    }

    // ---- backyards: the free ground behind the houses (1 m raster), walls = houses, ways in = streets + passages ----
    yards();

    // ---- hangings: washing lines across narrow alleys in the poor, dense parts; lamps along the big streets ----
    for (const f of frontages(1.0))
    {
        if (f.side < 0) continue;
        const dens = density(f.x, f.z);
        if (f.s.kind === "alley" && dens > .45 && wealth(f.x, f.z) < .5 && rng.chance(.04)) put(V + "washing-line", f.x, f.z, facing(f.tx, f.tz), f.s.width / 3, h(f.x, f.z) + 1.2);
        if ((f.s.kind === "main" || f.s.kind === "ring") && rng.chance(.045) && urban(f.x, f.z)) { const sd = rng.chance(.5) ? 1 : -1, x = f.x - f.tz * sd * (f.s.width / 2 - .3), z = f.z + f.tx * sd * (f.s.width / 2 - .3); put(V + "street-lamp", x, z, 0); }
    }

    // ---- farms along the roads out ----
    const farms: CityLayout["farms"] = [];
    if (o.farms && !area.poly)
        for (const line of mains)
        {
            const end = line[line.length - 1], prev = line[Math.max(0, line.length - 4)];
            const dx = end[0] - prev[0], dz = end[1] - prev[1], l = Math.hypot(dx, dz) || 1;
            for (const side of [-1, 1])
            {
                if (!rng.chance(.7)) continue;
                const fr = rng.float(35, 50), x = end[0] - dz / l * side * (fr + 6) + dx / l * rng.float(-10, 20), z = end[1] + dx / l * side * (fr + 6) + dz / l * rng.float(-10, 20);
                if (farms.some(f => Math.hypot(f.x - x, f.z - z) < f.radius + fr)) continue;
                farms.push({ x, z, radius: fr, entry: { x: x + dz / l * side * fr, z: z - dx / l * side * fr } });
            }
        }

    // props sit on the edited ground (flattened lots, blends)
    const edited = cityGround(ground, edits);
    for (const p of props) p.y += edited.height(p.x, p.z) - h(p.x, p.z);

    return { seed: o.seed, size: o.size, kind: o.kind, x: cx, z: cz, radius: R, walls: cityWalls, streets: streets.filter(s => !given.has(s)), lots, landmarks, pieces, standins, props, edits, farms, yards: yardCount, wealth, density };

    /** a wall ring at f * R + 8 m (outside the ring road of that radius), gates of `wallGate` metres where the mains cross */
    function wallRing(f: number) {
        const ringR = (a: number) => (f * R + 8) * (1 + .16 * n2(Math.cos(a) * 1.3 + f * 9, Math.sin(a) * 1.3));
        const pt = (a: number): [number, number] => [cx + Math.cos(a) * ringR(a), cz + Math.sin(a) * ringR(a)];
        // crossings with the main roads: angle where a main's point passes the ring radius
        const cross: number[] = [];
        for (const line of mains) for (let k = 0; k + 1 < line.length; k++)
        {
            const [ax, az] = line[k], [bx, bz] = line[k + 1];
            const da = Math.hypot(ax - cx, az - cz) - ringR(Math.atan2(az - cz, ax - cx)), db = Math.hypot(bx - cx, bz - cz) - ringR(Math.atan2(bz - cz, bx - cx));
            if (Math.sign(da) === Math.sign(db)) continue;
            const t = da / (da - db), x = ax + (bx - ax) * t, z = az + (bz - az) * t, a = Math.atan2(z - cz, x - cx);
            if (!cross.some(c => Math.abs(angDiff(c, a)) < .2)) cross.push(a);
            break;
        }
        const half = cross.map(a => o.wallGate / 2 / ringR(a));
        const line: Line = [], gates: number[] = [];
        const r0 = f * R + 8, steps = Math.max(12, Math.round(Math.PI * 2 * r0 / o.wallStep));
        // walk the angles; inside a gate's span emit its two ends only
        const marks: { a: number; gate?: number }[] = [];
        for (let i = 0; i < steps; i++) { const a = -Math.PI + (i + .5) / steps * Math.PI * 2; if (cross.every((c, g) => Math.abs(angDiff(c, a)) > half[g] + o.wallStep * .45 / r0)) marks.push({ a }); }
        cross.forEach((c, g) => { marks.push({ a: norm(c - half[g]), gate: g }); marks.push({ a: norm(c + half[g]) }); });
        marks.sort((p, q) => p.a - q.a);
        for (const m of marks) { if (m.gate !== undefined) gates.push(line.length); line.push(pt(m.a)); }
        // the wall blocks lanes and houses (lanes stop at it, the mains pass the gates)
        for (let i = 0; i < line.length; i++)
        {
            if (gates.includes(i)) continue;
            const [ax, az] = line[i], [bx, bz] = line[(i + 1) % line.length], hw = 3;
            segs.add({ ax, az, bx, bz, hw, street: -2 }, Math.min(ax, bx) - hw, Math.min(az, bz) - hw, Math.max(ax, bx) + hw, Math.max(az, bz) + hw);
        }
        return { line, gates, radius: r0 };
    }

    function yards() {
        const b = { x0: cx - R * 1.3, z0: cz - R * 1.3 }, n = Math.ceil(R * 2.6), cell = 1, N = n * n;
        const grid = new Uint8Array(N); // 0 free, 2 house / landmark, 3 street / passage
        const cellsOf = (x0: number, z0: number, x1: number, z1: number, f: (i: number, j: number, x: number, z: number) => void) => {
            for (let j = Math.max(0, Math.floor(z0 - b.z0)); j <= Math.min(n - 1, Math.ceil(z1 - b.z0)); j++)
                for (let i = Math.max(0, Math.floor(x0 - b.x0)); i <= Math.min(n - 1, Math.ceil(x1 - b.x0)); i++) f(i, j, b.x0 + i + .5, b.z0 + j + .5);
        };
        for (const l of lots) { const poly = rect(l.x, l.z, l.yaw, l.w, l.d), bb = bounds(poly); cellsOf(bb.x0, bb.z0, bb.x1, bb.z1, (i, j, x, z) => { if (inside(poly, x, z)) grid[j * n + i] = 2; }); }
        for (const poly of landmarkPolys) { const bb = bounds(poly); cellsOf(bb.x0, bb.z0, bb.x1, bb.z1, (i, j, x, z) => { if (inside(poly, x, z)) grid[j * n + i] = 2; }); }
        const lines: [Line, number][] = [...streets.map(s => [s.line, s.width / 2 + .3] as [Line, number]), ...passages.map(p => [p, 1.2] as [Line, number])];
        for (const [line, hw] of lines) for (let k = 0; k + 1 < line.length; k++)
        {
            const [ax, az] = line[k], [bx, bz] = line[k + 1];
            cellsOf(Math.min(ax, bx) - hw, Math.min(az, bz) - hw, Math.max(ax, bx) + hw, Math.max(az, bz) + hw, (i, j, x, z) => { if (segDist(x, z, ax, az, bx, bz) < hw && grid[j * n + i] !== 2) grid[j * n + i] = 3; });
        }
        // near a house (BFS 9 m from house cells over free ground), dense enough, inside the town
        const near = new Uint8Array(N).fill(255), q: number[] = [];
        for (let k = 0; k < N; k++) if (grid[k] === 2) { near[k] = 0; q.push(k); }
        for (let h0 = 0; h0 < q.length; h0++)
        {
            const k = q[h0], i = k % n, j = (k / n) | 0;
            if (near[k] >= 9) continue;
            for (const [a, c] of [[1, 0], [-1, 0], [0, 1], [0, -1]])
            {
                const ii = i + a, jj = j + c, kk = jj * n + ii;
                if (ii < 0 || jj < 0 || ii >= n || jj >= n || grid[kk] || near[kk] <= near[k] + 1) continue;
                near[kk] = near[k] + 1; q.push(kk);
            }
        }
        const seen = new Uint8Array(N);
        const yr = rng.fork("yards");
        for (let k0 = 0; k0 < N; k0++)
        {
            if (seen[k0] || grid[k0] || near[k0] > 9) continue;
            const x = b.x0 + k0 % n + .5, z = b.z0 + ((k0 / n) | 0) + .5;
            if (!urban(x, z) || density(x, z) < .3) { seen[k0] = 1; continue; }
            // one yard: flood the free cells near houses
            const comp: number[] = [k0]; seen[k0] = 1;
            let i0 = n, j0 = n, i1 = 0, j1 = 0, rich = 0;
            for (let h0 = 0; h0 < comp.length; h0++)
            {
                const k = comp[h0], i = k % n, j = (k / n) | 0;
                i0 = Math.min(i0, i); j0 = Math.min(j0, j); i1 = Math.max(i1, i); j1 = Math.max(j1, j);
                for (const [a, c] of [[1, 0], [-1, 0], [0, 1], [0, -1]])
                {
                    const ii = i + a, jj = j + c, kk = jj * n + ii;
                    if (ii < 0 || jj < 0 || ii >= n || jj >= n || seen[kk] || grid[kk] || near[kk] > 9) continue;
                    seen[kk] = 1; comp.push(kk);
                }
            }
            if (comp.length < 12) continue;
            for (const k of comp.slice(0, 50)) rich += wealth(b.x0 + k % n + .5, b.z0 + ((k / n) | 0) + .5) / Math.min(50, comp.length);
            // the yard's own window (+1 ring for its edges)
            const W = i1 - i0 + 3, M = j1 - j0 + 3, mask = new Uint8Array(W * M), edge = new Uint8Array(W * M);
            for (const k of comp) mask[((k / n | 0) - j0 + 1) * W + (k % n) - i0 + 1] = 1;
            for (let j = 0; j < M; j++) for (let i = 0; i < W; i++) { const gi = i0 - 1 + i, gj = j0 - 1 + j; if (gi >= 0 && gj >= 0 && gi < n && gj < n) edge[j * W + i] = grid[gj * n + gi]; }
            const y = backyard({ x0: b.x0 + i0 - 1, z0: b.z0 + j0 - 1, cell, n: W, m: M, mask, edge, wealth: rich, seed: yr.uint() >>> 0 });
            for (const p of y.props) put(p.asset, p.x, p.z, p.yaw, p.scale, h(p.x, p.z) + (p.lift ?? 0));
            for (const p of y.paths) edits.push({ kind: "path", line: p.line, width: p.width, paint: p.paint, closed: false });
            yardCount++;
        }
    }

    /** what stands in front of / behind a lot */
    function dress(p: { x: number; z: number; yaw: number }, w: number, d: number, y: number, use: Lot["use"], rich: number, dens: number, s: Street, r: Random) {
        const front = (u: number, out: number) => local(p.x, p.z, p.yaw, u, d / 2 + out);
        if (use === "shop")
        {
            const [x, z] = front(r.float(-w / 4, w / 4), 1.1);
            put(r.chance(.5) ? STALLS[r.int(0, STALLS.length)] : V + r.pick(["crate", "barrel", "sack", "basket"])!, x, z, p.yaw);
        }
        else if (use === "inn")
        {
            for (let i = 0; i < 2; i++) { const [x, z] = front((i - .5) * 2.6, 1.3); put(V + "table", x, z, p.yaw); for (const c of [-1, 1]) { const [sx, sz] = local(x, z, p.yaw, 0, c * .7); put(V + "stool", sx, sz, r.float(0, 360)); } }
            const [lx, lz] = front(w / 2 - .4, .3); put(V + "lantern", lx, lz, p.yaw);
        }
        else if (use === "villa" || (rich > .55 && dens < .5))
        {
            // garden: trees behind, flowers in front
            for (let i = 0; i < 2; i++) { const [x, z] = local(p.x, p.z, p.yaw, r.float(-w / 2, w / 2), -d / 2 - r.float(2.5, 5)); if (urban(x, z) && free(rect(x, z, 0, 1.5, 1.5))) put(TREES[r.int(0, TREES.length)], x, z, r.float(0, 360), r.float(1.2, 1.7)); }
            const [fx, fz] = front(w / 2 - .6, .4); put(V + "flower-pot", fx, fz, 0);
        }
        else if (rich < .35 && r.chance(.5))
        {
            const [x, z] = front(r.float(-w / 2 + .5, w / 2 - .5), .5); put(V + r.pick(["barrel", "crate", "woodpile", "bucket", "sack"])!, x, z, r.float(0, 360));
        }
        if (s.kind === "main" && rich > .7 && r.chance(.25)) { const [x, z] = front(-w / 2 + .3, .1); put(V + "banner", x, z, p.yaw, 1, y + 2.5); }
    }
}

/** wall paints (renderer PAINTS index) by wealth: white / sky / lilac / rose for the rich, plaster / ochre / sand for the poor */
const RICH = [4, 4, 3, 8, 2, 0], MID = [0, 0, 1, 7, 2, 5, 9, 6], POOR = [0, 0, 7, 1, 6];
const angDiff = (a: number, b: number) => Math.atan2(Math.sin(a - b), Math.cos(a - b));
const norm = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const RANK: Record<StreetKind, number> = { main: 0, ring: 1, lane: 2, alley: 3 };
/** density by distance (0 centre .. 1 edge) per kind */
const KIND: Record<CityKind, (r: number) => number> = {
    whole: r => clamp(1.05 - Math.pow(r, 1.4)),
    centre: r => clamp(1 - r * .15),
    oldtown: r => clamp(.9 - r * .25),
    village: r => clamp(.45 - r * .3),
};
const KIND_BRANCH: Record<CityKind, number> = { whole: 1, centre: 1.3, oldtown: 1.6, village: .5 };

function clamp(v: number, a = 0, b = 1) { return Math.max(a, Math.min(b, v)); }
function shrink(poly: Line, by: number): Line {
    let x = 0, z = 0;
    for (const p of poly) { x += p[0] / poly.length; z += p[1] / poly.length; }
    return poly.map(([px, pz]) => { const dx = px - x, dz = pz - z, l = Math.hypot(dx, dz) || 1; return [px - dx / l * by, pz - dz / l * by]; });
}
