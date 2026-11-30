import type { MilitaryArea, MilitaryAssets, MilitaryGround, MilitaryLayout, MilitaryOptions, MilitaryPad, MilitaryPiece } from "./types";

const M = "military/", C = "props/camp/";
export const MILITARY_ASSETS: MilitaryAssets = {
    hut: M + "nissen-hut", hangar: M + "hangar-arch", tower: M + "control-tower", watchtower: C + "watchtower-01", tent: C + "tent",
    bigtent: C + "bigtent", fence: C + "fence-metal-barbed-closed", flag: C + "flag", siren: C + "siren", crate: C + "crate",
    barrel: C + "barrel", sandbags: M + "sandbag-wall", nest: M + "mg-nest", aa: M + "aa-gun", hillBunker: M + "hill-bunker",
    pillbox: M + "pillbox", casemate: M + "casemate", hedgehog: M + "hedgehog", tooth: M + "dragon-tooth",
    runway: M + "runway", runwayEnd: M + "runway-end", apron: M + "apron", light: M + "runway-light", windsock: M + "windsock",
};
/** fence segment length (the barbed fence asset spans 0..2 m along its local x) */
const FENCE = 2;

function rng(seed: number) {
    let s = (Math.abs(Math.floor(seed)) % 2147483646) + 1;
    return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

/** a frame: origin, yaw; `at(a, b)` local -> world (farm convention, front = local -z) */
const frame = (x: number, z: number, yaw: number) => {
    const c = Math.cos(yaw), s = Math.sin(yaw);
    return { x, z, yaw, at: (a: number, b: number): [number, number] => [x + a * c - b * s, z + a * s + b * c] };
};
/** yaw whose front (local -z) faces the direction (dx, dz) */
const facingYaw = (dx: number, dz: number) => Math.atan2(dx, -dz);

/**
 * A military site on an area: `camp` (fenced square, huts, tents, parade ground, motor pool, towers), `airfield`
 * (runway along the flattest line, apron, hangars, tower), `hill` (bunkers dug into the slope along a contour, facing
 * downhill), `coast` (casemates on the high ground facing the water, beach obstacles in rows before the waterline).
 * Headless: pieces, flat pads (paint, no grass), fence lines, clearings; the world presses the pads into its ground.
 */
export function military(area: MilitaryArea, ground: MilitaryGround, options: Partial<MilitaryOptions> & { kind: MilitaryOptions["kind"] }): MilitaryLayout {
    const o: MilitaryOptions = { seed: 1, ...options, assets: { ...MILITARY_ASSETS, ...(options.assets ?? {}) } };
    const r = rng(o.seed * 7919 + 17);
    const out: MilitaryLayout = { kind: o.kind, area, facing: 0, pieces: [], pads: [], fences: [], clear: [] };
    const A = o.assets;
    const BREAKS: Record<string, MilitaryPiece["breakable"]> = { [A.hillBunker]: "concrete", [A.pillbox]: "concrete", [A.casemate]: "concrete", [A.tooth]: "concrete", [A.nest]: "sandbag", [A.sandbags]: "sandbag", [A.hedgehog]: "steel", [A.watchtower]: "wood", [A.hut]: "steel" };
    const put = (asset: string, x: number, z: number, yaw: number, kind: MilitaryPiece["kind"] = "prop", scale = 1, y?: number) => {
        // paved tiles sit a bit over the pressed ground (its mesh is coarser than the pad): their slab reaches .2 m down
        if (kind === "pad" && y !== undefined) y += .12;
        const breakable = BREAKS[asset];
        out.pieces.push({ asset, x, z, yaw, scale, kind, ...(y === undefined ? {} : { y }), ...(breakable ? { breakable } : {}) });
    };
    /** a flat pad at the mean ground height of its corners + centre */
    const pad = (x: number, z: number, w: number, d: number, yaw: number, paint: MilitaryPad["paint"], blend = 6, y?: number) => {
        const f = frame(x, z, yaw);
        if (y === undefined) {
            let s = 0, n = 0;
            for (const a of [-.5, 0, .5]) for (const b of [-.5, 0, .5]) { const [px, pz] = f.at(a * w, b * d); s += ground.height(px, pz); n++; }
            y = s / n;
        }
        out.pads.push({ x, z, w, d, yaw, y, blend, paint });
        out.clear.push({ x, z, r: Math.hypot(w, d) / 2 + blend });
        return y;
    };
    const fence = (pts: [number, number][]) => {
        out.fences.push(pts);
        for (let i = 0; i + 1 < pts.length; i++) {
            const [ax, az] = pts[i], [bx, bz] = pts[i + 1], L = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.round(L / FENCE));
            const yaw = Math.atan2(bz - az, bx - ax), k = L / n / FENCE;
            for (let j = 0; j < n; j++) put(A.fence, ax + (bx - ax) * j / n, az + (bz - az) * j / n, yaw, "prop", k);
        }
    };
    // which way it faces: the entry road, else the way the land falls
    const toEntry = area.entry ? facingYaw(area.entry.x - area.x, area.entry.z - area.z) : null;
    const downhill = () => {
        const e = 20, gx = ground.height(area.x + e, area.z) - ground.height(area.x - e, area.z), gz = ground.height(area.x, area.z + e) - ground.height(area.x, area.z - e);
        return Math.hypot(gx, gz) > .05 ? facingYaw(-gx, -gz) : r() * Math.PI * 2;
    };
    const toWater = () => {
        let best: number | null = null, near = Infinity;
        for (let k = 0; k < 24; k++) {
            const a = k / 24 * Math.PI * 2;
            for (let d = 10; d < area.radius * 2.5; d += 8) {
                if (!ground.water?.(area.x + Math.cos(a) * d, area.z + Math.sin(a) * d)) continue;
                if (d < near) { near = d; best = facingYaw(Math.cos(a), Math.sin(a)); }
                break;
            }
        }
        return best;
    };

    if (o.kind === "camp") camp();
    else if (o.kind === "airfield") airfield();
    else if (o.kind === "hill") hill();
    else coast();
    return out;

    function camp() {
        // the gate faces the road: a square of side S, the gate in the middle of the front side
        const yaw = out.facing = toEntry ?? downhill();
        const S = Math.max(50, Math.min(110, area.radius * 1.5)), h = S / 2, f = frame(area.x, area.z, yaw);
        const y = pad(area.x, area.z, S + 8, S + 8, yaw, null, 14);
        // the whole camp is one flat pad, unpainted (grass grows): the yards on it are gravel
        const gate = 8;
        const c = (a: number, b: number) => f.at(a, b);
        fence([c(gate / 2, -h), c(h, -h), c(h, h), c(-h, h), c(-h, -h), c(-gate / 2, -h)]);
        for (const [a, b] of [[-h, -h], [h, -h], [h, h], [-h, h]]) put(A.watchtower, ...c(a * .96, b * .96), yaw + Math.PI / 4, "building", 1, y);
        // gate: sandbags + an MG nest each side, facing out
        for (const s of [-1, 1]) {
            put(A.sandbags, ...c(s * (gate / 2 + 3), -h - 3), yaw, "prop", 1, y);
            put(A.nest, ...c(s * (gate / 2 + 9), -h - 2), yaw, "prop", 1, y);
        }
        put(A.siren, ...c(gate / 2 + 2, -h + 4), yaw, "prop", 1, y);
        // parade ground in the middle with the flag, a road from the gate (gravel)
        const P = Math.min(26, S * .35);
        pad(...c(0, -h * .1), P, P, yaw, "gravel", 1, y);
        pad(...c(0, -h * .55 - P * .05), 7, h * .9 - P / 2, yaw, "gravel", 1, y);
        put(A.flag, ...c(0, -h * .1), yaw, "prop", 1, y);
        // huts in a row along the left side, tents in rows on the right, facing the parade ground
        const huts = Math.max(2, Math.floor((S - 20) / 10));
        for (let i = 0; i < huts; i++) put(A.hut, ...c(-h + 9, -h + 14 + i * ((S - 24) / Math.max(1, huts - 1))), yaw + Math.PI / 2, "building", 1, y);
        const rows = S > 70 ? 2 : 1, cols = Math.max(2, Math.floor((S - 30) / 9));
        for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
            const big = r() < .2;
            put(big ? A.bigtent : A.tent, ...c(h - 8 - j * 10, -h + 18 + i * 9), yaw - Math.PI / 2, "building", 1, y);
        }
        // motor pool at the back: gravel, crates and barrels in stacks
        const mx = 0, mz = h - 12;
        pad(...c(mx, mz), S * .45, 16, yaw, "gravel", 1, y);
        for (let k = 0; k < 14; k++) {
            const [px, pz] = c(mx + (r() - .5) * S * .4, mz + (r() - .5) * 12);
            put(r() < .5 ? A.crate : A.barrel, px, pz, r() * 6.28, "prop", 1, y);
        }
        // AA guns in two corners
        put(A.aa, ...c(-h + 9, h - 9), yaw, "prop", 1, y);
        put(A.aa, ...c(h - 9, h - 9), yaw, "prop", 1, y);
    }

    function airfield() {
        // runway: the flattest line through the centre (12 bearings), as long as the area allows
        const L = Math.round(Math.max(300, Math.min(900, area.radius * 1.8)) / 50) * 50;
        let best = 0, score = Infinity;
        for (let k = 0; k < 12; k++) {
            const a = k / 12 * Math.PI, dx = Math.cos(a), dz = Math.sin(a);
            let lo = Infinity, hi = -Infinity, wet = 0;
            for (let t = -L / 2; t <= L / 2; t += 25) {
                const x = area.x + dx * t, z = area.z + dz * t, hh = ground.height(x, z);
                lo = Math.min(lo, hh); hi = Math.max(hi, hh);
                if (ground.water?.(x, z)) wet++;
            }
            const s = hi - lo + wet * 50;
            if (s < score) { score = s; best = a; }
        }
        // runway along local z (yaw turns local z onto the bearing)
        const yaw = best - Math.PI / 2;
        out.facing = yaw;
        const f = frame(area.x, area.z, yaw);
        const y = pad(area.x, area.z, 40, L + 20, yaw, "gravel", 30);
        const n = L / 50;
        for (let i = 0; i < n; i++) {
            const b = -L / 2 + 25 + i * 50, end = i === 0 || i === n - 1;
            // an end tile's keys face out: the far end turned round
            put(end ? A.runwayEnd : A.runway, ...f.at(0, b), yaw + (i === 0 ? Math.PI : 0), "pad", 1, y);
        }
        for (let b = -L / 2; b <= L / 2; b += 50) for (const s of [-1, 1]) put(A.light, ...f.at(s * 16, b), yaw, "prop", 1, y);
        // apron on the side, hangars behind it facing the runway, the tower at the apron's end
        const side = r() < .5 ? -1 : 1, ax = side * (20 + 30 + 5);
        const ay = pad(...f.at(ax, 0), 60, 120, yaw, "gravel", 20, y);
        for (let i = 0; i < 3; i++) for (let j = 0; j < 6; j++) put(A.apron, ...f.at(ax - 20 + i * 20, -50 + j * 20), yaw, "pad", 1, ay);
        // taxiway: apron tiles from the apron to the runway
        for (const b of [-50, 50]) for (let i = 0; i < 2; i++) put(A.apron, ...f.at(side * (25 + i * 10), b), yaw, "pad", 1, y);
        const hangarYaw = yaw + (side > 0 ? Math.PI / 2 : -Math.PI / 2);
        const hy = pad(...f.at(ax + side * 45, 0), 34, 110, yaw, "gravel", 16, ay);
        for (let i = 0; i < 3; i++) put(A.hangar, ...f.at(ax + side * 45, -36 + i * 36), hangarYaw, "building", 1, hy);
        // the tower + huts stand past the apron's end: their own yard at the apron's height
        pad(...f.at(ax + side * 18, 86), 62, 36, yaw, "gravel", 16, ay);
        put(A.tower, ...f.at(ax, 75), yaw + Math.PI / 2 * side, "building", 1, ay);
        // planes on the apron, noses to the runway; the player starts by the tower
        const c = Math.cos(yaw), sn = Math.sin(yaw);
        out.parking = [-35, 0, 35].map(b => { const [px, pz] = f.at(ax, b); return { x: px, z: pz, dx: -side * c, dz: -side * sn }; });
        { const [sx, sz] = f.at(ax - side * 8, 62); out.spawn = { x: sx, z: sz }; }
        put(A.windsock, ...f.at(-side * 28, -L / 2 + 60), r() * 6.28, "prop", 1, y);
        // a few huts and AA guns round it
        for (let i = 0; i < 4; i++) put(A.hut, ...f.at(ax + side * 12 + i * side * 9, 95), yaw, "building", 1, ay);
        for (const b of [-L / 2 + 40, L / 2 - 40]) put(A.aa, ...f.at(-side * 45, b), yaw, "prop", 1, y);
        for (let k = 0; k < 10; k++) put(r() < .5 ? A.crate : A.barrel, ...f.at(ax + (r() - .5) * 50, 58 + r() * 4), r() * 6.28, "prop", 1, ay);
    }

    function hill() {
        // bunkers along the contour, dug in (their floor a bit under the ground at the front), facing downhill
        const yaw = out.facing = downhill(), f = frame(area.x, area.z, yaw);
        const gap = 20, n = Math.max(3, Math.min(7, Math.floor(area.radius / 12)));
        const span = (n - 1) * gap;
        for (let i = 0; i < n; i++) {
            const a = -span / 2 + i * gap + (r() - .5) * 5;
            // along the contour: walk the bunker up or down so it sits on about the centre's height
            let b = 0;
            const want = ground.height(area.x, area.z);
            for (let k = 0; k < 8; k++) { const [px, pz] = f.at(a, b); b += (ground.height(px, pz) - want) * .8; b = Math.max(-25, Math.min(25, b)); }
            const [px, pz] = f.at(a, b), front = f.at(a, b - 3.5);
            const floor = ground.height(...front) - .1;
            // a flat cut for the box (its back dug into the slope), dirt in front of the slit
            pad(px, pz, 7, 6, yaw, null, 3, floor);
            pad(...f.at(a, b - 6), 6, 4, yaw, "dirt", 3, floor);
            put(i % 2 || n === 2 ? A.hillBunker : A.pillbox, px, pz, yaw, "building", 1, floor);
            // between bunkers: an MG nest and sandbags
            if (i + 1 < n) {
                const [nx, nz] = f.at(a + gap / 2, b - 2);
                put(A.nest, nx, nz, yaw, "prop");
                put(A.sandbags, ...f.at(a + gap / 4, b - 3), yaw, "prop");
            }
        }
    }

    function coast() {
        const sea = toWater();
        const yaw = out.facing = sea ?? downhill(), f = frame(area.x, area.z, yaw);
        // casemates on the line, pillboxes between, facing the water
        const n = Math.max(2, Math.min(4, Math.floor(area.radius / 30)));
        const span = (n - 1) * 36;
        for (let i = 0; i < n; i++) {
            const a = -span / 2 + i * 36;
            const [px, pz] = f.at(a, 0);
            const front = f.at(a, -6), floor = Math.min(ground.height(px, pz), ground.height(...front)) - .2;
            pad(px, pz, 12, 11, yaw, null, 6, floor);
            put(A.casemate, px, pz, yaw, "building", 1, floor);
            if (i + 1 < n) {
                put(A.pillbox, ...f.at(a + 18, -6), yaw, "building");
                put(A.nest, ...f.at(a + 10, -10), yaw, "prop");
            }
        }
        // the beach: walk toward the water, obstacles in staggered rows short of the waterline
        if (!sea && !ground.water) return;
        const width = span + 60;
        for (let a = -width / 2; a <= width / 2; a += 6) {
            let wet = -1;
            for (let b = -10; b > -area.radius * 2.5; b -= 3) { const [x, z] = f.at(a, b); if (ground.water?.(x, z)) { wet = b; break; } }
            if (wet > -15) continue;
            // teeth higher up (a line), hedgehogs lower down (rows), random gaps
            const [tx, tz] = f.at(a + (r() - .5) * 1.5, wet + 26);
            if (r() < .8) put(A.tooth, tx, tz, r() * 6.28);
            for (let row = 0; row < 3; row++) {
                if (r() < .25) continue;
                const [hx, hz] = f.at(a + (row % 2) * 3 + (r() - .5) * 2, wet + 6 + row * 5);
                // sunk a little: the three tips bite into sloped sand instead of one floating
                put(A.hedgehog, hx, hz, r() * 6.28, "prop", 1, ground.height(hx, hz) - .15);
            }
        }
    }
}

/**
 * The ground under a layout: pads flattened (each blends to the ground over its `blend`), their paint, grass 0 on pads
 * and runway / apron tiles. `height` uses the given ground for everything else.
 */
export function militaryGround(ground: MilitaryGround, layout: MilitaryLayout) {
    const local = (p: MilitaryPad, x: number, z: number) => {
        const c = Math.cos(p.yaw), s = Math.sin(p.yaw), dx = x - p.x, dz = z - p.z;
        // inverse of the frame: world -> local
        const a = dx * c + dz * s, b = -dx * s + dz * c;
        return Math.max(Math.abs(a) - p.w / 2, Math.abs(b) - p.d / 2, 0);
    };
    // a pad far over / under the ground blends out wider (bank at most `BANK` m per m: no cliffs round a deep cut / high fill)
    const BANK = .35;
    const pads = layout.pads.map(p => {
        let b = p.blend;
        for (let it = 0; it < 3; it++) {
            let dev = 0;
            const c = Math.cos(p.yaw), s = Math.sin(p.yaw);
            for (const [u, v] of [[-1, -1], [0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0]]) {
                const a = u * (p.w / 2 + b * .5), e = v * (p.d / 2 + b * .5);
                dev = Math.max(dev, Math.abs(p.y - ground.height(p.x + a * c - e * s, p.z + a * s + e * c)));
            }
            b = Math.max(p.blend, Math.min(90, dev * 1.5 / BANK));
        }
        return { ...p, blend: b };
    });
    const R = Math.max(...pads.map(p => Math.hypot(p.x - layout.area.x, p.z - layout.area.z) + Math.hypot(p.w, p.d) / 2 + p.blend), layout.area.radius);
    const near = (x: number, z: number) => Math.hypot(x - layout.area.x, z - layout.area.z) < R + 1;
    return {
        /** the furthest any edit reaches from the area centre */
        reach: R,
        height(x: number, z: number) {
            let h = ground.height(x, z);
            if (!near(x, z)) return h;
            // later pads win (yards on the camp pad, the bunker cut on a hill)
            for (const p of pads) {
                const d = local(p, x, z);
                if (d >= p.blend) continue;
                const t = d <= 0 ? 1 : 1 - d / p.blend, k = t * t * (3 - 2 * t);
                h = h + (p.y - h) * k;
            }
            return h;
        },
        paint(x: number, z: number): "gravel" | "dirt" | null {
            if (!near(x, z)) return null;
            for (let i = layout.pads.length - 1; i >= 0; i--) { const p = layout.pads[i]; if (p.paint && local(p, x, z) <= 0) return p.paint; }
            return null;
        },
        /** 0..1: no grass on paint and under pad tiles (runway, apron) */
        grass(x: number, z: number) {
            if (!near(x, z)) return 1;
            for (const p of layout.pads) if (p.paint && local(p, x, z) <= 0) return 0;
            for (const q of layout.pieces) if (q.kind === "pad" && Math.abs(x - q.x) < 26 && Math.abs(z - q.z) < 26) {
                const c = Math.cos(q.yaw), s = Math.sin(q.yaw), dx = x - q.x, dz = z - q.z;
                const half = q.asset.endsWith("apron") ? [10.5, 10.5] : [15.5, 25.5];
                if (Math.abs(dx * c + dz * s) < half[0] && Math.abs(-dx * s + dz * c) < half[1]) return 0;
            }
            return 1;
        },
    };
}

/** write a layout's ground into a height grid (n x n, `cell` m, centred) */
export function pressMilitary(d: { n: number; cell: number; size: number; height: Float32Array }, layout: MilitaryLayout, ground: ReturnType<typeof militaryGround>) {
    const h0 = d.size / 2, R = ground.reach + 2, { x, z } = layout.area;
    for (let j = Math.max(0, Math.floor((z - R + h0) / d.cell)); j <= Math.min(d.n - 1, Math.ceil((z + R + h0) / d.cell)); j++)
        for (let i = Math.max(0, Math.floor((x - R + h0) / d.cell)); i <= Math.min(d.n - 1, Math.ceil((x + R + h0) / d.cell)); i++)
            d.height[j * d.n + i] = ground.height(i * d.cell - h0, j * d.cell - h0);
}
