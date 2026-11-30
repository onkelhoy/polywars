type V3 = [number, number, number];

/** a bright thing: a point (`at`, brightness at 1 m, falls with distance²) or far (`direction` to it, e.g. the sun) */
export type Light = { at?: V3; direction?: V3; brightness: number };

export type ReflexView = {
    eye: V3;
    /** where the eyes look (unit) */
    look: V3;
    lights?: Light[];
    /** true when nothing solid is between (line of sight) */
    clear?: (from: V3, to: V3) => boolean;
    /** how sensitive the eyes are now (dazed / just woken: 2..3), default 1 */
    sensitivity?: number;
};

/**
 * The eye shield reflex (headless): the forearm comes up over the eyes when something bright is in sight. A near
 * blast in front (`flash`) snaps it up (~.12 s) and holds a moment; staring at a lamp / the sun (within ~12 degrees,
 * bright enough by distance) for ~1.5 s raises it slowly; it drops when the light is gone. Only what the eyes can see
 * counts (`clear`). `raise` 0..1 is for the host to pose the arm (and dim the top of the view).
 */
export class Reflex {
    /** 0..1 the arm up now */
    raise = 0;
    private want = 0;
    private speed = 1;
    private hold = 0;
    private stare = 0;
    /** s of staring before it comes up, default 1.5 */
    patience = 1.5;

    /** a blast / flash at `at` (power ~ kg TNT, or brightness): up at once if seen */
    flash(at: V3, power: number, view: ReflexView) {
        const d = sub(at, view.eye), r = len(d) || 1;
        const facing = dot(d, view.look) / r;
        if (facing < .25 || (view.clear && !view.clear(view.eye, at))) return;
        const strength = Math.cbrt(power) * 40 / r * facing * (view.sensitivity ?? 1);
        if (strength < 1) return;
        this.want = 1; this.speed = 9; this.hold = Math.min(2.5, .5 + strength * .1);
    }

    update(dt: number, view: ReflexView) {
        // staring: the brightest light near the look direction that the eyes see
        let glare = 0;
        for (const l of view.lights ?? [])
        {
            let dir: V3, b = l.brightness;
            if (l.direction) dir = l.direction;
            else if (l.at) { const d = sub(l.at, view.eye), r = len(d) || 1; dir = [d[0] / r, d[1] / r, d[2] / r]; b /= r * r; if (view.clear && !view.clear(view.eye, l.at)) continue; }
            else continue;
            const c = dot(dir, view.look);
            if (c < .978) continue;
            glare = Math.max(glare, b * (c - .978) / .022);
        }
        glare *= view.sensitivity ?? 1;
        this.stare = glare > 1 ? this.stare + dt : Math.max(0, this.stare - dt * 2);
        this.hold -= dt;
        if (this.stare > this.patience) { this.want = 1; this.speed = 2; this.hold = Math.max(this.hold, .3); }
        else if (this.hold <= 0) { this.want = 0; this.speed = 2.5; }
        this.raise += (this.want - this.raise) * Math.min(1, dt * this.speed);
        if (this.raise < .002) this.raise = 0;
    }
}

const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const len = (a: V3) => Math.hypot(a[0], a[1], a[2]);
