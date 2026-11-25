import { Random } from "@papit/random";
import type { Yard, YardInput, YardProp } from "./types";

const V = "props/village/", N = "nature/", F = "buildings/farm/";
const TREES = [1, 2, 3, 4, 5].map(i => `${N}CommonTree_${i}`);
const CLUTTER = { poor: ["barrel", "crate", "sack", "bucket", "woodpile", "log", "hay", "basket"], rich: ["flower-pot", "barrel", "bench", "stone-lantern", "basket"] };

/**
 * Dresses one backyard. Reads the mask (where the yard is), the edge (house walls, ways in) and wealth:
 * - a path from each way in toward the middle (dirt poor, gravel rich), the rest grass
 * - against the walls: clutter (barrels, crates, woodpile poor; flower pots, lanterns rich), benches facing in
 * - the most open spot: a tree (rich: a well or a tree with benches round it); poor: a shed or chicken coop if roomy
 * - washing lines across narrow parts, a lamp at the way in
 */
export function backyard(input: YardInput): Yard {
    const { n, m, mask, edge, cell, x0, z0 } = input, r = new Random(input.seed), rich = input.wealth > .55;
    const at = (i: number, j: number): [number, number] => [x0 + (i + .5) * cell, z0 + (j + .5) * cell];
    const props: YardProp[] = [], paths: Yard["paths"] = [], grass = mask.slice();
    const used = new Uint8Array(n * m);
    const free = (k: number) => mask[k] && !used[k];
    const take = (i: number, j: number, rad = 0) => { for (let b = -rad; b <= rad; b++) for (let a = -rad; a <= rad; a++) { const ii = i + a, jj = j + b; if (ii >= 0 && jj >= 0 && ii < n && jj < m) used[jj * n + ii] = 1; } };
    const put = (asset: string, i: number, j: number, yaw: number, scale = 1, lift = 0) => { const [x, z] = at(i, j); props.push({ asset, x: x + r.float(-.2, .2) * cell, z: z + r.float(-.2, .2) * cell, yaw, scale, lift }); };

    // distance to the yard's edge (cells): open spots are far from everything
    const dist = new Float32Array(n * m).fill(1e9);
    const q: number[] = [];
    for (let k = 0; k < n * m; k++) if (!mask[k]) { dist[k] = 0; q.push(k); }
    for (let h = 0; h < q.length; h++)
    {
        const k = q[h], i = k % n, j = (k / n) | 0;
        for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]])
        {
            const ii = i + a, jj = j + b, kk = jj * n + ii;
            if (ii < 0 || jj < 0 || ii >= n || jj >= m || dist[kk] <= dist[k] + 1) continue;
            dist[kk] = dist[k] + 1; q.push(kk);
        }
    }
    let area = 0, best = -1;
    for (let k = 0; k < n * m; k++) if (mask[k]) { area++; if (best < 0 || dist[k] > dist[best]) best = k; }
    if (!area) return { props, paths, grass };
    const bi = best % n, bj = (best / n) | 0, open = dist[best] * cell;

    // ways in: yard cells next to an entrance cell, one per cluster
    const ins: [number, number, number, number][] = [];
    for (let j = 0; j < m; j++) for (let i = 0; i < n; i++)
    {
        if (!mask[j * n + i]) continue;
        for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]])
        {
            const ii = i + a, jj = j + b;
            if (ii < 0 || jj < 0 || ii >= n || jj >= m || edge[jj * n + ii] !== 3) continue;
            if (ins.some(([x, z]) => Math.abs(x - i) + Math.abs(z - j) < 6)) continue;
            ins.push([i, j, -a, -b]);
        }
    }
    // paths: walk from the way in toward the open middle (greedy over yard cells)
    for (const [i0, j0] of ins.slice(0, 3))
    {
        const line: [number, number][] = [at(i0, j0)];
        let i = i0, j = j0;
        for (let s = 0; s < 60 && Math.abs(i - bi) + Math.abs(j - bj) > 1; s++)
        {
            let nk = -1, nd = Infinity;
            for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]])
            {
                const ii = i + a, jj = j + b;
                if (ii < 0 || jj < 0 || ii >= n || jj >= m || !mask[jj * n + ii]) continue;
                const d = Math.hypot(ii - bi, jj - bj);
                if (d < nd) { nd = d; nk = jj * n + ii; }
            }
            if (nk < 0 || nd >= Math.hypot(i - bi, j - bj)) break;
            i = nk % n; j = (nk / n) | 0;
            line.push(at(i, j)); grass[nk] = 0; used[nk] = 1;
        }
        if (line.length > 1) paths.push({ line, width: rich ? 1.4 : 1.6, paint: rich ? "gravel" : "dirt" });
        take(i0, j0, 1);
        // lamp at the way in
        if (r.chance(rich ? .8 : .4)) { const [a, b] = [i0 + (r.chance(.5) ? 1 : -1), j0]; if (a >= 0 && a < n && free(b * n + a)) { put(V + (rich ? "stone-lantern" : "lantern"), a, b, 0); take(a, b); } }
    }

    // the open middle
    if (open >= 3)
    {
        if (rich && open >= 4 && r.chance(.4)) { put(V + "well", bi, bj, r.float(0, 360)); take(bi, bj, 2); }
        else if (!rich && area * cell * cell > 120 && r.chance(.5)) { put(F + (r.chance(.5) ? "ChickenCoop" : "SmallBarn"), bi, bj, r.int(0, 4) * 90, r.chance(.5) ? .6 : .5); take(bi, bj, 3); }
        else { put(TREES[r.int(0, TREES.length)], bi, bj, r.float(0, 360), r.float(1.2, 1.8)); take(bi, bj, 1); }
        if (rich) for (let k = 0; k < 2; k++) { const a = k * Math.PI + r.float(-.4, .4), i = Math.round(bi + Math.cos(a) * 2.5 / cell), j = Math.round(bj + Math.sin(a) * 2.5 / cell); if (i >= 0 && j >= 0 && i < n && j < m && free(j * n + i)) { put(V + "bench", i, j, Math.atan2(bi - i, bj - j) * 180 / Math.PI); take(i, j); } }
    }
    // against the walls: clutter, not on the paths
    const wall: [number, number, number][] = [];
    for (let j = 0; j < m; j++) for (let i = 0; i < n; i++)
    {
        if (!free(j * n + i)) continue;
        for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]])
        {
            const ii = i + a, jj = j + b;
            if (ii >= 0 && jj >= 0 && ii < n && jj < m && edge[jj * n + ii] === 2) { wall.push([i, j, Math.atan2(-a, -b) * 180 / Math.PI]); break; }
        }
    }
    const clutter = rich ? CLUTTER.rich : CLUTTER.poor, count = Math.min(wall.length, Math.round(area * cell * cell / (rich ? 30 : 14)));
    for (let c = 0; c < count; c++)
    {
        const [i, j, yaw] = wall[r.int(0, wall.length)];
        if (!free(j * n + i)) continue;
        const a = r.pick(clutter)!;
        put(V + a, i, j, a === "bench" ? yaw : r.float(0, 360));
        take(i, j);
        // a group: barrels and crates come in twos and threes
        if (!rich && (a === "barrel" || a === "crate") && r.chance(.6)) for (const [di, dj] of [[1, 0], [0, 1]]) if (i + di < n && j + dj < m && free((j + dj) * n + i + di)) { put(V + a, i + di, j + dj, r.float(0, 360)); take(i + di, j + dj); break; }
    }
    // washing lines: across narrow strips (both sides walls), poor more
    for (let k = 0, lines = 0; k < n * m && lines < (rich ? 1 : 3); k += 7)
    {
        if (!free(k) || dist[k] > 2 || r.chance(.6)) continue;
        const i = k % n, j = (k / n) | 0;
        // the strip runs across the shorter way to the edge
        const across = (dist[k - 1] ?? 0) + (dist[k + 1] ?? 0) < (dist[k - n] ?? 0) + (dist[k + n] ?? 0) ? 90 : 0;
        put(V + "washing-line", i, j, across);
        take(i, j, 1); lines++;
    }
    for (let k = 0; k < n * m; k++) if (used[k] && grass[k] && !mask[k]) grass[k] = 0;
    return { props, paths, grass };
}
