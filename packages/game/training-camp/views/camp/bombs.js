// Bombs in the camp: a bomber (vehicle.json `bombs`: bay, count, kg, blast kg TNT, s between) drops them with G (a
// stick while held). Each falls with the plane's speed (gravity + a little drag, nose into the wind), big blast on the
// ground (@polywar/explosion: crater, debris, breakables via the camp's blast hooks). Anyone on the ground near where
// it comes down hears the whistle (@polywar/explosion-audio BombWhistle).
import { MeshBuilder, upload } from '@papit/game-mesh';
import { Matrix4 } from '@papit/matrix';
import { Bullets } from '@polywar/ballistics';
import { BombWhistle } from '@polywar/explosion-audio';

/** `bombers`: the bombers' bodies (a bomb leaves through its own plane: those don't stop it) */
export function bombs({ gl, renderer, nades, shots, range, mixer, listener, bombers = [] }) {
    // a 1000 lb GP bomb: ~2.2 m long, .5 m thick, olive, tail fins (along -z: nose first)
    const OLIVE = '#4a5232', DARK = '#2c3020';
    const mesh = upload(gl, new MeshBuilder()
        .box(OLIVE, { at: [0, 0, 0], scale: [.5, .5, 1.5] })
        .box(OLIVE, { at: [0, 0, -.95], scale: [.36, .36, .4] })
        .box(DARK, { at: [0, 0, .95], scale: [.3, .3, .5] })
        .box(DARK, { at: [0, 0, 1.15], scale: [.9, .04, .4] })
        .box(DARK, { at: [0, 0, 1.15], scale: [.04, .9, .4] })
        .build());
    const falling = new Bullets((from, to) => { const h = shots(from, to); return h && bombers.includes(h.vehicle) ? null : h; }, 4);
    const racks = new Map();
    falling.onhit = (b, hit) => {
        b.whistle?.stop();
        nades.explosion.explode(hit.point, { power: b.power, tag: 'bomb', normal: hit.normal, incoming: b.velocity });
    };
    falling.ongone = b => b.whistle?.stop();

    return {
        falling,
        /** bombs left in a plane (HUD) */
        left(c) { return c.spec.bombs ? (racks.get(c)?.left ?? c.spec.bombs.count) : 0; },
        rearm(c) { racks.delete(c); },
        /** the bomb key held or not (drops a stick at `gap` s) */
        drop(c, on) {
            if (!c.spec.bombs) return;
            const r = racks.get(c) ?? { left: c.spec.bombs.count, wait: 0, on: false };
            r.on = on; racks.set(c, r);
        },
        update(dt) {
            for (const [c, r] of racks)
            {
                r.wait -= dt;
                if (!r.on || r.left <= 0 || r.wait > 0) continue;
                const s = c.spec.bombs, v = c.car.body.velocity, at = c.car.toWorld(s.bay);
                r.left--; r.wait = s.gap ?? .6;
                const sp = Math.hypot(v.x, v.y, v.z) || 1;
                const b = falling.fire({ from: [at[0], at[1], at[2]], direction: [v.x / sp, v.y / sp, v.z / sp], speed: sp, drag: .00003, life: 60 });
                b.power = s.power ?? 250;
                b.age = .05;
            }
            falling.update(dt);
            const ear = listener();
            for (const b of falling.list)
            {
                const p = b.position, h = p[1] - range.ground(p[0], p[2]), sp = Math.hypot(...b.velocity);
                // heard from the ground under it (not up in the plane that dropped it)
                const below = ear && ear[1] - range.ground(ear[0], ear[2]) < 40 && Math.hypot(p[0] - ear[0], p[2] - ear[2]) < 600 + h;
                if (below && !b.whistle) b.whistle = new BombWhistle(mixer);
                if (!below && b.whistle) { b.whistle.stop(.3); b.whistle = undefined; }
                b.whistle?.update({ position: p, speed: sp, height: h, distance: Math.hypot(p[0] - ear[0], p[1] - ear[1], p[2] - ear[2]) });
            }
        },
        draw() {
            for (const b of falling.list)
            {
                // the bomb's -z along its flight (nose first)
                const p = b.position, v = b.velocity, l = Math.hypot(...v) || 1;
                const z = [-v[0] / l, -v[1] / l, -v[2] / l];
                const up = Math.abs(z[1]) > .95 ? [1, 0, 0] : [0, 1, 0];
                let x = [up[1] * z[2] - up[2] * z[1], up[2] * z[0] - up[0] * z[2], up[0] * z[1] - up[1] * z[0]];
                const xl = Math.hypot(...x); x = x.map(a => a / xl);
                const y = [z[1] * x[2] - z[2] * x[1], z[2] * x[0] - z[0] * x[2], z[0] * x[1] - z[1] * x[0]];
                renderer.draw(mesh, Matrix4.create([...x, 0, ...y, 0, ...z, 0, p[0], p[1], p[2], 1]));
            }
        },
    };
}
