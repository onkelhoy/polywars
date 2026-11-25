import type { Line } from "./types";

/** column-major translate * rotateY(deg) * scale; local +Z turns toward (sin, cos) */
export function place(x: number, y: number, z: number, deg = 0, s = 1) {
    const r = deg * Math.PI / 180, c = Math.cos(r), n = Math.sin(r);
    return [c * s, 0, -n * s, 0, 0, s, 0, 0, n * s, 0, c * s, 0, x, y, z, 1];
}
export function mul(a: ArrayLike<number>, b: ArrayLike<number>) {
    const o = new Array(16).fill(0);
    for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k];
    return o;
}
export const facing = (dx: number, dz: number) => Math.atan2(dx, dz) * 180 / Math.PI;

export function inside(poly: Line, x: number, z: number) {
    let hit = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++)
    {
        const [xi, zi] = poly[i], [xj, zj] = poly[j];
        if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) hit = !hit;
    }
    return hit;
}
export function segDist(x: number, z: number, ax: number, az: number, bx: number, bz: number) {
    const ex = bx - ax, ez = bz - az, t = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / (ex * ex + ez * ez || 1)));
    return Math.hypot(ax + ex * t - x, az + ez * t - z);
}
export function lineDist(line: Line, x: number, z: number, closed = false) {
    let d = Infinity;
    const m = closed ? line.length : line.length - 1;
    for (let i = 0; i < m; i++) { const a = line[i], b = line[(i + 1) % line.length]; d = Math.min(d, segDist(x, z, a[0], a[1], b[0], b[1])); }
    return d;
}
/** corners of a rect: centre, yaw (deg, local +Z toward (sin, cos)), w along local X, d along local Z */
export function rect(x: number, z: number, yaw: number, w: number, d: number): Line {
    const r = yaw * Math.PI / 180, c = Math.cos(r), s = Math.sin(r);
    // local X -> (c, -s), local Z -> (s, c)
    return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => [x + c * a * w / 2 + s * b * d / 2, z - s * a * w / 2 + c * b * d / 2]);
}
export function circle(x: number, z: number, r: number, m = 16, wobble = 0, seed = 0): Line {
    return Array.from({ length: m }, (_, i) => {
        const a = i / m * Math.PI * 2, k = r * (1 + wobble * Math.sin(a * 3 + seed) * Math.cos(a * 2 - seed * .7));
        return [x + Math.cos(a) * k, z + Math.sin(a) * k];
    });
}
/** convex polygons overlap (separating axis) */
export function overlap(a: Line, b: Line) {
    for (const p of [a, b]) for (let i = 0; i < p.length; i++)
    {
        const [x0, z0] = p[i], [x1, z1] = p[(i + 1) % p.length], nx = z0 - z1, nz = x1 - x0;
        let amin = Infinity, amax = -Infinity, bmin = Infinity, bmax = -Infinity;
        for (const [x, z] of a) { const v = x * nx + z * nz; amin = Math.min(amin, v); amax = Math.max(amax, v); }
        for (const [x, z] of b) { const v = x * nx + z * nz; bmin = Math.min(bmin, v); bmax = Math.max(bmax, v); }
        if (amax <= bmin || bmax <= amin) return false;
    }
    return true;
}
export function bounds(poly: Line) {
    let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
    for (const [x, z] of poly) { x0 = Math.min(x0, x); z0 = Math.min(z0, z); x1 = Math.max(x1, x); z1 = Math.max(z1, z); }
    return { x0, z0, x1, z1 };
}

/** items in a bucket grid by bounds */
export class Buckets<T> {
    private map = new Map<number, T[]>();
    constructor(private cell = 16) { }
    private key(i: number, j: number) { return (i + 4096) * 8192 + j + 4096; }
    add(item: T, x0: number, z0: number, x1: number, z1: number) {
        const c = this.cell;
        for (let j = Math.floor(z0 / c); j <= Math.floor(z1 / c); j++) for (let i = Math.floor(x0 / c); i <= Math.floor(x1 / c); i++)
        {
            const k = this.key(i, j);
            let l = this.map.get(k);
            if (!l) this.map.set(k, l = []);
            l.push(item);
        }
    }
    near(x0: number, z0: number, x1: number, z1: number) {
        const c = this.cell, out = new Set<T>();
        for (let j = Math.floor(z0 / c); j <= Math.floor(z1 / c); j++) for (let i = Math.floor(x0 / c); i <= Math.floor(x1 / c); i++)
            for (const t of this.map.get(this.key(i, j)) ?? []) out.add(t);
        return out;
    }
}
