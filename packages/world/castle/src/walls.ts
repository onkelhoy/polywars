import { Random } from "@papit/random";
import { HEIGHT, RADIUS, name } from "./kit";
import { facing, place } from "./math";
import type { Ground, Line, Placement, WallKit } from "./types";

export type WallOptions = {
    /** indices of `line` points that get a tower */
    towers: Set<number>;
    /** segment indices (i -> i + 1) with a gate in the middle */
    gates: Set<number>;
    closed: boolean;
};
export type Tower = { x: number; z: number; y: number; top: number; piece: string };

/**
 * Wall along a polyline (castle ring, city wall): pieces stretched to fill each segment exactly,
 * towers on the chosen corners hide the joints, walls sink into slopes (set at the lower end).
 * Outside = the left of the walking direction for a counter clockwise ring (outward normal).
 */
export function walls(line: Line, ground: Ground, kit: WallKit, options: WallOptions, rng: Random) {
    const pieces: Placement[] = [], towers: Tower[] = [];
    const S = kit.scale, n = line.length, segs = options.closed ? n : n - 1;
    let area = 0;
    for (let i = 0; i < n; i++) { const [ax, az] = line[i], [bx, bz] = line[(i + 1) % n]; area += ax * bz - bx * az; }
    const ccw = area > 0;
    const radius: number[] = line.map((_, i) => 0);
    for (const i of options.towers)
    {
        const [x, z] = line[i], piece = rng.pick(kit.towers)!;
        let y = Infinity;
        for (const [ox, oz] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) y = Math.min(y, ground.height(x + ox * 1.5, z + oz * 1.5));
        y -= .3;
        radius[i] = (RADIUS[name(piece)] ?? .5) * S;
        pieces.push({ piece, matrix: place(x, y, z, rng.int(0, 4) * 90 + rng.float(-8, 8), S) });
        towers.push({ x, z, y, top: y + (HEIGHT[name(piece)] ?? 3) * S, piece });
    }
    for (let i = 0; i < segs; i++)
    {
        const a = line[i], b = line[(i + 1) % n];
        const len = Math.hypot(b[0] - a[0], b[1] - a[1]), dx = (b[0] - a[0]) / len, dz = (b[1] - a[1]) / len;
        // trim into towers, overlap at plain joints
        const t0 = radius[i] ? radius[i] * .6 : -.25, t1 = radius[(i + 1) % n] ? radius[(i + 1) % n] * .6 : -.25;
        const run = len - t0 - t1;
        if (run <= .5) continue;
        const count = Math.max(1, Math.round(run / (kit.length * S))), stretch = run / (count * kit.length * S);
        const nx = ccw ? dz : -dz, nz = ccw ? -dx : dx, deg = facing(nx, nz) + kit.face;
        const gateAt = options.gates.has(i) ? Math.floor(count / 2) : -1;
        for (let k = 0; k < count; k++)
        {
            const s0 = t0 + k * run / count, s1 = s0 + run / count, sm = (s0 + s1) / 2;
            const x = a[0] + dx * sm, z = a[1] + dz * sm;
            const y = Math.min(ground.height(a[0] + dx * s0, a[1] + dz * s0), ground.height(a[0] + dx * s1, a[1] + dz * s1), ground.height(x, z)) - .2;
            if (k !== gateAt && kit.gaps && rng.chance(kit.gaps))
            {
                if (kit.rubble.length) pieces.push({ piece: rng.pick(kit.rubble)!, matrix: place(x, ground.height(x, z), z, rng.float(0, 360), S * .5) });
                continue;
            }
            pieces.push({ piece: k === gateAt ? kit.gate : rng.pick(kit.wall)!, matrix: place(x, y, z, deg, S * stretch, S, S) });
        }
    }
    return { pieces, towers };
}
