import type { Crater, CratersOptions, Tri, TileMesh, Point3 } from "./types";

const key = (i: number, j: number) => (i + 32768) * 65536 + (j + 32768);

/** a ground vertex: x / z, its ground height `y`, `dy` how far blasts moved it, `burnt` a bowl's centre */
type V = { x: number; y: number; z: number; dy: number; burnt: boolean };
/** a triangle (counter clockwise in x / z or not: kept as it came), `tile` the one it is drawn in */
type T = { v: [V, V, V]; tile: number; dead: boolean };

const RING = 6;
const EPS = 1e-4;

/**
 * Blast craters on a triangle ground. Headless. A blast adds a few vertices to the ground's own triangles: a ring
 * (6, rim level) and the bowl's centre (pulled down), legalised (Delaunay flips on flat parts) so the centre joins
 * the ring. No subdivision: a crater costs ~14 triangles. `dent` says how far the ground at x / z moved, `tiles()` /
 * `dirty()` give the meshes to draw (the faces round a centre as `scorch`).
 */
export class Craters {
    readonly list: Crater[] = [];
    private readonly tile: number;
    private readonly cell = 12;
    private readonly tris = new Map<number, Set<T>>();
    private readonly grid = new Map<number, Set<T>>();
    private readonly at = new Map<V, Set<T>>();
    private readonly changed = new Set<number>();
    /** grid cells some crater reaches (dent() is 0 elsewhere, no lookup) */
    private near = new Set<number>();
    constructor(ground: Tri[], readonly options: CratersOptions = {}) {
        this.tile = options.tile ?? 24;
        // shared vertices (the soup's copies welded), so a split edge splits both sides
        const verts = new Map<string, V>();
        const vert = (p: Point3) => {
            const k = `${p[0].toFixed(3)},${p[1].toFixed(3)},${p[2].toFixed(3)}`;
            let v = verts.get(k);
            if (!v) verts.set(k, v = { x: p[0], y: p[1], z: p[2], dy: 0, burnt: false });
            return v;
        };
        for (const t of ground)
            this.add([vert(t[0]), vert(t[1]), vert(t[2])], this.keyAt((t[0][0] + t[1][0] + t[2][0]) / 3, (t[0][2] + t[1][2] + t[2][2]) / 3));
        this.changed.clear();
    }

    private keyAt(x: number, z: number) { return key(Math.floor(x / this.tile), Math.floor(z / this.tile)); }

    private cells(t: T, f: (k: number) => void) {
        const [a, b, c] = t.v, s = this.cell;
        const i0 = Math.floor(Math.min(a.x, b.x, c.x) / s), i1 = Math.floor(Math.max(a.x, b.x, c.x) / s);
        const j0 = Math.floor(Math.min(a.z, b.z, c.z) / s), j1 = Math.floor(Math.max(a.z, b.z, c.z) / s);
        for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) f(key(i, j));
    }

    private add(v: [V, V, V], tile: number) {
        const t: T = { v, tile, dead: false };
        if (!this.tris.has(tile)) this.tris.set(tile, new Set());
        this.tris.get(tile)!.add(t);
        this.cells(t, k => { let g = this.grid.get(k); if (!g) this.grid.set(k, g = new Set()); g.add(t); });
        for (const p of v) { let s = this.at.get(p); if (!s) this.at.set(p, s = new Set()); s.add(t); }
        this.changed.add(tile);
        return t;
    }

    private remove(t: T) {
        t.dead = true;
        this.tris.get(t.tile)!.delete(t);
        this.cells(t, k => this.grid.get(k)?.delete(t));
        for (const p of t.v) this.at.get(p)!.delete(t);
        this.changed.add(t.tile);
    }

    /** the triangle under x / z (the highest at or under `y`: the ground is layered, a bunker's roof over its floor) */
    private find(x: number, z: number, y = Infinity): { t: T; w: [number, number, number] } | null {
        const g = this.grid.get(key(Math.floor(x / this.cell), Math.floor(z / this.cell)));
        if (!g) return null;
        let best: { t: T; w: [number, number, number] } | null = null, top = -Infinity;
        for (const t of g)
        {
            const w = bary(t.v, x, z);
            if (!w || w[0] < -EPS || w[1] < -EPS || w[2] < -EPS) continue;
            const h = w[0] * t.v[0].y + w[1] * t.v[1].y + w[2] * t.v[2].y;
            if (h <= y + .05 && h > top) { top = h; best = { t, w }; }
        }
        return best;
    }

    /**
     * a blast of `power` kg TNT at `at` (on or a bit over the ground): a bowl that scales with the charge's cube root
     * (a grenade a hand wide dimple, a 2.5 kg shell ~1 m, 50 kg ~3 m). Higher than its radius over the ground: none.
     */
    blast(at: Point3, power: number, groundY: number) {
        const w = Math.cbrt(Math.max(power, 1e-4));
        const radius = Math.min(this.options.maxRadius ?? 6, .8 * w), over = Math.max(0, at[1] - groundY);
        if (over > radius) return null;
        const depth = .3 * radius * (1 - over / radius);
        if (depth < .02 || !this.find(at[0], at[2], groundY)) return null;
        const c: Crater = { at: [at[0], groundY, at[2]], radius, depth };
        this.list.push(c);
        // the ring at rim level (where the ground is now), turned at random, then the centre pulled down
        const turn = Math.random() * Math.PI * 2;
        for (let k = 0; k < RING; k++)
        {
            const a = turn + k / RING * Math.PI * 2, r = radius * (.9 + Math.random() * .2);
            this.insert(at[0] + Math.cos(a) * r, at[2] + Math.sin(a) * r, groundY, 0, false);
        }
        this.insert(at[0], at[2], groundY, -depth, true, radius * 1.2);
        for (let i = Math.floor((at[0] - radius * 1.3) / this.cell); i <= Math.floor((at[0] + radius * 1.3) / this.cell); i++)
            for (let j = Math.floor((at[2] - radius * 1.3) / this.cell); j <= Math.floor((at[2] + radius * 1.3) / this.cell); j++) this.near.add(key(i, j));
        return c;
    }

    /** a vertex at x / z (`dy` more than the ground there): on a vertex it moves it, on an edge it splits both sides */
    private insert(x: number, z: number, y: number, dy: number, burnt: boolean, reach = 0) {
        // a ring vertex on a slope: up to its radius higher / lower
        const f = this.find(x, z, y + 1);
        if (!f) return;
        const { t, w } = f, [a, b, c] = t.v;
        // close to a corner: that vertex
        for (let k = 0; k < 3; k++)
        {
            const p = t.v[k];
            if (Math.hypot(p.x - x, p.z - z) < .05)
            {
                p.dy += dy; p.burnt ||= burnt;
                for (const q of this.at.get(p)!) this.changed.add(q.tile);
                return;
            }
        }
        const p: V = { x, z, y: w[0] * a.y + w[1] * b.y + w[2] * c.y, dy: w[0] * a.dy + w[1] * b.dy + w[2] * c.dy, burnt };
        // flips decide on the ground as it was; the dent goes in after
        const made: T[] = [];
        const edge = w.findIndex(v => v < 1e-3);
        if (edge >= 0)
        {
            // on the edge opposite corner `edge`: split this triangle and its neighbour across that edge in two
            const u = t.v[(edge + 1) % 3], v = t.v[(edge + 2) % 3], o = t.v[edge];
            const n = this.across(t, u, v);
            this.remove(t);
            made.push(this.add([o, u, p], t.tile), this.add([o, p, v], t.tile));
            if (n)
            {
                const o2 = n.v.find(q => q !== u && q !== v)!, i = n.v.indexOf(o2), nu = n.v[(i + 1) % 3], nv = n.v[(i + 2) % 3];
                this.remove(n);
                made.push(this.add([o2, nu, p], n.tile), this.add([o2, p, nv], n.tile));
            }
        }
        else
        {
            this.remove(t);
            made.push(this.add([a, b, p], t.tile), this.add([b, c, p], t.tile), this.add([c, a, p], t.tile));
        }
        // Lawson: flip the edges facing p while p is inside the far triangle's circle (only where it stays flat)
        const stack = made.map(m => [m, ...m.v.filter(q => q !== p)] as [T, V, V]);
        let guard = 0;
        while (stack.length && guard++ < 200)
        {
            const [m, u, v] = stack.pop()!;
            if (m.dead) continue;
            const n = this.across(m, u, v);
            if (!n) continue;
            const o = n.v.find(q => q !== u && q !== v)!;
            // to a vertex in the bowl (the ring): the ground's shape near it goes anyway
            const bowl = (q: V) => Math.hypot(q.x - x, q.z - z) < reach;
            if (!incircle(m.v, o) || !convex(u, v, p, o) || !(flat(u, v, p, o) || bowl(o))) continue;
            // the edge u v becomes p o (keep each triangle's winding: p u o / p o v when m was p u v in order)
            const i = m.v.indexOf(p), pu = m.v[(i + 1) % 3] === u;
            const [s, e] = pu ? [u, v] : [v, u];
            this.remove(m); this.remove(n);
            const t1 = this.add([p, s, o], m.tile), t2 = this.add([p, o, e], n.tile);
            stack.push([t1, s, o], [t2, o, e]);
        }
        p.dy += dy;
    }

    /** the other triangle on edge u v */
    private across(t: T, u: V, v: V) {
        for (const q of this.at.get(u)!) if (q !== t && q.v.includes(v)) return q;
        return null;
    }

    /** how much the ground at x / z moved (negative: down); `y` the ground there (which layer) */
    dent(x: number, z: number, y = Infinity) {
        if (!this.near.has(key(Math.floor(x / this.cell), Math.floor(z / this.cell)))) return 0;
        const f = this.find(x, z, y);
        if (!f) return 0;
        const [a, b, c] = f.t.v;
        return f.w[0] * a.dy + f.w[1] * b.dy + f.w[2] * c.dy;
    }

    /** whether x / z is inside a bowl (scorched earth) */
    inside(x: number, z: number) {
        return this.list.some(c => Math.hypot(x - c.at[0], z - c.at[2]) < c.radius);
    }

    /** every tile's mesh (first draw) */
    tiles(): TileMesh[] { this.changed.clear(); return [...this.tris.keys()].map(k => this.mesh(k)); }

    /** the tiles changed since the last call */
    dirty(): TileMesh[] {
        const out = [...this.changed].map(k => this.mesh(k));
        this.changed.clear();
        return out;
    }

    private mesh(k: number): TileMesh {
        const grass: number[] = [], gn: number[] = [], scorch: number[] = [], sn: number[] = [];
        for (const t of this.tris.get(k) ?? [])
        {
            const [pa, pb, pc] = t.v.map(v => [v.x, v.y + v.dy, v.z] as Point3);
            const u = sub(pb, pa), v = sub(pc, pa);
            let n = cross(u, v);
            if (n[1] < 0) n = [-n[0], -n[1], -n[2]];
            const l = Math.hypot(...n) || 1;
            const [p, nn] = t.v.some(q => q.burnt) ? [scorch, sn] : [grass, gn];
            // wound up facing (the soup's order kept when it already is)
            const order = cross(u, v)[1] >= 0 ? [pa, pb, pc] : [pa, pc, pb];
            for (const q of order) { p.push(...q); nn.push(n[0] / l, n[1] / l, n[2] / l); }
        }
        const f = (a: number[]) => new Float32Array(a);
        return { key: k, grass: { positions: f(grass), normals: f(gn) }, scorch: { positions: f(scorch), normals: f(sn) } };
    }
}

const sub = (a: Point3, b: Point3): Point3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: Point3, b: Point3): Point3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

function bary(t: [V, V, V], x: number, z: number): [number, number, number] | null {
    const [a, b, c] = t, d = (b.z - c.z) * (a.x - c.x) + (c.x - b.x) * (a.z - c.z);
    if (Math.abs(d) < 1e-12) return null;
    const u = ((b.z - c.z) * (x - c.x) + (c.x - b.x) * (z - c.z)) / d, v = ((c.z - a.z) * (x - c.x) + (a.x - c.x) * (z - c.z)) / d;
    return [u, v, 1 - u - v];
}

/** o inside the circle through t's corners (x / z) */
function incircle(t: [V, V, V], o: V) {
    let [a, b, c] = t;
    if ((b.x - a.x) * (c.z - a.z) - (b.z - a.z) * (c.x - a.x) < 0) [b, c] = [c, b];
    const ax = a.x - o.x, az = a.z - o.z, bx = b.x - o.x, bz = b.z - o.z, cx = c.x - o.x, cz = c.z - o.z;
    return (ax * ax + az * az) * (bx * cz - cx * bz) - (bx * bx + bz * bz) * (ax * cz - cx * az) + (cx * cx + cz * cz) * (ax * bz - bx * az) > 1e-9;
}

/** the four corners on one plane (ground height and dent): flipping keeps the surface */
function flat(u: V, v: V, p: V, o: V) {
    const h = (q: V) => q.y + q.dy;
    const n = cross([u.x - p.x, h(u) - h(p), u.z - p.z], [v.x - p.x, h(v) - h(p), v.z - p.z]), l = Math.hypot(...n) || 1;
    return Math.abs((n[0] * (o.x - p.x) + n[1] * (h(o) - h(p)) + n[2] * (o.z - p.z)) / l) < .01;
}

/** p and o on opposite sides of u v, and u / v on opposite sides of p o (the quad is convex) */
function convex(u: V, v: V, p: V, o: V) {
    const s = (a: V, b: V, c: V) => (b.x - a.x) * (c.z - a.z) - (b.z - a.z) * (c.x - a.x);
    return s(u, v, p) * s(u, v, o) < 0 && s(p, o, u) * s(p, o, v) < 0;
}
