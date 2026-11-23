import type { Crater, CratersOptions, Tri, TileMesh, Vec3 } from "./types";

const key = (i: number, j: number) => (i + 32768) * 65536 + (j + 32768);

/**
 * Blast craters on a triangle ground. Headless: keeps the craters, says how deep the ground is dented at x / z
 * (`dent`, add it to the ground's height), and re-meshes the tiles a crater touches: its triangles split finer near
 * the bowl, the dent applied, flat shaded. The host draws every tile (`tiles()` once, then `dirty()` after craters).
 */
export class Craters {
    readonly list: Crater[] = [];
    private readonly tile: number;
    private readonly detail: number;
    private readonly tris = new Map<number, Tri[]>();
    private readonly changed = new Set<number>();
    constructor(ground: Tri[], readonly options: CratersOptions = {}) {
        this.tile = options.tile ?? 24;
        this.detail = options.detail ?? .3;
        // each triangle to the one tile its centre is in (drawn once)
        for (const t of ground)
        {
            const k = this.keyAt((t[0][0] + t[1][0] + t[2][0]) / 3, (t[0][2] + t[1][2] + t[2][2]) / 3);
            if (!this.tris.has(k)) this.tris.set(k, []);
            this.tris.get(k)!.push(t);
        }
    }

    private keyAt(x: number, z: number) { return key(Math.floor(x / this.tile), Math.floor(z / this.tile)); }

    /**
     * a blast of `power` kg TNT at `at` (on or a bit over the ground): a bowl that scales with the charge's cube root
     * (a grenade a hand wide dimple, a 2.5 kg shell ~1 m, 50 kg ~3 m). Higher than its radius over the ground: none.
     */
    blast(at: Vec3, power: number, groundY: number) {
        const w = Math.cbrt(Math.max(power, 1e-4));
        const radius = Math.min(this.options.maxRadius ?? 6, .8 * w), over = Math.max(0, at[1] - groundY);
        if (over > radius) return null;
        const depth = .3 * radius * (1 - over / radius);
        if (depth < .02) return null;
        const c: Crater = { at: [at[0], groundY, at[2]], radius, depth };
        this.list.push(c);
        const reach = radius * 1.4;
        // every tile holding a triangle the rim reaches (triangles are filed by centre, so look a tile further)
        for (const [k, tris] of this.tris)
            if (tris.some(t => near(t, c.at, reach))) this.changed.add(k);
        return c;
    }

    /** how much the ground at x / z moved (negative: down; the rim a little up) */
    dent(x: number, z: number) {
        let y = 0;
        for (const c of this.list)
        {
            const d = Math.hypot(x - c.at[0], z - c.at[2]) / c.radius;
            if (d >= 1.4) continue;
            // a bowl, its thrown out earth a low rim round it
            y += d < 1 ? -c.depth * (1 - d * d) : c.depth * .25 * Math.sin((d - 1) / .4 * Math.PI);
        }
        return y;
    }

    /** whether x / z is inside a bowl (scorched earth) */
    inside(x: number, z: number) {
        return this.list.some(c => Math.hypot(x - c.at[0], z - c.at[2]) < c.radius * 1.15);
    }

    /** every tile's mesh (first draw) */
    tiles(): TileMesh[] { return [...this.tris.keys()].map(k => this.mesh(k)); }

    /** the tiles changed since the last call */
    dirty(): TileMesh[] {
        const out = [...this.changed].map(k => this.mesh(k));
        this.changed.clear();
        return out;
    }

    private mesh(k: number): TileMesh {
        const grass: number[] = [], gn: number[] = [], scorch: number[] = [], sn: number[] = [];
        const emit = (a: Vec3, b: Vec3, c: Vec3) => {
            const pa = this.moved(a), pb = this.moved(b), pc = this.moved(c);
            const u = sub(pb, pa), v = sub(pc, pa), n = cross(u, v), l = Math.hypot(...n) || 1;
            const cx = (a[0] + b[0] + c[0]) / 3, cz = (a[2] + b[2] + c[2]) / 3;
            const [p, nn] = this.inside(cx, cz) ? [scorch, sn] : [grass, gn];
            for (const q of [pa, pb, pc]) { p.push(...q); nn.push(n[0] / l, n[1] / l, n[2] / l); }
        };
        for (const t of this.tris.get(k) ?? []) this.split(t, emit, 0);
        const f = (a: number[]) => new Float32Array(a);
        return { key: k, grass: { positions: f(grass), normals: f(gn) }, scorch: { positions: f(scorch), normals: f(sn) } };
    }

    private moved(p: Vec3): Vec3 { return [p[0], p[1] + this.dent(p[0], p[2]), p[2]]; }

    /**
     * split by edges: an edge halves when a crater is near it and it is longer than that crater wants. Decided by the
     * edge alone, so both triangles on it split it the same way (no cracks).
     */
    private split(t: Tri, emit: (a: Vec3, b: Vec3, c: Vec3) => void, depth: number) {
        const cut = [0, 1, 2].map(i => depth < 9 && this.cuts(t[i], t[(i + 1) % 3]));
        const n = cut.filter(Boolean).length;
        if (!n) return emit(...t);
        // turn so the split edges come first: (a b) split, then (b c)
        let r = 0;
        if (n === 1) r = cut.indexOf(true);
        if (n === 2) r = !cut[0] ? 1 : !cut[1] ? 2 : 0;
        const a = t[r], b = t[(r + 1) % 3], c = t[(r + 2) % 3], ab = mid(a, b), bc = mid(b, c), ca = mid(c, a), d = depth + 1;
        if (n === 3) { this.split([a, ab, ca], emit, d); this.split([ab, b, bc], emit, d); this.split([ca, bc, c], emit, d); this.split([ab, bc, ca], emit, d); return; }
        if (n === 1) { this.split([a, ab, c], emit, d); this.split([ab, b, c], emit, d); return; }
        this.split([ab, b, bc], emit, d); this.split([a, ab, bc], emit, d); this.split([a, bc, c], emit, d);
    }

    private cuts(u: Vec3, v: Vec3) {
        const l = dist(u, v);
        for (const c of this.list) if (l > Math.max(this.detail, c.radius / 4) && segDist(u, v, c.at) < c.radius * 1.4 + l * .9) return true; // + its length: a crater inside a big triangle still splits it
        return false;
    }
}

const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const mid = (a: Vec3, b: Vec3): Vec3 => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
const dist = (a: Vec3, b: Vec3) => Math.hypot(a[0] - b[0], a[2] - b[2]);

/** triangle (x / z) within r of p: p inside, or close to an edge */
function near(t: Tri, p: Vec3, r: number) {
    const [a, b, c] = t;
    const s = (u: Vec3, v: Vec3) => (v[0] - u[0]) * (p[2] - u[2]) - (v[2] - u[2]) * (p[0] - u[0]);
    const d1 = s(a, b), d2 = s(b, c), d3 = s(c, a);
    if ((d1 >= 0 && d2 >= 0 && d3 >= 0) || (d1 <= 0 && d2 <= 0 && d3 <= 0)) return true;
    return Math.min(segDist(a, b, p), segDist(b, c, p), segDist(c, a, p)) < r;
}

/** x / z distance from p to the segment u v */
function segDist(u: Vec3, v: Vec3, p: Vec3) {
    const ex = v[0] - u[0], ez = v[2] - u[2], l2 = ex * ex + ez * ez || 1;
    const k = Math.max(0, Math.min(1, ((p[0] - u[0]) * ex + (p[2] - u[2]) * ez) / l2));
    return Math.hypot(u[0] + ex * k - p[0], u[2] + ez * k - p[2]);
}
