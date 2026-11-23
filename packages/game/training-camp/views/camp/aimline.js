// Dev: a dashed line from the muzzle along the round's flight (gravity + drag) to where it lands.
import { MeshBuilder, upload } from '@papit/game-mesh';

const G = 9.81, STEP = 1 / 120, LIFE = 3;

export function aimLines({ gl, renderer, cast }) {
    const dash = upload(gl, new MeshBuilder().box('#ff3b30').build()), end = upload(gl, new MeshBuilder().box('#ffd60a').build());
    const m = new Float32Array(16);
    let segs = [], hit = null;
    /** a thin box from a to b */
    const put = (a, b, w, mx) => {
        const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], l = Math.hypot(...d) || 1e-6, z = d.map(v => v / l);
        const x0 = Math.abs(z[1]) < .9 ? [0, 1, 0] : [1, 0, 0];
        let x = [x0[1] * z[2] - x0[2] * z[1], x0[2] * z[0] - x0[0] * z[2], x0[0] * z[1] - x0[1] * z[0]];
        const xl = Math.hypot(...x); x = x.map(v => v / xl);
        const y = [z[1] * x[2] - z[2] * x[1], z[2] * x[0] - z[0] * x[2], z[0] * x[1] - z[1] * x[0]];
        mx.set([x[0] * w, x[1] * w, x[2] * w, 0, y[0] * w, y[1] * w, y[2] * w, 0, z[0] * l, z[1] * l, z[2] * l, 0, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2, 1]);
        return mx;
    };
    return {
        /** the shot now: `{ from, direction, speed, drag }` (or null: nothing drawn) */
        update(shot) {
            segs = []; hit = null;
            if (!shot) return;
            let p = [...shot.from], v = shot.direction.map(x => x * shot.speed), on = true, dashLen = 0, start = p;
            for (let t = 0; t < LIFE; t += STEP) {
                const s = Math.hypot(...v), k = Math.max(0, 1 - shot.drag * s * STEP);
                v = [v[0] * k, v[1] * k - G * STEP, v[2] * k];
                const q = [p[0] + v[0] * STEP, p[1] + v[1] * STEP, p[2] + v[2] * STEP];
                const h = cast(p, q);
                if (h) { if (on) segs.push([start, h.point]); hit = h.point; return; }
                // dashes about 2 m on / 2 m off (close up), longer far out
                dashLen += Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]);
                if (dashLen > 2 + t * 6) { if (on) segs.push([start, q]); on = !on; dashLen = 0; start = q; }
                p = q;
            }
        },
        draw() {
            for (const [a, b] of segs) renderer.draw(dash, put(a, b, .03 + Math.hypot(a[0] - b[0], a[2] - b[2]) * .002, m));
            if (hit) renderer.draw(end, put([hit[0], hit[1] - .15, hit[2]], [hit[0], hit[1] + .15, hit[2]], .3, m));
        },
    };
}
