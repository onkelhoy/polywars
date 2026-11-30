import type { Point3 } from "./types";

/** a face of a fractured cell: its corners in order (counter clockwise seen from outside), `cut` = a fresh break face */
export type CellFace = { points: Point3[]; cut: boolean };
/** a convex cell: faces around its own centre (`at`, in the box's frame), its bounding box size */
export type Cell = { at: Point3; faces: CellFace[]; size: Point3; volume: number };

/**
 * Voronoi fracture of a box (size, centred at 0) into convex cells, one per seed. `stretch` scales the metric per axis:
 * a large stretch on the grain axis makes long splinters (wood), [1, 1, 1] chunky rubble (concrete). Each cell is the box
 * clipped by the bisector planes to the other seeds (in the stretched metric). `cut` marks the faces the cut made.
 */
export function fracture(size: Point3, seeds: Point3[], stretch: Point3 = [1, 1, 1]): Cell[] {
    const s2 = stretch.map(v => 1 / (v * v)) as Point3;
    const out: Cell[] = [];
    for (let i = 0; i < seeds.length; i++)
    {
        let faces = boxFaces(size);
        const a = seeds[i];
        for (let j = 0; j < seeds.length && faces.length; j++)
        {
            if (j === i) continue;
            const b = seeds[j];
            // keep |S(p - a)|² <= |S(p - b)|²  ->  n·p <= d with n = S²(b - a), d = (|Sb|² - |Sa|²) / 2
            const n: Point3 = [(b[0] - a[0]) * s2[0], (b[1] - a[1]) * s2[1], (b[2] - a[2]) * s2[2]];
            const d = ((b[0] * b[0] - a[0] * a[0]) * s2[0] + (b[1] * b[1] - a[1] * a[1]) * s2[1] + (b[2] * b[2] - a[2] * a[2]) * s2[2]) / 2;
            faces = clip(faces, n, d);
        }
        if (faces.length < 4) continue;
        // around its own centre
        const pts = faces.flatMap(f => f.points);
        const lo = [0, 1, 2].map(k => Math.min(...pts.map(p => p[k]))), hi = [0, 1, 2].map(k => Math.max(...pts.map(p => p[k])));
        const c: Point3 = [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2];
        const moved = faces.map(f => ({ cut: f.cut, points: f.points.map(p => [p[0] - c[0], p[1] - c[1], p[2] - c[2]] as Point3) }));
        out.push({ at: c, faces: moved, size: [hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]], volume: volume(moved) });
    }
    return out;
}

function boxFaces(size: Point3): CellFace[] {
    const [x, y, z] = size.map(v => v / 2);
    const P = (a: number, b: number, c: number): Point3 => [a * x, b * y, c * z];
    return [
        [P(1, -1, -1), P(1, 1, -1), P(1, 1, 1), P(1, -1, 1)],
        [P(-1, -1, 1), P(-1, 1, 1), P(-1, 1, -1), P(-1, -1, -1)],
        [P(-1, 1, -1), P(-1, 1, 1), P(1, 1, 1), P(1, 1, -1)],
        [P(-1, -1, 1), P(-1, -1, -1), P(1, -1, -1), P(1, -1, 1)],
        [P(-1, -1, 1), P(1, -1, 1), P(1, 1, 1), P(-1, 1, 1)],
        [P(1, -1, -1), P(-1, -1, -1), P(-1, 1, -1), P(1, 1, -1)],
    ].map(points => ({ points, cut: false }));
}

/** keep the side n·p <= d; the cut's outline becomes a new (cut) face */
function clip(faces: CellFace[], n: Point3, d: number): CellFace[] {
    const out: CellFace[] = [], edge: Point3[] = [];
    const side = (p: Point3) => n[0] * p[0] + n[1] * p[1] + n[2] * p[2] - d;
    for (const f of faces)
    {
        const kept: Point3[] = [], ps = f.points;
        for (let k = 0; k < ps.length; k++)
        {
            const p = ps[k], q = ps[(k + 1) % ps.length], sp = side(p), sq = side(q);
            if (sp <= 0) kept.push(p);
            if ((sp < 0 && sq > 0) || (sp > 0 && sq < 0))
            {
                const t = sp / (sp - sq), x: Point3 = [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t, p[2] + (q[2] - p[2]) * t];
                kept.push(x);
                edge.push(x);
            }
        }
        if (kept.length >= 3) out.push({ points: kept, cut: f.cut });
    }
    if (edge.length >= 3)
    {
        // order the cut's points round their middle, facing out along n
        const c = edge.reduce((a, p) => [a[0] + p[0] / edge.length, a[1] + p[1] / edge.length, a[2] + p[2] / edge.length] as Point3, [0, 0, 0] as Point3);
        const l = Math.hypot(...n), nn: Point3 = [n[0] / l, n[1] / l, n[2] / l];
        const u = norm(Math.abs(nn[0]) < .9 ? cross(nn, [1, 0, 0]) : cross(nn, [0, 1, 0])), v = cross(nn, u);
        const ang = (p: Point3) => { const q: Point3 = [p[0] - c[0], p[1] - c[1], p[2] - c[2]]; return Math.atan2(dot(q, v), dot(q, u)); };
        const sorted = [...edge].sort((a, b) => ang(a) - ang(b));
        const uniq = sorted.filter((p, k) => { const q = sorted[(k + 1) % sorted.length]; return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) > 1e-6; });
        if (uniq.length >= 3) out.push({ points: uniq, cut: true });
    }
    return out;
}

const dot = (a: Point3, b: Point3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Point3, b: Point3): Point3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a: Point3): Point3 => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

function volume(faces: CellFace[]) {
    let v = 0;
    for (const f of faces) for (let k = 1; k + 1 < f.points.length; k++) v += dot(f.points[0], cross(f.points[k], f.points[k + 1])) / 6;
    return Math.abs(v);
}
