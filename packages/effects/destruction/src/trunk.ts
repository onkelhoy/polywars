import { MATERIALS } from "./structure";
import { blastDamage } from "./math";
import type { Chunk, Piece, Point3 } from "./types";

export type TrunkOptions = {
    /** foot of the trunk, world */
    at: Point3;
    /** trunk height (to the crown's base or the top), m */
    height: number;
    /** trunk radius at the foot, m (thin at the top: `taper`) */
    radius: number;
    /** top radius share (default .5) */
    taper?: number;
    /** the whole tree's mass, kg (default: the trunk's wood x 1.6 for the crown) */
    mass?: number;
    /** whole tree height incl. crown (the falling body's length), default height x 1.4 */
    top?: number;
    /** crown radius (the falling body's width), default height x .25 */
    crown?: number;
    /** hp per m² of cross section (default wood) */
    strength?: number;
    /** it snapped: `cut` the height of the break (the stump stays below), `chunk` the falling top (make a body of it);
     * `uprooted`: a blast at its foot tore it out whole (cut 0, no stump, its root plate at the chunk's foot) */
    onsnap?: (cut: number, chunk: Chunk, uprooted: boolean) => void;
    data?: unknown;
};

/**
 * A tree (or pole, lamp post): one upright trunk, hp from its cross section where it is hit (thin trees snap to a
 * rifle, thick ones only to a big blast). Damage piles up per height band; a band at 0 snaps it: the top falls whole,
 * tipping away from the hit. Headless: the host draws the stump and the falling top (its mesh moved with the body).
 */
export class Trunk {
    /** damage per 25 cm band from the foot */
    readonly damage: Float32Array;
    cut = -1;
    uprooted = false;
    constructor(readonly options: TrunkOptions) {
        this.damage = new Float32Array(Math.max(1, Math.ceil(options.height / .25)));
    }

    get standing() { return this.cut < 0; }

    radiusAt(y: number) {
        const o = this.options, f = Math.min(1, Math.max(0, y / o.height));
        return o.radius * (1 - f * (1 - (o.taper ?? .5)));
    }

    hpAt(y: number) {
        const r = this.radiusAt(y);
        return (this.options.strength ?? MATERIALS.wood.strength) * Math.PI * r * r;
    }

    /** the segment against the trunk (a vertical cylinder of its foot radius, rough), height above the foot or null */
    cast(from: Point3, to: Point3): { t: number; point: Point3 } | null {
        const o = this.options, [x, y0, z] = o.at, top = this.standing ? o.height : this.cut;
        const dx = to[0] - from[0], dz = to[2] - from[2], fx = from[0] - x, fz = from[2] - z;
        const a = dx * dx + dz * dz, b = 2 * (fx * dx + fz * dz), c = fx * fx + fz * fz - o.radius * o.radius;
        if (a < 1e-12) return null;
        const disc = b * b - 4 * a * c;
        if (disc < 0) return null;
        const t = (-b - Math.sqrt(disc)) / (2 * a);
        if (t < 0 || t > 1) return null;
        const py = from[1] + (to[1] - from[1]) * t;
        if (py < y0 || py > y0 + top) return null;
        return { t, point: [from[0] + dx * t, py, from[2] + dz * t] };
    }

    /** a round at a point: piles damage on that band; `push` (N s) also says which way it falls */
    hit(at: Point3, damage: number, push: Point3 = [0, 0, 0]) {
        if (!this.standing) return;
        const y = at[1] - this.options.at[1], k = Math.max(0, Math.min(this.damage.length - 1, Math.floor(y / .25)));
        this.damage[k] += damage;
        if (this.damage[k] >= this.hpAt(y)) this.snap(y, push);
    }

    /** a blast: every band by distance (kg TNT); snaps at the weakest band past its hp */
    blast(at: Point3, power: number) {
        if (!this.standing) return;
        const o = this.options;
        let worst = -1, by = 0;
        for (let k = 0; k < this.damage.length; k++)
        {
            const y = (k + .5) * .25, dx = at[0] - o.at[0], dy = at[1] - (o.at[1] + y), dz = at[2] - o.at[2];
            const d2 = Math.max(0, Math.hypot(dx, dz) - this.radiusAt(y)) ** 2 + dy * dy;
            this.damage[k] += blastDamage(power, d2);
            const over = this.damage[k] / this.hpAt(y);
            if (over >= 1 && over > by) { by = over; worst = k; }
        }
        if (worst < 0) return;
        const dx = o.at[0] - at[0], dz = o.at[2] - at[2], l = Math.hypot(dx, dz) || 1;
        // broke at the foot from a blast low by it: the roots tear out (the whole tree goes, a plate of earth with it)
        const uproot = worst <= 1 && at[1] - o.at[1] < 1.5;
        this.snap(uproot ? 0 : (worst + .5) * .25, [dx / l * power * 60, 0, dz / l * power * 60], uproot);
    }

    private snap(y: number, push: Point3, uproot = false) {
        const o = this.options;
        this.uprooted = uproot;
        this.cut = uproot ? 0 : Math.max(.05, y);
        const top = o.top ?? o.height * 1.4, crown = o.crown ?? o.height * .25, r = o.radius;
        const mass = o.mass ?? MATERIALS.wood.density * Math.PI * r * r * o.height * .6 * 1.6;
        const len = top - this.cut, share = mass * Math.max(.2, len / top);
        // the falling top as a box hull: trunk from the cut up, the crown wide at the top
        const base: Point3 = [o.at[0], o.at[1] + this.cut, o.at[2]];
        const at: Point3 = [base[0], base[1] + len * .55, base[2]];
        const corners: Point3[] = [];
        for (const [y0, w] of [[-len * .55, r], [len * .45 - Math.min(len * .6, crown * 2), crown], [len * .45, crown * .6]] as [number, number][])
            for (const sx of [-1, 1]) for (const sz of [-1, 1]) corners.push([sx * w, y0, sz * w]);
        // the root plate: wide at the foot (it levers the tree over as it lifts)
        const plate = Math.max(r * 4, .5);
        if (uproot) for (const sx of [-1, 1]) for (const sz of [-1, 1]) corners.push([sx * plate, -len * .55, sz * plate]);
        // falls along the push (sideways part), a slow start: it leans, then goes
        let fx = push[0], fz = push[2];
        const l = Math.hypot(fx, fz);
        if (l < 1e-6) { const a = Math.random() * Math.PI * 2; fx = Math.cos(a); fz = Math.sin(a); } else { fx /= l; fz /= l; }
        const h = len * .55, spin = .5 + Math.min(1.5, l / Math.max(share, 1) * 4);
        // off the stump by a trunk's width (it can't balance on the cut), already leaning over
        if (!uproot) { at[0] += fx * r * 1.3; at[2] += fz * r * 1.3; }
        const piece: Piece = { id: -1, at, size: [r * 2, len, r * 2], rotation: [0, 0, 0, 1], material: "wood", hp: 1, maxHp: 1, mass: share, anchored: false, links: new Set(), data: o.data, design: 0 };
        const chunk: Chunk = {
            parts: [{ piece, at: [0, 0, 0], rotation: [0, 0, 0, 1] }], at, corners, mass: share, kind: "fall",
            velocity: [fx * spin * h * .3, 0, fz * spin * h * .3],
            angularVelocity: [fz * Math.max(.6, spin / Math.max(1, h) * 1.5), 0, -fx * Math.max(.6, spin / Math.max(1, h) * 1.5)],
        };
        o.onsnap?.(this.cut, chunk, uproot);
    }
}
