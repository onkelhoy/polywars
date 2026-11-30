import { Roads, TUNNEL_HEIGHT } from "./roads";
import type { Ground, Network, RoadsOptions, Site, Span } from "./types";

/** bank slope beside a road (rise / run, tan 35°) and how far out a bank may reach (metres past the road edge) */
export const BANK = { slope: .7, reach: 30 };

/**
 * Lays the network into a ground grid (in place): across each road (not on bridges / in tunnels) the ground goes to
 * the bed height under half the width + a cell, beside it banks: the ground stays within `BANK.slope` of the bed per
 * metre out (cut / fill banks at most 35°, never vertical; up to `BANK.reach` m out). Where two roads' banks disagree
 * the middle. Returns `hard` (n², 0..1): where erosion should leave the ground alone.
 */
export function carve(roads: Roads, g: Ground): Float32Array {
    const water = g.water;
    const { n, size, height } = g, cell = size / (n - 1), weight = new Float32Array(n * n);
    const lo = new Float32Array(n * n).fill(-Infinity), hi = new Float32Array(n * n).fill(Infinity), nd = new Float32Array(n * n).fill(Infinity), nb = new Float32Array(n * n), nr = new Float32Array(n * n);
    for (const r of roads.network.roads)
    {
        const c = roads.o.classes[r.class], inner = c.width / 2 + cell * .5, soft = inner + c.shoulder + cell * 1.5, outer = inner + BANK.reach;
        const ground = (s: number) => r.spans.some(p => p.kind === "ground" && s >= p.from && s < p.to);
        for (let s = 0; s < r.points.length - 1; s++)
        {
            if (!ground(s)) continue;
            const [ax, ay, az] = r.points[s], [bx, by, bz] = r.points[s + 1], dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz || 1;
            const i0 = Math.max(0, Math.floor((Math.min(ax, bx) - outer + size / 2) / cell)), i1 = Math.min(n - 1, Math.ceil((Math.max(ax, bx) + outer + size / 2) / cell));
            const j0 = Math.max(0, Math.floor((Math.min(az, bz) - outer + size / 2) / cell)), j1 = Math.min(n - 1, Math.ceil((Math.max(az, bz) + outer + size / 2) / cell));
            for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++)
            {
                const x = i * cell - size / 2, z = j * cell - size / 2, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2));
                const d = Math.hypot(x - ax - dx * t, z - az - dz * t);
                if (d >= outer) continue;
                const k = j * n + i, bed = ay + (by - ay) * t, room = Math.max(0, d - inner) * BANK.slope;
                if (bed - room > lo[k]) lo[k] = bed - room;
                if (bed + room < hi[k]) hi[k] = bed + room;
                if (d < nd[k]) { nd[k] = d; nb[k] = bed; nr[k] = room; }
                if (d < soft) { const f = d <= inner ? 1 : 1 - (d - inner) / (soft - inner), w = f * f * (3 - 2 * f); if (w > weight[k]) weight[k] = w; }
            }
        }
    }
    // never into lakes / rivers / sea, and never cuts a lake's rim: the nodes beside a lake (8 neighbours) stay (water keeps its bank)
    const rim = (k: number) => {
        if (!water) return false;
        const i = k % n, j = (k / n) | 0;
        for (let b = Math.max(0, j - 1); b <= Math.min(n - 1, j + 1); b++) for (let a = Math.max(0, i - 1); a <= Math.min(n - 1, i + 1); a++) if (water[b * n + a] === 2) return true;
        return false;
    };
    for (let k = 0; k < n * n; k++)
    {
        if (lo[k] === -Infinity || water?.[k]) continue;
        // banks of two ways disagree (one passes over / beside the other at another height): the nearer way's bank holds
        const h = height[k];
        const want = lo[k] > hi[k] ? Math.min(nb[k] + nr[k], Math.max(nb[k] - nr[k], h)) : Math.min(hi[k], Math.max(lo[k], h));
        if (want < h && rim(k)) continue;
        height[k] = want;
    }
    return weight;
}

type Wet = { n: number; cell: number; size: number; height: Float32Array; water: Uint8Array; surface: Float32Array; seaLevel: number };

/**
 * After lakes and rivers exist: ground stretches over water become bridges (a little past the banks), held at least
 * `clearance` m over the water surface.
 */
export function bridgeWater(network: Network, g: Wet, clearance = 2, maxLength = 60) {
    const { n, size } = g, node = (x: number, z: number) => Math.round((z / size + .5) * (n - 1)) * n + Math.round((x / size + .5) * (n - 1));
    for (const r of network.roads)
    {
        const wet = r.points.map(p => { const k = node(p[0], p[2]); return k >= 0 && k < n * n && g.water[k] > 0 && g.water[k] !== 1 ? k : -1; });
        if (!wet.some(k => k >= 0)) continue;
        const spans: Span[] = [];
        for (const s of r.spans)
        {
            if (s.kind !== "ground") { spans.push(s); continue; }
            let i = s.from;
            while (i <= s.to)
            {
                if (wet[i] < 0) { let e = i; while (e + 1 <= s.to && wet[e + 1] < 0) e++; spans.push({ kind: "ground", from: i, to: e }); i = e + 1; continue; }
                let e = i; while (e + 1 <= s.to && wet[e + 1] >= 0) e++;
                // only short straight crossings become bridges (routing on the final water leaves just narrow misses)
                const len = Math.hypot(r.points[e][0] - r.points[i][0], r.points[e][2] - r.points[i][2]);
                if (len > maxLength) { spans.push({ kind: "ground", from: i, to: e }); i = e + 1; continue; }
                const a = Math.max(s.from, i - 2), b = Math.min(s.to, e + 2);
                // fold into the ground stretch before
                const last = spans[spans.length - 1];
                if (last && last.kind === "ground" && last.to >= a) last.to = a;
                let top = -Infinity;
                for (let q = i; q <= e; q++) top = Math.max(top, g.surface[wet[q]] + clearance);
                for (let q = a + 1; q < b; q++) r.points[q][1] = Math.max(r.points[q][1], top);
                spans.push({ kind: "bridge", from: a, to: b });
                i = b + 1;
                if (i <= s.to) spans.push({ kind: "ground", from: b, to: b });
            }
        }
        r.spans = spans.filter(s => s.to > s.from || s.kind === "ground").reduce<Span[]>((out, s) => {
            const p = out[out.length - 1];
            if (p && p.kind === s.kind && p.to >= s.from) p.to = Math.max(p.to, s.to); else out.push({ ...s });
            return out;
        }, []).filter(s => s.to > s.from);
    }
}

export type RoadHooks = {
    key: string;
    features: (raw: Ground & { cities: { x: number; z: number; y: number; radius: number; score: number }[] }) => void;
    fix: (data: Wet) => void;
    /** the latest built roads and the sites they connect */
    roads?: Roads;
    sites: Site[];
    /** a later hook (after towns / farms press the ground): ground way beds follow what the press moved (`regrade`) */
    follow: { key: string; fix: (data: { n: number; size: number; height: Float32Array }) => void };
    /** the ground right after carving (what `follow` compares with) */
    carved?: Float32Array;
    /** the ground right before carving (`follow` puts it back under pruned ways) */
    uncarved?: Float32Array;
    /** set by the caller: is something built on this site after all (a farm / town laid there)? `follow` prunes ways to empty ones */
    built?: (site: Site) => boolean;
};

/**
 * Small ways (lane, path) that lead nowhere go: an end at a junction nothing else meets and no built site, or at a site
 * left empty (`built` false). Repeats till none (a path to a pruned lane's end goes too). Road ids stay their index.
 */
export function prune(network: Network, sites: Site[], built: (site: Site) => boolean, classes = ["lane", "path"]) {
    const byId = new Map(sites.map(s => [s.id, s])), J = new Map(network.junctions.map(j => [j.id, j]));
    let roads = network.roads;
    for (let pass = 0; pass < 8; pass++)
    {
        const degree = new Map<number, number>();
        for (const r of roads) for (const j of [r.from, r.to]) degree.set(j, (degree.get(j) ?? 0) + 1);
        const dead = (id: number) => {
            const j = J.get(id), site = j?.site !== undefined ? byId.get(j.site) : undefined;
            return site ? !built(site) : degree.get(id) === 1;
        };
        const keep = roads.filter(r => !classes.includes(r.class) || (!dead(r.from) && !dead(r.to)));
        if (keep.length === roads.length) break;
        roads = keep;
    }
    if (roads.length === network.roads.length) return [];
    const gone = network.roads.filter(r => !roads.includes(r));
    const ids = new Map(roads.map((r, i) => [r.id, i]));
    for (const r of roads) r.id = ids.get(r.id)!;
    for (const j of network.junctions) j.roads = j.roads.filter(a => ids.has(a.road)).map(a => ({ ...a, road: ids.get(a.road)! }));
    network.roads = roads;
    return gone;
}

/** pruned ways leave no trace: the carve under them (within `reach` m) undone where nothing pressed the ground since; ground near kept ways untouched */
export function uncarve(gone: Network["roads"], kept: Network["roads"], g: { n: number; size: number; height: Float32Array }, before: Float32Array, carved: Float32Array, reach = 6) {
    const { n, size, height } = g, cell = size / (n - 1);
    const near = (r: Network["roads"][number], x: number, z: number, R: number) => { for (let i = 1; i < r.points.length; i++) { const a = r.points[i - 1], b = r.points[i], L2 = (b[0] - a[0]) ** 2 + (b[2] - a[2]) ** 2 || 1, t = Math.max(0, Math.min(1, ((x - a[0]) * (b[0] - a[0]) + (z - a[2]) * (b[2] - a[2])) / L2)); if (Math.hypot(a[0] + (b[0] - a[0]) * t - x, a[2] + (b[2] - a[2]) * t - z) < R) return true; } return false; };
    const done = new Set<number>();
    for (const r of gone) for (const p of r.points)
    {
        const R = reach + r.width / 2, i0 = Math.max(0, Math.floor((p[0] - R + size / 2) / cell)), i1 = Math.min(n - 1, Math.ceil((p[0] + R + size / 2) / cell));
        const j0 = Math.max(0, Math.floor((p[2] - R + size / 2) / cell)), j1 = Math.min(n - 1, Math.ceil((p[2] + R + size / 2) / cell));
        for (let j = j0; j <= j1; j++) for (let k = i0; k <= i1; k++)
        {
            const q = j * n + k;
            if (done.has(q)) continue;
            done.add(q);
            const x = k * cell - size / 2, z = j * cell - size / 2;
            if (!near(r, x, z, R) || kept.some(o => near(o, x, z, o.width / 2 + reach + 4))) continue;
            if (Math.abs(height[q] - carved[q]) < .05) height[q] = before[q];
        }
    }
}

/**
 * Ground way beds follow later edits of the ground (towns, farms pressed in after the roads): each point off bridges /
 * tunnels moves by what the ground under it moved since `before` (bilinear), so no slab floats over a lowered town.
 */
export function regrade(network: Network, g: { n: number; size: number; height: Float32Array }, before: Float32Array) {
    const { n, size, height } = g, cell = size / (n - 1);
    const moved = (x: number, z: number) => {
        const fx = Math.max(0, Math.min(n - 1.001, (x + size / 2) / cell)), fz = Math.max(0, Math.min(n - 1.001, (z + size / 2) / cell));
        const i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j, k = j * n + i, d = (q: number) => height[q] - before[q];
        return (d(k) * (1 - u) + d(k + 1) * u) * (1 - v) + (d(k + n) * (1 - u) + d(k + n + 1) * u) * v;
    };
    for (const r of network.roads)
    {
        if (r.class === "rail") continue;
        const fixed = new Set<number>();
        for (const s of r.spans) if (s.kind !== "ground") for (let i = s.from; i <= s.to; i++) fixed.add(i);
        for (let i = 0; i < r.points.length; i++) if (!fixed.has(i)) { const p = r.points[i], m = moved(p[0], p[2]); if (Math.abs(m) > .05) p[1] += m; }
    }
}

/**
 * Rail keeps its graded bed: ground over the bed (natural or pressed by towns / farms) is cut down to it near the
 * track (within `reach` m), so the track is never lifted onto it (no steep rail).
 */
export function holdRail(network: Network, g: { n: number; size: number; height: Float32Array }, before: Float32Array, reach = 4) {
    const { n, size, height } = g, cell = size / (n - 1);
    for (const r of network.roads)
    {
        if (r.class !== "rail") continue;
        const fixed = new Set<number>();
        for (const s of r.spans) if (s.kind !== "ground") for (let i = s.from; i <= s.to; i++) fixed.add(i);
        for (let i = 1; i < r.points.length; i++)
        {
            if (fixed.has(i) || fixed.has(i - 1)) continue;
            const a = r.points[i - 1], b = r.points[i], L = Math.hypot(b[0] - a[0], b[2] - a[2]) || 1;
            const R = reach + r.width / 2;
            const i0 = Math.max(0, Math.floor((Math.min(a[0], b[0]) - R + size / 2) / cell)), i1 = Math.min(n - 1, Math.ceil((Math.max(a[0], b[0]) + R + size / 2) / cell));
            const j0 = Math.max(0, Math.floor((Math.min(a[2], b[2]) - R + size / 2) / cell)), j1 = Math.min(n - 1, Math.ceil((Math.max(a[2], b[2]) + R + size / 2) / cell));
            for (let j = j0; j <= j1; j++) for (let k = i0; k <= i1; k++)
            {
                const x = k * cell - size / 2, z = j * cell - size / 2;
                const t = Math.max(0, Math.min(1, ((x - a[0]) * (b[0] - a[0]) + (z - a[2]) * (b[2] - a[2])) / (L * L)));
                if (Math.hypot(a[0] + (b[0] - a[0]) * t - x, a[2] + (b[2] - a[2]) * t - z) > R) continue;
                const q = j * n + k, bed = a[1] + (b[1] - a[1]) * t;
                if (height[q] > bed + .05) height[q] = bed;
            }
        }
    }
}

/**
 * Terrain hooks (`@polywar/terrain` `TerrainHooks`): on the raw map pick sites (`sitesOf`); after erosion, lakes and
 * rivers build the network on the final ground + water (so it never runs along a river or into a lake, crossings are
 * straight bridges), carve it, bridge leftover narrow water. `key` = these options (+ `extraKey`).
 */
export function roadHooks(sitesOf: (raw: Ground & { cities: any[] }) => Site[], options: Partial<RoadsOptions> = {}, extraKey = ""): RoadHooks {
    const h: RoadHooks = {
        key: JSON.stringify(options) + extraKey,
        sites: [],
        follow: { key: "", fix: data => { const gone = h.roads && h.built ? prune(h.roads.network, h.sites, h.built) : []; if (h.roads && h.carved && h.carved.length === data.height.length) { if (gone.length && h.uncarved) uncarve(gone, h.roads.network.roads, data, h.uncarved, h.carved); regrade(h.roads.network, data, h.carved); holdRail(h.roads.network, data, h.carved); h.roads.load(h.roads.network); } } },
        features: raw => { h.sites = sitesOf(raw); },
        fix: data => {
            const g = { ...data, water: data.water.map(w => w === 2 || w === 3 || w === 1 ? w : 0) };
            h.roads = new Roads(g, options);
            h.roads.build(h.sites);
            h.uncarved = data.height.slice();
            carve(h.roads, g);
            bridgeWater(h.roads.network, data);
            tunnelHoles(h.roads.network, data);
            h.roads.load(h.roads.network);
            h.carved = data.height.slice();
        },
    };
    return h;
}

/** metres from (x, z) to the nearest road edge (<= 0 on the road); `far` when none within it */
export const roadEdge = (roads: Roads, far = 30) => {
    // most of the map is far from any road: per 8 m cell, remembered when even its corners can't be within reach
    // (nearest from the centre > reach + half the diagonal + the widest road): then `far` at once (exact)
    const C = 8, half = C * Math.SQRT1_2, wide = Math.max(0, ...roads.network.roads.map(r => r.width / 2)), farCells = new Map<number, boolean>();
    return (x: number, z: number) => {
        const i = Math.floor(x / C), j = Math.floor(z / C), key = (j + 32768) * 65536 + i + 32768;
        let isFar = farCells.get(key);
        if (isFar === undefined) { isFar = !roads.nearest((i + .5) * C, (j + .5) * C, far + half + wide); farCells.set(key, isFar); }
        if (isFar) return far;
        const r = roads.nearest(x, z, far);
        return r ? r.distance - r.road.width / 2 : far;
    };
};


/**
 * Ground around tunnels (after erosion, in place): over the whole tube the ground is raised to cover it (`cover` m over
 * the vault, nothing pokes in), in front of each mouth it is cut to road level (forecourt), and the nodes right behind
 * each face become holes in the drawn terrain (`data.holes`: the terrain drops every triangle touching one), the ground
 * around them sits at the portal hood's top (`TUNNEL_HEIGHT` + `cover`): the hood covers the opening, the ground meets it.
 */
export function tunnelHoles(network: Network, g: { n: number; size: number; height: Float32Array; water?: Uint8Array; holes?: Uint8Array }, cover = 2) {
    const { n, size } = g, cell = size / (n - 1), node = (x: number) => (x / size + .5) * (n - 1);
    const holes = (g.holes ??= new Uint8Array(n * n));
    for (const r of network.roads) for (const s of r.spans)
    {
        if (s.kind !== "tunnel" || s.to - s.from < 1) continue;
        const P = r.points.slice(s.from, s.to + 1), top = TUNNEL_HEIGHT[r.class] ?? 6;
        // half widths: the tube (portal opening + wall), the face wall
        const tube = Math.max(r.width + 2, 6) / 2 + 1, face = tube + 1.5, raise = tube + cell * 2;
        // along-length of each point
        const at = [0];
        for (let i = 1; i < P.length; i++) at.push(at[i - 1] + Math.hypot(P[i][0] - P[i - 1][0], P[i][2] - P[i - 1][2]));
        const L = at[at.length - 1];
        // raise over the tube: nearest segment, along + across
        for (let i = 0; i < P.length - 1; i++)
        {
            const [ax, ay, az] = P[i], [bx, by, bz] = P[i + 1], dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz || 1;
            const i0 = Math.max(0, Math.floor(node(Math.min(ax, bx) - raise))), i1 = Math.min(n - 1, Math.ceil(node(Math.max(ax, bx) + raise)));
            const j0 = Math.max(0, Math.floor(node(Math.min(az, bz) - raise))), j1 = Math.min(n - 1, Math.ceil(node(Math.max(az, bz) + raise)));
            for (let j = j0; j <= j1; j++) for (let q = i0; q <= i1; q++)
            {
                const x = q * cell - size / 2, z = j * cell - size / 2, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2));
                const d = Math.hypot(x - ax - dx * t, z - az - dz * t), along = at[i] + (at[i + 1] - at[i]) * t, k = j * n + q;
                if (d > raise || along < cell * .5 || along > L - cell * .5 || g.water?.[k]) continue;
                const need = ay + (by - ay) * t + top + cover, w = d <= tube + cell * .5 ? 1 : 1 - (d - tube - cell * .5) / (raise - tube - cell * .5);
                if (g.height[k] < need) g.height[k] += (need - g.height[k]) * w;
            }
        }
        // each mouth out in the open (not an end meeting another tunnel underground): forecourt cut in front, holes behind the face
        for (const [a, b] of [[P[0], P[1]], [P[P.length - 1], P[P.length - 2]]])
        {
            if (!isMouth(network.roads, r, a)) continue;
            const l = Math.hypot(b[0] - a[0], b[2] - a[2]) || 1, ux = (b[0] - a[0]) / l, uz = (b[2] - a[2]) / l;
            const r0 = Math.ceil((face + cell * 6) / cell), ci = Math.round(node(a[0])), cj = Math.round(node(a[2]));
            for (let j = cj - r0; j <= cj + r0; j++) for (let q = ci - r0; q <= ci + r0; q++)
            {
                if (q < 0 || j < 0 || q >= n || j >= n) continue;
                const x = q * cell - size / 2 - a[0], z = j * cell - size / 2 - a[2], d = x * ux + z * uz, across = Math.abs(-x * uz + z * ux), k = j * n + q;
                if (g.water?.[k]) continue;
                // hole nodes at road level: the ground in front (what the approach road reads) stays low up to the face
                if (d >= -.01 && d <= cell * 1.2 && across <= Math.max(tube - .5, face - cell)) { holes[k] = 1; g.height[k] = a[1] - .3; }
                // right behind the face: exactly the portal hood's top, so the ground meets it
                // first row behind the face still at road level (the climb happens behind the face wall, never in front)
                else if (d >= -.01 && d < cell && across <= face + cell) g.height[k] = Math.min(g.height[k], a[1] - .3);
                else if (d >= cell && d <= cell * 2.2 && across <= face + cell) g.height[k] = a[1] + top + cover;
                // forecourt: flat at road level in front of the face, banks rising 1:1 beside and ahead (a cutting, no cliff)
                else if (d < 0 && d > -cell * 5 && across <= face + cell * 5) g.height[k] = Math.min(g.height[k], a[1] - .3 + Math.max(0, across - face) + Math.max(0, -d - cell * 2));
            }
        }
    }
}

/**
 * A tunnel end `p` of road `r` is a real mouth (out in the open) unless another way's tunnel also ends right there
 * (the tunnel goes on underground through a junction).
 */
export function isMouth(roads: { points: number[][]; spans: Span[] }[], r: { points: number[][] }, p: number[]) {
    for (const o of roads)
    {
        if (o === r) continue;
        for (const s of o.spans) if (s.kind === "tunnel") for (const i of [s.from, s.to])
        {
            const q = o.points[i];
            if (q && Math.hypot(q[0] - p[0], q[2] - p[2]) < .5) return false;
        }
    }
    return true;
}
