import type { Quat, Point3 } from "./types";

export const IDENTITY: Quat = [0, 0, 0, 1];

/** v turned by q */
export function rotate(q: Quat, v: Point3): Point3 {
    const [x, y, z, w] = q, [vx, vy, vz] = v;
    const tx = 2 * (y * vz - z * vy), ty = 2 * (z * vx - x * vz), tz = 2 * (x * vy - y * vx);
    return [vx + w * tx + (y * tz - z * ty), vy + w * ty + (z * tx - x * tz), vz + w * tz + (x * ty - y * tx)];
}

export const conjugate = (q: Quat): Quat => [-q[0], -q[1], -q[2], q[3]];

/** the piece's x / y / z axes, world */
export const axes = (q: Quat): [Point3, Point3, Point3] => [rotate(q, [1, 0, 0]), rotate(q, [0, 1, 0]), rotate(q, [0, 0, 1])];

export const add = (a: Point3, b: Point3): Point3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a: Point3, b: Point3): Point3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const scale = (a: Point3, s: number): Point3 => [a[0] * s, a[1] * s, a[2] * s];
export const dot = (a: Point3, b: Point3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: Point3, b: Point3): Point3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/** the 8 corners of a box (centre, size, rotation), world */
export function corners(at: Point3, size: Point3, q: Quat): Point3[] {
    const out: Point3[] = [];
    for (const x of [-.5, .5]) for (const y of [-.5, .5]) for (const z of [-.5, .5])
        out.push(add(at, rotate(q, [x * size[0], y * size[1], z * size[2]])));
    return out;
}

/** two boxes within `gap` of each other (separating axis test, boxes grown by gap / 2) */
export function touching(a: { at: Point3; size: Point3; rotation: Quat }, b: { at: Point3; size: Point3; rotation: Quat }, gap: number) {
    const A = axes(a.rotation), B = axes(b.rotation), d = sub(b.at, a.at);
    const ha = a.size.map(s => s / 2 + gap / 2), hb = b.size.map(s => s / 2 + gap / 2);
    const test: Point3[] = [...A, ...B];
    for (const u of A) for (const v of B) { const c = cross(u, v); if (dot(c, c) > 1e-8) test.push(c); }
    for (const n of test)
    {
        const ra = ha[0] * Math.abs(dot(A[0], n)) + ha[1] * Math.abs(dot(A[1], n)) + ha[2] * Math.abs(dot(A[2], n));
        const rb = hb[0] * Math.abs(dot(B[0], n)) + hb[1] * Math.abs(dot(B[1], n)) + hb[2] * Math.abs(dot(B[2], n));
        if (Math.abs(dot(d, n)) > ra + rb) return false;
    }
    return true;
}

/** segment from -> to against a box: entry t (0..1) and the face normal, or null */
export function castBox(at: Point3, size: Point3, q: Quat, from: Point3, to: Point3): { t: number; normal: Point3 } | null {
    const inv = conjugate(q), o = rotate(inv, sub(from, at)), e = rotate(inv, sub(to, from));
    let enter = 0, exit = 1, axis = -1, sign = 0;
    for (let k = 0; k < 3; k++)
    {
        const h = size[k] / 2;
        if (Math.abs(e[k]) < 1e-12) { if (o[k] < -h || o[k] > h) return null; continue; }
        let t0 = (-h - o[k]) / e[k], t1 = (h - o[k]) / e[k], s = -1;
        if (t0 > t1) { [t0, t1] = [t1, t0]; s = 1; }
        if (t0 > enter) { enter = t0; axis = k; sign = s; }
        exit = Math.min(exit, t1);
        if (enter > exit) return null;
    }
    if (axis < 0) return null; // started inside
    const n: Point3 = [0, 0, 0]; n[axis] = sign;
    return { t: enter, normal: rotate(q, n) };
}

/** closest point of a box to p, world */
export function closest(at: Point3, size: Point3, q: Quat, p: Point3): Point3 {
    const l = rotate(conjugate(q), sub(p, at));
    for (let k = 0; k < 3; k++) l[k] = Math.max(-size[k] / 2, Math.min(size[k] / 2, l[k]));
    return add(at, rotate(q, l));
}

/** blast damage at distance² `d2` from `power` kg TNT: by scaled distance d / power^⅓ (Hopkinson), so a 2.5 kg shell
 * reaches ~3.5x as far as a 60 g grenade, not 6.5x. Calibrated: a grenade snaps a 10 cm post within ~.5 m */
export const BLAST = 74000;
export function blastDamage(power: number, d2: number) {
    const w = Math.cbrt(Math.max(power, 1e-6));
    // x w: right at it a bigger charge still does more (enough power breaks anything)
    return BLAST * w / (d2 / (w * w) + .2);
}
/** furthest a blast still does `hp` of damage */
export function blastReach(power: number, hp: number) {
    const w = Math.cbrt(Math.max(power, 1e-6));
    return w * Math.sqrt(Math.max(0, BLAST * w / hp - .2));
}
