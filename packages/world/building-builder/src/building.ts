import { Random } from "@papit/random";
import { FOOT, matrix, top, type Ctx } from "./core";
import { roofOf } from "./roof";
import { FEATURES } from "./features";
import { massing } from "./massing";
import { roof } from "./roof";
import { CHANCE } from "./settings";
import type { Building, Footprint, Placement, Settings, Tri } from "./types";
import { plan, walls } from "./walls";

export { matrix } from "./core";

/** eaves overhang past the walls, metres */
const EAVES = .45;
function footprint(ctx: Ctx): Footprint {
    let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity, height = 0;
    for (const b of ctx.boxes)
    {
        const r = roofOf(ctx, b), j = (s: number) => ctx.faces.find(f => f.box === b && f.side === s)?.shift ?? 0;
        x0 = Math.min(x0, b.x - .5 - EAVES - j(2)); x1 = Math.max(x1, b.x + b.w - .5 + EAVES + j(0));
        z0 = Math.min(z0, b.z - .5 - EAVES - j(3)); z1 = Math.max(z1, b.z + b.d - .5 + EAVES + j(1));
        height = Math.max(height, r.peak);
    }
    return { x0, z0, x1, z1, height };
}
/** one stretched block (walls) + one stretched roof per box */
function standin(ctx: Ctx) {
    const out: { piece: string; matrix: number[] }[] = [];
    for (const b of ctx.boxes)
    {
        const r = roofOf(ctx, b), cx = b.x + b.w / 2 - .5, cz = b.z + b.d / 2 - .5, h = top(b);
        out.push({ piece: "standin/Block", matrix: [b.w, 0, 0, 0, 0, h, 0, 0, 0, 0, b.d, 0, cx, 0, cz, 1] });
        const rise = r.peak - FOOT - h;
        // unit roof: ridge along local x
        out.push({ piece: "standin/Roof", matrix: b.ridge === "x" ? [b.w, 0, 0, 0, 0, rise, 0, 0, 0, 0, b.d, 0, cx, h, cz, 1] : [0, 0, -b.d, 0, 0, rise, 0, 0, b.w, 0, 0, 0, cx, h, cz, 1] });
    }
    return out;
}

/**
 * One medieval house from the Modular Village kit, same settings + seed = same house.
 * Cells are 1 m, centre of cell (x, z) at (x, z), the main box fills x 0..width-1, z 0..depth-1, ridge along x, front door on +Z.
 * Steps: massing (boxes) -> faces + bays + door -> feature plans -> walls -> roofs -> feature builds.
 * Every random choice uses its own `rng.fork(name)`, so toggling one feature does not reshuffle the rest.
 */
export function building(settings: Settings, seed: number): Building {
    const rng = new Random(seed);
    const decided = new Map<string, boolean>();
    const on = (name: keyof Settings) => {
        if (!decided.has(name))
        {
            const t = settings[name] as Tri;
            decided.set(name, t === "on" || (t === "random" && rng.fork(`on:${name}`).chance(CHANCE[name as keyof typeof CHANCE] ?? .5)));
        }
        return decided.get(name)!;
    };
    const pick = <T,>(name: string, value: T | "random", options: readonly T[]) => value === "random" ? rng.fork(name).pick(options as T[])! : value;
    const shape = pick("shape", settings.shape, ["rect", "rect", "L", "T"] as const);
    const pieces: Placement[] = [];
    const ctx: Ctx = {
        settings, rng, on, pieces,
        put: (piece, x, y, z, deg = 0, mirror = false) => { const p = { piece, matrix: matrix(x, y, z, deg, mirror) }; pieces.push(p); return p; },
        boxes: massing(settings, rng.fork("massing"), shape, on("windmill")),
        faces: [],
        profile: pick("roof", settings.roof, ["Straight", "Straight", "Convex", "Concave"] as const),
        family: pick("windows", settings.windows, ["Single", "Double", "Rounded"] as const),
        timber: on("timber"), stone: on("stone"),
        filled: new Set(), bare: new Set(), noRoof: new Set(),
        door: null!,
        features: {},
    };
    const main = ctx.boxes[0];
    Object.assign(ctx.features, { shape: ctx.boxes.length > 1 ? shape : "rect", width: main.w, depth: main.d, floors: main.floors, roof: ctx.profile, windows: ctx.family, timber: ctx.timber, stone: ctx.stone });
    plan(ctx);
    const active = FEATURES.filter(f => {
        const want = f.key ? on(f.key) : true;
        const ok = want && (!f.fits || f.fits(ctx));
        if (f.key) ctx.features[f.key] = ok;
        return ok;
    });
    for (const f of active) f.plan?.(ctx, rng.fork(`plan:${f.name}`));
    walls(ctx);
    for (const box of ctx.boxes) roof(ctx, box);
    for (const f of active) f.build?.(ctx, rng.fork(`build:${f.name}`));
    return { seed, pieces, features: ctx.features, footprint: footprint(ctx), standin: standin(ctx) };
}
