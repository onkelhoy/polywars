import { castleGround } from "./ground";
import { distance, inside } from "./math";
import type { CastleLayout, Line } from "./types";

/** what a terrain hook gets: a height grid (row major, node 0 at -size/2), water kind + surface per node */
export type CastleGrid = { n: number; cell: number; size: number; height: Float32Array; water: Uint8Array; surface: Float32Array };

/**
 * Presses a castle into a terrain grid: its ground edits (flattened yards, paths) out to `reach` metres past the walls,
 * the moat as one lake (one water level all round, a smooth bed so the shore is one clean line; none when the ground
 * along it rises > 4 m).
 * `base(x, z)`: the ground the castle was laid out on. Returns the ground with the edits (paint per point).
 * `yards` false: the moat only (the caller pressed the yards itself).
 */
export function pressCastle(d: CastleGrid, layout: CastleLayout, base: (x: number, z: number) => number, reach = 30, yards = true) {
    const edits = castleGround({ height: base }, layout.edits), h0 = d.size / 2, o = layout.outline;
    let cx = 0, cz = 0, R = 0;
    for (const [x, z] of o) { cx += x / o.length; cz += z / o.length; }
    for (const [x, z] of o) R = Math.max(R, Math.hypot(x - cx, z - cz));
    const box = (r: number) => ({
        i0: Math.max(0, Math.floor((cx - r + h0) / d.cell)), i1: Math.min(d.n - 1, Math.ceil((cx + r + h0) / d.cell)),
        j0: Math.max(0, Math.floor((cz - r + h0) / d.cell)), j1: Math.min(d.n - 1, Math.ceil((cz + r + h0) / d.cell)),
    });
    const b = box(R + reach);
    if (yards) for (let j = b.j0; j <= b.j1; j++) for (let i = b.i0; i <= b.i1; i++)
    {
        const x = i * d.cell - h0, z = j * d.cell - h0;
        if (Math.hypot(x - cx, z - cz) <= R + reach) d.height[j * d.n + i] = edits.height(x, z);
    }
    const moat = layout.edits.find(e => e.kind === "moat") as { line: Line; width: number } | undefined;
    if (moat)
    {
        const W = moat.width + 1.5;
        let level = Infinity;
        let top = -Infinity;
        for (const [x, z] of moat.line) { level = Math.min(level, base(x, z)); top = Math.max(top, base(x, z)); }
        // one level all round only on level ground: on a slope it would dig a trench down the high side (a dry ditch then)
        if (top - level > 4) return edits;
        level -= .6;
        for (let j = b.j0; j <= b.j1; j++) for (let i = b.i0; i <= b.i1; i++)
        {
            const x = i * d.cell - h0, z = j * d.cell - h0, k = j * d.n + i;
            const dd = distance(moat.line, x, z);
            if (dd > W) continue;
            const t = 1 - dd / W, s = t * t * (3 - 2 * t), bed = level + .5 - 2.2 * s;
            d.height[k] = Math.min(d.height[k], bed);
            if (bed < level) { d.water[k] = 2; d.surface[k] = level; }
        }
    }
    return edits;
}

/** metres outside the castle's walls (< 0 inside): nature keeps `margin` metres off */
export function castleDistance(layout: CastleLayout) {
    const o = layout.outline;
    return (x: number, z: number) => inside(o, x, z) ? -distance(o, x, z) : distance(o, x, z);
}

/**
 * Where the castle wants NO grass (0) on top of whatever the ground grows: paths, plazas, water, the moat.
 * The biome decides the rest (sand stays bare).
 */
export function castleGrass(edits: ReturnType<typeof castleGround>) {
    return (x: number, z: number) => edits.paint(x, z) ? 0 : 1;
}

/** drops instances (8 floats each, x y z first) the castle stands on or within `margin` metres of its walls */
export function clearInstances<B extends { data: Float32Array; count: number }>(batches: B[], layouts: CastleLayout[], margin = 12): B[] {
    if (!layouts.length) return batches;
    const tests = layouts.map(l => {
        const d = castleDistance(l), o = l.outline;
        let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
        for (const [x, z] of o) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
        const paint = l.edits.filter(e => e.kind === "path");
        return { d, x0: x0 - margin - 40, x1: x1 + margin + 40, z0: z0 - margin - 40, z1: z1 + margin + 40, paint };
    });
    return batches.map(b => {
        const out = new Float32Array(b.data.length);
        let n = 0;
        for (let i = 0; i < b.count; i++)
        {
            const x = b.data[i * 8], z = b.data[i * 8 + 2];
            let drop = false;
            for (const t of tests)
            {
                if (x < t.x0 || x > t.x1 || z < t.z0 || z > t.z1) continue;
                if (t.d(x, z) < margin) { drop = true; break; }
                // and off the gate road
                if (t.paint.some(p => p.kind === "path" && distance(p.line, x, z) < p.width / 2 + 2)) { drop = true; break; }
            }
            if (!drop) { out.set(b.data.subarray(i * 8, i * 8 + 8), n * 8); n++; }
        }
        return { ...b, data: out.subarray(0, n * 8), count: n };
    });
}
