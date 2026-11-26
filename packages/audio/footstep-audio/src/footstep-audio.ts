import type { FootstepAudioOptions, Walk } from "./types";

const COUNT = 6;

/**
 * Your own footsteps: a random one of 6 recordings (arrow-warfare's), small pitch / volume change, paced by speed
 * (walk ~2 steps / s, run ~3); the wet set on wet ground. A landing after a fall thumps. `update(dt, walk)` each frame.
 */
export class FootstepAudio {
    readonly ready: Promise<void>;
    private loaded = false;
    private phase = 0;
    private air = 0;
    private last = -1;

    constructor(readonly options: FootstepAudioOptions) {
        const base = options.base ?? "/assets/audio/steps/", m = options.mixer, names: string[] = [];
        for (let i = 1; i <= COUNT; i++) names.push(`step-${i}`, `wetstep-${i}`);
        this.ready = Promise.all(names.map(n => m.has(n) ? null : m.load(n, `${base}${n}.m4a`))).then(() => { this.loaded = true; });
    }

    update(dt: number, walk: Walk) {
        if (!walk.grounded) { this.air += dt; return; }
        // a landing: one step, louder after a longer fall
        if (this.air > .35) { this.step(walk.wet ?? 0, Math.min(1.6, .8 + this.air)); this.phase = 0; }
        this.air = 0;
        if (walk.speed < .6) { this.phase = Math.min(this.phase, .7); return; }
        // steps per second: ~1.8 at 1.5 m/s, ~3 at 6 m/s
        this.phase += dt * Math.min(3.2, 1.3 + walk.speed * .3);
        if (this.phase >= 1) { this.phase -= 1; this.step(walk.wet ?? 0, Math.min(1.2, .5 + walk.speed * .1)); }
    }

    /** one step now, `loud` x the volume */
    step(wet = 0, loud = 1) {
        if (!this.loaded) return;
        let i = Math.floor(Math.random() * COUNT);
        if (i === this.last) i = (i + 1) % COUNT;
        this.last = i;
        const name = `${Math.random() < wet ? "wetstep" : "step"}-${i + 1}`;
        this.options.mixer.play(name, { bus: this.options.bus ?? "sfx", volume: (this.options.volume ?? .35) * loud * (.85 + Math.random() * .3), rate: .92 + Math.random() * .16 });
    }
}
