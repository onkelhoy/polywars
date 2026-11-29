type V3 = [number, number, number];

/** what a kind of prop is: size (full extent, foot at y 0), hit points, mass (kg, how far a blast throws it) */
export type PropKind = { size: V3; hp: number; mass: number; /** blows up when broken (kg TNT): explosive barrels, fuel */ explode?: number; surface?: string };
/** a placed prop (the base list: same on every client from the seed / map) */
export type Placed = { id: string; kind: string; at: V3; yaw: number };
/** what changed on a prop since it was placed (the second list: sent to players who join later) */
export type Change = { id: string; at?: V3; yaw?: number; hp?: number; gone?: boolean };
export type Prop = Placed & { hp: number; gone: boolean };
export type PropBox = { kind: "box"; min: V3; max: V3; yaw: number; prop: Prop; surface?: string };
export type PropHit = { prop: Prop; t: number; point: V3; normal: V3 };

const CELL = 4;

/**
 * Props as data (headless): the placed list (`placed()`, id / kind / position / yaw) and the change list (`changes()`: moved,
 * damaged, gone). `apply(changes)` brings another client in line. `hit` / `blast` wear them down, a blast pushes light ones
 * away; broken = gone (`onbreak` for debris, sound, a chain blast). `colliders(x, z)` (mover, turned boxes) and `cast(from, to)`
 * (bullets) see only the live ones. `version` goes up on every change (redraw instances).
 */
export class Props {
    readonly list: Prop[] = [];
    readonly byId = new Map<string, Prop>();
    private changed = new Map<string, Change>();
    private grid = new Map<string, Prop[]>();
    private dirty = true;
    version = 0;
    onbreak?: (prop: Prop, kind: PropKind, cause: "hit" | "blast") => void;

    constructor(readonly kinds: Record<string, PropKind>) {}

    add(kind: string, at: V3, yaw = 0, id = `p${this.list.length}`): Prop {
        const k = this.kinds[kind];
        if (!k) throw new Error(`props: unknown kind ${kind}`);
        const p: Prop = { id, kind, at: [...at], yaw, hp: k.hp, gone: false };
        this.list.push(p); this.byId.set(id, p); this.touch();
        return p;
    }

    /** the base list (as placed: changes left out) */
    placed(): Placed[] {
        return this.list.map(p => { const a = (this.changed.get(p.id) as any)?.base ?? p; return { id: p.id, kind: p.kind, at: [...(a as Placed).at] as V3, yaw: (a as Placed).yaw }; });
    }
    /** what changed since placing */
    changes(): Change[] { return [...this.changed.values()].map(({ base, ...c }: any) => c); }
    /** take another client's changes */
    apply(changes: Change[]) {
        for (const c of changes)
        {
            const p = this.byId.get(c.id);
            if (!p) continue;
            this.note(p);
            if (c.at) p.at = [...c.at];
            if (c.yaw !== undefined) p.yaw = c.yaw;
            if (c.hp !== undefined) p.hp = c.hp;
            if (c.gone) p.gone = true;
            Object.assign(this.changed.get(p.id)!, c);
        }
        this.touch();
    }

    /** a bullet / blow: `damage` hp, broken at 0 */
    hit(p: Prop, damage: number, cause: "hit" | "blast" = "hit") {
        if (p.gone) return;
        this.note(p);
        p.hp = Math.max(0, p.hp - damage);
        const c = this.changed.get(p.id)!;
        c.hp = p.hp;
        if (p.hp <= 0) { p.gone = true; c.gone = true; this.onbreak?.(p, this.kinds[p.kind], cause); }
        this.touch();
    }

    /** a blast: damage falls off with distance (1 at the centre, 0 at `radius`), light props pushed away (`impulse` N s at 1 m) */
    blast(at: V3, radius: number, damage: number, impulse = 600) {
        for (const p of this.list)
        {
            if (p.gone) continue;
            const dx = p.at[0] - at[0], dz = p.at[2] - at[2], d = Math.hypot(dx, p.at[1] - at[1], dz);
            if (d > radius) continue;
            const f = 1 - d / radius;
            this.hit(p, damage * f * f, "blast");
            if (p.gone) continue;
            // slide away (no physics: a shove along the ground, more for light ones)
            const k = this.kinds[p.kind], push = Math.min(3, impulse * f / Math.max(1, k.mass) / Math.max(.5, d)), h = Math.hypot(dx, dz) || 1;
            if (push < .05) continue;
            p.at[0] += dx / h * push; p.at[2] += dz / h * push; p.yaw += (Math.random() - .5) * push;
            Object.assign(this.changed.get(p.id)!, { at: [...p.at], yaw: p.yaw });
            this.touch();
        }
    }

    /** live props' boxes near x / z (the mover's colliders) */
    colliders(x: number, z: number): PropBox[] {
        this.index();
        const out: PropBox[] = [];
        for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++)
            for (const p of this.grid.get(`${Math.floor(x / CELL) + i},${Math.floor(z / CELL) + j}`) ?? []) if (!p.gone) out.push(this.box(p));
        return out;
    }

    box(p: Prop): PropBox {
        const k = this.kinds[p.kind], [sx, sy, sz] = k.size;
        return { kind: "box", prop: p, yaw: p.yaw, surface: k.surface, min: [p.at[0] - sx / 2, p.at[1], p.at[2] - sz / 2], max: [p.at[0] + sx / 2, p.at[1] + sy, p.at[2] + sz / 2] };
    }

    /** nearest live prop along from -> to (t 0..1) */
    cast(from: V3, to: V3): PropHit | null {
        let best: PropHit | null = null;
        const dx = to[0] - from[0], dz = to[2] - from[2];
        // cells the segment's box touches
        this.index();
        const seen = new Set<Prop>();
        const i0 = Math.floor(Math.min(from[0], to[0]) / CELL), i1 = Math.floor(Math.max(from[0], to[0]) / CELL);
        const j0 = Math.floor(Math.min(from[2], to[2]) / CELL), j1 = Math.floor(Math.max(from[2], to[2]) / CELL);
        if ((i1 - i0 + 1) * (j1 - j0 + 1) > 4096) return null;
        for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) for (const p of this.grid.get(`${i},${j}`) ?? [])
        {
            if (p.gone || seen.has(p)) continue;
            seen.add(p);
            const h = slab(this.box(p), from, [dx, to[1] - from[1], dz]);
            if (h && (!best || h.t < best.t)) best = { prop: p, ...h };
        }
        return best;
    }

    /** live props of a kind: [x, y, z, yaw] each (draw them instanced) */
    of(kind: string) { return this.list.filter(p => !p.gone && p.kind === kind).map(p => [p.at[0], p.at[1], p.at[2], p.yaw] as [number, number, number, number]); }

    private note(p: Prop) { if (!this.changed.has(p.id)) this.changed.set(p.id, { id: p.id, base: { at: [...p.at], yaw: p.yaw } } as Change); }
    private touch() { this.dirty = true; this.version++; }
    private index() {
        if (!this.dirty) return;
        this.dirty = false; this.grid.clear();
        for (const p of this.list) if (!p.gone)
        {
            const k = `${Math.floor(p.at[0] / CELL)},${Math.floor(p.at[2] / CELL)}`;
            if (!this.grid.has(k)) this.grid.set(k, []);
            this.grid.get(k)!.push(p);
        }
    }
}

/** segment (from + d t, t 0..1) against a turned box: t, point, normal */
function slab(b: { min: V3; max: V3; yaw: number }, from: V3, d: V3): { t: number; point: V3; normal: V3 } | null {
    const mx = (b.min[0] + b.max[0]) / 2, mz = (b.min[2] + b.max[2]) / 2, co = Math.cos(b.yaw), si = Math.sin(b.yaw);
    // into the box frame (unturned)
    const ox = from[0] - mx, oz = from[2] - mz;
    const o: V3 = [mx + ox * co - oz * si, from[1], mz + ox * si + oz * co], v: V3 = [d[0] * co - d[2] * si, d[1], d[0] * si + d[2] * co];
    let t0 = 0, t1 = 1, axis = -1, sign = 0;
    for (let a = 0; a < 3; a++)
    {
        if (Math.abs(v[a]) < 1e-9) { if (o[a] < b.min[a] || o[a] > b.max[a]) return null; continue; }
        let ta = (b.min[a] - o[a]) / v[a], tb = (b.max[a] - o[a]) / v[a], s = -1;
        if (ta > tb) { [ta, tb] = [tb, ta]; s = 1; }
        if (ta > t0) { t0 = ta; axis = a; sign = s; }
        t1 = Math.min(t1, tb);
        if (t0 > t1) return null;
    }
    const n: V3 = [0, 0, 0];
    if (axis >= 0) n[axis] = sign;
    // normal back to the world
    const normal: V3 = [n[0] * co + n[2] * si, n[1], -n[0] * si + n[2] * co];
    return { t: t0, point: [from[0] + d[0] * t0, from[1] + d[1] * t0, from[2] + d[2] * t0], normal };
}
