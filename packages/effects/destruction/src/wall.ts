import { IDENTITY, add, axes, blastDamage, blastReach, castBox, dot, rotate, scale, sub, touching } from "./math";
import { MATERIALS } from "./structure";
import type { Chunk, Material, Piece, Quat, Point3 } from "./types";

export type WallOptions = {
    /** centre, world */
    at: Point3;
    /** width (own x), height (own y), thickness (own z) */
    size: Point3;
    rotation?: Quat;
    material?: Material;
    /** cell edge, m (default .25): hole size, cost */
    cell?: number;
    /** blast hole radius per cube root kg (default by material: wood 1.3, concrete .9, metal 1.1) */
    bite?: number;
    /** the bottom row stands on the ground (default true) */
    grounded?: boolean;
    /** cells that came off: rubble ("splinter") or a cut off part ("fall") */
    onloose?: (chunk: Chunk) => void;
    data?: unknown;
};

/** one face of the wall's mesh: 4 corners (counter clockwise seen from outside), its normal; world */
export type WallQuad = { corners: [Point3, Point3, Point3, Point3]; normal: Point3; inner: boolean };

const FASTEST = 6;
/** hole radius per cube root kg by material */
const BITE: Record<string, number> = { wood: 1.5, concrete: 1.25, metal: 1.5 };
/** thickness a charge goes through, m per cube root kg */
const PUNCH: Record<string, number> = { wood: .6, concrete: .35, metal: .25 };

/**
 * A wall that takes holes: one slab over a hidden grid of cells (no pieces until something breaks). Hits wear cells out,
 * blasts take a round bite; the mesh (`quads()`) is rebuilt from the live cells, the corners round a hole pulled about a
 * bit (ragged). Gone cells drop a little rubble; live cells no longer joined to the ground (through live cells) come off
 * as one heavy chunk. Headless: the host uploads `quads()` when `version` changes.
 */
export class Wall {
    readonly cols: number;
    readonly rows: number;
    /** hp per cell, 0 = gone */
    readonly hp: Float32Array;
    readonly cellHp: number;
    version = 0;
    readonly at: Point3;
    readonly size: Point3;
    readonly rotation: Quat;
    readonly material: Material;
    /** blasts that holed it: each one makes the next bite bigger */
    scars = 0;
    private cw: number;
    private ch: number;
    private ax: [Point3, Point3, Point3];

    constructor(readonly options: WallOptions) {
        this.at = options.at; this.size = options.size; this.rotation = options.rotation ?? IDENTITY;
        this.material = options.material ?? "concrete";
        const c = options.cell ?? .25;
        this.cols = Math.max(1, Math.round(this.size[0] / c));
        this.rows = Math.max(1, Math.round(this.size[1] / c));
        this.cw = this.size[0] / this.cols; this.ch = this.size[1] / this.rows;
        // a cell holds like a piece of its face: strength x its cross section (thick walls hold more)
        this.cellHp = MATERIALS[this.material].strength * Math.min(this.cw, this.ch) * this.size[2];
        this.hp = new Float32Array(this.cols * this.rows).fill(this.cellHp);
        this.ax = axes(this.rotation);
    }

    get alive() { let n = 0; for (const h of this.hp) if (h > 0) n++; return n; }

    /** the nearest live cell the segment hits (through holes) */
    cast(from: Point3, to: Point3): { t: number; point: Point3; normal: Point3; cell: number } | null {
        const h = castBox(this.at, this.size, this.rotation, from, to);
        if (!h) return null;
        // walk through the slab from the entry: first live cell
        const d = sub(to, from), len = Math.hypot(...d), step = Math.min(this.cw, this.ch, this.size[2]) * .4 / len;
        const exit = castBox(this.at, this.size, this.rotation, to, from);
        const tEnd = exit ? 1 - exit.t : 1;
        for (let t = h.t; t <= tEnd + 1e-6; t += step)
        {
            const p = add(from, scale(d, t)), cell = this.cellAt(p);
            if (cell >= 0 && this.hp[cell] > 0)
                return { t, point: p, normal: t === h.t ? h.normal : scale(d, -1 / len), cell };
        }
        return null;
    }

    /** a round (or a few): wears the cell at `at`, a bit of it spills to the next; `push` (N s) to the rubble */
    hit(at: Point3, damage: number, push: Point3 = [0, 0, 0]) {
        const c = this.cellAt(at);
        if (c < 0) return;
        const gone: number[] = [];
        this.wear(c, damage, gone);
        const [i, j] = [c % this.cols, Math.floor(c / this.cols)];
        for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) this.wear(this.index(i + di, j + dj), damage * .15, gone);
        // a round never brings a wall down: only cells cut off from the ground through any live cell fall
        if (gone.length) this.after(gone, push, at, false);
    }

    /**
     * a blast: a round, ragged bite by distance (kg TNT). The hole is capped by the charge (`bite` x its cube root:
     * a 2.5 kg shell ~1.2 m across a plank wall's hole radius, less in concrete), not by how weak the wall is: a shell
     * makes a hole, not a missing wall; more shells, more holes.
     */
    blast(at: Point3, power: number) {
        const bite = this.options.bite ?? BITE[this.material] ?? .8;
        // how much of the wall's thickness the charge punches through (a shell holes a plank wall fully, 80 cm of
        // concrete only partly: a smaller hole; a grenade only chips concrete)
        const w = Math.cbrt(Math.max(power, 1e-4)), punch = Math.min(1, (PUNCH[this.material] ?? .3) * w / Math.max(this.size[2], .02));
        // every blast that holed it before cracked it more: the next bites bigger (1x, 1.35x, 1.7x .. 2.5x)
        const reach = bite * w * punch * Math.min(2.5, 1 + .35 * this.scars);
        if (reach < Math.min(this.cw, this.ch) * .5) return;
        const l = this.local(at);
        if (Math.abs(l[2]) > reach + this.size[2]) return;
        const gone: number[] = [];
        // a big bite low on a standing wall: a breach down to the ground you can walk through (>= 1.2 x 2.1 m)
        const bottom = -this.size[1] / 2;
        if ((this.options.grounded ?? true) && reach >= .45 && l[1] - bottom < reach + 1.2)
        {
            const half = Math.max(.8, reach * .8), top = Math.max(bottom + 2.4, l[1] + reach * .5);
            for (let j = 0; j < this.rows; j++) for (let i = 0; i < this.cols; i++)
            {
                const x = -this.size[0] / 2 + (i + .5) * this.cw, y = bottom + (j + .5) * this.ch;
                // ragged sides and top
                const e = (hash(i, j, 3) - .5) * .3;
                if (Math.abs(x - l[0]) < half + e && y < top + e) this.wear(this.index(i, j), this.cellHp * 10, gone);
            }
        }
        for (let j = 0; j < this.rows; j++) for (let i = 0; i < this.cols; i++)
        {
            const x = -this.size[0] / 2 + (i + .5) * this.cw, y = -this.size[1] / 2 + (j + .5) * this.ch;
            const d2 = (x - l[0]) ** 2 + (y - l[1]) ** 2 + Math.max(0, Math.abs(l[2]) - this.size[2] / 2) ** 2;
            // ragged: each cell's own reach a bit more or less
            const r = reach * (.75 + .5 * hash(i, j, 7));
            if (d2 > r * r) { if (d2 < (r * 1.4) ** 2) this.wear(this.index(i, j), this.cellHp * .4, gone); continue; }
            this.wear(this.index(i, j), Math.max(blastDamage(power, d2), this.cellHp * 1.01), gone);
        }
        if (!gone.length) return;
        this.scars++;
        // the rest cracks a bit too (a weaker wall wears out faster to rounds)
        for (let c = 0; c < this.hp.length; c++) if (this.hp[c] > 0) this.hp[c] = Math.max(this.hp[c] * .85, 1);
        // rubble flies away from the blast, out the far side
        const n = l[2] >= 0 ? scale(this.ax[2], -1) : this.ax[2];
        this.after(gone, scale(n, power * 40), at);
    }

    /** share of cells still standing 0..1 */
    get health() { return this.alive / (this.full ?? this.hp.length); }
    /** cells standing at the start (after carving windows / gables): `health` counts from here */
    full?: number;
    /** take the live cells now as whole (call after carving the wall's shape) */
    mark() { this.full = Math.max(1, this.alive); this.shape = this.hp.map(h => h > 0 ? 1 : 0); }
    /** live cells at `mark()`: openings already there (doors, windows) keep straight edges, only damage is ragged */
    private shape?: Float32Array;

    /** the whole wall comes down (its support went): what's left falls as `parts` slabs, broken at random columns */
    drop(parts = 3, push: Point3 = [0, 0, 0]) {
        const live: number[] = [];
        for (let c = 0; c < this.hp.length; c++) if (this.hp[c] > 0) live.push(c);
        if (!live.length) return;
        const cuts = [0, ...Array.from({ length: parts - 1 }, () => Math.floor(Math.random() * this.cols)).sort((a, b) => a - b), this.cols];
        for (let k = 0; k + 1 < cuts.length; k++)
        {
            const g = live.filter(c => { const i = c % this.cols; return i >= cuts[k] && i < cuts[k + 1]; });
            if (g.length) this.emit(g, push, false, 1);
        }
        for (const c of live) this.hp[c] = 0;
        this.version++;
    }

    /** the faces of the live cells (front, back, and sides where a neighbour is gone or at the edge), world */
    quads(): WallQuad[] {
        const out: WallQuad[] = [], [X, Y, Z] = this.ax, t = this.size[2] / 2;
        const live = (i: number, j: number) => i >= 0 && j >= 0 && i < this.cols && j < this.rows && this.hp[this.index(i, j)] > 0;
        const corner = (i: number, j: number, z: number): Point3 => {
            let x = -this.size[0] / 2 + i * this.cw, y = -this.size[1] / 2 + j * this.ch;
            // a corner touching a hole (not on the wall's rim) is pulled about: ragged edges
            const inside = i > 0 && j > 0 && i < this.cols && j < this.rows;
            const broken = (a: number, b: number) => !live(a, b) && (!this.shape || this.shape[this.index(a, b)] > 0);
            if (inside && (broken(i - 1, j - 1) || broken(i, j - 1) || broken(i - 1, j) || broken(i, j)))
            {
                x += (hash(i, j, 1) - .5) * this.cw * .7;
                y += (hash(i, j, 2) - .5) * this.ch * .7;
            }
            return add(this.at, add(add(scale(X, x), scale(Y, y)), scale(Z, z)));
        };
        for (let j = 0; j < this.rows; j++) for (let i = 0; i < this.cols; i++)
        {
            if (!live(i, j)) continue;
            out.push({ corners: [corner(i, j, t), corner(i + 1, j, t), corner(i + 1, j + 1, t), corner(i, j + 1, t)], normal: Z, inner: false });
            out.push({ corners: [corner(i + 1, j, -t), corner(i, j, -t), corner(i, j + 1, -t), corner(i + 1, j + 1, -t)], normal: scale(Z, -1), inner: false });
            const rim = (a: Point3, b: Point3, n: Point3, edge: boolean) => out.push({ corners: [a, b, add(b, scale(Z, -2 * t)), add(a, scale(Z, -2 * t))], normal: n, inner: !edge });
            if (!live(i + 1, j)) rim(corner(i + 1, j + 1, t), corner(i + 1, j, t), X, i + 1 === this.cols);
            if (!live(i - 1, j)) rim(corner(i, j, t), corner(i, j + 1, t), scale(X, -1), i === 0);
            if (!live(i, j + 1)) rim(corner(i, j + 1, t), corner(i + 1, j + 1, t), Y, j + 1 === this.rows);
            if (!live(i, j - 1)) rim(corner(i + 1, j, t), corner(i, j, t), scale(Y, -1), j === 0);
        }
        return out;
    }

    /** cells as boxes (mover / bullet solids): a run of live cells per row as one box; centre, size, rotation */
    boxes(): { at: Point3; size: Point3; rotation: Quat }[] {
        if (this.boxCache && this.boxVersion === this.version) return this.boxCache;
        this.boxVersion = this.version;
        return this.boxCache = this.runs();
    }
    private boxCache?: { at: Point3; size: Point3; rotation: Quat }[];
    private boxVersion = -1;

    /** cells broken since `mark()` (holes, not doors / windows) as boxes: a run per row; centre, size, rotation */
    holes(): { at: Point3; size: Point3; rotation: Quat }[] {
        return this.runs(c => this.hp[c] <= 0 && (!this.shape || this.shape[c] > 0));
    }

    private runs(want = (c: number) => this.hp[c] > 0): { at: Point3; size: Point3; rotation: Quat }[] {
        const out: { at: Point3; size: Point3; rotation: Quat }[] = [];
        for (let j = 0; j < this.rows; j++)
        {
            let start = -1;
            for (let i = 0; i <= this.cols; i++)
            {
                const on = i < this.cols && want(this.index(i, j));
                if (on && start < 0) start = i;
                if (!on && start >= 0)
                {
                    const x = -this.size[0] / 2 + (start + i) / 2 * this.cw, y = -this.size[1] / 2 + (j + .5) * this.ch;
                    out.push({ at: add(this.at, add(scale(this.ax[0], x), scale(this.ax[1], y))), size: [(i - start) * this.cw, this.ch, this.size[2]], rotation: this.rotation });
                    start = -1;
                }
            }
        }
        return out;
    }

    /** a piece resting on / against the wall's live cells (within `gap`): roof slabs, beams, floors (`StructureOptions.holds`) */
    holds(piece: { at: Point3; size: Point3; rotation: Quat }, gap = .05) {
        for (const b of this.boxes()) if (touching(b, piece, gap)) return true;
        return false;
    }

    private index(i: number, j: number) { return i < 0 || j < 0 || i >= this.cols || j >= this.rows ? -1 : j * this.cols + i; }

    private local(p: Point3): Point3 { const d = sub(p, this.at); return [dot(d, this.ax[0]), dot(d, this.ax[1]), dot(d, this.ax[2])]; }

    private cellAt(p: Point3) {
        const l = this.local(p);
        const i = Math.floor((l[0] + this.size[0] / 2) / this.cw), j = Math.floor((l[1] + this.size[1] / 2) / this.ch);
        return this.index(Math.min(this.cols - 1, Math.max(0, i)), Math.min(this.rows - 1, Math.max(0, j)));
    }

    private wear(c: number, damage: number, gone: number[]) {
        if (c < 0 || this.hp[c] <= 0) return;
        this.hp[c] -= damage;
        if (this.hp[c] <= 0) { this.hp[c] = 0; gone.push(c); }
    }

    /** rubble for the gone cells, then whatever lost the ground comes off */
    private after(gone: number[], push: Point3, at: Point3, strict = true) {
        this.version++;
        // a bit of rubble: a chip per ~2 cells, a bit smaller than a cell
        for (let k = 0; k < gone.length; k += 2) this.emit([gone[k]], push, true, .6);
        // what stands: a "core" cell has all 4 neighbours (or the wall's edge); bridges thinner than 3 cells (< ~.75 m)
        // don't count. Core joined to the ground row holds, plus the live cells touching it; the rest comes off.
        const live = (c: number) => c >= 0 && this.hp[c] > 0;
        const N = [[1, 0], [-1, 0], [0, 1], [0, -1]];
        const core = new Uint8Array(this.hp.length);
        for (let c = 0; c < this.hp.length; c++)
        {
            if (!live(c)) continue;
            const i = c % this.cols, j = Math.floor(c / this.cols);
            core[c] = !strict || N.every(([di, dj]) => { const n = this.index(i + di, j + dj); return n < 0 || live(n); }) ? 1 : 0;
        }
        const flood = (from: number[], ok: (c: number) => boolean, seen: Uint8Array) => {
            const g = [...from];
            for (const c of g) seen[c] = 1;
            for (let k = 0; k < g.length; k++)
            {
                const i = g[k] % this.cols, j = Math.floor(g[k] / this.cols);
                for (const [di, dj] of N) { const n = this.index(i + di, j + dj); if (n >= 0 && !seen[n] && ok(n)) { seen[n] = 1; g.push(n); } }
            }
            return g;
        };
        const grounded = this.options.grounded ?? true;
        const kept = new Uint8Array(this.hp.length);
        if (grounded)
        {
            const base: number[] = [];
            for (let c = 0; c < this.cols; c++) if (core[c]) base.push(c);
            flood(base, c => core[c] === 1, kept);
            // the bottom row always stands (stubs), and the live rim of what holds
            for (let c = 0; c < this.hp.length; c++)
            {
                if (!live(c) || kept[c]) continue;
                const i = c % this.cols, j = Math.floor(c / this.cols);
                if (j === 0 || N.some(([di, dj]) => { const n = this.index(i + di, j + dj); return n >= 0 && core[n] && kept[n]; })) kept[c] = 2;
            }
        }
        else
        {
            // not on the ground: the biggest live group stays
            const seen = new Uint8Array(this.hp.length);
            let best: number[] = [];
            for (let c = 0; c < this.hp.length; c++) if (live(c) && !seen[c]) { const g = flood([c], live, seen); if (g.length > best.length) best = g; }
            for (const c of best) kept[c] = 1;
        }
        const seen = new Uint8Array(this.hp.length);
        for (let c = 0; c < this.hp.length; c++)
        {
            if (!live(c) || kept[c] || seen[c]) continue;
            const g = flood([c], n => live(n) && !kept[n], seen);
            const tip = sub(this.center(g), at);
            tip[1] = 0;
            this.emit(g, scale(tip, 1 / (Math.hypot(...tip) || 1)), false, 1);
            for (const k of g) this.hp[k] = 0;
        }
    }

    private center(cells: number[]): Point3 {
        let x = 0, y = 0;
        for (const c of cells) { x += c % this.cols; y += Math.floor(c / this.cols); }
        x = -this.size[0] / 2 + (x / cells.length + .5) * this.cw; y = -this.size[1] / 2 + (y / cells.length + .5) * this.ch;
        return add(this.at, add(scale(this.ax[0], x), scale(this.ax[1], y)));
    }

    /** cells as one body: rows of runs as parts (boxes); `push` impulse (rubble) or a tip direction (a fall) */
    private emit(cells: number[], push: Point3, rubble: boolean, shrink: number) {
        const at = this.center(cells), set = new Set(cells), parts: Chunk["parts"] = [], corners: Point3[] = [];
        let mass = 0;
        const density = MATERIALS[this.material].density;
        for (let j = 0; j < this.rows; j++)
        {
            let start = -1;
            for (let i = 0; i <= this.cols; i++)
            {
                const on = i < this.cols && set.has(this.index(i, j));
                if (on && start < 0) start = i;
                if (!on && start >= 0)
                {
                    const x = -this.size[0] / 2 + (start + i) / 2 * this.cw, y = -this.size[1] / 2 + (j + .5) * this.ch;
                    const size: Point3 = [(i - start) * this.cw * shrink, this.ch * shrink, this.size[2] * (rubble ? .7 : 1)];
                    const centre = add(this.at, add(scale(this.ax[0], x), scale(this.ax[1], y)));
                    const m = density * size[0] * size[1] * size[2];
                    const piece: Piece = { id: -1, at: centre, size, rotation: this.rotation, material: this.material, hp: 1, maxHp: 1, mass: m, anchored: false, links: new Set(), data: this.options.data, design: 0 };
                    parts.push({ piece, at: sub(centre, at), rotation: this.rotation });
                    for (const sx of [-.5, .5]) for (const sy of [-.5, .5]) for (const sz of [-.5, .5])
                        corners.push(sub(add(centre, rotate(this.rotation, [sx * size[0], sy * size[1], sz * size[2]])), at));
                    mass += m;
                    start = -1;
                }
            }
        }
        const r = () => Math.random() * 2 - 1;
        let v: Point3;
        if (rubble)
        {
            v = scale(push, 1 / Math.max(mass, .3));
            const s = Math.hypot(...v);
            if (s > FASTEST) v = scale(v, FASTEST / s);
            v = [v[0] + r() * .4, v[1] + r() * .4, v[2] + r() * .4];
        }
        else v = scale(push, .6);
        // a cut off part tips over round its foot, away from the damage
        const h = Math.max(.4, at[1] - Math.min(...corners.map(c => c[1] + at[1])));
        const w: Point3 = rubble ? [r() * 3, r() * 3, r() * 3] : [v[2] / h, 0, -v[0] / h];
        this.options.onloose?.({ parts, at, corners, mass, velocity: v, angularVelocity: w, kind: rubble ? "splinter" : "fall" });
    }
}

/** 0..1, steady per corner */
function hash(i: number, j: number, k: number) {
    const s = Math.sin(i * 127.1 + j * 311.7 + k * 74.7) * 43758.5453;
    return s - Math.floor(s);
}
