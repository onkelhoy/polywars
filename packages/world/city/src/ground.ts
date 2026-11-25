import { Buckets, bounds, inside, lineDist } from "./math";
import type { CityEdit, Ground, Line, Paint } from "./types";

type Flat = Extract<CityEdit, { kind: "flatten" }>;
/**
 * The ground with a city's edits: flattened lots (blended, later ones win inside), paint per point.
 * Edits are bucketed, so it stays fast with thousands of lots.
 */
export function cityGround(ground: Ground, edits: CityEdit[]) {
    const flats = new Buckets<Flat>(16), paints = new Buckets<{ e: CityEdit; i: number }>(16);
    edits.forEach((e, i) => {
        const line: Line = e.kind === "path" ? e.line : e.poly, b = bounds(line), pad = e.kind === "flatten" ? e.blend : e.kind === "path" ? e.width / 2 : 0;
        if (e.kind === "flatten") flats.add(e, b.x0 - pad, b.z0 - pad, b.x1 + pad, b.z1 + pad);
        else paints.add({ e, i }, b.x0 - pad, b.z0 - pad, b.x1 + pad, b.z1 + pad);
    });
    const height = (x: number, z: number) => {
        let y = ground.height(x, z), w = 0, sum = 0;
        for (const f of flats.near(x, z, x, z))
        {
            if (inside(f.poly, x, z)) return f.y;
            const d = lineDist(f.poly, x, z, true);
            if (d < f.blend) { const t = 1 - d / f.blend, s = t * t * (3 - 2 * t); sum += f.y * s; w += s; }
        }
        if (w > 0) { const k = Math.min(1, w); y = y * (1 - k) + (sum / w) * k; }
        return y;
    };
    const paint = (x: number, z: number): Paint | null => {
        let best: { e: CityEdit; i: number } | null = null;
        for (const p of paints.near(x, z, x, z))
        {
            if (best && p.i < best.i) continue;
            const e = p.e;
            if (e.kind === "path" ? lineDist(e.line, x, z, e.closed) < e.width / 2 : e.kind === "paint" && inside(e.poly, x, z)) best = p;
        }
        return best ? (best.e as { paint: Paint }).paint : null;
    };
    return { height, paint };
}
