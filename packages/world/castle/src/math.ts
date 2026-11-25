/** column-major translate * rotateY(deg) * scale; rotateY turns local +Z toward (sin, cos) */
export function place(x: number, y: number, z: number, deg = 0, sx = 1, sy = sx, sz = sx) {
    const r = deg * Math.PI / 180, c = Math.cos(r), s = Math.sin(r);
    return [c * sx, 0, -s * sx, 0, 0, sy, 0, 0, s * sz, 0, c * sz, 0, x, y, z, 1];
}
/** a * b, column-major */
export function mul(a: ArrayLike<number>, b: ArrayLike<number>) {
    const o = new Array(16).fill(0);
    for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k];
    return o;
}
/** degrees that turn local +Z to face (dx, dz) */
export const facing = (dx: number, dz: number) => Math.atan2(dx, dz) * 180 / Math.PI;

export function inside(poly: [number, number][], x: number, z: number) {
    let hit = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++)
    {
        const [xi, zi] = poly[i], [xj, zj] = poly[j];
        if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) hit = !hit;
    }
    return hit;
}
/** distance from (x, z) to a closed polyline */
export function distance(poly: [number, number][], x: number, z: number) {
    let best = Infinity;
    for (let i = 0; i < poly.length; i++)
    {
        const [ax, az] = poly[i], [bx, bz] = poly[(i + 1) % poly.length];
        const ex = bx - ax, ez = bz - az, t = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / (ex * ex + ez * ez || 1)));
        best = Math.min(best, Math.hypot(ax + ex * t - x, az + ez * t - z));
    }
    return best;
}
