import { Random } from "@papit/random";
import { HEIGHT, RADIUS, name } from "./kit";
import { facing, place } from "./math";
import type { Ground, Line, Placement, Prop, WallKit } from "./types";

/** walls lean with the ground up to this slope (rise / run), steeper runs step */
export const WALL_SHEAR = .14;

export type WallOptions = {
    /** indices of `line` points that get a tower */
    towers: Set<number>;
    /** segment indices (i -> i + 1) that are one gate piece (make them gate length + tower trims) */
    gates: Set<number>;
    closed: boolean;
};
export type Tower = { x: number; z: number; y: number; top: number; piece: string; /** outward, degrees */ yaw: number };

/** length a gate segment needs between two towers of `kit` */
export const gateSpan = (kit: WallKit) => kit.gateLength ? kit.gateLength * kit.scale : kit.length * kit.scale + 2 * .6 * Math.max(...kit.towers.map(t => RADIUS[name(t)] ?? .5)) * kit.scale;

/**
 * Wall along a polyline (castle ring, city wall): pieces stretched to fill each segment exactly,
 * towers on the chosen corners (turned with the wall) hide the joints, walls sink into slopes (set at the lower end).
 * Outside = the outward normal of a counter clockwise ring. Always closed walls, no gaps.
 */
export function walls(line: Line, ground: Ground, kit: WallKit, options: WallOptions, rng: Random) {
    const pieces: Placement[] = [], props: Prop[] = [], towers: Tower[] = [];
    const S = kit.scale, n = line.length, segs = options.closed ? n : n - 1;
    let area = 0;
    for (let i = 0; i < n; i++) { const [ax, az] = line[i], [bx, bz] = line[(i + 1) % n]; area += ax * bz - bx * az; }
    const ccw = area > 0;
    const out = (dx: number, dz: number): [number, number] => ccw ? [dz, -dx] : [-dz, dx];
    const dir = (i: number): [number, number] => { const a = line[i], b = line[(i + 1) % n], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [(b[0] - a[0]) / l, (b[1] - a[1]) / l]; };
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
        const unit = (gate && kit.gateLength ? kit.gateLength : kit.length) * S;
        const count = gate ? 1 : Math.max(1, Math.round(run / unit)), stretch = run / (count * unit);
        const [nx, nz] = out(dx, dz), deg = facing(nx, nz) + kit.face + kit.turn;
        for (let k = 0; k < count; k++)
        {
            const s0 = t0 + k * run / count, s1 = s0 + run / count, sm = (s0 + s1) / 2;
            const x = a[0] + dx * sm, z = a[1] + dz * sm;
            const y0 = ground.height(a[0] + dx * s0, a[1] + dz * s0), y1 = ground.height(a[0] + dx * s1, a[1] + dz * s1), slope = (y1 - y0) / (s1 - s0);
            // gentle: the piece leans with the ground (sheared, uprights stay upright); steep: it steps (set at the lowest point)
            const shear = Math.abs(slope) <= WALL_SHEAR;
            const y = shear ? (y0 + y1) / 2 - .25 : Math.min(y0, y1, ground.height(x, z)) - .2;
            // stretch along the piece's own length axis (x, or z when turned)
            const turned = kit.turn % 180 !== 0, m = turned ? place(x, y, z, deg, S, S, S * stretch) : place(x, y, z, deg, S * stretch, S, S);
            if (shear)
            {
                // the length axis column gets a y part: rise per unit along the wall
                const c = turned ? 8 : 0;
                m[c + 1] = slope * (m[c] * dx + m[c + 2] * dz);
            }
            pieces.push({ piece: gate ? kit.gate : rng.pick(kit.wall)!, matrix: m });
        }
    }
    return { pieces, props, towers };
}
