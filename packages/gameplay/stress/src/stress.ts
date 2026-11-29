/** What pushes stress up. Every amount is 0..1-ish, scaled by the `weights`. */
export type StressEvent =
    | { kind: "blast"; distance: number; power?: number }   // an explosion `distance` m away (power: kg TNT-ish, 1 = grenade)
    | { kind: "snap"; distance: number }                    // a round passed `distance` m from the head
    | { kind: "hit"; damage: number }                       // took a hit (damage 0..1 of health)
    | { kind: "close"; distance: number }                   // an enemy this near (call every frame / tick, it's per second)
    | { kind: "jolt"; amount: number };                     // anything else, 0..1 (a shake, a knockdown)

export type StressOptions = {
    /** how much each kind adds at full strength */
    weights?: Partial<Record<StressEvent["kind"], number>>;
    /** reach (m) of each kind: past it adds nothing */
    reach?: Partial<Record<"blast" | "snap" | "close", number>>;
    /** per second drained once calm (after `hold` s without a new push) */
    drain?: number;
    hold?: number;
    /** panic starts above this, ends below `calm` */
    panic?: number;
    calm?: number;
    /** 0..1 how steady this soldier is (veteran 1): scales every push down by up to half */
    nerve?: number;
    onpanic?: (on: boolean) => void;
};

const WEIGHTS = { blast: .55, snap: .12, hit: .5, close: .25, jolt: .6 };
const clamp = (v: number) => Math.max(0, Math.min(1, v));
const REACH = { blast: 25, snap: 3, close: 8 };

/**
 * A 0..1 stress meter. Feed it `push(event)`, run `update(dt)`. `value` drives fumbles / tremor, `panic` is the latched state.
 * Headless: no game types, the game decides what an event is.
 */
export class Stress {
    value = 0;
    panic = false;
    private since = 1e9;
    private o: Required<Omit<StressOptions, "onpanic" | "weights" | "reach">> & { weights: typeof WEIGHTS; reach: typeof REACH; onpanic?: (on: boolean) => void };

    constructor(options: StressOptions = {}) {
        this.o = {
            drain: options.drain ?? .12, hold: options.hold ?? 2.5, panic: options.panic ?? .6, calm: options.calm ?? .3, nerve: options.nerve ?? 0,
            weights: { ...WEIGHTS, ...options.weights }, reach: { ...REACH, ...options.reach }, onpanic: options.onpanic,
        };
    }

    /** `dt` only for `close` (per second) */
    push(e: StressEvent, dt = 1) {
        const { weights: w, reach: r } = this.o;
        const near = (d: number, reach: number) => Math.max(0, 1 - d / reach);
        let add = 0;
        switch (e.kind)
        {
            case "blast": add = w.blast * near(e.distance, r.blast * Math.cbrt(e.power ?? 1)) ** 1.5; break;
            case "snap": add = w.snap * near(e.distance, r.snap); break;
            case "hit": add = w.hit * Math.min(1, .4 + e.damage * 2); break;
            case "close": add = w.close * near(e.distance, r.close) * dt; break;
            case "jolt": add = w.jolt * clamp(e.amount); break;
        }
        if (add <= 0) return;
        // already scared: each push counts a bit less (no instant 1 from three snaps)
        add *= (1 - this.o.nerve * .5) * (1 - this.value * .5);
        this.value = Math.min(1, this.value + add);
        this.since = 0;
        this.latch();
    }

    update(dt: number) {
        this.since += dt;
        if (this.since > this.o.hold) this.value = Math.max(0, this.value - this.o.drain * dt);
        this.latch();
    }

    reset() { this.value = 0; this.since = 1e9; this.latch(); }

    private latch() {
        const was = this.panic;
        if (!this.panic && this.value >= this.o.panic) this.panic = true;
        else if (this.panic && this.value <= this.o.calm) this.panic = false;
        if (was !== this.panic) this.o.onpanic?.(this.panic);
    }
}
