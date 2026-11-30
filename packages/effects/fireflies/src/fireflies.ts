import type { FirefliesOptions, Fly, Point3 } from "./types";

type Bug = { home: Point3; phase: number; speed: number; blink: number; fly: Fly };

/**
 * Fireflies (from arrow-warfare's meadow): drifting, blinking points .5-2 m over allowed ground (grass) round the eye.
 * Headless: `update(dt, eye)`, `night` 0..1 fades them in; `list` are glows (`{ position, color, strength }`),
 * draw them with `@polywar/light`'s `Glow` (`glow.draw(camera, fireflies)`). Flies too far behind move ahead.
 */
export class Fireflies {
    /** 0 day (none) .. 1 night */
    night = 0;
    readonly list: Fly[] = [];
    private bugs: Bug[] = [];
    private t = 0;
    private o: Required<Omit<FirefliesOptions, "allowed">> & Pick<FirefliesOptions, "allowed">;

    constructor(options: FirefliesOptions) {
        this.o = { count: 120, radius: 30, color: [.85, 1, .35], ...options };
    }

    update(dt: number, eye: Point3) {
        this.t += dt;
        const { count, radius } = this.o;
        if (this.night <= .01) { this.list.length = 0; return; }
        while (this.bugs.length < count)
        {
            const fly: Fly = { position: [0, 0, 0], color: this.o.color, strength: 0 };
            const bug: Bug = { home: [0, 0, 0], phase: Math.random() * 10, speed: .6 + Math.random() * .8, blink: 1.5 + Math.random() * 2.5, fly };
            if (!this.place(bug, eye, radius * Math.sqrt(Math.random()))) break;
            this.bugs.push(bug);
        }
        this.list.length = 0;
        const t = this.t;
        for (const b of this.bugs)
        {
            if (Math.hypot(b.home[0] - eye[0], b.home[2] - eye[2]) > radius + 2) this.place(b, eye, radius * (.6 + .4 * Math.random()));
            const s = t * b.speed, p = b.phase;
            b.fly.position[0] = b.home[0] + Math.sin(s * .4 + p) * 1.2;
            b.fly.position[1] = b.home[1] + Math.sin(s * .9 + p * 2) * .35;
            b.fly.position[2] = b.home[2] + Math.cos(s * .33 + p) * 1.2;
            // a slow pulse, dark most of the time
            const k = Math.max(0, Math.sin(t * Math.PI * 2 / b.blink + p * 3));
            b.fly.strength = k * k * this.night;
            if (b.fly.strength > .02) this.list.push(b.fly);
        }
    }

    /** a new home `r` m from the eye on allowed ground; false when none found */
    private place(b: Bug, eye: Point3, r: number) {
        for (let i = 0; i < 8; i++)
        {
            const a = Math.random() * Math.PI * 2, x = eye[0] + Math.cos(a) * r, z = eye[2] + Math.sin(a) * r;
            if (this.o.allowed && !this.o.allowed(x, z)) continue;
            b.home = [x, this.o.ground(x, z) + .5 + Math.random() * 1.5, z];
            return true;
        }
        return false;
    }
}
