import type { PieceSpec, Quat, Point3 } from "./types";

export type FenceOptions = {
    from: Point3;
    to: Point3;
    ground: (x: number, z: number) => number;
    /** post height over the ground, m (default 1.1) */
    height?: number;
    /** post spacing, m (default 2) */
    span?: number;
    /** rails per span (default 2) */
    rails?: number;
    post?: number;
    rail?: [number, number];
    data?: { post?: unknown; rail?: unknown };
};

/** A post and rail wood fence as pieces: posts stand in the ground (anchored), rails nailed to their front face. */
export function fence(o: FenceOptions): PieceSpec[] {
    const h = o.height ?? 1.1, post = o.post ?? .1, [rh, rt] = o.rail ?? [.1, .025], n = o.rails ?? 2;
    const dx = o.to[0] - o.from[0], dz = o.to[2] - o.from[2], len = Math.hypot(dx, dz);
    const spans = Math.max(1, Math.round(len / (o.span ?? 2))), yaw = Math.atan2(-dz, dx);
    const q: Quat = [0, Math.sin(yaw / 2), 0, Math.cos(yaw / 2)];
    const ux = dx / len, uz = dz / len, nx = -uz, nz = ux;
    const out: PieceSpec[] = [];
    const tops: Point3[] = [];
    for (let i = 0; i <= spans; i++)
    {
        const x = o.from[0] + dx * i / spans, z = o.from[2] + dz * i / spans, g = o.ground(x, z);
        // a bit in the ground: anchored
        out.push({ at: [x, g + (h - .1) / 2, z], size: [post, h + .1, post], rotation: q, material: "wood", anchored: true, data: o.data?.post });
        tops.push([x, g, z]);
    }
    const off = post / 2 + rt / 2;
    for (let i = 0; i < spans; i++)
    {
        const a = tops[i], b = tops[i + 1];
        const x = (a[0] + b[0]) / 2 + nx * off, z = (a[2] + b[2]) / 2 + nz * off, g = (a[1] + b[1]) / 2;
        const pitch = Math.atan2(b[1] - a[1], len / spans), l = Math.hypot(len / spans, b[1] - a[1]) + post;
        // the rail follows the slope: yaw, then pitch round its own z
        const sy = Math.sin(yaw / 2), cy = Math.cos(yaw / 2), sz = Math.sin(pitch / 2), cz = Math.cos(pitch / 2);
        const qp: Quat = [sy * sz, sy * cz, cy * sz, cy * cz];
        for (let r = 0; r < n; r++)
        {
            const y = g + h * (.35 + .5 * r / Math.max(1, n - 1)) - (n === 1 ? h * .1 : 0);
            out.push({ at: [x, y, z], size: [l, rh, rt], rotation: qp, material: "wood", data: o.data?.rail });
        }
    }
    return out;
}
