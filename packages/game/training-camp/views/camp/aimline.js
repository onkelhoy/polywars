// Dev: a dashed line from the muzzle along the round's flight (gravity + drag) to where it lands.
import { MeshBuilder, upload } from '@papit/game-mesh';

const G = 9.81, STEP = 1 / 2000, LIFE = 3;

export function aimLines({ gl, renderer, cast, eye }) {
    // flat: a box squashed to a ribbon, its face turned to the camera
    const dash = upload(gl, new MeshBuilder().box('#dcebff').build()), end = upload(gl, new MeshBuilder().box('#9fc6ff').build());
    const m = new Float32Array(16);
    let segs = [], hit = null;
    /** a flat ribbon from a to b, `w` wide, facing the camera */
    const put = (a, b, w, mx) => {
        const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], l = Math.hypot(...d) || 1e-6, z = d.map(v => v / l);
        const e = eye(), c = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
        const to = [e[0] - c[0], e[1] - c[1], e[2] - c[2]];
        // x: across the line and the view (the ribbon's width), y: towards the camera (its thinness)
        let x = [z[1] * to[2] - z[2] * to[1], z[2] * to[0] - z[0] * to[2], z[0] * to[1] - z[1] * to[0]];
        const xl = Math.hypot(...x) || 1; x = x.map(v => v / xl);
        const y = [z[1] * x[2] - z[2] * x[1], z[2] * x[0] - z[0] * x[2], z[0] * x[1] - z[1] * x[0]], t = .001;
        mx.set([x[0] * w, x[1] * w, x[2] * w, 0, y[0] * t, y[1] * t, y[2] * t, 0, z[0] * l, z[1] * l, z[2] * l, 0, c[0], c[1], c[2], 1]);
        return mx;
    };
    return {
        /** the shot now: `{ from, direction, speed, drag }` (or null: nothing drawn) */
        update(shot) {
            segs = []; hit = null;
            if (!shot) return;
            let p = [...shot.from], cp = p, v = shot.direction.map(x => x * shot.speed), on = true, dashLen = 0, start = p;
            for (let t = 0, n = 0; t < LIFE; t += STEP, n++) {
                const s = Math.hypot(...v), k = Math.max(0, 1 - shot.drag * s * STEP);
                v = [v[0] * k, v[1] * k - G * STEP, v[2] * k];
                const q = [p[0] + v[0] * STEP, p[1] + v[1] * STEP, p[2] + v[2] * STEP];
                // cast every 20 steps (~8 m): cheap enough per frame
                const h = n % 20 === 19 || t + STEP >= LIFE ? cast(cp, q) : null;
                if (n % 20 === 19) cp = q;
                if (h) {
                    // the cast ran ~8 m ahead of the dashes: drop what's past the hit
                    const D = v => Math.hypot(v[0] - shot.from[0], v[1] - shot.from[1], v[2] - shot.from[2]), dh = D(h.point);
                    segs = segs.filter(([a]) => D(a) < dh).map(([a, b]) => [a, D(b) > dh ? h.point : b]);
                    if (on && D(start) < dh) segs.push([start, h.point]);
                    hit = h.point; return;
                }
                // short dashes: ~.4 m on / off close up, a bit longer far out (else they blur to a line)
                dashLen += Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]);
                if (dashLen > .4 + Math.hypot(q[0] - shot.from[0], q[1] - shot.from[1], q[2] - shot.from[2]) * .01) { if (on) segs.push([start, q]); on = !on; dashLen = 0; start = q; }
                p = q;
            }
        },
        draw() {
            for (const [a, b] of segs) { const e = eye(), d = Math.hypot(a[0] - e[0], a[1] - e[1], a[2] - e[2]); renderer.draw(dash, put(a, b, Math.max(.015, d * .0025), m)); };
            if (hit) renderer.draw(end, put([hit[0], hit[1] - .12, hit[2]], [hit[0], hit[1] + .12, hit[2]], .24, m));
        },
    };
}
