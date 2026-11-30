import type { ClothOptions, Point3 } from "./types";

const STEP = 1 / 60;

/**
 * Basic cloth: the canvas' corners are Verlet points, its edges springs. It sleeps (costs nothing, its mesh fixed)
 * until something touches it (`push`, `tear`, `blast`), then moves a few seconds and sleeps again. While the frame
 * stands (`standing`) pinned points hold and every point is pulled back to its built shape a little (a tent keeps its
 * form, a hand presses in and it springs back); `collapse()` lets go of the frame (the poles went): it falls flat.
 * Torn springs never come back; enough of them torn round the frame and it collapses. Headless: `positions()` gives the
 * triangles (both sides) for the host to draw.
 */
export class Cloth {
    /** points: now, last step, built */
    readonly p: Float32Array;
    private readonly o: Float32Array;
    private readonly rest: Float32Array;
    private readonly pin: Uint8Array;
    /** springs: a, b, rest length; a torn one has a = -1 */
    private readonly springs: Int32Array;
    private readonly length: Float32Array;
    /** the triangles as point indices, and the springs on their edges (a triangle with a torn edge isn't drawn) */
    private readonly tris: Int32Array;
    private readonly triSprings: Int32Array;
    readonly lo: Point3;
    readonly hi: Point3;
    awake = false;
    standing = true;
    torn = 0;
    version = 0;
    private still = 0;
    private left = 0;

    constructor(readonly options: ClothOptions) {
        const weld = options.weld ?? .01;
        // subdivide (shared edge midpoints, so no cracks)
        let tris: Point3[][] = [];
        const T = options.triangles;
        for (let i = 0; i < T.length; i += 9) tris.push([[T[i], T[i + 1], T[i + 2]], [T[i + 3], T[i + 4], T[i + 5]], [T[i + 6], T[i + 7], T[i + 8]]]);
        for (let d = 0; d < (options.detail ?? 2); d++)
        {
            const next: Point3[][] = [];
            const mid = (a: Point3, b: Point3): Point3 => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
            for (const [a, b, c] of tris) { const ab = mid(a, b), bc = mid(b, c), ca = mid(c, a); next.push([a, ab, ca], [ab, b, bc], [ca, bc, c], [ab, bc, ca]); }
            tris = next;
        }
        // weld
        const key = (v: Point3) => v.map(x => Math.round(x / weld)).join();
        const index = new Map<string, number>(), pts: Point3[] = [];
        const idx = new Int32Array(tris.length * 3);
        tris.forEach((t, i) => t.forEach((v, k) => {
            const kk = key(v);
            let n = index.get(kk);
            if (n === undefined) { n = pts.length; index.set(kk, n); pts.push(v); }
            idx[i * 3 + k] = n;
        }));
        this.tris = idx;
        this.p = new Float32Array(pts.flat());
        this.o = this.p.slice();
        this.rest = this.p.slice();
        const ys = pts.map(v => v[1]), low = Math.min(...ys), high = Math.max(...ys);
        const pinned = options.pinned ?? ((v: Point3, lo: number, hi: number) => v[1] < lo + (hi - lo) * .06 || v[1] > hi - (hi - lo) * .04);
        this.pin = Uint8Array.from(pts, v => pinned(v, low, high) ? 1 : 0);
        // springs: every triangle edge once
        const edges = new Map<string, number>(), sp: number[] = [];
        const triSprings = new Int32Array(tris.length * 3);
        for (let t = 0; t < tris.length; t++) for (let k = 0; k < 3; k++)
        {
            const a = idx[t * 3 + k], b = idx[t * 3 + (k + 1) % 3], e = a < b ? `${a},${b}` : `${b},${a}`;
            let s = edges.get(e);
            if (s === undefined) { s = sp.length / 2; edges.set(e, s); sp.push(a, b); }
            triSprings[t * 3 + k] = s;
        }
        this.springs = Int32Array.from(sp);
        this.triSprings = triSprings;
        this.length = new Float32Array(sp.length / 2);
        for (let s = 0; s < this.length.length; s++) this.length[s] = this.dist(sp[s * 2], sp[s * 2 + 1]);
        this.lo = [0, 1, 2].map(k => Math.min(...pts.map(v => v[k]))) as Point3;
        this.hi = [0, 1, 2].map(k => Math.max(...pts.map(v => v[k]))) as Point3;
    }

    private dist(a: number, b: number) {
        const p = this.p;
        return Math.hypot(p[a * 3] - p[b * 3], p[a * 3 + 1] - p[b * 3 + 1], p[a * 3 + 2] - p[b * 3 + 2]);
    }

    /** x / z (and height) inside its box, grown by r */
    near(at: ArrayLike<number>, r: number) {
        return at[0] > this.lo[0] - r && at[0] < this.hi[0] + r && at[2] > this.lo[2] - r && at[2] < this.hi[2] + r && at[1] < this.hi[1] + r && at[1] > this.lo[1] - r - 2;
    }

    /** a body pushing into it: points inside the sphere move out to its skin (a person walking in, a car) */
    push(at: ArrayLike<number>, radius: number) {
        if (!this.near(at, radius)) return false;
        const p = this.p;
        let moved = false;
        for (let i = 0; i < p.length; i += 3)
        {
            const dx = p[i] - at[0], dy = p[i + 1] - at[1], dz = p[i + 2] - at[2], d = Math.hypot(dx, dy, dz);
            if (d >= radius || this.pin[i / 3]) continue;
            const k = d > 1e-4 ? radius / d : 0;
            if (!k) continue;
            p[i] = at[0] + dx * k; p[i + 1] = at[1] + dy * k; p[i + 2] = at[2] + dz * k;
            moved = true;
        }
        if (moved) this.wake();
        return moved;
    }

    /** a round through it at `at`: springs within `radius` tear; past `collapseAt` torn its frame gives */
    tear(at: ArrayLike<number>, radius = .12, collapseAt = 40) {
        const sp = this.springs, p = this.p;
        for (let s = 0; s < this.length.length; s++)
        {
            const a = sp[s * 2], b = sp[s * 2 + 1];
            if (a < 0) continue;
            const mx = (p[a * 3] + p[b * 3]) / 2, my = (p[a * 3 + 1] + p[b * 3 + 1]) / 2, mz = (p[a * 3 + 2] + p[b * 3 + 2]) / 2;
            if (Math.hypot(mx - at[0], my - at[1], mz - at[2]) < radius) { sp[s * 2] = -1; this.torn++; }
        }
        if (this.torn > collapseAt) this.collapse();
        this.wake();
        this.version++;
    }

    /** a blast: points kicked away by distance (kg TNT); close enough it collapses and tears */
    blast(at: ArrayLike<number>, power: number) {
        const w = Math.cbrt(Math.max(power, 1e-4)), reach = 6 * w;
        if (!this.near(at, reach)) return;
        const p = this.p, o = this.o;
        let hit = false;
        for (let i = 0; i < p.length; i += 3)
        {
            const dx = p[i] - at[0], dy = p[i + 1] - at[1], dz = p[i + 2] - at[2], d = Math.max(.3, Math.hypot(dx, dy, dz));
            if (d > reach) continue;
            hit = true;
            // a velocity kick (Verlet: move the last position back)
            const v = Math.min(12, 3 * w / (d * d / (w * w) + .3)) * STEP;
            o[i] -= dx / d * v; o[i + 1] -= (dy / d * v - v * .5); o[i + 2] -= dz / d * v;
        }
        if (!hit) return;
        const d0 = Math.max(0, Math.hypot(Math.max(this.lo[0] - at[0], 0, at[0] - this.hi[0]), Math.max(this.lo[2] - at[2], 0, at[2] - this.hi[2])));
        if (d0 < 3 * w) { this.collapse(); this.tear(at, .6 * w, Infinity); }
        this.wake();
    }

    /** the frame is gone: only the pegs hold, no pull back to its shape; it falls */
    collapse() {
        if (!this.standing) return;
        this.standing = false;
        const ground = this.options.ground ?? (() => this.lo[1]);
        for (let i = 0; i < this.pin.length; i++) if (this.pin[i] && this.p[i * 3 + 1] > ground(this.p[i * 3], this.p[i * 3 + 2]) + .3) this.pin[i] = 0;
        this.wake();
    }

    wake() { this.awake = true; this.still = 0; }

    update(dt: number) {
        if (!this.awake) return;
        this.left += Math.min(dt, .1);
        const p = this.p, o = this.o, r = this.rest, sp = this.springs, L = this.length, pin = this.pin;
        const ground = this.options.ground ?? (() => this.lo[1]), pull = this.standing ? this.options.shape ?? .04 : 0;
        let moving = 0;
        while (this.left >= STEP)
        {
            this.left -= STEP;
            moving = 0;
            for (let i = 0; i < p.length; i += 3)
            {
                if (pin[i / 3]) { p[i] = o[i] = r[i]; p[i + 1] = o[i + 1] = r[i + 1]; p[i + 2] = o[i + 2] = r[i + 2]; continue; }
                for (let k = 0; k < 3; k++)
                {
                    const v = (p[i + k] - o[i + k]) * .985;
                    o[i + k] = p[i + k];
                    p[i + k] += v + (k === 1 ? -9.8 * STEP * STEP : 0) + (r[i + k] - p[i + k]) * pull;
                    moving = Math.max(moving, Math.abs(v));
                }
            }
            for (let it = 0; it < 4; it++)
                for (let s = 0; s < L.length; s++)
                {
                    const a = sp[s * 2], b = sp[s * 2 + 1];
                    if (a < 0) continue;
                    const dx = p[b * 3] - p[a * 3], dy = p[b * 3 + 1] - p[a * 3 + 1], dz = p[b * 3 + 2] - p[a * 3 + 2], d = Math.hypot(dx, dy, dz) || 1e-6;
                    // cloth: holds its length, hardly any push back when squeezed
                    const diff = (d - L[s]) / d * (d < L[s] ? .1 : .5), wa = pin[a] ? 0 : 1, wb = pin[b] ? 0 : 1, w = wa + wb;
                    if (!w) continue;
                    p[a * 3] += dx * diff * wa / w * 2; p[a * 3 + 1] += dy * diff * wa / w * 2; p[a * 3 + 2] += dz * diff * wa / w * 2;
                    p[b * 3] -= dx * diff * wb / w * 2; p[b * 3 + 1] -= dy * diff * wb / w * 2; p[b * 3 + 2] -= dz * diff * wb / w * 2;
                }
            for (let i = 0; i < p.length; i += 3)
            {
                const g = ground(p[i], p[i + 2]) + .03;
                if (p[i + 1] < g) { p[i + 1] = g; o[i] = p[i] - (p[i] - o[i]) * .3; o[i + 2] = p[i + 2] - (p[i + 2] - o[i + 2]) * .3; o[i + 1] = g; }
            }
        }
        this.version++;
        this.still = moving < .002 ? this.still + dt : 0;
        if (this.still > (this.options.sleep ?? 1.5)) this.awake = false;
    }

    /** the live triangles (both sides), world, with flat normals: for the host's mesh */
    mesh(): { positions: Float32Array; normals: Float32Array } {
        const pos: number[] = [], nor: number[] = [], p = this.p, sp = this.springs;
        for (let t = 0; t < this.tris.length; t += 3)
        {
            if (sp[this.triSprings[t] * 2] < 0 || sp[this.triSprings[t + 1] * 2] < 0 || sp[this.triSprings[t + 2] * 2] < 0) continue;
            const [a, b, c] = [this.tris[t], this.tris[t + 1], this.tris[t + 2]];
            const A = [p[a * 3], p[a * 3 + 1], p[a * 3 + 2]], B = [p[b * 3], p[b * 3 + 1], p[b * 3 + 2]], C = [p[c * 3], p[c * 3 + 1], p[c * 3 + 2]];
            const u = [B[0] - A[0], B[1] - A[1], B[2] - A[2]], v = [C[0] - A[0], C[1] - A[1], C[2] - A[2]];
            let n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
            const l = Math.hypot(n[0], n[1], n[2]) || 1; n = n.map(x => x / l);
            pos.push(...A, ...B, ...C, ...A, ...C, ...B);
            for (let k = 0; k < 3; k++) nor.push(...n);
            for (let k = 0; k < 3; k++) nor.push(-n[0], -n[1], -n[2]);
        }
        return { positions: new Float32Array(pos), normals: new Float32Array(nor) };
    }

    /** the segment from -> to against its live triangles: t 0..1 and the point, or null */
    cast(from: ArrayLike<number>, to: ArrayLike<number>): { t: number; point: Point3 } | null {
        const lo = this.lo, hi = this.hi;
        if (Math.max(from[0], to[0]) < lo[0] - 1 || Math.min(from[0], to[0]) > hi[0] + 1 || Math.max(from[2], to[2]) < lo[2] - 1 || Math.min(from[2], to[2]) > hi[2] + 1) return null;
        const p = this.p, sp = this.springs, d = [to[0] - from[0], to[1] - from[1], to[2] - from[2]];
        let best = Infinity;
        for (let t = 0; t < this.tris.length; t += 3)
        {
            if (sp[this.triSprings[t] * 2] < 0 || sp[this.triSprings[t + 1] * 2] < 0 || sp[this.triSprings[t + 2] * 2] < 0) continue;
            const a = this.tris[t] * 3, b = this.tris[t + 1] * 3, c = this.tris[t + 2] * 3;
            // Möller–Trumbore
            const e1 = [p[b] - p[a], p[b + 1] - p[a + 1], p[b + 2] - p[a + 2]], e2 = [p[c] - p[a], p[c + 1] - p[a + 1], p[c + 2] - p[a + 2]];
            const h = [d[1] * e2[2] - d[2] * e2[1], d[2] * e2[0] - d[0] * e2[2], d[0] * e2[1] - d[1] * e2[0]];
            const det = e1[0] * h[0] + e1[1] * h[1] + e1[2] * h[2];
            if (Math.abs(det) < 1e-9) continue;
            const f = 1 / det, s = [from[0] - p[a], from[1] - p[a + 1], from[2] - p[a + 2]];
            const u = f * (s[0] * h[0] + s[1] * h[1] + s[2] * h[2]);
            if (u < 0 || u > 1) continue;
            const q = [s[1] * e1[2] - s[2] * e1[1], s[2] * e1[0] - s[0] * e1[2], s[0] * e1[1] - s[1] * e1[0]];
            const v = f * (d[0] * q[0] + d[1] * q[1] + d[2] * q[2]);
            if (v < 0 || u + v > 1) continue;
            const tt = f * (e2[0] * q[0] + e2[1] * q[1] + e2[2] * q[2]);
            if (tt > 0 && tt < best) best = tt;
        }
        if (best > 1) return null;
        return { t: best, point: [from[0] + d[0] * best, from[1] + d[1] * best, from[2] + d[2] * best] };
    }
}
