import type { Material, Quat, Point3 } from "./types";

/** one mesh part of a model, positions already in model space */
export type SplitPart = {
    positions: Float32Array;
    normals?: Float32Array;
    colors?: Float32Array;
    uvs?: Float32Array;
    indices?: Uint16Array | Uint32Array;
    /** which part of the model it came from (the host keeps its maps / textures by it) */
    part?: number;
    /** forced material; default: guessed from its colour */
    material?: Material;
};

/** a piece mesh in the piece's own frame (centred on `at`, turned back by `rotation`): draw at at / rotation */
export type PieceMesh = { positions: Float32Array; normals: Float32Array; colors?: Float32Array; uvs?: Float32Array; part?: number };

/** one loose part: same fields as a pieces.json piece, plus its mesh */
export type SplitPiece = {
    at: Point3; size: Point3; rotation: Quat; material: Material;
    role: "post" | "plank" | "rung";
    /** not a box: its points from `at` (unturned: rotation is identity then) */
    hull?: Point3[];
    mesh: PieceMesh;
};

export type SplitOptions = {
    /** corners closer than this join (m, default .002) */
    weld?: number;
    /** a loose part with fewer triangles than this joins the nearest piece (bolts, nails; default 0: none) */
    minTriangles?: number;
    /** what a grey (not brown) part is: concrete footings on a tower, metal on a fence (default concrete) */
    grey?: Material;
};

/**
 * Cut a model into its loose parts at load (what tools/blender/packs/pieces.py did offline): weld corners, triangles
 * sharing a corner are one part, then each part a fitted box (an 8 corner part: its own edges; else its principal axes),
 * a material (forced, or guessed from its colour: brown wood, the rest what the host says grey is) and a role (rung:
 * a small bar with a twin straight above / below; post: tall and upright). Pure data: fine in a worker.
 */
export function split(parts: SplitPart[], options: SplitOptions = {}): SplitPiece[] {
    const weld = options.weld ?? .002;
    const groups: { part: SplitPart; tris: number[] }[] = [];
    for (const part of parts)
    {
        const P = part.positions, n = P.length / 3;
        const idx = part.indices ?? Uint32Array.from({ length: n }, (_, i) => i);
        // weld: each vertex to a key cell; union-find over triangles through shared welded corners
        const cell = new Map<string, number>(), wid = new Int32Array(n);
        for (let i = 0; i < n; i++)
        {
            const k = `${Math.round(P[i * 3] / weld)},${Math.round(P[i * 3 + 1] / weld)},${Math.round(P[i * 3 + 2] / weld)}`;
            let w = cell.get(k);
            if (w === undefined) { w = cell.size; cell.set(k, w); }
            wid[i] = w;
        }
        const parent = Int32Array.from({ length: cell.size }, (_, i) => i);
        const find = (a: number): number => { while (parent[a] !== a) { parent[a] = parent[parent[a]]; a = parent[a]; } return a; };
        for (let t = 0; t < idx.length; t += 3)
        {
            const a = find(wid[idx[t]]), b = find(wid[idx[t + 1]]), c = find(wid[idx[t + 2]]);
            parent[b] = a; parent[find(c)] = a;
        }
        const by = new Map<number, number[]>();
        for (let t = 0; t < idx.length; t += 3)
        {
            const r = find(wid[idx[t]]);
            if (!by.has(r)) by.set(r, []);
            by.get(r)!.push(idx[t], idx[t + 1], idx[t + 2]);
        }
        for (const tris of by.values()) groups.push({ part, tris });
    }
    // tiny bits (nails) join the nearest bigger group
    const min = options.minTriangles ?? 0;
    if (min > 0)
    {
        const big = groups.filter(g => g.tris.length / 3 >= min && g.part), small = groups.filter(g => g.tris.length / 3 < min);
        for (const s of small)
        {
            const c = centre(s);
            let best = big[0], bd = Infinity;
            for (const b of big) if (b.part === s.part) { const d = dist(centre(b), c); if (d < bd) { bd = d; best = b; } }
            if (best && best.part === s.part) best.tris.push(...s.tris); else big.push(s);
        }
        groups.length = 0; groups.push(...big);
    }

    const fitted = groups.map(g => ({ g, ...fit(g) }));
    const out: SplitPiece[] = fitted.map(f => {
        const { g, c, ax, size, box } = f;
        const q = box ? quatOf(ax) : [0, 0, 0, 1] as Quat;
        const R = box ? ax : [[1, 0, 0], [0, 1, 0], [0, 0, 1]] as Point3[];
        const P = g.part.positions, N = g.part.normals, C = g.part.colors, U = g.part.uvs;
        const m = g.tris.length;
        const pos = new Float32Array(m * 3), nor = new Float32Array(m * 3);
        const col = C ? new Float32Array(m * 4) : undefined, uv = U ? new Float32Array(m * 2) : undefined;
        g.tris.forEach((v, i) => {
            const d: Point3 = [P[v * 3] - c[0], P[v * 3 + 1] - c[1], P[v * 3 + 2] - c[2]];
            for (let k = 0; k < 3; k++) pos[i * 3 + k] = dot(d, R[k]);
            if (N) { const nn: Point3 = [N[v * 3], N[v * 3 + 1], N[v * 3 + 2]]; for (let k = 0; k < 3; k++) nor[i * 3 + k] = dot(nn, R[k]); }
            if (col) for (let k = 0; k < 4; k++) col[i * 4 + k] = C![v * 4 + k];
            if (uv) { uv[i * 2] = U![v * 2]; uv[i * 2 + 1] = U![v * 2 + 1]; }
        });
        const piece: SplitPiece = {
            at: c, size, rotation: q, material: g.part.material ?? guess(C, g.tris, options.grey ?? "concrete"), role: "plank",
            mesh: { positions: pos, normals: nor, colors: col, uvs: uv, part: g.part.part },
        };
        if (!box) piece.hull = unique(g).map(p => [p[0] - c[0], p[1] - c[1], p[2] - c[2]] as Point3);
        return piece;
    });
    roles(out);
    return out;
}

type Group = { part: SplitPart; tris: number[] };

function unique(g: Group): Point3[] {
    const P = g.part.positions, seen = new Map<string, Point3>();
    for (const v of g.tris) { const p: Point3 = [P[v * 3], P[v * 3 + 1], P[v * 3 + 2]]; seen.set(p.map(x => Math.round(x * 500)).join(), p); }
    return [...seen.values()];
}
function centre(g: Group): Point3 {
    const pts = unique(g), c: Point3 = [0, 0, 0];
    for (const p of pts) for (let k = 0; k < 3; k++) c[k] += p[k] / pts.length;
    return c;
}

/** the part's box: axes long to short (ax[2] = ax[0] x ax[1]), centre, size; `box` when it really is one */
function fit(g: Group): { c: Point3; ax: Point3[]; size: Point3; box: boolean } {
    const pts = unique(g);
    let ax: Point3[] | null = null;
    if (pts.length === 8)
    {
        // from one corner, three of the other seven at right angles to each other (the diagonals aren't)
        for (const v0 of pts.slice(0, 2))
        {
            const vs = pts.map(p => sub(p, v0)).filter(e => len(e) > 1e-5);
            for (let i = 0; i < vs.length && !ax; i++) for (let j = i + 1; j < vs.length && !ax; j++) for (let k = j + 1; k < vs.length && !ax; k++)
            {
                const e = [vs[i], vs[j], vs[k]];
                if (Math.min(...e.map(len)) < 1e-4) continue;
                const a = e.map(norm);
                if (Math.abs(dot(a[0], a[1])) < .02 && Math.abs(dot(a[0], a[2])) < .02 && Math.abs(dot(a[1], a[2])) < .02)
                    ax = [0, 1, 2].sort((x, y) => len(e[y]) - len(e[x])).map(x => a[x]);
            }
            if (ax) break;
        }
    }
    let box = !!ax;
    // not 8 corners: its principal axes (a slanted plank with a few more corners still gets a tight box)
    if (!ax) ax = principal(pts);
    ax[2] = cross(ax[0], ax[1]);
    const lo = ax.map(a => Math.min(...pts.map(p => dot(p, a)))), hi = ax.map(a => Math.max(...pts.map(p => dot(p, a))));
    const size = [0, 1, 2].map(k => hi[k] - lo[k]) as Point3;
    const c = [0, 1, 2].map(i => ax!.reduce((s, a, k) => s + a[i] * (lo[k] + hi[k]) / 2, 0)) as Point3;
    // many corners (round, a roof): fill against its box decides; a box shaped one is a box, else a hull
    if (!box) box = pts.length <= 24 && fills(pts, c, ax, size);
    if (box) return { c, ax, size, box };
    // a hull: unturned, its bounding box
    const L = [0, 1, 2].map(k => Math.min(...pts.map(p => p[k]))), H = [0, 1, 2].map(k => Math.max(...pts.map(p => p[k])));
    return { c: [0, 1, 2].map(k => (L[k] + H[k]) / 2) as Point3, ax: [[1, 0, 0], [0, 1, 0], [0, 0, 1]], size: [0, 1, 2].map(k => H[k] - L[k]) as Point3, box };
}

/** every point on the box's surface (a prism / bevelled plank still reads as a box) */
function fills(pts: Point3[], c: Point3, ax: Point3[], size: Point3) {
    return pts.every(p => { const d = sub(p, c); return ax.some((a, k) => Math.abs(Math.abs(dot(d, a)) - size[k] / 2) < Math.max(.005, size[k] * .05)); });
}

/** principal axes of the points, longest spread first (Jacobi on the covariance) */
function principal(pts: Point3[]): Point3[] {
    const m: Point3 = [0, 0, 0];
    for (const p of pts) for (let k = 0; k < 3; k++) m[k] += p[k] / pts.length;
    const A = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
    for (const p of pts) for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) A[i][j] += (p[i] - m[i]) * (p[j] - m[j]);
    const V = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
    for (let sweep = 0; sweep < 12; sweep++)
        for (const [p, q] of [[0, 1], [0, 2], [1, 2]])
        {
            if (Math.abs(A[p][q]) < 1e-12) continue;
            const th = (A[q][q] - A[p][p]) / (2 * A[p][q]), t = Math.sign(th || 1) / (Math.abs(th) + Math.sqrt(th * th + 1));
            const cs = 1 / Math.sqrt(t * t + 1), sn = t * cs;
            for (let k = 0; k < 3; k++) { const a = A[k][p], b = A[k][q]; A[k][p] = cs * a - sn * b; A[k][q] = sn * a + cs * b; }
            for (let k = 0; k < 3; k++) { const a = A[p][k], b = A[q][k]; A[p][k] = cs * a - sn * b; A[q][k] = sn * a + cs * b; }
            for (let k = 0; k < 3; k++) { const a = V[k][p], b = V[k][q]; V[k][p] = cs * a - sn * b; V[k][q] = sn * a + cs * b; }
        }
    const axes = [0, 1, 2].map(k => [V[0][k], V[1][k], V[2][k]] as Point3);
    // snap near world axes (a slightly off fit on a straight post looks crooked)
    const snapped = axes.map(a => { const i = a.map(Math.abs).indexOf(Math.max(...a.map(Math.abs))); return Math.abs(a[i]) > .995 ? [0, 1, 2].map(k => k === i ? Math.sign(a[i]) : 0) as Point3 : norm(a); });
    return [0, 1, 2].sort((x, y) => A[y][y] - A[x][x]).map(k => snapped[k]);
}

/** turn whose x / y / z are the axes */
function quatOf(ax: Point3[]): Quat {
    const [m00, m10, m20] = ax[0], [m01, m11, m21] = ax[1], [m02, m12, m22] = ax[2];
    const tr = m00 + m11 + m22;
    let q: Quat;
    if (tr > 0) { const s = Math.sqrt(tr + 1) * 2; q = [(m21 - m12) / s, (m02 - m20) / s, (m10 - m01) / s, s / 4]; }
    else if (m00 > m11 && m00 > m22) { const s = Math.sqrt(1 + m00 - m11 - m22) * 2; q = [s / 4, (m01 + m10) / s, (m02 + m20) / s, (m21 - m12) / s]; }
    else if (m11 > m22) { const s = Math.sqrt(1 + m11 - m00 - m22) * 2; q = [(m01 + m10) / s, s / 4, (m12 + m21) / s, (m02 - m20) / s]; }
    else { const s = Math.sqrt(1 + m22 - m00 - m11) * 2; q = [(m02 + m20) / s, (m12 + m21) / s, s / 4, (m10 - m01) / s]; }
    const l = Math.hypot(...q);
    return q.map(v => v / l) as Quat;
}

/** brown: wood, else `grey` */
function guess(C: Float32Array | undefined, tris: number[], grey: Material): Material {
    if (!C) return "wood";
    let r = 0, g = 0, b = 0;
    for (const v of tris) { r += C[v * 4]; g += C[v * 4 + 1]; b += C[v * 4 + 2]; }
    r /= tris.length; g /= tris.length; b /= tris.length;
    const hi = Math.max(r, g, b), lo = Math.min(r, g, b), sat = hi > 0 ? (hi - lo) / hi : 0;
    return sat > .25 && r >= b ? "wood" : grey;
}

/** rung: a small bar (thin both ways, under 1.4 m) with a twin straight above / below; post: tall and upright */
function roles(pieces: SplitPiece[]) {
    const up = (p: SplitPiece) => { const [x, y, z, w] = p.rotation; return Math.abs(2 * (x * y + w * z)); }; // the long axis' y
    for (const p of pieces)
    {
        const s = p.size, along = up(p);
        p.role = along > .9 && s[0] > 1.5 ? "post" : "plank";
        if (s[0] < 1.4 && s[1] < .1 && along < .2)
        {
            const twin = pieces.some(q => q !== p && Math.abs(q.size[0] - s[0]) < .02 && Math.hypot(q.at[0] - p.at[0], q.at[2] - p.at[2]) < .03 && Math.abs(q.at[1] - p.at[1]) > .15 && Math.abs(q.at[1] - p.at[1]) < .7);
            if (twin) p.role = "rung";
        }
    }
}

const sub = (a: Point3, b: Point3): Point3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: Point3, b: Point3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Point3, b: Point3): Point3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = (a: Point3) => Math.hypot(a[0], a[1], a[2]);
const norm = (a: Point3): Point3 => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const dist = (a: Point3, b: Point3) => len(sub(a, b));

/** a model's static parts (e.g. `@polywar/renderer` Model.parts: CPU `data` + node `matrix`) as split input, model space */
export function modelParts(parts: { data: { positions: Float32Array; normals: Float32Array; colors?: Float32Array; uvs?: Float32Array; indices?: Uint16Array | Uint32Array }; matrix: ArrayLike<number> }[]): SplitPart[] {
    return parts.map(({ data: d, matrix: M }, i) => {
        const P = new Float32Array(d.positions.length), N = new Float32Array(d.normals.length);
        for (let v = 0; v < P.length; v += 3)
        {
            const x = d.positions[v], y = d.positions[v + 1], z = d.positions[v + 2], a = d.normals[v], b = d.normals[v + 1], c = d.normals[v + 2];
            P[v] = M[0] * x + M[4] * y + M[8] * z + M[12]; P[v + 1] = M[1] * x + M[5] * y + M[9] * z + M[13]; P[v + 2] = M[2] * x + M[6] * y + M[10] * z + M[14];
            N[v] = M[0] * a + M[4] * b + M[8] * c; N[v + 1] = M[1] * a + M[5] * b + M[9] * c; N[v + 2] = M[2] * a + M[6] * b + M[10] * c;
        }
        return { positions: P, normals: N, colors: d.colors, uvs: d.uvs, indices: d.indices, part: i };
    });
}
