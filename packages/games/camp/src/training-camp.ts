import { castBox, castGround, nearest, type Cast, type Hit } from "@polywar/ballistics";
import { Lanes } from "./lanes";
import type { RangeData, Solid, Stand, Target, Point3 } from "./types";

const CELL = 4;
const key = (i: number, j: number) => i * 65536 + j;

/**
 * The shooting range as data: ground height, solid boxes (mover colliders, a grid lookup) and a bullet `cast`
 * (ground + every box, hits carry the surface and the scored target). Drawing the model is the host's: `model` is its url.
 */
/** targets this far out (m) and beyond are steel */
const STEEL_FROM = 200;

export class TrainingCamp {
    readonly solids: Solid[];
    readonly targets: Target[];
    readonly stands: Stand[];
    readonly spawn: Point3;
    /** solids per CELL x CELL column */
    private grid = new Map<number, Solid[]>();
    private targetOf = new Map<string, Target>();

    /** loads `range.json` from `base` (default the package asset `/training-camp/`); the model is `${base}model.glb` */
    static async load(base = "/training-camp/") {
        const data: RangeData = await (await fetch(`${base}range.json`)).json();
        return new TrainingCamp(data, `${base}model.glb`);
    }

    /** where a prop model's glb is (range.json `props`): a global asset (`assets/models/...`) or `props/<name>.glb` next to the model */
    propUrl(name: string) {
        return name.includes("/") ? `/${name}.glb` : this.model.replace(/[^/]*$/, `props/${name}.glb`);
    }

    /** rigged props (range.json `rigged`): drawn one by one in rest pose, `[url, matrices]` (column major, place yaw scale) */
    riggedProps(): [string, Float32Array[]][] {
        return (this.data.rigged ?? []).map(name => [this.propUrl(name), (this.data.props?.[name] ?? []).map(([x, y, z, yaw, k]) => {
            const c = Math.cos(yaw) * k, s = Math.sin(yaw) * k;
            return new Float32Array([c, 0, -s, 0, 0, k, 0, 0, s, 0, c, 0, x, y, z, 1]);
        })]);
    }

    /** the (unrigged) props as instance batches, 8 floats each: x y z scale yaw tint sway _ (`@polywar/scatter` batches fit) */
    propBatches(kind = "prop") {
        const rigged = new Set(this.data.rigged ?? []);
        return Object.entries(this.data.props ?? {}).filter(([model]) => !rigged.has(model)).map(([model, list]) => {
            const data = new Float32Array(list.length * 8);
            list.forEach(([x, y, z, yaw, scale], i) => data.set([x, y, z, scale, yaw, 1, 0, 0], i * 8));
            return { model, kind, data, count: list.length };
        });
    }

    constructor(readonly data: RangeData, readonly model = "") {
        this.solids = data.solids.map(s => ({ kind: "box", ...s }));
        this.lanes = new Lanes(data);
        const riding = new Set(this.lanes.lanes.flatMap(l => l.names));
        this.moving = this.solids.filter(s => riding.has(s.name));
        this.targets = data.targets;
        this.stands = data.stands;
        this.spawn = data.spawn;
        for (const t of this.targets) this.targetOf.set(t.name, t);
        // long range targets are steel plates: hits ring and spark
        for (const sd of this.solids) { const t = this.targetOf.get(sd.name); if (t && t.distance >= STEEL_FROM) sd.surface = "metal"; }
        for (const tri of data.ground)
        {
            const xs = tri.map(p => p[0]), zs = tri.map(p => p[2]);
            for (let i = Math.floor(Math.min(...xs) / CELL); i <= Math.floor(Math.max(...xs) / CELL); i++)
                for (let j = Math.floor(Math.min(...zs) / CELL); j <= Math.floor(Math.max(...zs) / CELL); j++)
                {
                    const k = key(i, j);
                    if (!this.groundGrid.has(k)) this.groundGrid.set(k, []);
                    this.groundGrid.get(k)!.push(tri);
                }
        }
        for (const s of this.solids) if (!riding.has(s.name)) this.file(s);
    }

    private file(s: Solid) {
        for (let i = Math.floor(s.min[0] / CELL); i <= Math.floor(s.max[0] / CELL); i++)
            for (let j = Math.floor(s.min[2] / CELL); j <= Math.floor(s.max[2] / CELL); j++)
            {
                const k = key(i, j);
                if (!this.grid.has(k)) this.grid.set(k, []);
                this.grid.get(k)!.push(s);
            }
    }

    /** add a solid at runtime (a broken prop's pieces) */
    addSolid(s: Solid) {
        this.solids.push(s);
        this.file(s);
    }

    /** take solids out at runtime (a prop that broke: its boxes go, its pieces come in) */
    removeSolids(drop: (s: Solid) => boolean) {
        const gone = new Set(this.solids.filter(drop));
        if (!gone.size) return;
        for (let i = this.solids.length - 1; i >= 0; i--) if (gone.has(this.solids[i])) this.solids.splice(i, 1);
        for (const [k, list] of this.grid)
        {
            const kept = list.filter(s => !gone.has(s));
            if (kept.length !== list.length) this.grid.set(k, kept);
        }
    }

    /** the lane targets (desk buttons slide them between the stops) */
    readonly lanes: Lanes;
    /** solids that ride on a lane carrier: not in the grid, always checked */
    private moving: Solid[];

    /**
     * Slides the lane carriers, their solids and targets along. Per lane that moved: the lane (names to move in the
     * drawn model, `offset` in total), the step `dz` (game z) and its target's box before the step (move marks in it).
     */
    slide(dt: number) {
        return this.lanes.update(dt).map(({ lane, dz }) => {
            const target = this.targetOf.get(`Lane Target.L${lane.lane}`);
            const box = target && { min: [...target.min] as Point3, max: [...target.max] as Point3 };
            for (const s of this.moving) if (lane.names.includes(s.name)) { s.min[2] += dz; s.max[2] += dz; }
            if (target)
            {
                target.min[2] += dz; target.max[2] += dz;
                target.distance = Math.round(-(target.min[2] + target.max[2]) / 2 + 1);
            }
            return { lane, dz, box };
        });
    }

    /** ground triangles per cell (the ground is a big mesh) */
    private groundGrid = new Map<number, [Point3, Point3, Point3][]>();

    /** the ground's height at x / z (highest triangle there, at or under `below`: inside a bunker the floor, not its earth roof), 0 off it */
    /** a host's change to the ground height (craters), added to the model's ground */
    dent?: (x: number, z: number, y: number) => number;

    ground = (x: number, z: number, below = Infinity) => {
        const base = this.groundBase(x, z, below);
        return this.dent ? base + this.dent(x, z, base) : base;
    };

    /** the model's own ground (no dents) */
    groundBase = (x: number, z: number, below = Infinity) => {
        let best = -Infinity;
        for (const [a, b, c] of this.groundGrid.get(key(Math.floor(x / CELL), Math.floor(z / CELL))) ?? [])
        {
            const d = (b[2] - c[2]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[2] - c[2]);
            if (Math.abs(d) < 1e-9) continue;
            const u = ((b[2] - c[2]) * (x - c[0]) + (c[0] - b[0]) * (z - c[2])) / d;
            const v = ((c[2] - a[2]) * (x - c[0]) + (a[0] - c[0]) * (z - c[2])) / d;
            if (u < -1e-6 || v < -1e-6 || u + v > 1 + 1e-6) continue;
            const y = u * a[1] + v * b[1] + (1 - u - v) * c[1];
            if (y <= below + 1e-6) best = Math.max(best, y);
        }
        return best === -Infinity ? 0 : best;
    };

    /** solids near x / z (the mover's `colliders`) */
    colliders = (x: number, z: number): Solid[] => {
        const cell = this.grid.get(key(Math.floor(x / CELL), Math.floor(z / CELL))) ?? [];
        const near = this.moving.filter(s => x > s.min[0] - CELL && x < s.max[0] + CELL && z > s.min[2] - CELL && z < s.max[2] + CELL);
        return near.length ? cell.concat(near) : cell;
    };

    /** solids whose cells the segment's box touches */
    private near(from: Point3, to: Point3) {
        const i0 = Math.floor(Math.min(from[0], to[0]) / CELL), i1 = Math.floor(Math.max(from[0], to[0]) / CELL);
        const j0 = Math.floor(Math.min(from[2], to[2]) / CELL), j1 = Math.floor(Math.max(from[2], to[2]) / CELL);
        if ((i1 - i0 + 1) * (j1 - j0 + 1) > 256) return this.solids;
        const out = new Set<Solid>(this.moving);
        for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) for (const s of this.grid.get(key(i, j)) ?? []) out.add(s);
        return out;
    }

    /** bullets: the ground and every solid; `hit.target` is the scored `Target` when a target's box was hit */
    cast: Cast = nearest(
        (from, to) => castGround(this.ground, from, to, 1.5, "dirt"),
        (from, to) => {
            let best: Hit | null = null;
            for (const s of this.near(from, to))
            {
                const hit = castBox(s.min, s.max, from, to);
                if (!hit || (best && hit.t >= best.t)) continue;
                hit.surface = s.surface;
                hit.target = this.targetOf.get(s.name);
                hit.solid = s.name;
                best = hit;
            }
            return best;
        },
    );

    /** what a case lands on at a point: the box under it, else the ground */
    surface = ([x, y, z]: Point3) => {
        const s = this.colliders(x, z).find(s => x >= s.min[0] - .05 && x <= s.max[0] + .05 && z >= s.min[2] - .05 && z <= s.max[2] + .05 && y >= s.max[1] - .1 && y <= s.max[1] + .3);
        return s ? (s.surface === "flesh" ? "dirt" : s.surface) : "stone";
    };

    /** the nearest stand within `reach` of x / z, or -1 */
    standNear(x: number, z: number, reach = 1.6) {
        let best = -1, d = reach;
        this.stands.forEach((s, i) => { const e = Math.hypot(s.at[0] - x, s.at[2] - z); if (e < d) { d = e; best = i; } });
        return best;
    }
}
