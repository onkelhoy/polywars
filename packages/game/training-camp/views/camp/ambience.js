import { AmbienceAudio, nightness } from '@polywar/ambience-audio';
import { FootstepAudio } from '@polywar/footstep-audio';
import { Fireflies } from '@polywar/fireflies';
import { Glow } from '@polywar/light';

/**
 * The camp's ambience: crickets in the grass (dusk / night, in bursts), frogs in the low wet spots (the ditch: no
 * swamps in camp yet), fireflies over the grass at night, your footsteps (wet set in rain).
 * `grassy(x, z)`: tufts grow there. Rough: emitters placed once at load on a grid.
 */
export function campAmbience({ layer, mixer, ground, grassy, bounds = { min: [-200, -960], max: [200, 160] } }) {
    const sound = new AmbienceAudio({ mixer }), steps = new FootstepAudio({ mixer });
    const flies = new Fireflies({ ground, allowed: grassy, count: 140, radius: 35 });
    const glow = new Glow(layer, { size: .12, intensity: 1 });
    const list = [];
    // crickets: every ~14 m of grass (jittered); frogs: ground under -1 m (the ditch), every ~20 m
    for (let x = bounds.min[0]; x <= bounds.max[0]; x += 14)
        for (let z = bounds.min[1]; z <= bounds.max[1]; z += 14)
        {
            const px = x + (Math.random() - .5) * 8, pz = z + (Math.random() - .5) * 8, y = ground(px, pz);
            if (y < -1 && ((x / 14 + z / 14) & 1)) list.push({ name: 'frogs', at: [px, y + .2, pz], volume: .8 + Math.random() * .4 });
            else if (grassy(px, pz)) list.push({ name: 'crickets', at: [px, y + .2, pz], volume: .6 + Math.random() * .5 });
        }
    sound.emitters(list);
    return {
        sound, steps, flies, emitters: list,
        /** each frame: `eye` [x, y, z], weather `hour` / `rain` 0..1, the player's `mover` (null when driving), `inside` 0..1 */
        update(dt, { eye, hour, rain, mover, inside = 0 }) {
            Object.assign(sound.state, { hour, rain, inside });
            sound.update(dt, eye);
            flies.night = nightness(hour) * (1 - Math.min(1, rain * 2));
            flies.update(dt, eye);
            if (mover) steps.update(dt, { speed: mover.speed, grounded: mover.grounded, wet: Math.min(1, rain * 2) });
        },
        /** after the world (additive glows, depth tested) */
        draw(camera) { if (flies.list.length) glow.draw(camera, flies); },
    };
}
