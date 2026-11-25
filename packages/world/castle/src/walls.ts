import { Random } from "@papit/random";
import { HEIGHT, RADIUS, name } from "./kit";
import { facing, place } from "./math";
import type { Ground, Line, Placement, Prop, WallKit } from "./types";

export type WallOptions = {
    /** indices of `line` points that get a tower */
    towers: Set<number>;
    /** segment indices (i -> i + 1) that are one gate piece (make them gate length + tower trims) */
    gates: Set<number>;
    closed: boolean;
    /** rock heaps at the outer foot of towers, 0..1 chance */
    heaps?: number;
};
export type Tower = { x: number; z: number; y: number; top: number; piece: string; /** outward, degrees */ yaw: number };

/** length a gate segment needs between two towers of `kit` */
export const gateSpan = (kit: WallKit) => kit.length * kit.scale + 2 * .6 * Math.max(...kit.towers.map(t => RADIUS[name(t)] ?? .5)) * kit.scale;

/**
 * Wall along a polyline (castle ring, city wall): pieces stretched to fill each segment exactly,
 * towers on the chosen corners (turned with the wall) hide the joints, walls sink into slopes (set at the lower end).
 * Outside = the outward normal of a counter clockwise ring. Rubble (ruin gaps, tower feet) comes back as props.
 */
export function walls(line: Line, ground: Ground, kit: WallKit, options: WallOptions, rng: Random) {
    const pieces: Placement[] = [], props: Prop[] = [], towers: Tower[] = [];
    const S = kit.scale, n = line.length, segs = options.closed ? n : n - 1;
    let area = 0;
    for (let i = 0; i < n; i++) { const [ax, az] = line[i], [bx, bz] = line[(i + 1) % n]; area += ax * bz - bx * az; }
    const ccw = area > 0;
    const out = (dx: number, dz: number): [number, number] => ccw ? [dz, -dx] : [-dz, dx];
    const dir = (i: number): [number, number] => { const a = line[i], b = line[(i + 1) % n], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [(b[0] - a[0]) / l, (b[1] - a[1]) / l]; };
    const heap = (x: number, z: number, nx: number, nz: number, count: number, size: number) => {
        for (let k = 0; k < count; k++)
        {
            const px = x + nx * rng.float(0, 2) + rng.float(-1.5, 1.5), pz = z + nz * rng.float(0, 2) + rng.float(-1.5, 1.5);
            props.push({ asset: rng.pick(kit.rubble)!, x: px, y: ground.height(px, pz) - .3, z: pz, yaw: rng.float(0, 360), scale: size * rng.float(.6, 1.3) });
        }
    };
    const radius: number[] = line.map(() => 0);
    for (const i of options.towers)
    {
        const [x, z] = line[i], piece = rng.pick(kit.towers)!;
        // the wall direction through this corner: mean of both segments
        const a = dir((i + n - 1) % n), b = dir(i);
        const [nx, nz] = out(a[0] + b[0], a[1] + b[1]), nl = Math.hypot(nx, nz) || 1;
        let y = Infinity;
        for (const [ox, oz] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) y = Math.min(y, ground.height(x + ox * 1.5, z + oz * 1.5));
        y -= .3;
        radius[i] = (RADIUS[name(piece)] ?? .5) * S;
        const yaw = facing(nx / nl, nz / nl);
        pieces.push({ piece, matrix: place(x, y, z, yaw + kit.face, S) });
        towers.push({ x, z, y, top: y + (HEIGHT[name(piece)] ?? 3) * S, piece, yaw });
        if (options.heaps && rng.chance(options.heaps)) heap(x + nx / nl * radius[i], z + nz / nl * radius[i], nx / nl, nz / nl, rng.int(2, 5), rng.float(1.2, 2.4));
    }
    for (let i = 0; i < segs; i++)
    {
        const a = line[i], b = line[(i + 1) % n];
        const len = Math.hypot(b[0] - a[0], b[1] - a[1]), [dx, dz] = dir(i);
        // trim into towers, overlap at plain joints
        const t0 = radius[i] ? radius[i] * .6 : -.25, t1 = radius[(i + 1) % n] ? radius[(i + 1) % n] * .6 : -.25;
        const run = len - t0 - t1;
        if (run <= .5) continue;
        const gate = options.gates.has(i);
        const count = gate ? 1 : Math.max(1, Math.round(run / (kit.length * S))), stretch = run / (count * kit.length * S);
        const [nx, nz] = out(dx, dz), deg = facing(nx, nz) + kit.face;
        for (let k = 0; k < count; k++)
        {
            const s0 = t0 + k * run / count, s1 = s0 + run / count, sm = (s0 + s1) / 2;
            const x = a[0] + dx * sm, z = a[1] + dz * sm;
            const y = Math.min(ground.height(a[0] + dx * s0, a[1] + dz * s0), ground.height(a[0] + dx * s1, a[1] + dz * s1), ground.height(x, z)) - .2;
            if (!gate && kit.gaps && rng.chance(kit.gaps))
            {
                heap(x, z, nx, nz, rng.int(4, 8), rng.float(1.5, 3));
                continue;
            }
            pieces.push({ piece: gate ? kit.gate : rng.pick(kit.wall)!, matrix: place(x, y, z, deg, S * stretch, S, S) });
        }
    }
    return { pieces, props, towers };
}
