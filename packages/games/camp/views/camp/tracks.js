// ---- tank tracks: one link box repeated round each side's wheels (their hull), moved by the drive wheels' turn ----
// No textures: the links ride a little outside the model's own track belt. Drawn instanced (renderer.drawMatrices).
import { MeshBuilder, upload } from '@papit/game-mesh';

// the instance matrix is applied after `model`: the car matrix goes into each link (column major a * b into out at o)
const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
function mul(a, b, out, o) {
    for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) out[o + c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
}
const PITCH = .17, LONG = .13, THICK = .07, LIFT = .1, STRIDE = 20;

/** the belt round one side's wheels (z, y in car space), as a closed loop of points + lengths */
function belt(wheels) {
    const pts = [];
    for (const w of wheels) for (let i = 0; i < 32; i++) { const a = i / 32 * Math.PI * 2, r = w.radius + LIFT; pts.push([w.position[2] + Math.cos(a) * r, w.position[1] + Math.sin(a) * r]); }
    // convex hull (monotone chain)
    pts.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
    const half = list => { const h = []; for (const p of list) { while (h.length > 1 && cross(h[h.length - 2], h[h.length - 1], p) <= 0) h.pop(); h.push(p); } h.pop(); return h; };
    const hull = [...half(pts), ...half(pts.slice().reverse())];
    const at = [0];
    for (let i = 0; i < hull.length; i++) { const a = hull[i], b = hull[(i + 1) % hull.length]; at.push(at[i] + Math.hypot(b[0] - a[0], b[1] - a[1])); }
    return { hull, at, length: at[hull.length] };
}

/** `cars`: camp cars; tanks get links. Call `draw(renderer, c, matrix)` per tank in the car pass. */
export function tankTracks(gl) {
    const mesh = upload(gl, new MeshBuilder().box('#24231f').build());
    const per = new Map();
    function setup(c) {
        const sides = [-1, 1].map(side => {
            const ws = c.spec.wheels.map((w, i) => ({ ...w, i })).filter(w => Math.sign(w.position[0]) === side);
            if (ws.length < 2) return null;
            const b = belt(ws), x = ws.reduce((s, w) => s + w.position[0], 0) / ws.length, width = Math.max(...ws.map(w => w.width ?? .4));
            const drive = ws.find(w => w.drive) ?? ws[0];
            return { ...b, x, width, drive, count: Math.floor(b.length / PITCH) };
        });
        const n = sides.reduce((s, d) => s + (d?.count ?? 0), 0);
        const buffer = gl.createBuffer(), data = new Float32Array(n * STRIDE);
        return { sides, buffer, data, n };
    }
    return {
        draw(renderer, c, matrix) {
            if (c.spec.kind !== 'tank') return;
            let t = per.get(c);
            if (!t) per.set(c, t = setup(c));
            if (!t.n) return;
            let k = 0;
            for (const s of t.sides) {
                if (!s) continue;
                const w = c.car.wheels[s.drive.i], spin = (w.spin ?? 0) * (s.drive.spin ?? s.drive.radius);
                const step = s.length / s.count, shift = ((-spin % step) + step) % step;
                let seg = 0;
                for (let j = 0; j < s.count; j++) {
                    const d = (j * step + shift) % s.length;
                    while (s.at[seg + 1] < d) seg++;
                    while (seg > 0 && s.at[seg] > d) seg--;
                    const a = s.hull[seg], b = s.hull[(seg + 1) % s.hull.length], f = (d - s.at[seg]) / Math.max(1e-6, s.at[seg + 1] - s.at[seg]);
                    const z = a[0] + (b[0] - a[0]) * f, y = a[1] + (b[1] - a[1]) * f;
                    let tz = b[0] - a[0], ty = b[1] - a[1]; const l = Math.hypot(tz, ty) || 1; tz /= l; ty /= l;
                    // columns: x = across (width), y = out of the belt, z = along
                    const o = k * STRIDE, m = t.data;
                    // out of the belt: perpendicular to the tangent in (z, y)
                    mul(matrix, [s.width, 0, 0, 0, 0, -tz * THICK, ty * THICK, 0, 0, ty * LONG, tz * LONG, 0, s.x, y, z, 1], m, o);
                    m[o + 16] = 1; m[o + 17] = 0;
                    k++;
                }
            }
            gl.bindBuffer(gl.ARRAY_BUFFER, t.buffer);
            gl.bufferData(gl.ARRAY_BUFFER, t.data, gl.DYNAMIC_DRAW);
            renderer.drawMatrices(mesh, IDENTITY, t.buffer, 0, k);
        },
    };
}
