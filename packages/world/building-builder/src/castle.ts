import { Random } from "@papit/random";
import type { Range, Tri } from "./types";

/**
 * Castles from the castle kit + props of the other kits (village, farm, dungeon, nature, animals).
 * Metres, Y up, centre at the origin, gate on +Z. Pieces are asset paths under `assets/models` (no `.glb`).
 * Rough first pass: flat ground, no moat mesh (zone only), cannons are stand-ins (no cannon asset yet).
 */
export type CastleStyle = "fort" | "stone" | "gothic" | "ruin";
export const CASTLE_STYLES = ["fort", "stone", "gothic", "ruin", "random"] as const;
export const CASTLE_TRI_KEYS = ["moat", "keep", "banners", "stables", "training", "artillery", "garden", "market"] as const;
type TriKey = typeof CASTLE_TRI_KEYS[number];

export type CastleSettings = {
    style: CastleStyle | "random";
    /** outer ring radius in metres */
    size: Range;
    /** wall polygon sides */
    sides: Range;
    /** 1 = outer wall, 2 = + inner ring round the keep */
    rings: Range;
    /** castle kit scale (kit is toy sized) */
    scale: number;
} & Record<TriKey, Tri>;

export const CASTLE_DEFAULTS: CastleSettings = {
    style: "random", size: [26, 40], sides: [4, 7], rings: [1, 2], scale: 2.5,
    moat: "random", keep: "on", banners: "on", stables: "random", training: "random", artillery: "random", garden: "random", market: "random",
};
const CHANCE: Partial<Record<TriKey, number>> = { moat: .5, stables: .8, training: .7, artillery: .6, garden: .6, market: .5 };

export type CastlePiece = { piece: string; matrix: number[] };
export type Zone = { name: string; x0: number; z0: number; x1: number; z1: number };
export type Castle = { seed: number; pieces: CastlePiece[]; zones: Zone[]; features: Record<string, string | number | boolean> };

/** `<base>/<piece>.glb`, base = the `assets/models` url */
export const castleSource = (base: string) => (piece: string) => `${base.replace(/\/$/, "")}/${piece}.glb`;

const C = "buildings/castle/", V = "props/village/", D = "buildings/dungeon/", F = "buildings/farm/", N = "nature/";
/** kit heights (unscaled) for stacking banners / cannons */
const H: Record<string, number> = { Wall: 1.56, WallBricks: 1.56, TallWall: 2.37, TallWallBricks: 2.35, LargeSquareTower: 4.17, LargeSquareTowerBricks: 4.17, SmallSquareTower: 2.02, SmallSquareTowerBricks: 2.03, LargeTower: 4.51, PointyTower: 5.39, Tower: 4.21, Watchtower: 3.07, WatchTowerWRoof: 3.81, SimpleTowerBricks: 2.66, Simpletower: 2.66, LargeSimpleTower: 3.7, SmallTower: 1.77 };
const SEG = 1.54; // wall piece length (unscaled)

type Style = { wall: string[]; gate: string; towers: string[]; keep: string; inner: string[]; gaps: number; litter: string[] };
const STYLES: Record<CastleStyle, Style> = {
    fort: { wall: ["Wall"], gate: "WallEntrance", towers: ["Watchtower", "WatchTowerWRoof"], keep: "WatchTowerWRoof", inner: ["Wall"], gaps: 0, litter: ["woodpile", "log", "bale"] },
    stone: { wall: ["WallBricks"], gate: "WallEntranceBricks", towers: ["LargeSquareTowerBricks", "SmallSquareTowerBricks"], keep: "LargeSquareTowerBricks", inner: ["WallBricks"], gaps: 0, litter: ["barrel", "crate"] },
    gothic: { wall: ["TallWall", "TallWallBricks"], gate: "TallWallEntrance", towers: ["LargeTower", "Tower", "PointyTower"], keep: "PointyTower", inner: ["Wall"], gaps: 0, litter: ["barrel", "brazier"] },
    ruin: { wall: ["WallBricks", "Wall"], gate: "WallEntranceBricks", towers: ["SimpleTowerBricks", "SmallSquareTowerBricks", "LargeSimpleTower"], keep: "LargeSimpleTower", inner: ["WallBricks"], gaps: .25, litter: ["log"] },
};

/** column-major: translate * rotateY(deg) * scale(sx, sy, sz) */
export function placeMatrix(x: number, y: number, z: number, deg = 0, sx = 1, sy = sx, sz = sx) {
    const r = deg * Math.PI / 180, c = Math.cos(r), s = Math.sin(r);
    return [c * sx, 0, -s * sx, 0, 0, sy, 0, 0, s * sz, 0, c * sz, 0, x, y, z, 1];
}

export function castle(settings: CastleSettings, seed: number): Castle {
    const rng = new Random(seed);
    const on = (k: TriKey) => settings[k] === "on" || (settings[k] === "random" && rng.fork(`on:${k}`).chance(CHANCE[k] ?? .5));
    const between = (name: string, [a, b]: Range) => rng.fork(name).int(Math.min(a, b), Math.max(a, b) + 1);
    const styleName: CastleStyle = settings.style === "random" ? rng.fork("style").pick(["fort", "stone", "gothic", "ruin"] as const)! : settings.style;
    const st = STYLES[styleName], S = settings.scale;
    const pieces: CastlePiece[] = [], zones: Zone[] = [];
    const put = (piece: string, x: number, y: number, z: number, deg = 0, sx = 1, sy = sx, sz = sx) => pieces.push({ piece, matrix: placeMatrix(x, y, z, deg, sx, sy, sz) });
    const yaw = (dx: number, dz: number) => Math.atan2(-dz, dx) * 180 / Math.PI;

    const R = between("size", settings.size), sides = Math.max(3, between("sides", settings.sides)), rings = Math.min(2, between("rings", settings.rings));
    const features: Castle["features"] = { style: styleName, radius: R, sides, rings };

    /** one wall ring: polygon with a flat side facing +Z (the gate side), towers on the corners */
    const ring = (radius: number, n: number, walls: string[], towers: string[], gate: string | null, gaps: number, r: Random) => {
        const start = Math.PI / 2 + Math.PI / n; // edge 0 centred on +Z
        const pts = Array.from({ length: n }, (_, i) => { const a = start + i * 2 * Math.PI / n; return [Math.cos(a) * radius, Math.sin(a) * radius] as const; });
        // edge between vertex n-1 and 0 faces +Z
        const towerTops: { x: number; z: number; h: number }[] = [];
        for (let i = 0; i < n; i++)
        {
            const [ax, az] = pts[(i + n - 1) % n], [bx, bz] = pts[i];
            const len = Math.hypot(bx - ax, bz - az), dx = (bx - ax) / len, dz = (bz - az) / len;
            const count = Math.max(1, Math.round(len / (SEG * S))), stretch = len / (count * SEG * S), deg = yaw(dx, dz);
            const gateAt = gate && i === 0 ? Math.floor(count / 2) : -1;
            for (let k = 0; k < count; k++)
            {
                const t = (k + .5) / count, x = ax + (bx - ax) * t, z = az + (bz - az) * t;
                if (k === gateAt)
                {
                    put(C + gate!, x, 0, z, deg + 180, S * stretch, S, S);
                    put(C + "Door", x, 0, z, deg + 180, S * .9);
                    continue;
                }
                if (gaps && r.chance(gaps))
                {
                    put(D + r.pick(["Column_Broken", "Rock1", "Rock3", "Column_Broken2"])!, x, 0, z, r.float(0, 360), S * .5);
                    continue;
                }
                put(C + r.pick(walls)!, x, 0, z, deg + 180, S * stretch, S, S);
            }
            const tower = r.pick(towers)!;
            put(C + tower, bx, 0, bz, r.int(0, 4) * 90, S);
            towerTops.push({ x: bx, z: bz, h: (H[tower] ?? 3) * S });
        }
        const apothem = radius * Math.cos(Math.PI / n);
        return { towerTops, gateZ: apothem, apothem };
    };

    const outer = ring(R, sides, st.wall, st.towers, st.gate, st.gaps, rng.fork("outer"));
    let keepR = 0;
    if (rings > 1)
    {
        keepR = R * .28;
        ring(keepR, rng.fork("inner-sides").pick([4, 4, 6])!, st.inner, [st.towers[st.towers.length - 1]], st.gate, st.gaps, rng.fork("inner"));
    }
    features.keep = on("keep");
    if (features.keep) put(C + st.keep, 0, 0, rings > 1 ? 0 : -outer.apothem * .45, 0, S * 1.6);

    // moat ring + bridge out of the gate
    features.moat = on("moat") && styleName !== "fort";
    if (features.moat)
    {
        const w = 6;
        zones.push({ name: "moat", x0: -R - w - 2, z0: -R - w - 2, x1: R + w + 2, z1: R + w + 2 });
        const steps = Math.ceil(w / (.9 * S));
        for (let k = 0; k < steps; k++) put(C + "Bridge", 0, 0, outer.gateZ + 1 + k * .9 * S, 0, S);
    }

    // banners on the towers, flag poles by the gate
    features.banners = on("banners");
    if (features.banners)
    {
        for (const t of outer.towerTops)
        {
            const len = Math.hypot(t.x, t.z) || 1;
            put(C + "Banner", t.x + t.x / len * .7 * S, t.h * .55, t.z + t.z / len * .7 * S, yaw(-t.z / len, t.x / len), S);
        }
        put(V + "banner", -3, 0, outer.gateZ + 2);
        put(V + "banner", 3, 0, outer.gateZ + 2, 180);
    }

    // courtyard zones: 4 quadrants inside the wall, a lane from the gate kept free
    const a = Math.max(4, keepR * .75 + 2), b = (outer.apothem - 3) / Math.SQRT2;
    const quads: Zone[] = b - a < 4 ? [] : [
        { name: "", x0: -b, z0: a, x1: -a, z1: b }, { name: "", x0: a, z0: a, x1: b, z1: b },
        { name: "", x0: -b, z0: -b, x1: -a, z1: -a }, { name: "", x0: a, z0: -b, x1: b, z1: -a },
    ];
    const wanted = (["market", "stables", "training", "garden"] as const).filter(k => { const v = on(k); features[k] = v; return v; });
    const free = rng.fork("zones").shuffle(quads.slice());
    // market prefers the front (near the gate)
    free.sort((p, q) => (wanted.includes("market") ? q.z0 - p.z0 : 0));
    const fills: Record<string, (z: Zone, r: Random) => void> = { stables, training, garden, market };
    for (const k of wanted)
    {
        const z = free.shift();
        if (!z) { features[k] = false; continue; }
        z.name = k;
        zones.push(z);
        fills[k](z, rng.fork(`fill:${k}`));
    }
    zones.push({ name: "yard", x0: -outer.apothem, z0: -outer.apothem, x1: outer.apothem, z1: outer.apothem });

    // yard: well, torches by the gate, litter along the walls
    const yr = rng.fork("yard");
    put(C + "Well", rings > 1 ? 0 : 0, 0, rings > 1 ? keepR + 4 : 2, 0, S);
    put(D + "Torch", -2.5, .77, outer.gateZ - 2);
    put(D + "Torch", 2.5, .77, outer.gateZ - 2);
    for (let i = 0; i < sides * 2; i++)
    {
        const ang = yr.float(0, Math.PI * 2), d = outer.apothem * .85;
        const x = Math.cos(ang) * d, z = Math.sin(ang) * d;
        if (z > 0 && Math.abs(x) < 5) continue;
        put(V + yr.pick(st.litter)!, x, 0, z, yr.float(0, 360));
    }
    if (styleName === "ruin") for (let i = 0; i < 6; i++) put(D + yr.pick(["Bones", "Bones2", "Rock2", "Rock4"])!, yr.float(-b, b), 0, yr.float(-b, b), yr.float(0, 360));

    // artillery: cannon stand-ins (log on a crate) inside the front + side walls, stone piles beside them
    features.artillery = on("artillery");
    if (features.artillery)
    {
        const ar = rng.fork("artillery"), n = ar.int(2, 5);
        for (let i = 0; i < n; i++)
        {
            const ang = Math.PI / 2 + (i - (n - 1) / 2) * .5 + .3 * Math.sign(i - (n - 1) / 2 || 1);
            const d = outer.apothem - 4, x = Math.cos(ang) * d, z = Math.sin(ang) * d, deg = yaw(Math.cos(ang), Math.sin(ang));
            put(V + "crate", x, 0, z, deg);
            put(V + "log", x, .6, z, deg, .7);
            for (let s = 0; s < 3; s++) put(D + ar.pick(["Rock1", "Rock3", "Rock5"])!, x + ar.float(-1.5, 1.5), 0, z - 1.5 * Math.sign(z) + ar.float(-.5, .5), ar.float(0, 360), .5);
        }
    }

    return { seed, pieces, zones, features };

    function stables(z: Zone, r: Random) {
        // fenced pen, stall dividers along the back, hay + water, horses
        fence(z.x0, z.z0, z.x1, z.z0); fence(z.x1, z.z0, z.x1, z.z1); fence(z.x1, z.z1, z.x0, z.z1); fence(z.x0, z.z1, z.x0, z.z0, true);
        const stalls = Math.max(2, Math.floor((z.x1 - z.x0) / 3));
        for (let i = 1; i < stalls; i++) { const x = z.x0 + i * (z.x1 - z.x0) / stalls; fence(x, z.z0, x, z.z0 + 3); }
        for (let i = 0; i < stalls; i++)
        {
            const x = z.x0 + (i + .5) * (z.x1 - z.x0) / stalls;
            put(V + r.pick(["hay", "bale", "bucket"])!, x, 0, z.z0 + .8, r.float(0, 360), r.chance(.5) ? .6 : 1);
        }
        const horses = r.int(1, 4);
        for (let i = 0; i < horses; i++) put("animals/farm/Horse", r.float(z.x0 + 2, z.x1 - 2), 0, r.float(z.z0 + 4, z.z1 - 2), r.float(0, 360), .3);
        put(V + "cart-hay", z.x1 - 2.5, 0, z.z1 + 2, 0);
    }
    function fence(x0: number, z0: number, x1: number, z1: number, gap = false) {
        const len = Math.hypot(x1 - x0, z1 - z0), n = Math.max(1, Math.round(len / 5.9)), deg = yaw((x1 - x0) / len, (z1 - z0) / len);
        for (let k = 0; k < n; k++)
        {
            if (gap && k === Math.floor(n / 2)) continue;
            const t = (k + .5) / n;
            put(F + "Fence", x0 + (x1 - x0) * t, 0, z0 + (z1 - z0) * t, deg, len / (n * 5.9), 1, 1);
        }
    }
    function training(z: Zone, r: Random) {
        // targets at the far end, dummies mid, bench + crates at the near end
        const w = z.x1 - z.x0, n = Math.max(2, Math.floor(w / 2.5));
        for (let i = 0; i < n; i++)
        {
            const x = z.x0 + (i + .5) * w / n;
            put(C + (r.chance(.5) ? "TargetWithArrows" : "Target"), x, 0, z.z0 + 1, 0, S);
            if (r.chance(.6)) put(C + "Dummy", x + r.float(-.5, .5), 0, (z.z0 + z.z1) / 2 + r.float(-1, 1), r.float(-20, 20), S * .8);
        }
        put(V + "bench", (z.x0 + z.x1) / 2, 0, z.z1 - 1, 180);
        put(V + "crate", z.x0 + 1, 0, z.z1 - 1, r.float(0, 360));
        put(V + "barrel", z.x1 - 1, 0, z.z1 - 1);
    }
    function garden(z: Zone, r: Random) {
        const n = Math.round((z.x1 - z.x0) * (z.z1 - z.z0) / 20);
        for (let i = 0; i < n; i++) put(N + r.pick(["CommonTree_1", "CommonTree_2", "CommonTree_3", "CommonTree_4", "CommonTree_5", "PineTree_1"])! + ".lod2", r.float(z.x0 + 1, z.x1 - 1), 0, r.float(z.z0 + 1, z.z1 - 1), r.float(0, 360), r.float(2, 3));
        for (let i = 0; i < n; i++) put(N + `Rock_${r.int(1, 8)}.lod2`, r.float(z.x0, z.x1), 0, r.float(z.z0, z.z1), r.float(0, 360), r.float(1, 2));
        put(V + "stone-lantern", (z.x0 + z.x1) / 2, 0, (z.z0 + z.z1) / 2);
    }
    function market(z: Zone, r: Random) {
        const stalls = ["fruit-stall", "bread-stall", "fish-stall", "cloth-stall", "pottery-stall"];
        const n = Math.max(1, Math.floor((z.x1 - z.x0) / 4));
        for (let i = 0; i < n; i++) put(V + r.pick(stalls)!, z.x0 + (i + .5) * (z.x1 - z.x0) / n, 0, z.z0 + 2, 0);
        for (let i = 0; i < 4; i++) put(V + r.pick(["barrel", "crate", "sack", "basket", "food-cart"])!, r.float(z.x0 + 1, z.x1 - 1), 0, r.float(z.z0 + 4, z.z1 - 1), r.float(0, 360));
    }
}
