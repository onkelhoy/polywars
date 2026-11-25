import type { FenceGeometry, FenceKind, FenceLine, FenceModel, FencePiece, Point } from "./types";

export const FENCE_STYLES = ["1", "2", "fancy", "poor", "simple"] as const;
/** piece length of the farm fence kit, metres */
export const FENCE_LENGTH = 3;
/** where the kit lives: `fenceUrl(base, style, kind)` */
export const fenceUrl = (base: string, style: string, kind: FenceKind) => `${base.replace(/\/$/, "")}/fence.${style}.${kind}.glb`;

/**
 * Pieces along fence lines: per edge as many pieces as fit at about `length` (85%..120%, shorter edges dropped).
 * Posts are never doubled: the first piece of a run has both posts, the next ones only their far post,
 * the piece closing a loop has none. A gap ends a run; the piece after it starts a new run.
 */
export function fencePieces(lines: FenceLine[], length = FENCE_LENGTH): FencePiece[] {
    const out: FencePiece[] = [];
    for (const line of lines)
    {
        const pts = line.closed ? [...line.points, line.points[0]] : line.points;
        const all: { a: Point; b: Point; s0: number; s1: number }[] = [];
        let s = 0;
        for (let e = 1; e < pts.length; e++)
        {
            const [x0, z0] = pts[e - 1], [x1, z1] = pts[e], len = Math.hypot(x1 - x0, z1 - z0);
            let n = Math.round(len / length);
            if (n < 1 || len / n < length * .85) n = Math.floor(len / (length * .85));
            if (n >= 1 && len / n <= length * 1.2)
                for (let k = 0; k < n; k++) all.push({ a: [x0 + (x1 - x0) * k / n, z0 + (z1 - z0) * k / n], b: [x0 + (x1 - x0) * (k + 1) / n, z0 + (z1 - z0) * (k + 1) / n], s0: s + len * k / n, s1: s + len * (k + 1) / n });
            s += len;
        }
        const gap = (p: { s0: number; s1: number }) => (line.gaps ?? []).some(([g0, g1]) => p.s1 > g0 && p.s0 < g1);
        const kept = all.map(p => !gap(p));
        const loop = line.closed && kept.every(Boolean);
        for (let i = 0; i < all.length; i++)
        {
            if (!kept[i]) continue;
            const startsRun = i === 0 ? !loop : !kept[i - 1];
            const closesLoop = loop && i === all.length - 1;
            const kind: FenceKind = closesLoop ? (i === 0 ? "close" : "open") : startsRun ? "close" : "close.L";
            out.push({ style: line.style, kind, a: all[i].a, b: all[i].b });
        }
    }
    return out;
}

/**
 * One mesh from pieces: each model stretched from a to b, posts kept upright (sheared, not rotated),
 * set on the ground at both ends and lifted where the ground between rises above the line.
 * `models(style, kind)` gives the loaded model (or null: falls back to `close`).
 */
export function fenceGeometry(pieces: FencePiece[], models: (style: string, kind: FenceKind) => FenceModel | null, height: (x: number, z: number) => number): FenceGeometry {
    const pos: number[] = [], nor: number[] = [], col: number[] = [], uv: number[] = [], idx: number[] = [];
    let uvs = false;
    for (const p of pieces)
    {
        const m = models(p.style, p.kind) ?? models(p.style, "close");
        if (!m) continue;
        const [ax, az] = p.a, [bx, bz] = p.b, len = Math.hypot(bx - ax, bz - az) || 1, ux = (bx - ax) / len, uz = (bz - az) / len;
        const ay = height(ax, az), by = height(bx, bz);
        // lift: the ground between may bulge above the straight line
        let lift = 0;
        for (const t of [.25, .5, .75]) lift = Math.max(lift, height(ax + (bx - ax) * t, az + (bz - az) * t) - (ay + (by - ay) * t));
        for (const prim of m.prims)
        {
            const base = pos.length / 3, P = prim.positions, Nn = prim.normals;
            for (let i = 0; i < P.length; i += 3)
            {
                const t = (P[i] - m.x0) / (m.x1 - m.x0), y = P[i + 1], z = P[i + 2];
                pos.push(ax + (bx - ax) * t - uz * z, ay + (by - ay) * t + lift + y, az + (bz - az) * t + ux * z);
                const nx = Nn ? Nn[i] : 0, ny = Nn ? Nn[i + 1] : 1, nz = Nn ? Nn[i + 2] : 0;
                nor.push(nx * ux - nz * uz, ny, nx * uz + nz * ux);
                const v = i / 3;
                if (prim.colors) col.push(prim.colors[v * 4], prim.colors[v * 4 + 1], prim.colors[v * 4 + 2], 1); else col.push(1, 1, 1, 1);
                if (prim.uvs) { uvs = true; uv.push(prim.uvs[v * 2], prim.uvs[v * 2 + 1]); } else uv.push(0, 0);
            }
            if (prim.indices) for (let q = 0; q < prim.indices.length; q++) idx.push(base + prim.indices[q]);
            else for (let q = 0; q < P.length / 3; q++) idx.push(base + q);
        }
    }
    return { positions: new Float32Array(pos), normals: new Float32Array(nor), colors: new Float32Array(col), uvs: uvs ? new Float32Array(uv) : null, indices: new Uint32Array(idx) };
}

/** a model from glTF primitives (e.g. `loadGLTF(url).meshes.flatMap(m => m.primitives)`) with its x extent */
export function fenceModel(prims: FenceModel["prims"]): FenceModel {
    let x0 = Infinity, x1 = -Infinity;
    for (const p of prims) for (let i = 0; i < p.positions.length; i += 3) { x0 = Math.min(x0, p.positions[i]); x1 = Math.max(x1, p.positions[i]); }
    return { prims, x0, x1 };
}
