import { RigidBody, Box } from '@papit/rigidbody';
import { MeshBuilder, upload } from '@papit/game-mesh';
import { castBox } from '@polywar/ballistics';

const SIZE = [.07, .12, .07];

/**
 * Tin cans on a plank: shot, they clank (`audio.target('can')`) and fly off on the physics world. `R` near them
 * (or `cans.reset()`) stands them back up. Hit them through `cast` (add it to the camp's shots).
 */
export function cans({ gl, renderer, world, ground, at, audio, count = 6 }) {
    const plank = [1.6, .9, .35], top = ground(at[0], at[2]) + plank[1];
    world.add(new RigidBody({ shape: new Box(...plank), position: { x: at[0], y: top - plank[1] / 2, z: at[2] } }));
    const plankMesh = upload(gl, new MeshBuilder().box('#7a5a3a', { at: [0, 0, 0], scale: plank }).build());
    const plankMatrix = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, at[0], top - plank[1] / 2, at[2], 1]);
    const colours = ['#b8bcc0', '#c23b2e', '#3c6fb0', '#d9b23a'];
    const list = Array.from({ length: count }, (_, i) => ({
        body: null, matrix: new Float32Array(16),
        mesh: upload(gl, new MeshBuilder().box(colours[i % colours.length], { at: [0, 0, 0], scale: SIZE }).build()),
    }));
    const reset = () => list.forEach((c, i) => {
        if (c.body) world.remove(c.body);
        const x = at[0] - plank[0] / 2 + .15 + i * (plank[0] - .3) / Math.max(1, count - 1);
        c.body = world.add(new RigidBody({ shape: new Box(...SIZE), mass: .35, position: { x, y: top + SIZE[1] / 2 + .005, z: at[2] }, friction: .5, restitution: .3 }));
    });
    reset();
    return {
        reset,
        cast(from, to) {
            let best = null;
            for (const c of list) {
                const p = c.body.position, r = .07;
                const hit = castBox([p.x - r, p.y - r, p.z - r], [p.x + r, p.y + r, p.z + r], from, to);
                if (hit && (!best || hit.t < best.t)) { hit.surface = 'metal'; hit.can = c; best = hit; }
            }
            return best;
        },
        /** a bullet hit (from the player's `hit`): true if it was a can */
        hit(bullet, hit) {
            const c = hit.can;
            if (!c) return false;
            const v = bullet.velocity, l = Math.hypot(...v) || 1, k = 6 + Math.random() * 3;
            c.body.velocity.x += v[0] / l * k; c.body.velocity.y += v[1] / l * k + 3 + Math.random() * 2; c.body.velocity.z += v[2] / l * k;
            c.body.angularVelocity.x += (Math.random() - .5) * 30; c.body.angularVelocity.z += (Math.random() - .5) * 30;
            c.body.wake?.();
            audio.target('can', hit.point);
            return true;
        },
        draw() {
            renderer.draw(plankMesh, plankMatrix);
            for (const c of list) renderer.draw(c.mesh, c.body.matrix(c.matrix));
        },
    };
}
