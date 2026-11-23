import { IDENTITY, add, axes, blastDamage, castBox, closest, corners, dot, scale, sub, touching } from "./math";
import type { Chunk, Material, MaterialSpec, Piece, PieceSpec, Quat, StructureHit, StructureOptions, Vec3 } from "./types";

export const MATERIALS: Record<Material, MaterialSpec> = {
    wood: { density: 550, strength: 4e5 },
    concrete: { density: 2300, strength: 1.5e6 },
    // thin tube / sheet as most props have it, not solid bar: a fence post bends to a few rounds
    metal: { density: 7800, strength: 1.5e6 },
};

/** blast impulse on what comes off, N s: power * this / (d² + .5); speed = impulse / mass (heavy things slump, chips fly) */
const PUSH = 60;
/** fastest anything leaves, m/s */
const FASTEST = 9;

let ids = 0;

/**
 * A breakable structure: box pieces linked where they touch, the ones near the ground anchored. Bullets and blasts take
 * hp; a broken wood piece splits at the hit (two halves stay linked to their own neighbours, splinters fly), other
 * materials shatter into blocks. Whatever no longer reaches an anchor through links comes off as a `Chunk` (one body).
 * Headless: the host draws `pieces` (static) and the chunks' bodies, and owns the physics world.
 */
export class Structure {
    readonly pieces = new Set<Piece>();
    /** bumped on any change (redraw the static mesh) */
    version = 0;
    readonly min: Vec3 = [Infinity, Infinity, Infinity];
    readonly max: Vec3 = [-Infinity, -Infinity, -Infinity];
    private materials: Record<Material, MaterialSpec>;
    private gap: number;
    /** halves of a snapped upright: hang on, carry nothing */
    private snapped = new WeakSet<Piece>();
    private lastBreak?: Vec3;
    private lastPush?: Vec3;

    constructor(specs: PieceSpec[], readonly options: StructureOptions = {}) {
        this.gap = options.link ?? .03;
        this.materials = { ...MATERIALS };
        for (const k of Object.keys(options.materials ?? {}) as Material[]) this.materials[k] = { ...MATERIALS[k], ...options.materials![k] };
        const made = specs.map(s => {
            const p = this.make(s.at, s.size, s.rotation ?? IDENTITY, s.material ?? "wood", s.data, s.anchored);
            if (s.mass !== undefined) p.mass = s.mass;
            return p;
        });
        for (let i = 0; i < made.length; i++) for (let j = i + 1; j < made.length; j++)
            if (touching(made[i], made[j], this.gap)) { made[i].links.add(made[j]); made[j].links.add(made[i]); }
        for (const p of made) this.pieces.add(p);
        for (const [p, load] of this.loads()) p.design = load;
        this.bounds();
    }

    /** the nearest piece the segment hits */
    cast(from: Vec3, to: Vec3): StructureHit | null {
        if (!this.overlaps(from, to)) return null;
        let best: StructureHit | null = null;
        for (const piece of this.pieces)
        {
            const h = castBox(piece.at, piece.size, piece.rotation, from, to);
            if (h && (!best || h.t < best.t)) best = { piece, t: h.t, normal: h.normal, point: add(from, scale(sub(to, from), h.t)) };
        }
        return best;
    }

    /** something it rests on changed (a wall under the roof took a hole): drop what lost its hold */
    recheck() {
        this.settle([0, 0, 0]);
    }

    /** damage one piece at a point; `push` (impulse, N s: a rifle round ~1-2) goes to what comes off, by its mass */
    hit(piece: Piece, damage: number, at: Vec3, push: Vec3 = [0, 0, 0]) {
        if (!this.pieces.has(piece)) return;
        piece.hp -= damage;
        if (piece.hp > 0) { if (piece.design) this.settle([0, 0, 0]); return; }
        this.break(piece, at, push);
        this.settle(push);
    }

    /** a blast: every piece near takes damage by distance, broken ones throw their bits away from it */
    blast(at: Vec3, power: number) {
        const reach = Math.cbrt(Math.max(power, 1e-6)) * 25;
        if (!this.near(at, reach)) return;
        const broke: { piece: Piece; point: Vec3; push: Vec3 }[] = [];
        for (const piece of this.pieces)
        {
            const point = closest(piece.at, piece.size, piece.rotation, at), d = sub(point, at), d2 = dot(d, d);
            if (d2 > reach * reach) continue;
            piece.hp -= blastDamage(power, d2);
            if (piece.hp > 0) continue;
            const l = Math.sqrt(d2) || 1, impulse = power * PUSH / (d2 + .5);
            broke.push({ piece, point, push: [d[0] / l * impulse, d[1] / l * impulse + impulse * .2, d[2] / l * impulse] });
        }
        for (const b of broke) if (this.pieces.has(b.piece)) this.break(b.piece, b.point, b.push);
        let hurt = broke.length > 0;
        for (const p of this.pieces) if (p.design && p.hp < p.maxHp) hurt = true;
        if (hurt) this.settle([0, 0, 0], at, power);
    }

    /** column-major 4x4: unit box -> the piece, world */
    static matrix(at: Vec3, size: Vec3, q: Quat, out: Float32Array | number[] = new Float32Array(16)) {
        const [X, Y, Z] = axes(q);
        out[0] = X[0] * size[0]; out[1] = X[1] * size[0]; out[2] = X[2] * size[0]; out[3] = 0;
        out[4] = Y[0] * size[1]; out[5] = Y[1] * size[1]; out[6] = Y[2] * size[1]; out[7] = 0;
        out[8] = Z[0] * size[2]; out[9] = Z[1] * size[2]; out[10] = Z[2] * size[2]; out[11] = 0;
        out[12] = at[0]; out[13] = at[1]; out[14] = at[2]; out[15] = 1;
        return out;
    }

    private make(at: Vec3, size: Vec3, rotation: Quat, material: Material, data?: unknown, anchored?: boolean): Piece {
        const m = this.materials[material], s = [...size].sort((a, b) => b - a);
        // tiny bits (barbs, nails, bolts) don't break on their own: they go with what they're on
        const hp = s[0] < .08 ? 1e12 : m.strength * s[1] * s[2];
        let low = Infinity, ground = this.options.ground;
        if (anchored === undefined && ground)
            for (const c of corners(at, size, rotation)) low = Math.min(low, c[1] - ground(c[0], c[2]));
        return {
            id: ids++, at, size, rotation, material, hp, maxHp: hp, mass: m.density * Math.max(.01, size[0]) * Math.max(.01, size[1]) * Math.max(.01, size[2]),
            anchored: anchored ?? (ground ? low < this.gap + .02 : false), links: new Set(), data, design: 0,
        };
    }

    private remove(p: Piece) {
        this.pieces.delete(p);
        for (const n of p.links) n.links.delete(p);
        p.links.clear();
        this.version++;
    }

    /** wood: split at the hit into two halves (they keep their own side's links) and splinters; else shatter */
    private break(piece: Piece, at: Vec3, push: Vec3) {
        this.options.onbreak?.(piece, at);
        this.lastBreak = at;
        if (Math.hypot(...push) > 1e-6) this.lastPush = push;
        // metal bends, it doesn't come apart: it lets go of the ground (a post folds over), stays with what it holds
        if (piece.material === "metal")
        {
            piece.anchored = false;
            piece.design = 0;
            piece.hp = piece.maxHp * .5;
            this.version++;
            return;
        }
        const neighbours = [...piece.links];
        this.remove(piece);
        const { size, rotation: q, material } = piece;
        const long = size.indexOf(Math.max(...size)), length = size[long];
        const thick = Math.max(...size.filter((_, k) => k !== long));
        const ax = axes(q)[long];
        // a heavy overkill (a blast close by): all of it goes, no halves left
        if (material === "wood" && length > Math.max(.35, thick * 3) && piece.hp > -piece.maxHp * 1.5)
        {
            // where along the grain it went: the gap there turns to splinters
            const u = Math.max(-.35, Math.min(.35, dot(sub(at, piece.at), ax) / length)) * length;
            const gap = Math.min(.12, length * .12);
            const halves: Piece[] = [];
            for (const side of [-1, 1])
            {
                const from = side < 0 ? -length / 2 : u + gap / 2, to = side < 0 ? u - gap / 2 : length / 2;
                if (to - from < .03) continue;
                const s = [...size] as Vec3; s[long] = to - from;
                // a half holds by the ground only if its own end is down there; it keeps what it still touches
                const half = this.make(add(piece.at, scale(ax, (from + to) / 2)), s, q, material, piece.data, piece.anchored ? undefined : false);
                for (const n of neighbours) if (touching(half, n, this.gap)) { half.links.add(n); n.links.add(half); }
                this.pieces.add(half);
                halves.push(half);
                this.snapped.add(half);
            }
            this.splinters(piece, add(piece.at, scale(ax, u)), gap, long, push, 3);
            // a half the hit didn't leave much of: also gone
            for (const h of halves) if (h.size[long] < thick * 1.2) { this.remove(h); this.splinters(h, h.at, h.size[long], long, push, 1); }
            return;
        }
        // short wood: a few long splinters; concrete / metal: blocks
        if (material === "wood") this.splinters(piece, piece.at, length, long, push, 3);
        else this.shatter(piece, push);
    }

    /** n thin bits along the grain from a stretch of `length` round `at` */
    private splinters(piece: Piece, at: Vec3, length: number, long: number, push: Vec3, n: number) {
        const { size, rotation: q } = piece;
        const across = [0, 1, 2].filter(k => k !== long);
        const wide = size[across[0]] >= size[across[1]] ? across[0] : across[1];
        const ax = axes(q);
        for (let i = 0; i < n; i++)
        {
            const s = [...size] as Vec3;
            s[long] = length * (.6 + Math.random() * .5);
            s[wide] = size[wide] / n;
            const off = (i - (n - 1) / 2) * s[wide];
            const p = this.make(add(add(at, scale(ax[wide], off)), scale(ax[long], (Math.random() - .5) * length * .3)), s, q, piece.material, piece.data, false);
            this.loose([p], push, true);
        }
    }

    /** 2 x 2 x 2 blocks (rough: a voronoi cut later) */
    private shatter(piece: Piece, push: Vec3) {
        const { size, rotation: q } = piece, ax = axes(q);
        for (const x of [-.25, .25]) for (const y of [-.25, .25]) for (const z of [-.25, .25])
        {
            const at = add(piece.at, add(add(scale(ax[0], x * size[0]), scale(ax[1], y * size[1])), scale(ax[2], z * size[2])));
            this.loose([this.make(at, scale(size, .5), q, piece.material, piece.data, false)], push, true);
        }
    }

    /** groups that reach no anchor come off, each as one chunk */
    private settle(push: Vec3, from?: Vec3, power = 0) {
        // uprights that can't hold their share any more buckle (snap mid height), the others take more: repeat
        const share = this.options.buckle ?? .35;
        let last: Vec3 | undefined = this.lastBreak;
        for (let round = 0; round < 8; round++)
        {
            const weak = [...this.loads()].filter(([p, load]) => p.design > 0 && p.hp / p.maxHp < share * load / p.design);
            if (!weak.length) break;
            for (const [p] of weak) if (this.pieces.has(p)) { last = p.at; this.break(p, add(p.at, [0, p.size[0] * .1, 0]), [0, 0, 0]); }
        }
        const held = new Set<Piece>(), stack: Piece[] = [];
        for (const p of this.pieces) if (p.anchored || this.options.holds?.(p)) { held.add(p); stack.push(p); }
        while (stack.length) for (const n of stack.pop()!.links) if (!held.has(n)) { held.add(n); stack.push(n); }
        const left = [...this.pieces].filter(p => !held.has(p)), seen = new Set<Piece>();
        for (const p of left)
        {
            if (seen.has(p)) continue;
            const group: Piece[] = [p];
            seen.add(p);
            for (let i = 0; i < group.length; i++) for (const n of group[i].links) if (!seen.has(n)) { seen.add(n); group.push(n); }
            for (const g of group) this.remove(g);
            let v = push;
            if (from && power)
            {
                const d = sub(group[0].at, from), d2 = dot(d, d), l = Math.sqrt(d2) || 1, s = power * PUSH * .5 / (d2 + 1);
                v = [d[0] / l * s, d[1] / l * s + s * .2, d[2] / l * s];
            }
            // falls over: toward the hit's push, else toward where it lost its last support (m/s, any mass)
            let tip: Vec3 | undefined;
            const lp = this.lastPush;
            if (lp && Math.hypot(lp[0], lp[2]) > 1e-6) { const l = Math.hypot(lp[0], lp[2]); tip = [lp[0] / l * 1.2, 0, lp[2] / l * 1.2]; }
            else if (last)
            {
                let cx = 0, cz = 0;
                for (const g of group) { cx += g.at[0]; cz += g.at[2]; }
                const dx = last[0] - cx / group.length, dz = last[2] - cz / group.length, l = Math.hypot(dx, dz) || 1;
                tip = [dx / l * 1.2, 0, dz / l * 1.2];
            }
            this.loose(group, v, false, tip);
        }
        this.bounds();
        this.lastBreak = this.lastPush = undefined;
    }

    /** `push`: impulse (N s, speed by mass); `tip`: m/s on top (a fall over) */
    private loose(group: Piece[], push: Vec3, splinter: boolean, tip?: Vec3) {
        let mass = 0;
        const at: Vec3 = [0, 0, 0];
        for (const p of group) { mass += p.mass; at[0] += p.at[0] * p.mass; at[1] += p.at[1] * p.mass; at[2] += p.at[2] * p.mass; }
        at[0] /= mass; at[1] /= mass; at[2] /= mass;
        const parts = group.map(piece => ({ piece, at: sub(piece.at, at), rotation: piece.rotation }));
        // a flat piece (a mesh panel) gets some thickness: a flat hull breaks the contact solver
        const pts = group.flatMap(p => corners(p.at, p.size.map(v => Math.max(v, .03)) as Vec3, p.rotation).map(c => sub(c, at)));
        const r = () => (Math.random() * 2 - 1);
        // impulse -> speed by mass, capped; light chips get a little scatter and spin, heavy ones hardly any
        const v = scale(push, 1 / Math.max(mass, .3)), sp = Math.hypot(...v);
        if (sp > FASTEST) for (let k = 0; k < 3; k++) v[k] *= FASTEST / sp;
        if (tip) for (let k = 0; k < 3; k++) v[k] += tip[k];
        const light = Math.min(1, 2 / Math.max(mass, .5)), jitter = (splinter ? .6 : .1) * light, spin = (splinter ? 6 : .5) * light;
        const chunk: Chunk = {
            parts, at, corners: pts, mass, kind: splinter ? "splinter" : "fall",
            velocity: [v[0] + r() * jitter, v[1] + r() * jitter, v[2] + r() * jitter],
            angularVelocity: [r() * spin, r() * spin, r() * spin],
        };
        if (tip)
        {
            // topple: turn round the foot, the top going along `tip`
            const h = Math.max(.4, at[1] - Math.min(...pts.map(c => c[1] + at[1])));
            chunk.angularVelocity[0] += tip[2] / h; chunk.angularVelocity[2] -= tip[0] / h;
        }
        this.options.onloose?.(chunk);
    }

    /** upright pieces (long side within ~25° of up, linked) and the weight each carries: every piece above its top,
     * shared by the uprights standing through that height (rough: no load paths, just floors) */
    private loads() {
        // uprights: posts, ladder rails, and braces (long side 30°+ off flat)
        const ups: Piece[] = [], half = new Map<Piece, number>();
        for (const p of this.pieces)
        {
            const long = p.size.indexOf(Math.max(...p.size)), ax = axes(p.rotation)[long];
            if (Math.abs(ax[1]) > .5 && p.size[long] > .5 && p.links.size && !this.snapped.has(p)) { ups.push(p); half.set(p, Math.abs(ax[1]) * p.size[long] / 2); }
        }
        const top = (p: Piece) => p.at[1] + half.get(p)!, bottom = (p: Piece) => p.at[1] - half.get(p)!;
        const out = new Map<Piece, number>();
        for (const p of ups)
        {
            const h = top(p) - .05;
            let above = 0;
            for (const q of this.pieces) if (q.at[1] > h) above += q.mass;
            const through = ups.filter(u => bottom(u) < h && top(u) >= h).length || 1;
            out.set(p, above / through);
        }
        return out;
    }

    private bounds() {
        this.min.fill(Infinity); this.max.fill(-Infinity);
        for (const p of this.pieces) for (const c of corners(p.at, p.size, p.rotation)) for (let k = 0; k < 3; k++)
        {
            this.min[k] = Math.min(this.min[k], c[k]);
            this.max[k] = Math.max(this.max[k], c[k]);
        }
    }

    private overlaps(from: Vec3, to: Vec3) {
        for (let k = 0; k < 3; k++) if (Math.max(from[k], to[k]) < this.min[k] || Math.min(from[k], to[k]) > this.max[k]) return false;
        return true;
    }

    private near(at: Vec3, r: number) {
        for (let k = 0; k < 3; k++) if (at[k] < this.min[k] - r || at[k] > this.max[k] + r) return false;
        return true;
    }
}

