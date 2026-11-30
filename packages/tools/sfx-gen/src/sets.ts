import { brass, PARTS, part, RATE, SCENES, shot, SURFACES, target } from "./recipes";
import type { GunVoice } from "./types";
import { BOOM_SCENES, boom, cannon, tinnitus, type BoomSize } from "./explosions";
import { flatline, monitorBeep, ringing } from "./vitals";

/** sound name -> its variants (samples at `RATE`) */
export type SoundSet = Record<string, Float32Array[]>;

const hash = (s: string) => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return h >>> 0; };

/** Every sound of one gun: `variants` shots per scene, two of each part. Same `id`, same sounds. */
export function gunSet(id: string, v: GunVoice, variants = 2): SoundSet {
    const set: SoundSet = {};
    for (const scene of SCENES) set[`shot-${scene}`] = Array.from({ length: variants }, (_, i) => shot(v, scene, hash(`${id}/${scene}/${i}`)));
    for (const cue of PARTS) set[cue] = [0, 1].map(i => part(v, cue, hash(`${id}/${cue}/${i}`)));
    return set;
}

/** The shared brass set: `variants` landings per surface (the player pitches them by case size). */
export function brassSet(variants = 3): SoundSet {
    const set: SoundSet = {};
    for (const s of SURFACES) set[s] = Array.from({ length: variants }, (_, i) => brass(s, hash(`brass/${s}/${i}`)));
    return set;
}

/** Bullet hits on targets: `steel` (plate ping), `can` (tin clank). */
export function targetSet(variants = 3): SoundSet {
    const set: SoundSet = {};
    for (const k of ["steel", "can"] as const) set[k] = Array.from({ length: variants }, (_, i) => target(k, hash(`target/${k}/${i}`)));
    return set;
}

export { RATE };

/** Explosions: `<size>-<scene>` (small / big × near-open, near-walls, near-indoor, far, distant), and `ring` (ears). */
export function explosionSet(variants = 2): SoundSet {
    const set: SoundSet = {};
    for (const size of ["small", "big"] as BoomSize[])
        for (const scene of BOOM_SCENES) set[`${size}-${scene}`] = Array.from({ length: variants }, (_, i) => boom(size, scene, hash(`boom/${size}/${scene}/${i}`)));
    set.ring = [tinnitus(hash("ring"))];
    // tank gun (75 mm): 3 variants each
    for (const scene of ["near", "far"] as const) set[`cannon-${scene}`] = Array.from({ length: 3 }, (_, i) => cannon(scene, hash(`cannon/${scene}/${i}`)));
    return set;
}

/** your own body: heart monitor beep + flat line, long ear ringing (death / knock-out) */
export function bodySet(): SoundSet {
    return { beep: [monitorBeep()], flatline: [flatline(6)], ringing: [ringing(8, 4100), ringing(8, 3700)] };
}
