import { distance, inside } from "./math";
import type { CastleEdit, Ground } from "./types";

type Paint = "gravel" | "dirt" | "cobble" | "water";
/** the ground with the castle's edits applied: flattened pads (blended), moat dug, paint per point */
export function castleGround(ground: Ground, edits: CastleEdit[]) {
    const flats = edits.filter(e => e.kind === "flatten") as Extract<CastleEdit, { kind: "flatten" }>[];
    const paints = edits.filter(e => e.kind === "paint") as Extract<CastleEdit, { kind: "paint" }>[];
    const paths = edits.filter(e => e.kind === "path") as Extract<CastleEdit, { kind: "path" }>[];
    const moats = edits.filter(e => e.kind === "moat") as Extract<CastleEdit, { kind: "moat" }>[];
    const height = (x: number, z: number) => {
        let y = ground.height(x, z);
        for (const f of flats)
        {
            if (inside(f.poly, x, z)) return f.y;
            const d = distance(f.poly, x, z);
            if (d < f.blend) { const t = d / f.blend, s = t * t * (3 - 2 * t); y = f.y + (y - f.y) * s; }
        }
        for (const m of moats)
        {
            const d = distance(m.line, x, z);
            if (d < m.width) { const t = 1 - d / m.width; y -= m.depth * Math.min(1, t * 1.6); }
        }
        return y;
    };
    const paint = (x: number, z: number): Paint | null => {
        for (const m of moats) if (distance(m.line, x, z) < m.width * .55) return "water";
        for (let i = paths.length - 1; i >= 0; i--) if (lineDistance(paths[i].line, x, z, paths[i].closed) < paths[i].width / 2) return paths[i].paint;
        for (let i = paints.length - 1; i >= 0; i--) if (inside(paints[i].poly, x, z)) return paints[i].paint;
        return null;
    };
    return { height, paint };
}

function lineDistance(line: [number, number][], x: number, z: number, closed: boolean) {
    let d = Infinity;
    const m = closed ? line.length : line.length - 1;
    for (let i = 0; i < m; i++)
    {
        const [ax, az] = line[i], [bx, bz] = line[(i + 1) % line.length], ex = bx - ax, ez = bz - az;
        const t = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / (ex * ex + ez * ez || 1)));
        d = Math.min(d, Math.hypot(ax + ex * t - x, az + ez * t - z));
    }
    return d;
}
