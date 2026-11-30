import type { Point3 } from "./types";

/**
 * A ribbon's history: points dropped behind a moving thing (a wing tip) each `gap` metres, each fading over `life`
 * seconds. `strength` 0..1 how thick / bright the new points are (0: the trail stops, the old part fades on).
 * Draw with `Impacts.ribbons`.
 */
export class Trail {
    /** `start`: a new strip begins here (not joined to the one before) */
    readonly points: { p: Point3; age: number; strength: number; start?: boolean }[] = [];
    constructor(public life = 1.5, public gap = 1.5, public max = 160) {}

    /** the head this frame: it slides with the tip, every `gap` metres it's left behind and a new head starts */
    add(at: Point3, strength: number) {
        const list = this.points, head = list[list.length - 1], live = head && head.age === 0;
        if (strength <= 0) { if (live) head.age = 1e-6; return; }
        const p: Point3 = [at[0], at[1], at[2]];
        if (live)
        {
            const prev = list[list.length - 2];
            head.p = p; head.strength = strength;
            if (prev && Math.hypot(p[0] - prev.p[0], p[1] - prev.p[1], p[2] - prev.p[2]) < this.gap) return;
            head.age = 1e-6;
        }
        // a new strip starts with two points (its tail fixed here, the head sliding)
        if (!live) list.push({ p: [...p] as Point3, age: 1e-6, strength, start: true });
        list.push({ p, age: 0, strength });
        while (list.length > this.max) list.shift();
    }

    update(dt: number) {
        const list = this.points;
        for (const q of list) if (q.age > 0) q.age += dt;
        while (list.length && list[0].age >= this.life) list.shift();
    }

    /** 0..1 how much of a point is left */
    fade(q: { age: number; strength: number }) { return q.strength * (1 - q.age / this.life); }
}
