import { DEFAULT_RULES, mergeRules, ramp } from "./rules";
import { ABILITIES, STATES, TRAITS, type Ability, type Action, type Body, type CallKind, type Preset, type Range, type Rule, type Sex, type Signal, type StateKey, type Tier, type Trait } from "./types";

/** small seeded random (mulberry32) */
export function random(seed: number) {
    let a = seed >>> 0;
    return () => {
        a = (a + 0x6d2b79f5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

const roll = (r: Range | undefined, rnd: () => number, fallback = 0) =>
    r === undefined ? fallback : typeof r === "number" ? r : r[0] + (r[1] - r[0]) * rnd();

export interface AnimalOptions {
    preset: Preset;
    seed?: number;
    x?: number; y?: number; z?: number;
    /** years; default a random adult age (young share in groups is the sim's job) */
    age?: number;
    sex?: Sex;
    /** traits pinned for this one (e.g. an extra curious calf) */
    traits?: Partial<Record<Trait, number>>;
    /** entity id it follows (pets) */
    owner?: string;
    /** anything the game wants to hang on it (model, clips, mixer) */
    model?: unknown;
    /** kept to a spot: never further than `r` m from x / z (a paddock, a rope) */
    tether?: Tether;
    /** stands where it is (a horse in a stall): turns, looks, eats, rests, never walks off */
    still?: boolean;
}

export interface Tether { x: number; z: number; r: number }

type BodyValues = Record<keyof Body, number>;
let ids = 0;

/** one animal: rolled body + personality, live state, live (modulated) traits */
export class Animal {
    readonly id = ++ids;
    readonly preset: Preset;
    readonly sex: Sex;
    readonly body: BodyValues;
    /** rolled once, never changes */
    readonly base: Record<Trait, number>;
    /** base + rules, recomputed every think */
    readonly traits: Record<Trait, number>;
    /** body multipliers from rules */
    readonly ability: Record<Ability, number>;
    readonly state: Record<StateKey, number>;
    /** what the rules read, last think */
    readonly signals: Partial<Record<Signal, number>> = {};
    /** how strongly this one reacts to each rule (own nature), .6..1.4 */
    readonly rules: { rule: Rule; gain: number }[];
    age: number;
    health = 1;
    owner?: string;
    model?: unknown;

    x: number; y: number; z: number;
    vx = 0; vy = 0; vz = 0;
    heading: number;
    action: Action = "wait";
    /** detail inside the action: "stalk", "charge", "to water", .. */
    phase = "";
    /** what it acts on: animal id, entity id or a spot */
    target?: { animal?: number; entity?: string; x: number; y: number; z: number };
    /** why the last choice won, for debug */
    scores: Partial<Record<Action, number>> = {};
    /** seconds in this action */
    since = 0;
    tier: Tier = "near";
    group?: number;
    mother?: number;
    /** memory: spots + who scared it */
    memory: { water?: { x: number; z: number }; food?: { x: number; z: number }; shelter?: { x: number; y: number; z: number }; threat?: { x: number; z: number; id?: number | string; at: number } } = {};
    /** got used to loud things 0..1 */
    used = 0;
    /** health lost per second (a lung / heart shot bleeds out) */
    bleed = 0;
    /** who made it bleed */
    bleedFrom?: number | string;
    /** seconds pushing without getting anywhere (drops the target) */
    stuck = 0;
    /** kept to a spot (see AnimalOptions.tether) */
    tether?: Tether;
    /** stands put (see AnimalOptions.still) */
    still = false;
    /** sim time of its last strike (the game restarts the attack clip on it) */
    struck = -9;
    /** sim time of its next idle call / its last call; a pending answer */
    nextCall = -1;
    lastCall = -9;
    answer?: { at: number; kind: CallKind };
    /** action it called on last (alarm / angry once per change) */
    callAct?: Action;
    /** sim seconds of the next think */
    next = 0;
    /** offset from the group's centre (far tier) */
    offset = { x: 0, z: 0 };
    readonly rnd: () => number;

    constructor(o: AnimalOptions) {
        const p = this.preset = o.preset;
        this.tether = o.tether; this.still = !!o.still;
        const rnd = this.rnd = random(o.seed ?? Math.floor(Math.random() * 2 ** 31));
        this.sex = o.sex ?? (rnd() < (p.males ?? .5) ? "male" : "female");
        this.body = Object.fromEntries(Object.entries(p.body).map(([k, r]) => [k, roll(r, rnd)])) as BodyValues;
        const adult = this.body.adult, life = this.body.lifespan;
        this.age = o.age ?? adult + (life * .75 - adult) * rnd();
        this.base = Object.fromEntries(TRAITS.map(t => [t, Math.min(1, Math.max(0, o.traits?.[t] ?? roll(p.traits[t], rnd, .3)))])) as Record<Trait, number>;
        this.traits = { ...this.base };
        this.ability = Object.fromEntries(ABILITIES.map(a => [a, 1])) as Record<Ability, number>;
        this.state = Object.fromEntries(STATES.map(s => [s, 0])) as Record<StateKey, number>;
        this.state.hunger = rnd() * .5;
        this.state.thirst = rnd() * .4;
        this.state.tired = rnd() * .5;
        this.state.boredom = rnd() * .3;
        this.rules = mergeRules(DEFAULT_RULES, p.rules).map(rule => ({ rule, gain: .6 + .8 * rnd() }));
        this.owner = o.owner;
        this.model = o.model;
        this.x = o.x ?? 0; this.y = o.y ?? 0; this.z = o.z ?? 0;
        this.heading = rnd() * Math.PI * 2;
        // grown up size / mass scale with age
        const g = this.growth;
        if (g < 1) { const k = .3 + .7 * g; this.body.size *= k; this.body.mass *= k * k * k; this.body.damage *= k; this.body.reach *= k; }
    }

    get alive() { return this.health > 0; }
    /** 0 newborn .. 1 grown */
    get growth() { return Math.min(1, this.age / Math.max(1e-6, this.body.adult)); }
    get young() { return this.growth < 1; }
    /** label: calf / bull / cow / wolf */
    get name() {
        const n = this.preset.names;
        return (this.young ? n?.young : this.sex === "male" ? n?.male : n?.female) ?? this.preset.name ?? this.preset.id;
    }
    speed(run: boolean) { return (run ? this.body.run : this.body.walk) * this.ability.speed; }

    /** base + every rule, then clamp; signals must be set */
    modulate() {
        const t = this.traits as Record<string, number>, ab = this.ability as Record<string, number>, push: Record<string, number> = {};
        for (const k of TRAITS) t[k] = this.base[k];
        for (const k of ABILITIES) ab[k] = 0;
        for (const { rule, gain } of this.rules) {
            if (rule.sex && rule.sex !== this.sex) continue;
            const v = this.signals[rule.from];
            if (!v) continue;
            const d = rule.amount * gain * ramp(v, rule.at?.[0], rule.at?.[1]);
            if (rule.to in t) t[rule.to] += d;
            else if (rule.to in ab) ab[rule.to] += d;
            else push[rule.to] = (push[rule.to] ?? 0) + d;
        }
        for (const k of TRAITS) t[k] = Math.min(1, Math.max(0, t[k]));
        for (const k of ABILITIES) ab[k] = Math.max(.1, 1 + ab[k]);
        return push as Partial<Record<StateKey, number>>;
    }

    /** a plain list for a debug panel */
    describe() {
        const f = (v: number) => Math.round(v * 100) / 100;
        return {
            id: this.id, name: this.name, preset: this.preset.id, sex: this.sex, age: f(this.age), health: f(this.health), tier: this.tier,
            action: this.action + (this.phase ? ` (${this.phase})` : ""),
            state: Object.fromEntries(STATES.map(k => [k, f(this.state[k])])),
            traits: Object.fromEntries(TRAITS.map(k => [k, [f(this.base[k]), f(this.traits[k])]])),
            ability: Object.fromEntries(ABILITIES.map(k => [k, f(this.ability[k])])),
            signals: Object.fromEntries(Object.entries(this.signals).filter(([, v]) => v).map(([k, v]) => [k, f(v!)])),
            scores: Object.fromEntries(Object.entries(this.scores).sort((a, b) => b[1] - a[1]).map(([k, v]) => [k, f(v)])),
        };
    }
}
