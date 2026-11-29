// ---- surroundings: land round the camp model's ground, rolling hills rising to mountains far out ----
// A ring mesh from the camp ground's edge out to `radius`, drawn as terrain (grass low, mountain biome high).
import { simplex, fbm, ridged } from '@polywar/noise';
import { upload } from '@papit/game-mesh';
import { BIOMES } from '@polywar/terrain-material';

const smooth = t => { t = Math.max(0, Math.min(1, t)); return t * t * (3 - 2 * t); };

/**
 * `bounds` [x0, z0, x1, z1] of the camp ground, `edge(x, z)` its height there. Returns `draw(material)`
 * and `height(x, z)` (outside the camp).
 */
export function surroundings(gl, bounds, edge, { radius = 3000, seed = 7, around = 160, out = 48, rock = 140 } = {}) {
    const [x0, z0, x1, z1] = bounds, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, hw = (x1 - x0) / 2, hd = (z1 - z0) / 2;
    const n = simplex(seed);
    /** height `d` m out from the camp edge at x / z, rising from `base` (the edge's height) */
    const lift = (x, z, d, base) => {
        const hills = fbm(n, x / 400, z / 400, { octaves: 4 }) * 25 + 10;
        const peaks = ridged(n, x / 900 + 31, z / 900 - 17, { octaves: 5 }) * 520;
        return base + smooth(d / 250) * hills + smooth((d - 500) / 1400) * peaks;
    };
    // a grid in (angle, step out): inner ring on the camp edge (inset 2 m, a little low so the camp earth wins)
    const rows = [];
    for (let j = 0; j <= out; j++) {
        const t = j / out, row = [];
        for (let i = 0; i < around; i++) {
            const a = i / around * Math.PI * 2, dx = Math.cos(a), dz = Math.sin(a);
            // where the ray leaves the camp's rectangle
            const k = Math.min(hw / Math.max(1e-6, Math.abs(dx)), hd / Math.max(1e-6, Math.abs(dz)));
            const ex = cx + dx * (k - 2), ez = cz + dz * (k - 2);
            const far = Math.max(radius, k + 200), r = (k - 2) + (far - k + 2) * t * t, x = cx + dx * r, z = cz + dz * r;
            row.push([x, j ? lift(x, z, r - k, edge(ex, ez) - .3) : edge(ex, ez) - .3, z]);
        }
        rows.push(row);
    }
    const parts = { low: { p: [], n: [] }, high: { p: [], n: [] } };
    const tri = (a, b, c) => {
        const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
        let N = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
        const l = Math.hypot(...N) || 1; N = N.map(q => q / l);
        if (N[1] < 0) { N = N.map(q => -q); [b, c] = [c, b]; }
        const part = (a[1] + b[1] + c[1]) / 3 > rock || N[1] < .6 ? parts.high : parts.low;
        part.p.push(...a, ...b, ...c); part.n.push(...N, ...N, ...N);
    };
    for (let j = 0; j < out; j++) for (let i = 0; i < around; i++) {
        const i2 = (i + 1) % around, a = rows[j][i], b = rows[j][i2], c = rows[j + 1][i], d = rows[j + 1][i2];
        tri(a, c, b); tri(b, c, d);
    }
    const mesh = q => q.p.length ? upload(gl, { positions: new Float32Array(q.p), normals: new Float32Array(q.n) }) : null;
    const low = mesh(parts.low), high = mesh(parts.high), I = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
    const MOUNTAIN = BIOMES.indexOf('mountain');
    /** ground height at x / z outside the camp (same rule as the mesh, not its triangles) */
    const height = (x, z) => {
        const dx = x - cx, dz = z - cz, r = Math.hypot(dx, dz) || 1e-6, ux = dx / r, uz = dz / r;
        const k = Math.min(hw / Math.max(1e-6, Math.abs(ux)), hd / Math.max(1e-6, Math.abs(uz)));
        const base = edge(cx + ux * (k - 2), cz + uz * (k - 2)) - .3;
        return r <= k ? base : lift(x, z, r - k, base);
    };
    return {
        height, bounds,
        draw(material) {
            if (low) material.drawPart(low, I);
            if (high) material.drawPart(high, I, MOUNTAIN);
        },
    };
}
