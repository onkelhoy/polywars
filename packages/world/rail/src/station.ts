import { merge, type Mesh } from "@polywar/sweep";
import { DEFAULTS, railTop } from "./rail";
import type { RailOptions, Point3 } from "./types";

/** a station beside a track: centre on the track, yaw along it (atan2(dx, dz)), `side` ±1 = platform side */
export type Station = { x: number; y: number; z: number; yaw: number; side: number; length: number };

export type StationOptions = {
    /** platform length / width / gap to the track centre, m */
    length: number; width: number;
    /** how far in from the track end the platform centre sits, m */
    inset: number;
    /** furthest platform centre from the end, m; ground within `fit` m of the bed along the platform */
    search: number; fit: number;
};
export const STATION: StationOptions = { length: 36, width: 4, inset: 22, search: 220, fit: 1.5 };

/**
 * Stations where rail lines end at a town: one per `ends` point (the rail's town node), placed along the line that
 * leaves it, from `inset` m in up to `search` m, at the first spot where the ground along the platform stays within
 * `fit` m of the bed (not in a cut / tunnel / on a bank). `lines` = rail point lists (x y z, y = bed). Pure.
 */
export function stations(lines: Point3[][], ends: { x: number; z: number }[], ground?: (x: number, z: number) => number, options: Partial<StationOptions> = {}): Station[] {
    const o = { ...STATION, ...options }, out: Station[] = [];
    for (const e of ends)
    {
        let best: Point3[] | undefined, bd = Infinity;
        for (const l of lines) for (const p of [l[0], l[l.length - 1]]) { const d = Math.hypot(p[0] - e.x, p[2] - e.z); if (d < bd) { bd = d; best = p === l[0] ? l : l.slice().reverse(); } }
        if (!best || bd > 30) continue;
        const at = [0];
        for (let i = 1; i < best.length; i++) at.push(at[i - 1] + Math.hypot(best[i][0] - best[i - 1][0], best[i][2] - best[i - 1][2]));
        const fits = (i: number) => !ground || best!.every((p, k) => Math.abs(at[k] - at[i]) > o.length / 2 || Math.abs(ground(p[0], p[2]) - p[1]) < o.fit);
        let pick = -1;
        for (let i = 0; i < best.length && at[i] <= o.search; i++) if (at[i] >= o.inset && at[i] + o.length / 2 < at[at.length - 1] && fits(i)) { pick = i; break; }
        if (pick < 0) continue;
        const a = best[Math.max(0, pick - 3)], b = best[Math.min(best.length - 1, pick + 3)], p = best[pick];
        out.push({ x: p[0], y: p[1], z: p[2], yaw: Math.atan2(b[0] - a[0], b[2] - a[2]), side: out.length % 2 ? -1 : 1, length: o.length });
    }
    return out;
}

const STONE: [number, number, number] = [.58, .55, .5], EDGE: [number, number, number] = [.75, .72, .62], WALL: [number, number, number] = [.62, .5, .38],
    ROOF: [number, number, number] = [.38, .22, .18], DARK: [number, number, number] = [.25, .2, .17];

/** one station mesh: platform beside the track + a small shed with a pitched roof (triangle soup, world space) */
export function stationMesh(st: Station, options: Partial<StationOptions & RailOptions> = {}): Mesh {
    const o = { ...STATION, ...DEFAULTS, ...options };
    const top = railTop(o) - .1, gap = o.ballast.width / 2 + .4, cx = st.side * (gap + o.width / 2), L = st.length;
    const parts: Mesh[] = [
        // platform: stone body down into the ground, a light edge strip on the track side
        box(cx, -2, 0, o.width, top + 2, L, STONE),
        box(st.side * (gap + .25), top, 0, .5, .05, L, EDGE),
        // shed at the back of the platform
        box(cx + st.side * .6, top, 0, 2.6, 2.6, 7, WALL),
        box(cx + st.side * .6 - st.side * 1.31, top, 1.5, .02, 2, 1, DARK),
        roof(cx + st.side * .6, top + 2.6, 0, 3.6, 1.1, 8, ROOF),
    ];
    const m = merge(parts), c = Math.cos(st.yaw), s = Math.sin(st.yaw), p = m.positions, n = m.normals;
    // local x = across (right of the track), z = along; yaw = atan2(dx, dz)
    for (let i = 0; i < p.length; i += 3)
    {
        const x = p[i], z = p[i + 2];
        p[i] = st.x + x * c + z * s; p[i + 1] += st.y; p[i + 2] = st.z - x * s + z * c;
        const nx = n[i], nz = n[i + 2];
        n[i] = nx * c + nz * s; n[i + 2] = -nx * s + nz * c;
    }
    return { ...m, bounds: boundsOf(p) } as Mesh;
}

type V = [number, number, number];
function soup(tris: V[][], color: V): Mesh {
    const positions: number[] = [], normals: number[] = [], colors: number[] = [];
    for (const [a, b, c] of tris)
    {
        const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
        let nx = u[1] * v[2] - u[2] * v[1], ny = u[2] * v[0] - u[0] * v[2], nz = u[0] * v[1] - u[1] * v[0];
        const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
        for (const p of [a, b, c]) { positions.push(...p); normals.push(nx, ny, nz); colors.push(...color, 1); }
    }
    const pos = new Float32Array(positions);
    return { positions: pos, normals: new Float32Array(normals), colors: new Float32Array(colors), bounds: boundsOf(pos) } as Mesh;
}

/** box: centre x / z, bottom y, size w h d */
function box(x: number, y: number, z: number, w: number, h: number, d: number, color: V): Mesh {
    const X = [x - w / 2, x + w / 2], Y = [y, y + h], Z = [z - d / 2, z + d / 2];
    const P = (i: number, j: number, k: number): V => [X[i], Y[j], Z[k]];
    const q = (a: V, b: V, c: V, e: V) => [[a, b, c], [a, c, e]];
    return soup([
        ...q(P(0, 1, 0), P(0, 1, 1), P(1, 1, 1), P(1, 1, 0)), // top
        ...q(P(0, 0, 1), P(1, 0, 1), P(1, 1, 1), P(0, 1, 1)), // +z
        ...q(P(1, 0, 0), P(0, 0, 0), P(0, 1, 0), P(1, 1, 0)), // -z
        ...q(P(1, 0, 1), P(1, 0, 0), P(1, 1, 0), P(1, 1, 1)), // +x
        ...q(P(0, 0, 0), P(0, 0, 1), P(0, 1, 1), P(0, 1, 0)), // -x
    ], color);
}

/** gable roof, ridge along z */
function roof(x: number, y: number, z: number, w: number, h: number, d: number, color: V): Mesh {
    const l = x - w / 2, r = x + w / 2, f = z + d / 2, b = z - d / 2, t = y + h;
    const A: V = [l, y, f], B: V = [r, y, f], C: V = [r, y, b], D: V = [l, y, b], E: V = [x, t, f], F: V = [x, t, b];
    return soup([[A, B, E], [C, D, F], [A, E, F], [A, F, D], [B, C, F], [B, F, E]], color);
}

function boundsOf(p: Float32Array) {
    const min = { x: Infinity, y: Infinity, z: Infinity }, max = { x: -Infinity, y: -Infinity, z: -Infinity };
    for (let i = 0; i < p.length; i += 3) { min.x = Math.min(min.x, p[i]); min.y = Math.min(min.y, p[i + 1]); min.z = Math.min(min.z, p[i + 2]); max.x = Math.max(max.x, p[i]); max.y = Math.max(max.y, p[i + 1]); max.z = Math.max(max.z, p[i + 2]); }
    return { min, max, radius: Math.hypot(max.x - min.x, max.y - min.y, max.z - min.z) / 2 };
}

