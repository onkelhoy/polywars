/**
 * Hand paths for gun actions, in gun model space (glTF: +x right, +y up, -z toward the muzzle).
 * Built from the gun's points + its action's cue timeline (mag-out, mag-in, slide, bolt-open, clip-in, round-in, bolt-close).
 * Hand 0 = trigger hand (right), 1 = support hand (left). `sample(t)` gives both hands + the gun's tilt at a progress t (0..1).
 * Stress: `plan(stress, seed)` rolls fumbles once per reload (missed mag well, dropped mag, short bolt stroke, tremor);
 * the same seed gives the same plan (network safe).
 */

export type Point3 = [number, number, number];
/** like the player's hand frames: thumb `axis`, `palm` normal (gun space), finger curl `radius` (m) */
export type Frame = { axis: Point3; palm: Point3; radius: number };
export type Feed = "mag" | "clip" | "rounds" | "break";
export type Action = "bolt" | "straight-pull" | "lever" | "pump" | "semi" | "auto" | "pistol" | "break";
export type Cue = [number, string];

export type GunPoints = {
    grip: Point3;
    fore?: Point3;
    /** where the mag meets the gun (well) and its bottom */
    mag?: Point3;
    magBottom?: Point3;
    /** bolt handle / slide rear / pump fore end / lever */
    bolt?: Point3;
    /** ejection port (clips / rounds go in here on bolt guns) */
    eject?: Point3;
};

export type HandPose = {
    at: Point3;
    frame: Frame;
    /** 0 open .. 1 closed round `frame.radius`; -1 flat palm (a slap) */
    close: number;
    /** what's in the hand (for drawing a mag / round / clip in it) */
    holds?: "mag" | "clip" | "round";
    /** 0 = the hand's normal hold (grip / fore), 1 = fully this pose */
    weight: number;
    /** the body's hand pose clip to use (`hand.<pose>`, e.g. "mag", "open"); else the finger curl from `close` */
    pose?: string;
};

export type GunTilt = { roll: number; pitch: number; yaw: number; lift: Point3 };

export type Sample = { hands: [HandPose, HandPose]; gun: GunTilt; /** a mag just fell out of the hand (once) */ dropped?: boolean };

export type Plan = {
    /** 0..1 shake */
    tremor: number;
    /** misses the mag well / port this many times before it goes in */
    misses: number;
    /** drops the new mag (fetches another) */
    drop: boolean;
    /** bolt not all the way back first time */
    short: boolean;
    /** reload time x this (panic is slower overall, the fumbles cost time) */
    rate: number;
    seed: number;
};

export const CALM: Plan = { tremor: 0, misses: 0, drop: false, short: false, rate: 1, seed: 1 };

type Key = { t: number; hand: 0 | 1; pose: HandPose };
type GunKey = { t: number; tilt: GunTilt };

const add = (a: Point3, b: Point3): Point3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const lerp = (a: Point3, b: Point3, t: number): Point3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const unit = (a: Point3): Point3 => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const ease = (t: number) => t * t * (3 - 2 * t);
const clamp = (t: number) => Math.max(0, Math.min(1, t));

/** mulberry32 */
export function random(seed: number) {
    let a = seed >>> 0;
    return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/** fumbles for one reload from a 0..1 stress */
export function plan(stress: number, seed: number): Plan {
    const r = random(seed), s = clamp(stress);
    const misses = r() < s * .7 ? (r() < s * .5 ? 2 : 1) : 0;
    const drop = s > .5 && r() < (s - .5) * .8;
    const short = r() < s * .5;
    return { tremor: s, misses, drop, short, rate: 1 + s * .25 + misses * .18 + (drop ? .45 : 0) + (short ? .12 : 0), seed };
}

// hand frames (gun space)
const F = {
    fore: { axis: [0, 0, -1], palm: [.45, .9, 0], radius: .022 } as Frame,
    /** palm round a box mag, fingers forward, thumb on its back */
    mag: { axis: [0, 1, 0], palm: [1, 0, 0], radius: .016 } as Frame,
    /** fingertips on a bolt knob / slide rear */
    pinch: { axis: [0, 1, 0], palm: [-.3, 0, -1], radius: .008 } as Frame,
    /** thumb pushing rounds down a clip */
    thumb: { axis: [0, 0, -1], palm: [0, -1, 0], radius: .01 } as Frame,
    /** support hand under a pistol's grip */
    cup: { axis: [0, .9, -.4], palm: [1, 0, 0], radius: .02 } as Frame,
    /** trigger hand: pistol grip / stock wrist */
    pistol: { axis: [0, .9, -.4], palm: [-1, 0, 0], radius: .015 } as Frame,
    wrist: { axis: [0, .7, -.7], palm: [-1, .15, 0], radius: .017 } as Frame,
};

export type GunHandsOptions = {
    kind: "pistol" | "smg" | "rifle";
    action: Action;
    feed?: Feed;
    points: GunPoints;
    /** left handed: mirror x */
    left?: boolean;
    /** where each hand fetches a new mag / rounds (gun space, [trigger, support] side), e.g. from the body's pouch bones */
    pouch?: [Point3, Point3];
};

/** what feeds a gun, by its action + reload timeline */
export function feedOf(action: Action, cues: Cue[]): Feed {
    if (action === "break") return "break";
    if (cues.some(c => c[1] === "mag-in")) return "mag";
    if (cues.some(c => c[1] === "clip-in")) return "clip";
    return "rounds";
}

export class GunHands {
    readonly o: GunHandsOptions;
    private rest: [HandPose, HandPose];
    /** the support side pouch / body (gun space, rough: where the hand goes off the gun) */
    private pouch: [Point3, Point3];

    constructor(options: GunHandsOptions) {
        this.o = options;
        const p = options.points, pistol = options.kind === "pistol";
        const fore = p.fore ?? add(p.grip, pistol ? [-.025, -.01, .005] : [0, .02, -.25]);
        this.rest = [
            { at: p.grip, frame: pistol || options.kind === "smg" ? F.pistol : F.wrist, close: 1, weight: 0 },
            { at: fore, frame: pistol ? F.cup : F.fore, close: 1, weight: 0 },
        ];
        // pouches: belt front, each hand's own side, below and behind the grip
        this.pouch = options.pouch ?? [add(p.grip, [.14, -.32, .12]), add(p.grip, [-.16, -.3, .05])];
    }

    /** the normal hold (no action under way) */
    hold(): Sample { return { hands: [{ ...this.rest[0] }, { ...this.rest[1] }], gun: { roll: 0, pitch: 0, yaw: 0, lift: [0, 0, 0] } }; }

    /** reload at progress t (0..1) along `cues` (the gun's reload timeline), fumbles from `plan` */
    reload(t: number, cues: Cue[], plan: Plan = CALM): Sample {
        const feed = this.o.feed ?? feedOf(this.o.action, cues);
        const keys: Key[] = [], gun: GunKey[] = [];
        const at = (n: string) => cues.find(c => c[1] === n)?.[0];
        const r = random(plan.seed * 7 + 3);
        switch (feed)
        {
            case "mag": this.magKeys(keys, gun, at("mag-out") ?? .2, at("mag-in") ?? .65, at("slide"), plan, r); break;
            case "clip": this.clipKeys(keys, gun, at("bolt-open") ?? .1, at("clip-in") ?? .4, at("bolt-close") ?? .82, plan, r); break;
            case "rounds": this.roundKeys(keys, gun, cues, plan, r); break;
            case "break": this.breakKeys(keys, gun, cues, plan, r); break;
        }
        const s = this.sample(keys, gun, t);
        if (plan.tremor > .05) this.shake(s, t, plan);
        if (plan.drop)
        {
            const d = this.dropAt(at("mag-in") ?? .65);
            s.dropped = Math.abs(t - d) < .02;
        }
        return s;
    }

    /** after a shot: bolt / pump / lever worked by hand (`cues` = the cycle timeline over `interval`) */
    cycle(t: number, cues: Cue[], plan: Plan = CALM): Sample {
        const open = cues.find(c => c[1] === "bolt-open")?.[0], close = cues.find(c => c[1] === "bolt-close")?.[0];
        if (open === undefined || close === undefined) return this.hold();
        const keys: Key[] = [], gun: GunKey[] = [];
        const p = this.o.points, bolt = p.bolt ?? add(p.eject ?? p.grip, [.04, 0, -.06]);
        const back: Point3 = [0, .015, .09];
        switch (this.o.action)
        {
            case "pump": {
                const fore = this.rest[1].at;
                this.key(keys, 1, open - .12, this.rest[1]);
                this.key(keys, 1, open, { ...this.rest[1], at: add(fore, [0, 0, .08]), weight: 1 });
                this.key(keys, 1, close, { ...this.rest[1], at: fore, weight: 1 });
                this.key(keys, 1, close + .1, this.rest[1]);
                gun.push({ t: open - .1, tilt: tilt() }, { t: open, tilt: tilt(0, -.03) }, { t: close + .1, tilt: tilt() });
                break;
            }
            case "lever": {
                const g = this.rest[0];
                this.key(keys, 0, open - .15, g);
                this.key(keys, 0, open, { ...g, at: add(g.at, [0, -.07, -.03]), weight: 1 });
                this.key(keys, 0, close, { ...g, weight: 1 });
                this.key(keys, 0, close + .05, g);
                gun.push({ t: open - .15, tilt: tilt() }, { t: open, tilt: tilt(0, .04) }, { t: close + .1, tilt: tilt() });
                break;
            }
            default: {
                // bolt: up, back (short stroke under stress: back half way, again), forward, down, home
                const g = this.rest[0], k = { at: bolt, frame: F.pinch, close: .6, weight: 1 };
                this.key(keys, 0, Math.max(0, open - .22), g);
                this.key(keys, 0, open - .06, { ...k, at: add(bolt, [.01, -.01, .01]) });
                this.key(keys, 0, open - .02, { ...k, at: add(bolt, [.01, .02, 0]) });
                if (plan.short)
                {
                    this.key(keys, 0, open + .06, { ...k, at: add(bolt, [.01, .025, back[2] * .45]) });
                    this.key(keys, 0, open + .12, { ...k, at: add(bolt, [.01, .02, .01]) });
                    this.key(keys, 0, open + .2, { ...k, at: add(bolt, back) });
                }
                else this.key(keys, 0, open + .06, { ...k, at: add(bolt, back) });
                this.key(keys, 0, close - .04, { ...k, at: add(bolt, [.01, .02, 0]) });
                this.key(keys, 0, close, { ...k, at: bolt });
                this.key(keys, 0, Math.min(1, close + .18), g);
                gun.push({ t: open - .2, tilt: tilt() }, { t: open, tilt: tilt(.18, .03) }, { t: close, tilt: tilt(.14, .02) }, { t: close + .18, tilt: tilt() });
            }
        }
        const s = this.sample(keys, gun, t);
        if (plan.tremor > .05) this.shake(s, t, plan);
        return s;
    }

    // ---- reload kinds

    private magKeys(keys: Key[], gun: GunKey[], out: number, inn: number, slide: number | undefined, plan: Plan, r: () => number) {
        const p = this.o.points, pistol = this.o.kind === "pistol";
        const well = p.mag ?? add(p.grip, pistol ? [0, -.06, 0] : [0, -.04, -.12]);
        const bottom = p.magBottom ?? add(well, [0, pistol ? -.05 : -.14, 0]);
        const sup = this.rest[1], pouch = this.pouch[1];
        const onMag = (y = 0): HandPose => ({ at: add(bottom, [-.01, y, .01]), frame: F.mag, close: .8, weight: 1 });
        const below: Point3 = [0, pistol ? -.08 : -.16, .02];
        // to the mag, pull it out, down + away (drop or pocket), pouch, new one up under the gun, in (slap), home
        this.key(keys, 1, Math.max(0, out - .12), sup);
        this.key(keys, 1, out - .03, onMag());
        this.key(keys, 1, out + .04, { ...onMag(), at: add(bottom, below), holds: "mag" });
        const fetch = out + (inn - out) * .45;
        this.key(keys, 1, fetch, { at: pouch, frame: F.mag, close: .8, weight: 1 });
        const back = (from: number) => {
            this.key(keys, 1, from + .02, { at: pouch, frame: F.mag, close: .8, weight: 1, holds: "mag" });
            this.key(keys, 1, from + (inn - from) * .55, { at: add(bottom, below), frame: F.mag, close: .8, weight: 1, holds: "mag" });
        };
        let t0 = fetch;
        if (plan.drop)
        {
            // up toward the gun, it slips, falls: back to the pouch for another
            const d = this.dropAt(inn);
            this.key(keys, 1, d, { at: lerp(pouch, add(bottom, below), .6), frame: F.mag, close: .3, weight: 1 });
            this.key(keys, 1, d + .04, { at: lerp(pouch, add(bottom, below), .5), frame: F.mag, close: 0, weight: 1 });
            this.key(keys, 1, d + .1, { at: pouch, frame: F.mag, close: .8, weight: 1 });
            t0 = d + .1;
        }
        back(t0);
        // misses: hits the well's edge, slips off to a side, comes back
        let t = t0 + (inn - t0) * .55;
        const step = (inn - t) / (plan.misses + 1);
        for (let i = 0; i < plan.misses; i++)
        {
            const side: Point3 = [(r() - .5) * .05, -.015, (r() - .5) * .06];
            this.key(keys, 1, t + step * .6, { ...onMag(-.02), at: add(add(bottom, [-.01, -.02, .01]), side), holds: "mag" });
            this.key(keys, 1, t + step, { ...onMag(-.05), at: add(bottom, [-.01, -.06, .01]), holds: "mag" });
            t += step;
        }
        this.key(keys, 1, inn - .02, { ...onMag(-.01), holds: "mag" });
        this.key(keys, 1, inn, { ...onMag(), close: -1 });               // the slap
        this.key(keys, 1, inn + .03, { ...onMag(-.01), close: -1 });
        // empty: rack the slide / pull the bolt (support hand over the top on pistols, the handle on smgs)
        if (slide !== undefined)
        {
            const bolt = p.bolt ?? add(p.grip, pistol ? [0, .05, .04] : [-.03, .06, -.05]);
            const grab: HandPose = { at: add(bolt, [pistol ? 0 : -.02, .01, 0]), frame: pistol ? { axis: [0, 0, -1], palm: [0, -1, 0], radius: .02 } : F.pinch, close: .9, weight: 1 };
            this.key(keys, 1, slide - .08, grab);
            this.key(keys, 1, slide, { ...grab, at: add(grab.at, [0, 0, pistol ? .04 : .07]) });
            this.key(keys, 1, slide + .03, { ...grab, at: add(grab.at, [0, .01, pistol ? .05 : .08]), close: 0 });
            this.key(keys, 1, Math.min(1, slide + .15), sup);
        }
        else this.key(keys, 1, Math.min(1, inn + .15), sup);
        // gun: rolls the well toward the support hand + up, a jolt at the slap
        const roll = pistol ? -.35 : -.45, pitch = pistol ? .25 : .12;
        gun.push({ t: Math.max(0, out - .15), tilt: tilt() }, { t: out, tilt: tilt(roll, pitch) }, { t: inn - .01, tilt: tilt(roll * .9, pitch) },
            { t: inn + .01, tilt: tilt(roll * .9, pitch + .06, 0, [0, .01, 0]) }, { t: inn + .05, tilt: tilt(roll * .9, pitch) });
        if (slide !== undefined) gun.push({ t: slide - .05, tilt: tilt(roll * .4, pitch * .8) }, { t: slide + .02, tilt: tilt(roll * .4, pitch * .8, 0, [0, 0, -.015]) }, { t: Math.min(1, slide + .15), tilt: tilt() });
        else gun.push({ t: Math.min(1, inn + .15), tilt: tilt() });
    }

    private clipKeys(keys: Key[], gun: GunKey[], open: number, clipIn: number, close: number, plan: Plan, r: () => number) {
        const p = this.o.points, g = this.rest[0];
        const bolt = p.bolt ?? add(p.eject ?? p.grip, [.04, 0, -.06]);
        const port = add(p.eject ?? add(bolt, [-.03, .01, -.02]), [0, .045, 0]);
        const k = (at: Point3, extra: Partial<HandPose> = {}): HandPose => ({ at, frame: F.pinch, close: .6, weight: 1, ...extra });
        this.key(keys, 0, 0, g);
        this.key(keys, 0, open - .05, k(add(bolt, [.01, 0, 0])));
        this.key(keys, 0, open, k(add(bolt, [.01, .02, .09])));
        const fetch = open + (clipIn - open) * .35;
        this.key(keys, 0, fetch, { at: this.pouch[0], frame: F.thumb, close: .7, weight: 1 });
        this.key(keys, 0, fetch + .03, { at: this.pouch[0], frame: F.thumb, close: .7, weight: 1, holds: "clip" });
        let t = fetch + (clipIn - fetch) * .5;
        this.key(keys, 0, t, { at: add(port, [0, .06, 0]), frame: F.thumb, close: .7, weight: 1, holds: "clip" });
        const step = (clipIn - .06 - t) / (plan.misses + 1);
        for (let i = 0; i < plan.misses; i++)
        {
            this.key(keys, 0, t + step * .6, { at: add(port, [(r() - .5) * .03, .03, (r() - .5) * .03]), frame: F.thumb, close: .7, weight: 1, holds: "clip" });
            this.key(keys, 0, t + step, { at: add(port, [0, .06, 0]), frame: F.thumb, close: .7, weight: 1, holds: "clip" });
            t += step;
        }
        this.key(keys, 0, clipIn - .06, { at: add(port, [0, .025, 0]), frame: F.thumb, close: .7, weight: 1, holds: "clip" });
        // thumb strips the rounds down
        this.key(keys, 0, clipIn, { at: add(port, [0, -.01, .015]), frame: F.thumb, close: .3, weight: 1 });
        this.key(keys, 0, close - .06, k(add(bolt, [.01, .02, .09])));
        this.key(keys, 0, close - .02, k(add(bolt, [.01, .02, 0])));
        this.key(keys, 0, close, k(bolt));
        this.key(keys, 0, Math.min(1, close + .12), g);
        gun.push({ t: 0, tilt: tilt() }, { t: open, tilt: tilt(.2, .1) }, { t: clipIn - .05, tilt: tilt(.25, .14) }, { t: clipIn, tilt: tilt(.25, .12, 0, [0, -.01, 0]) },
            { t: close, tilt: tilt(.15, .06) }, { t: Math.min(1, close + .12), tilt: tilt() });
    }

    private roundKeys(keys: Key[], gun: GunKey[], cues: Cue[], plan: Plan, r: () => number) {
        const p = this.o.points, a = this.o.action;
        const ins = cues.filter(c => c[1] === "round-in").map(c => c[0]);
        // lever / pump: the support hand feeds the gate under / right of the receiver, the gun rolls over; bolt tubes: the trigger hand at the port
        const tube = a === "lever" || a === "pump";
        const hand: 0 | 1 = tube ? 1 : 0, rest = this.rest[hand], pouch = this.pouch[hand];
        const gate = tube ? add(p.eject ?? add(p.grip, [0, .03, -.1]), a === "lever" ? [.025, -.03, -.02] : [0, -.05, -.04]) : add(p.eject ?? p.grip, [0, .035, 0]);
        const f: Frame = tube ? { axis: [0, 0, -1], palm: [0, 1, 0], radius: .01 } : F.thumb;
        const open = cues.find(c => c[1] === "bolt-open")?.[0], close = cues.find(c => c[1] === "bolt-close")?.[0];
        const bolt = p.bolt ?? add(p.eject ?? p.grip, [.04, 0, -.06]);
        if (!tube && open !== undefined)
        {
            this.key(keys, 0, open - .04, { at: bolt, frame: F.pinch, close: .6, weight: 1 });
            this.key(keys, 0, open + .02, { at: add(bolt, [.01, .02, .09]), frame: F.pinch, close: .6, weight: 1 });
        }
        else this.key(keys, hand, Math.max(0, (ins[0] ?? .5) - .1), rest);
        for (let i = 0; i < ins.length; i++)
        {
            const t = ins[i], prev = i ? ins[i - 1] : (ins[0] - .1);
            const gap = Math.max(.03, t - prev);
            this.key(keys, hand, t - gap * .7, { at: pouch, frame: f, close: .9, weight: 1 });
            this.key(keys, hand, t - gap * .6, { at: pouch, frame: f, close: .9, weight: 1, holds: "round" });
            if (r() < plan.tremor * .35)
                this.key(keys, hand, t - gap * .25, { at: add(gate, [(r() - .5) * .03, .015, (r() - .5) * .03]), frame: f, close: .9, weight: 1, holds: "round" });
            this.key(keys, hand, t - gap * .12, { at: add(gate, [0, tube ? -.02 : .02, .01]), frame: f, close: .9, weight: 1, holds: "round" });
            this.key(keys, hand, t, { at: gate, frame: f, close: .4, weight: 1 });
        }
        const last = ins[ins.length - 1] ?? .9;
        if (!tube && close !== undefined)
        {
            this.key(keys, 0, close - .03, { at: add(bolt, [.01, .02, .09]), frame: F.pinch, close: .6, weight: 1 });
            this.key(keys, 0, close, { at: bolt, frame: F.pinch, close: .6, weight: 1 });
            this.key(keys, 0, Math.min(1, close + .07), rest);
        }
        else this.key(keys, hand, Math.min(1, last + .1), rest);
        const roll = tube ? (a === "lever" ? -.5 : .6) : .2;
        gun.push({ t: Math.max(0, (ins[0] ?? .5) - .12), tilt: tilt() }, { t: ins[0] ?? .5, tilt: tilt(roll, .1) }, { t: last, tilt: tilt(roll, .1) }, { t: Math.min(1, last + .12), tilt: tilt() });
    }

    private breakKeys(keys: Key[], gun: GunKey[], cues: Cue[], plan: Plan, r: () => number) {
        const open = cues.find(c => c[1] === "bolt-open")?.[0] ?? .1, close = cues.find(c => c[1] === "bolt-close")?.[0] ?? .85;
        const ins = cues.filter(c => c[1] === "round-in").map(c => c[0]);
        const p = this.o.points, chamber = add(p.eject ?? add(p.grip, [0, .04, -.12]), [0, .04, -.02]);
        const sup = this.rest[1], f: Frame = { axis: [0, 0, -1], palm: [0, -1, 0], radius: .008 };
        this.key(keys, 1, Math.max(0, open - .05), sup);
        for (let i = 0; i < ins.length; i++)
        {
            const t = ins[i];
            this.key(keys, 1, t - .14, { at: this.pouch[1], frame: f, close: .9, weight: 1 });
            this.key(keys, 1, t - .1, { at: this.pouch[1], frame: f, close: .9, weight: 1, holds: "round" });
            this.key(keys, 1, t - .03, { at: add(chamber, [(r() - .5) * .02 * plan.tremor, .04, 0]), frame: f, close: .9, weight: 1, holds: "round" });
            this.key(keys, 1, t, { at: chamber, frame: f, close: .4, weight: 1 });
        }
        this.key(keys, 1, close, sup);
        gun.push({ t: Math.max(0, open - .05), tilt: tilt() }, { t: open + .05, tilt: tilt(0, -.45, 0, [0, -.03, 0]) }, { t: close - .03, tilt: tilt(0, -.45, 0, [0, -.03, 0]) },
            { t: close, tilt: tilt(0, .05) }, { t: Math.min(1, close + .08), tilt: tilt() });
    }

    // ---- sampling

    private dropAt(inn: number) { return inn - .3; }

    private key(keys: Key[], hand: 0 | 1, t: number, pose: HandPose) { keys.push({ t: clamp(t), hand, pose: this.o.left ? mirror(pose) : pose }); }

    private sample(keys: Key[], gun: GunKey[], t: number): Sample {
        const hands = [0, 1].map(h => {
            const ks = keys.filter(k => k.hand === h).sort((a, b) => a.t - b.t);
            if (!ks.length) return { ...this.rest[h] };
            if (t <= ks[0].t) return blend(this.rest[h], ks[0].pose, 0);
            for (let i = 1; i < ks.length; i++)
                if (t <= ks[i].t)
                {
                    const a = ks[i - 1], b = ks[i], u = ease((t - a.t) / Math.max(1e-4, b.t - a.t));
                    return blend(a.pose, b.pose, u);
                }
            return { ...ks[ks.length - 1].pose };
        }) as [HandPose, HandPose];
        gun.sort((a, b) => a.t - b.t);
        let g = tilt();
        if (gun.length)
        {
            if (t <= gun[0].t) g = gun[0].tilt;
            else if (t >= gun[gun.length - 1].t) g = gun[gun.length - 1].tilt;
            else for (let i = 1; i < gun.length; i++)
                if (t <= gun[i].t)
                {
                    const a = gun[i - 1].tilt, b = gun[i].tilt, u = ease((t - gun[i - 1].t) / Math.max(1e-4, gun[i].t - gun[i - 1].t));
                    g = { roll: a.roll + (b.roll - a.roll) * u, pitch: a.pitch + (b.pitch - a.pitch) * u, yaw: a.yaw + (b.yaw - a.yaw) * u, lift: lerp(a.lift, b.lift, u) };
                    break;
                }
        }
        return { hands, gun: g };
    }

    /** panic: a fast small shake on the busy hand + the gun */
    shake(s: Sample, t: number, plan: Plan) {
        const a = plan.tremor * .006, w = t * 90 + plan.seed;
        for (const h of s.hands)
            if (h.weight > .1) h.at = add(h.at, [Math.sin(w * 1.3) * a, Math.sin(w * 1.7 + 1) * a, Math.sin(w * 1.1 + 2) * a]);
        s.gun.roll += Math.sin(w * .9) * plan.tremor * .03;
        s.gun.pitch += Math.sin(w * 1.2 + 1) * plan.tremor * .02;
    }
}

function tilt(roll = 0, pitch = 0, yaw = 0, lift: Point3 = [0, 0, 0]): GunTilt { return { roll, pitch, yaw, lift }; }

function blend(a: HandPose, b: HandPose, u: number): HandPose {
    return {
        at: lerp(a.at, b.at, u),
        frame: { axis: unit(lerp(a.frame.axis, b.frame.axis, u)), palm: unit(lerp(a.frame.palm, b.frame.palm, u)), radius: a.frame.radius + (b.frame.radius - a.frame.radius) * u },
        close: a.close + (b.close - a.close) * u,
        weight: a.weight + (b.weight - a.weight) * u,
        holds: u < .5 ? a.holds : b.holds,
    };
}

function mirror(p: HandPose): HandPose {
    const m = (v: Point3): Point3 => [-v[0], v[1], v[2]];
    return { ...p, at: m(p.at), frame: { ...p.frame, axis: m(p.frame.axis), palm: m(p.frame.palm) } };
}

/** `model.hands.json` (`tools/blender/packs/gun-export.py`): per frame, per hand (trigger then support) at, thumb axis, palm, close, holds */
export type BakedFile = { fps: number; clips: Record<string, (Point3 | number)[][]> };
const HELD = [undefined, "mag", "clip", "round"] as const;

/** The owner's hand clips (keyed in the workshop), sampled like the generated paths. `has(clip)` first. */
export class Baked {
    constructor(readonly file: BakedFile) { }
    has(clip: string) { return !!this.file.clips[clip]?.length; }
    /** `t` 0..1 through the clip */
    sample(clip: string, t: number, radius = [.015, .022]): [HandPose, HandPose] {
        const c = this.file.clips[clip], n = c.length - 1, f = clamp(t) * n, i = Math.min(n - 1, Math.floor(f)), u = f - i;
        const a = c[Math.max(0, i)], b = c[Math.min(n, i + 1)];
        return [0, 1].map(h => {
            const o = h * 5, pa = pose(a, o, radius[h]), pb = pose(b, o, radius[h]);
            return blend(pa, pb, u);
        }) as [HandPose, HandPose];
    }
}

function pose(f: (Point3 | number)[], o: number, radius: number): HandPose {
    return { at: f[o] as Point3, frame: { axis: f[o + 1] as Point3, palm: f[o + 2] as Point3, radius }, close: f[o + 3] as number, holds: HELD[f[o + 4] as number], weight: 1 };
}
