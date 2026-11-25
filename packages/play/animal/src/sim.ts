import { Animal, random, type AnimalOptions, type Tether } from "./animal";
import { ramp } from "./rules";
import type { Action, Box, CallKind, Circle, Entity, Event, Obstacles, Point, Preset, Segment, Tier, World } from "./types";

export interface Group {
    id: number;
    preset: Preset;
    members: Animal[];
    /** prey the pack works on */
    hunt?: number;
    /** carcass the pack eats */
    feast?: number;
    /** swarm / herd home spot */
    home: { x: number; z: number };
    /** shared wander goal */
    goal?: { x: number; z: number; until: number };
}

export interface SimOptions {
    seed?: number;
    /** game hours per real second for needs (1/60: a minute is an hour) */
    hours?: number;
    /** tier distances from `focus`, m */
    near?: number;
    mid?: number;
    /** seconds between thinks per tier */
    think?: { near: number; mid: number; far: number };
}

const DEFAULTS: Required<SimOptions> = { seed: 1, hours: 1 / 60, near: 90, mid: 300, think: { near: .2, mid: .7, far: 3 } };
const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const CELL = 16;

/**
 * Every animal of a world: senses, needs, a scored choice of what to do, steering, groups, events.
 * Detail by distance to `focus`: near = full brain often, mid = brain less often, far = the group moves as one.
 */
export class Animals {
    readonly animals: Animal[] = [];
    readonly groups = new Map<number, Group>();
    /** players / soldiers / cars the animals react to */
    entities: Entity[] = [];
    /** detail centre (the camera / player) */
    focus: Point = { x: 0, y: 0, z: 0 };
    time = 0;
    o: Required<SimOptions>;
    stats = { near: 0, mid: 0, far: 0, thinks: 0 };
    /** an animal reached an entity it attacks: `speed` closing m/s, `damage` 0..1 of a grown human (the game knocks / hurts) */
    onstrike?: (a: Animal, e: Entity, hit: { speed: number; damage: number; direction: [number, number] }) => void;
    /** every event, for drawing / audio */
    onevent?: (e: Event) => void;
    /** an animal calls (moo, bleat, roar): `range` m it carries; the game plays it */
    oncall?: (a: Animal, kind: CallKind, range: number) => void;
    private byId = new Map<number, Animal>();
    private grid = new Map<number, Animal[]>();
    private meat = new Map<number, number>();
    private distress = new Map<number, { about: number; source?: number | string; x: number; z: number; at: number }>();
    private lastCall = new Map<number, number>();
    private lastStrike = new Map<number, number>();
    private rnd: () => number;
    private groupIds = 0;
    private thinkCount = 0;
    private thinkClock = 0;

    constructor(readonly world: World, options: SimOptions = {}) {
        this.o = { ...DEFAULTS, ...options, think: { ...DEFAULTS.think, ...options.think } };
        this.rnd = random(this.o.seed);
    }

    get(id: number) { return this.byId.get(id); }

    /** one animal, optionally into a group */
    add(o: AnimalOptions, group?: Group) {
        const a = new Animal({ seed: Math.floor(this.rnd() * 2 ** 31), ...o });
        a.y = this.groundY(a);
        a.next = this.time + this.rnd() * .3;
        this.animals.push(a);
        this.byId.set(a.id, a);
        if (group) { a.group = group.id; group.members.push(a); }
        return a;
    }

    /** a group the size the preset says (young linked to mothers, a grown male first if `leaderMale`) */
    spawn(preset: Preset, x: number, z: number, o: { count?: number; owner?: string; traits?: AnimalOptions["traits"]; sex?: AnimalOptions["sex"]; age?: number; state?: Partial<Animal["state"]>; tether?: number | Tether; still?: boolean } = {}) {
        const tether = typeof o.tether === "number" ? { x, z, r: o.tether } : o.tether;
        const g: Group = { id: ++this.groupIds, preset, members: [], home: { x, z } };
        this.groups.set(g.id, g);
        const [lo, hi] = preset.group ?? [1, 1];
        const count = o.count ?? Math.round(lo + (hi - lo) * this.rnd());
        const size = typeof preset.body.size === "number" ? preset.body.size : preset.body.size[1];
        const spread = Math.sqrt(count) * Math.max(size * 2, preset.medium === "air" && preset.social === "swarm" ? .5 : 2);
        const young = Math.floor(count * (preset.young ?? 0));
        const adultAge = (typeof preset.body.adult === "number" ? preset.body.adult : preset.body.adult[0]);
        for (let i = 0; i < count; i++) {
            const isYoung = o.age === undefined && i >= count - young && count > 1;
            const ang = this.rnd() * Math.PI * 2, r = spread * Math.sqrt(this.rnd());
            const a = this.add({
                preset, x: x + Math.cos(ang) * r, z: z + Math.sin(ang) * r, owner: o.owner,
                sex: i === 0 && preset.leaderMale ? "male" : i > 0 && i < count - young && preset.leaderMale ? "female" : undefined,
                age: o.age ?? (isYoung ? adultAge * (.1 + .7 * this.rnd()) : undefined), traits: o.traits,
                ...(o.sex ? { sex: o.sex } : {}), tether, still: o.still,
            }, g);
            if (o.state) Object.assign(a.state, o.state);
            if (isYoung) {
                const mothers = g.members.filter(m => !m.young && m.sex === "female");
                const m = mothers[Math.floor(this.rnd() * mothers.length)];
                if (m) { a.mother = m.id; a.x = m.x + (this.rnd() - .5) * 3; a.z = m.z + (this.rnd() - .5) * 3; a.y = this.groundY(a); }
            }
        }
        return g;
    }

    remove(a: Animal) {
        const i = this.animals.indexOf(a);
        if (i >= 0) this.animals.splice(i, 1);
        this.byId.delete(a.id);
        const g = a.group ? this.groups.get(a.group) : undefined;
        if (g) { g.members.splice(g.members.indexOf(a), 1); if (!g.members.length) this.groups.delete(g.id); }
    }

    /** a sound / smell: animals in reach react (gunshot scares, distress calls kin, death warns) */
    emit(e: Event) {
        this.onevent?.(e);
        for (const a of this.animals) {
            if (!a.alive || a.id === e.source) continue;
            const d = Math.hypot(a.x - e.x, a.z - e.z);
            const reach = e.loud * clamp(a.body.hearing * a.ability.hearing / 120, .25, 2);
            const k = 1 - d / reach;
            if (k <= 0) continue;
            const t = a.traits, s = a.state;
            if (e.kind === "distress" || e.kind === "death") {
                const victim = e.about ? this.byId.get(e.about) : undefined;
                const kin = victim && (victim.group === a.group || victim.preset.id === a.preset.id);
                if (kin) {
                    this.distress.set(a.id, { about: e.about!, source: e.source, x: e.x, z: e.z, at: this.time });
                    s.fear = Math.max(s.fear, k * (.2 + t.fear * .6) * (1 - t.empathy * .5));
                    a.memory.threat = { x: e.x, z: e.z, id: e.source, at: this.time };
                } else if (a.preset.eats && victim && this.eats(a, victim)) {
                    a.memory.food = { x: e.x, z: e.z };
                }
            } else if (e.kind === "call") {
                if (this.byId.get(e.source as number)?.group === a.group) a.memory.food ??= { x: e.x, z: e.z };
            } else {
                // a loud bang: everything jumps, the wild more; a raging / berserk one charges the source
                const scare = k * (.5 + t.fear) * (.6 + .4 * t.wild) * (1 - a.used * .7);
                if (s.rage > .3 || (t.berserk > .5 && s.pain > .2)) s.rage = clamp(s.rage + k * t.berserk);
                else s.fear = clamp(Math.max(s.fear, scare * 1.4));
                a.used = clamp(a.used + .04 * k);
                s.stress = clamp(s.stress + k * .3);
                a.memory.threat = { x: e.x, z: e.z, id: e.source, at: this.time };
            }
            if (a.tier !== "far") a.next = Math.min(a.next, this.time + .05 + this.rnd() * .2);
        }
    }

    /** damage from a weapon or a bite; the hit one calls out, dies at 0 */
    hurt(a: Animal, damage: number, from?: number | string) {
        if (!a.alive) return;
        a.health = clamp(a.health - damage);
        a.used = 0;
        const s = a.state, t = a.traits;
        s.pain = clamp(s.pain + damage * 2.5);
        s.stress = clamp(s.stress + damage * 2);
        s.rage = clamp(s.rage + damage * 3 * t.berserk + damage * t.aggression);
        if (s.rage < .4) s.fear = clamp(s.fear + damage * 3);
        const src = typeof from === "number" ? this.byId.get(from) : this.entities.find(e => e.id === from);
        if (src) a.memory.threat = { x: src.x, z: src.z, id: from, at: this.time };
        if (damage > .02) a.next = this.time;
        if (damage > .03 && a.alive && this.time - a.lastCall > .8) this.call(a, "hurt");
        if (!a.alive) {
            a.action = "dead"; a.phase = ""; a.vx = a.vz = a.vy = 0;
            a.y = this.world.height(a.x, a.z);
            this.meat.set(a.id, a.body.mass);
            this.call(a, "death");
            this.emit({ kind: "death", x: a.x, y: a.y, z: a.z, loud: 60, about: a.id, source: from });
            return;
        }
        const last = this.lastCall.get(a.id) ?? -9;
        if (this.time - last > 1.5 && damage > .02) {
            this.lastCall.set(a.id, this.time);
            this.emit({ kind: "distress", x: a.x, y: a.y, z: a.z, loud: 60 + a.body.size * 20, about: a.id, source: from });
        }
    }

    /**
     * A bullet hit `a` at `point` (world): head = almost always dead, heart / lungs (front of the chest) = hard + bleeds out,
     * legs = half + slows it, body = plain. `power` 1 = a rifle round. Returns the zone.
     */
    shot(a: Animal, point: ArrayLike<number>, power = 1, from?: number | string): "head" | "vitals" | "body" | "leg" {
        const s = a.body.size, h = Math.max(.2, s * (a.preset.medium === "land" ? .55 : .35));
        const fx = Math.sin(a.heading), fz = Math.cos(a.heading);
        const fwd = ((point[0] - a.x) * fx + (point[2] - a.z) * fz) / s, up = (point[1] - a.y) / h;
        const zone = fwd > .3 && up > .45 ? "head" : up < .3 && a.preset.medium === "land" ? "leg" : fwd > .05 && up < .8 ? "vitals" : "body";
        const base = power * 7 / (Math.sqrt(a.body.mass) + 4);
        if (zone === "head") this.hurt(a, a.rnd() < .9 ? 1 : .6, from);
        else if (zone === "vitals") { this.hurt(a, base * 2, from); if (a.alive) { a.bleed += .03 + base * .1; a.bleedFrom = from; } }
        else if (zone === "leg") { this.hurt(a, base * .5, from); a.state.pain = clamp(a.state.pain + .3); }
        else { this.hurt(a, base, from); if (a.alive) { a.bleed += base * .02; a.bleedFrom = from; } }
        return zone;
    }

    /** does `a` hunt `b` */
    eats(a: Animal, b: Animal) {
        const e = a.preset.eats;
        if (!e || a.preset.id === b.preset.id) return false;
        return e.includes(b.preset.id) || !!b.preset.tags?.some(t => e.includes(t));
    }

    update(dt: number) {
        dt = Math.min(dt, .1);
        this.time += dt;
        this.tiers();
        this.rebuild();
        for (const a of this.animals) {
            if (!a.alive) continue;
            a.since += dt;
            const lead = this.leader(a);
            if (a.tier === "far" && lead && lead !== a) {
                // the group moves as one: follow the leader's spot, copy what it does
                a.x = lead.x + a.offset.x; a.z = lead.z + a.offset.z; a.y = this.groundY(a, lead.y);
                a.heading = lead.heading; a.action = lead.action; a.phase = "";
                if (this.time >= a.next) { this.needs(a, this.time - (a.next - this.o.think.far)); a.next = this.time + this.o.think.far; }
                continue;
            }
            if (a.bleed > 0) { this.hurt(a, a.bleed * dt, a.bleedFrom); if (!a.alive) continue; }
            if (this.time >= a.next) this.think(a);
            this.move(a, dt);
            this.voice(a);
        }
        this.thinkClock += dt;
        if (this.thinkClock > 1) { this.stats.thinks = Math.round(this.thinkCount / this.thinkClock); this.thinkCount = 0; this.thinkClock = 0; }
    }

    // ---------------------------------------------------------------- calls
    /** now and then: idle calls on a timer, alarm / angry on the change, a lost young cries, kin answer late */
    private voice(a: Animal) {
        const v = a.preset.voice, now = this.time;
        if (!v) return;
        const act = a.action;
        if (a.nextCall < 0) a.nextCall = now + v.every[0] * a.rnd() + v.every[1] * a.rnd() * .5;
        if (act !== a.callAct) {
            const was = a.callAct; a.callAct = act;
            if (was !== undefined && now - a.lastCall > 3) {
                if (act === "flee" && a.rnd() < .5) return this.call(a, "alarm");
                if ((act === "attack" || act === "defend") && a.rnd() < .7) return this.call(a, "angry");
            }
        }
        if (act === "sleep") return;
        if (a.answer && now >= a.answer.at) { const k = a.answer.kind; a.answer = undefined; return this.call(a, k, true); }
        if (now < a.nextCall) return;
        a.nextCall = now + v.every[0] + (v.every[1] - v.every[0]) * a.rnd();
        const mother = a.young && a.mother ? this.byId.get(a.mother) : undefined;
        if (mother && Math.hypot(mother.x - a.x, mother.z - a.z) > 15) { a.nextCall = now + 4 + a.rnd() * 6; return this.call(a, "young"); }
        this.call(a, "idle");
    }

    /** it calls: the game hears it; kin in earshot may answer (answers aren't answered) */
    call(a: Animal, kind: CallKind, isAnswer = false) {
        const v = a.preset.voice;
        if (!v) return;
        a.lastCall = this.time;
        const range = v.range * (a.young ? .6 : 1) * (kind === "alarm" || kind === "angry" || kind === "hurt" ? 1.3 : 1);
        this.oncall?.(a, kind, range);
        if (isAnswer || (kind !== "idle" && kind !== "young")) return;
        let n = 0;
        for (const b of this.animals) {
            if (b === a || !b.alive || b.preset !== a.preset || b.action === "sleep" || b.answer || this.time - b.lastCall < 5) continue;
            const d = Math.hypot(b.x - a.x, b.z - a.z);
            if (d > range * .6) continue;
            const mom = kind === "young" && a.mother === b.id;
            if (!mom && (n >= 2 || b.rnd() > (v.answer ?? 0))) continue;
            n++;
            b.answer = { at: this.time + .7 + b.rnd() * 2.5 + d / 340, kind: "idle" };
            b.nextCall = Math.max(b.nextCall, this.time + v.every[0]);
        }
    }

    // ---------------------------------------------------------------- detail
    private tiers() {
        const f = this.focus, s = this.stats;
        s.near = s.mid = s.far = 0;
        for (const g of this.groups.values()) {
            const lead = g.members.find(m => m.alive) ?? g.members[0];
            if (!lead) continue;
            // a group shares a tier (by its closest member) so a herd never splits in detail
            let d = Infinity;
            for (const m of g.members) d = Math.min(d, Math.hypot(m.x - f.x, m.z - f.z));
            const was = lead.tier, slack = was === "near" ? 1.1 : was === "mid" ? 1.1 : 1;
            const tier: Tier = d < this.o.near * (was === "near" ? slack : 1) ? "near" : d < this.o.mid * (was !== "far" ? slack : 1) ? "mid" : "far";
            for (const m of g.members) {
                if (tier === "far" && m.tier !== "far") { m.offset.x = m.x - lead.x; m.offset.z = m.z - lead.z; }
                if (m.tier === "far" && tier !== "far") m.next = this.time + this.rnd() * this.o.think[tier];
                m.tier = tier;
                if (m.alive) s[tier]++;
            }
        }
    }

    private leader(a: Animal) {
        const g = a.group ? this.groups.get(a.group) : undefined;
        if (!g) return a;
        for (const m of g.members) if (m.alive && !m.young) return m;
        return g.members.find(m => m.alive) ?? a;
    }

    private rebuild() {
        this.grid.clear();
        for (const a of this.animals) {
            if (a.tier === "far" && this.leader(a) !== a) continue;
            const k = this.key(a.x, a.z);
            let c = this.grid.get(k);
            if (!c) this.grid.set(k, c = []);
            c.push(a);
        }
    }
    private key(x: number, z: number) { return (Math.floor(x / CELL) + 4096) * 8192 + Math.floor(z / CELL) + 4096; }
    /** animals within r of x / z (grid), max `cap` cells wide */
    near(x: number, z: number, r: number, out: Animal[] = []) {
        out.length = 0;
        const n = Math.ceil(r / CELL), cx = Math.floor(x / CELL), cz = Math.floor(z / CELL), r2 = r * r;
        for (let i = -n; i <= n; i++) for (let j = -n; j <= n; j++) {
            const c = this.grid.get((cx + i + 4096) * 8192 + cz + j + 4096);
            if (c) for (const a of c) { const dx = a.x - x, dz = a.z - z; if (dx * dx + dz * dz < r2) out.push(a); }
        }
        return out;
    }

    // ---------------------------------------------------------------- needs
    private needs(a: Animal, seconds: number) {
        const h = seconds * this.o.hours, p = a.preset.pace ?? {}, s = a.state, w = this.world;
        const act = a.action, small = 1 / Math.max(.3, a.growth);
        s.hunger = clamp(s.hunger + h / (p.hunger ?? 5) * (act === "sleep" ? .4 : 1) * Math.min(2, small));
        s.thirst = clamp(s.thirst + h / (p.thirst ?? 8) * (1 + s.heat));
        s.full = clamp(s.full - h / (p.digest ?? 3));
        if (act === "sleep") s.tired = clamp(s.tired - h / (p.sleep ?? 5));
        else s.tired = clamp(s.tired + h / (p.awake ?? 14) * (act === "flee" || act === "hunt" || act === "play" ? 2 : act === "rest" ? .3 : 1));
        const idle = act === "wait" || act === "rest" || act === "eat" || act === "wander";
        s.boredom = clamp(s.boredom + (idle ? seconds / 90 : act === "play" || act === "investigate" ? -seconds / 15 : -seconds / 120));
        // weather: wet without cover, cold from temperature + night + wet against fur
        const rain = w.rain?.(a.x, a.z) ?? 0, covered = this.covered(a);
        const wet = covered ? 0 : rain;
        a.signals.wet = clamp((a.signals.wet ?? 0) + (wet - (a.signals.wet ?? 0)) * Math.min(1, seconds / 20));
        const temp = (w.temperature?.(a.x, a.z) ?? .55) - (w.night?.() ?? 0) * .12 - (a.signals.wet ?? 0) * .15 + (covered ? .05 : 0);
        s.cold = clamp((.4 - temp - a.body.fur * .35) * 3);
        s.heat = clamp((temp - .7 - a.body.heat * .3 + (covered ? .1 : 0)) * 3);
        // feelings settle
        const k = (half: number) => Math.exp(-seconds / half);
        s.fear *= k(3 + 10 * a.traits.wary * (1 - a.traits.patience * .5));
        s.rage *= k(6 + a.traits.berserk * 10);
        s.stress = s.stress * k(60) + s.fear * (1 - k(20));
        s.pain = Math.max((1 - a.health) * .6, s.pain * k(40));
        a.used *= k(600);
        // desperation creeps up when starving / thirsty / hurt for long
        const need = Math.max(s.hunger, s.thirst, (1 - a.health) * .8);
        s.desperation = clamp(s.desperation + (need > .7 ? (need - .7) * seconds / 20 : -seconds / 30));
        // starving hurts, rest heals
        if (s.hunger > .98 || s.thirst > .98) a.health = clamp(a.health - h * .02);
        else if (act === "sleep" || act === "rest") a.health = clamp(a.health + h * .01);
        if (a.preset.medium === "water") s.thirst = 0;
    }

    private covered(a: Animal) {
        const sh = a.memory.shelter;
        return !!sh && Math.hypot(sh.x - a.x, sh.z - a.z) < 4;
    }

    // ---------------------------------------------------------------- think
    private scratch: Animal[] = [];
    private think(a: Animal) {
        const dt = this.time - (a.next - this.o.think[a.tier]);
        a.next = this.time + this.o.think[a.tier] * (.8 + .4 * this.rnd());
        this.thinkCount++;
        this.needs(a, Math.max(0, Math.min(dt, 10)));
        const w = this.world, s = a.state, sig = a.signals;
        const night = w.night?.() ?? 0;
        // ---- senses
        const range = Math.min(a.body.sight * a.ability.sight, a.tier === "near" ? 400 : 120);
        const cone = Math.cos(a.body.fov / 360 * Math.PI);
        const fx = Math.sin(a.heading), fz = Math.cos(a.heading);
        const g = a.group ? this.groups.get(a.group) : undefined;
        let threat = 0, threatFrom: { x: number; z: number; id?: number | string } | undefined;
        let crowd = 0, nearestKin = Infinity, parent = 0;
        let prey: Animal | undefined, preyScore = 0, carcass: Animal | undefined, carcassD = Infinity;
        let buddy: Animal | undefined, novel: { x: number; z: number; id?: number | string } | undefined, intruder: Animal | Entity | undefined, intruderD = Infinity;
        const sees = (dx: number, dz: number, d: number, stealth: number) => {
            const reach = range * (1 - .6 * stealth) * (1 - night * .5);
            if (d > reach) return d < a.body.smell * a.ability.smell * .3 || d < a.body.size * 3;
            return d < a.body.size * 4 || (fx * dx + fz * dz) / (d || 1) > cone;
        };
        for (const b of this.near(a.x, a.z, range, this.scratch)) {
            if (b === a) continue;
            const dx = b.x - a.x, dz = b.z - a.z, d = Math.hypot(dx, dz);
            if (!b.alive) {
                if (this.eats(a, b) && (this.meat.get(b.id) ?? 0) > 0 && d < carcassD) { carcass = b; carcassD = d; }
                continue;
            }
            if (!sees(dx, dz, d, b.traits.stealth * (b.action === "hunt" ? 1 : .3))) continue;
            const kin = g && b.group === a.group;
            if (kin) {
                crowd++;
                nearestKin = Math.min(nearestKin, d);
                if (b.mother === a.id && d < 25) parent = 1;
                if ((b.young || b.traits.playful > .4) && b.action !== "sleep" && d < 30 && (!buddy || b.young)) buddy = b;
                continue;
            }
            if (this.eats(b, a)) {
                // a predator: worse when it hunts, when it is big, when we are few
                const hunting = b.action === "hunt" || b.action === "attack" ? 1 : b.action === "sleep" ? .2 : .55;
                const ratio = b.body.mass * (b.group ? 1.5 : 1) / (a.body.mass * (1 + crowd * .4));
                const v = hunting * clamp(Math.sqrt(ratio)) * ramp(1 - d / range, 0, .7);
                if (v > threat) { threat = v; threatFrom = { x: b.x, z: b.z, id: b.id }; }
            } else if (this.eats(a, b)) {
                // prey: easy ones first (young, hurt, alone, small), the same prey as the pack
                const alone = b.group ? 1 - Math.min(1, this.kinNear(b, 18) / 3) : 1;
                let v = (.4 + (b.young ? .5 : 0) + (1 - b.health) + alone * .6) / (.5 + Math.sqrt(b.body.mass / a.body.mass / (g ? g.members.length : 1)));
                v *= 1 - d / range * .5;
                if (g?.hunt === b.id) v += 1;
                if (v > preyScore) { preyScore = v; prey = b; }
            } else if (b.preset.id !== a.preset.id || d < 12) {
                if (!novel && b.preset.id !== a.preset.id) novel = { x: b.x, z: b.z, id: b.id };
                if (d < 14 + a.traits.territorial * 20 && d < intruderD && b.preset.id === a.preset.id && b.sex === a.sex && a.sex === "male") { intruder = b; intruderD = d; }
            }
        }
        let ownerD = Infinity, owner: Entity | undefined;
        for (const e of this.entities) {
            const dx = e.x - a.x, dz = e.z - a.z, d = Math.hypot(dx, dz);
            if (e.id === a.owner) { owner = e; ownerD = d; continue; }
            if (d > range * 1.2 || !sees(dx, dz, d, 0)) continue;
            const v = e.danger * (.2 + .8 * a.traits.wild) * (1 - a.traits.pet * .7) * (1 - a.used * .5) * ramp(1 - d / range, 0, .8);
            if (v > threat) { threat = v; threatFrom = { x: e.x, z: e.z, id: e.id }; }
            if (!novel) novel = { x: e.x, z: e.z, id: e.id };
            if (d < intruderD && d < 10 + a.traits.territorial * 15) { intruder = e; intruderD = d; }
        }
        // ---- signals -> live traits
        const groupSize = g ? g.members.length - 1 : 0;
        sig.hunger = s.hunger; sig.thirst = s.thirst; sig.tired = s.tired; sig.full = s.full; sig.cold = s.cold; sig.heat = s.heat;
        sig.pain = s.pain; sig.fear = s.fear; sig.stress = s.stress; sig.boredom = s.boredom; sig.rage = s.rage; sig.desperation = s.desperation;
        sig.hurt = 1 - a.health;
        sig.young = 1 - a.growth;
        sig.old = clamp((a.age / a.body.lifespan - .6) / .4);
        sig.male = a.sex === "male" && !a.young ? 1 : 0;
        sig.female = a.sex === "female" && !a.young ? 1 : 0;
        sig.night = night;
        sig.rain = w.rain?.(a.x, a.z) ?? 0;
        const season = w.season?.() ?? 0;
        sig.mating = a.young ? 0 : ramp(1 - Math.abs(season - .8) / .1);
        sig.parent = parent;
        sig.alone = groupSize > 0 ? ramp(nearestKin, 12 + a.body.size * 4, 40 + a.body.size * 10) : 0;
        sig.crowd = groupSize > 0 ? clamp(crowd / Math.min(6, groupSize)) : 0;
        sig.threat = threat;
        sig.used = a.used;
        sig.owner = owner ? ramp(1 - ownerD / 30) : 0;
        const push = a.modulate();
        for (const k in push) (s as Record<string, number>)[k] = clamp(s[k as keyof typeof s] + (push[k as keyof typeof push] ?? 0) * dt * this.o.hours * .3);
        const t = a.traits;
        // fear from what it sees now
        if (threat > 0) {
            s.fear = clamp(Math.max(s.fear, threat * (.4 + t.fear * 1.2) * (1 - s.rage)));
            if (threatFrom) a.memory.threat = { ...threatFrom, at: this.time };
        }
        // ---- score each action
        const calm = 1 - s.fear;
        const sc: Partial<Record<Action, number>> = {};
        const memThreat = a.memory.threat && this.time - a.memory.threat.at < 25 ? a.memory.threat : undefined;
        sc.flee = s.fear > .12 && memThreat ? s.fear * 1.3 * (1 - s.rage) * (1.15 - t.risk * .5) : 0;
        sc.scan = memThreat ? t.wary * ramp(s.fear, 0, .2) * (1 - ramp(s.fear, .2, .6)) * .9 + .05 : 0;
        // pack: one hunts -> all join the same prey; a kill -> all eat it together
        let feast = false;
        if (g && g.members.length > 1) {
            const h = g.hunt ? this.byId.get(g.hunt) : undefined;
            if (g.hunt && (!h || (h.alive && Math.hypot(h.x - a.x, h.z - a.z) > 400))) g.hunt = undefined;
            else if (h && !h.alive) { g.feast = h.id; g.hunt = undefined; }
            else if (h && this.eats(a, h)) { prey = h; preyScore = Math.max(preyScore, 1); }
            const f = g.feast ? this.byId.get(g.feast) : undefined;
            if (g.feast && (!f || (this.meat.get(f.id) ?? 0) <= 0)) g.feast = undefined;
            else if (f) { carcass = f; feast = true; }
        }
        const grazer = a.preset.diet === "grass" || a.preset.diet === "plankton" || a.preset.diet === "nectar" || a.preset.diet === "omni" || a.preset.diet === "insect";
        const foodHere = grazer ? (w.food?.(a.x, a.z, a.preset.diet) ?? .6) : 0;
        sc.eat = Math.max(
            grazer && s.hunger > .2 ? s.hunger * (.6 + .5 * t.focus) * calm * (.3 + .7 * Math.max(foodHere, a.memory.food ? .6 : .2)) : 0,
            carcass && (s.hunger > .15 || feast) ? (s.hunger * 1.3 + (feast ? .45 + t.flock * .3 : 0)) * calm : 0,
        );
        sc.hunt = prey && a.preset.eats && (s.hunger > .35 || s.desperation > .2) && a.growth > .6
            ? (s.hunger * (.4 + .6 * t.aggression) * (.5 + t.risk) + s.desperation * .5) * clamp(preyScore) * (1 - s.fear * .8) * (carcass ? .3 : 1) : 0;
        // the pack's prey: join in even when not that hungry
        if (prey && g?.hunt === prey.id && a.growth > .6) sc.hunt = Math.max(sc.hunt, (.6 + t.loyal * .4 + t.flock * .2) * (1 - s.fear * .7));
        sc.drink = a.preset.medium !== "water" && s.thirst > .25 ? s.thirst * 1.1 * calm : 0;
        const circ = a.preset.activity === "day" ? .4 + night * .9 : a.preset.activity === "night" ? .4 + (1 - night) * .9 : a.preset.activity === "dusk" ? .5 + Math.abs(night - .5) * 1.2 : .8;
        sc.sleep = s.tired > .3 ? (s.tired * circ + (s.tired > .85 ? .3 : 0)) * calm * calm * (1 - s.hunger * .5) * (1 - threat) : 0;
        sc.rest = (s.full * .6 + (circ > 1 ? .15 : 0) + s.heat * .3) * calm * (.4 + t.patience * .6) * (1 - s.boredom * .5);
        const cover = Math.max((sig.rain ?? 0) * (1.1 - a.body.fur), s.cold * 1.1, s.heat * .8, night * t.wary * (a.preset.fly?.perch ?? 0) * .6);
        sc.shelter = w.shelter && cover > .15 ? cover * calm * (.5 + t.intelligence * .5) : 0;
        const dis = this.distress.get(a.id);
        const disRecent = dis && this.time - dis.at < 10 ? dis : undefined;
        if (disRecent) {
            const src = typeof disRecent.source === "number" ? this.byId.get(disRecent.source) : this.entities.find(e => e.id === disRecent.source);
            const mine = this.byId.get(disRecent.about)?.mother === a.id || this.byId.get(disRecent.about)?.mother === undefined && a.sex === "male" ? 1.6 : 1;
            const srcMass = src && "body" in src ? src.body.mass : 80;
            const conf = .4 * (sig.crowd ?? 0) + .6 * clamp(Math.sqrt(a.body.mass / srcMass) / 2);
            sc.defend = src && (!("alive" in src) || src.alive) && !a.young ? t.empathy * (.3 + t.aggression) * (.4 + conf) * mine * (1 - s.fear * .5) * 1.3 : 0;
        }
        sc.attack = Math.max(
            s.rage > .3 && memThreat?.id !== undefined ? s.rage * 1.4 : 0,
            intruder ? t.territorial * t.aggression * (1 + (sig.mating ?? 0)) * ramp(1 - intruderD / 25) * 1.2 : 0,
        );
        sc.play = t.playful * (.3 + s.boredom) * calm * (1 - s.hunger) * (1 - s.tired) * (buddy || owner && ownerD < 20 ? 1 : .25) * (1 - threat);
        const mom = a.mother ? this.byId.get(a.mother) : undefined;
        const momD = mom?.alive ? Math.hypot(mom.x - a.x, mom.z - a.z) : 0;
        sc.follow = Math.max(
            owner ? t.pet * t.loyal * ramp(ownerD, 4, 25) * 1.4 : 0,
            mom?.alive ? t.loyal * ramp(momD, 6, 25) * 1.3 : 0,
            groupSize > 0 && a.preset.social !== "solo" ? t.flock * (sig.alone ?? 0) * .9 : 0,
        );
        sc.investigate = novel ? t.curiosity * calm * (1 - s.fear * 2) * .7 * (1 - s.hunger * .6) : 0;
        sc.wander = .15 + s.boredom * .25 + t.curiosity * .05;
        sc.wait = .1 + t.patience * .05;
        // stick with what it does (no flicker), urgent ones may cut in
        const cur = a.action;
        if (sc[cur] !== undefined) sc[cur] = sc[cur]! + (a.since < 2 ? .25 : .12);
        let best: Action = "wait", bv = -1;
        for (const k in sc) if (sc[k as Action]! > bv) { bv = sc[k as Action]!; best = k as Action; }
        a.scores = sc;
        if (best !== cur) { a.action = best; a.since = 0; a.phase = ""; a.target = undefined; }
        this.plan(a, { threatFrom: memThreat, prey, carcass, buddy, novel, owner, mom, intruder, disRecent, foodHere, g });
    }

    private kinNear(b: Animal, r: number) {
        let n = 0;
        for (const c of this.near(b.x, b.z, r, [])) if (c !== b && c.group === b.group && c.alive) n++;
        return n;
    }

    // ---------------------------------------------------------------- plan: where to go for the action
    private plan(a: Animal, c: {
        threatFrom?: { x: number; z: number; id?: number | string }; prey?: Animal; carcass?: Animal; buddy?: Animal; novel?: { x: number; z: number; id?: number | string };
        owner?: Entity; mom?: Animal; intruder?: Animal | Entity; disRecent?: { source?: number | string; x: number; z: number }; foodHere: number; g?: Group;
    }) {
        const w = this.world, r = a.rnd;
        const spot = (x: number, z: number, extra: Partial<NonNullable<Animal["target"]>> = {}) => { a.target = { x, y: w.height(x, z), z, ...extra }; };
        const keep = (radius: number) => a.target && Math.hypot(a.target.x - a.x, a.target.z - a.z) > radius;
        const ent = (id?: number | string) => typeof id === "number" ? this.byId.get(id) : this.entities.find(e => e.id === id);
        switch (a.action) {
            case "flee": {
                const f = c.threatFrom!;
                const dx = a.x - f.x, dz = a.z - f.z, d = Math.hypot(dx, dz) || 1;
                spot(a.x + dx / d * 50, a.z + dz / d * 50);
                a.phase = d < 30 ? "bolt" : "away";
                break;
            }
            case "scan": {
                const f = c.threatFrom;
                if (f) a.heading = Math.atan2(f.x - a.x, f.z - a.z);
                a.target = undefined; a.phase = "alert";
                break;
            }
            case "eat": {
                if (c.carcass) { spot(c.carcass.x, c.carcass.z, { animal: c.carcass.id }); a.phase = "carcass"; break; }
                if (c.foodHere > .45) { if (!keep(1)) spot(a.x + (r() - .5) * 6, a.z + (r() - .5) * 6); a.phase = "graze"; a.memory.food = { x: a.x, z: a.z }; break; }
                if (keep(3) && a.phase === "find food") break;
                let bx = a.x, bz = a.z, bv = c.foodHere;
                for (let i = 0; i < 8; i++) {
                    const ang = i / 8 * Math.PI * 2 + r(), d = 20 + r() * 40, x = a.x + Math.sin(ang) * d, z = a.z + Math.cos(ang) * d;
                    const v = (w.food?.(x, z, a.preset.diet) ?? 0) * (w.inside?.(x, z) === false ? 0 : 1);
                    if (v > bv) { bv = v; bx = x; bz = z; }
                }
                spot(bx, bz); a.phase = "find food";
                break;
            }
            case "hunt": {
                const p = c.prey!;
                if (c.g) c.g.hunt = p.id;
                const d = Math.hypot(p.x - a.x, p.z - a.z);
                if (d > 35 && c.g && c.g.members.length > 1) {
                    // pack: spread round the prey, then close in
                    const i = c.g.members.indexOf(a), n = c.g.members.length;
                    const ang = Math.atan2(a.x - p.x, a.z - p.z) + (i / n - .5) * 1.6;
                    spot(p.x + Math.sin(ang) * 25, p.z + Math.cos(ang) * 25, { animal: p.id });
                    a.phase = "flank";
                } else { spot(p.x, p.z, { animal: p.id }); a.phase = d > 40 ? "stalk" : d > a.body.reach + p.body.size ? "chase" : "bite"; }
                break;
            }
            case "drink": {
                const m = a.memory.water;
                if (m) { spot(m.x, m.z); a.phase = Math.hypot(m.x - a.x, m.z - a.z) < 3 ? "drinking" : "to water"; break; }
                const found = this.findWater(a);
                if (found) { a.memory.water = found; spot(found.x, found.z); a.phase = "to water"; }
                else { if (!keep(4)) spot(a.x + (r() - .5) * 120, a.z + (r() - .5) * 120); a.phase = "search water"; }
                break;
            }
            case "sleep": case "rest": case "shelter": {
                const wantCover = a.action === "shelter" || a.traits.wary > .5 || (a.signals.rain ?? 0) > .3 || (a.signals.cold ?? 0) > .2;
                const air = a.preset.medium === "air" && (a.preset.fly?.perch ?? 0) > .3;
                if ((wantCover || air) && (w.shelter || w.perch)) {
                    const sh = a.memory.shelter && Math.hypot(a.memory.shelter.x - a.x, a.memory.shelter.z - a.z) < 200 ? a.memory.shelter
                        : (air ? w.perch?.(a.x, a.z, 200) : w.shelter?.(a.x, a.z, 200)) ?? undefined;
                    if (sh) {
                        a.memory.shelter = sh;
                        const d = Math.hypot(sh.x - a.x, sh.z - a.z);
                        a.target = { x: sh.x, y: sh.y, z: sh.z };
                        a.phase = d < 4 ? (air ? "perched" : "under cover") : air ? "to branch" : "to cover";
                        break;
                    }
                }
                a.target = undefined; a.phase = a.action === "shelter" ? "no cover" : "";
                break;
            }
            case "defend": case "attack": {
                const id = a.action === "defend" ? c.disRecent?.source : c.intruder ? ("id" in c.intruder ? c.intruder.id : undefined) : a.memory.threat?.id;
                const e = ent(id) ?? (c.intruder as Animal | Entity | undefined);
                if (e) { spot(e.x, e.z, typeof id === "number" ? { animal: id } : { entity: id as string }); a.phase = Math.hypot(e.x - a.x, e.z - a.z) < 12 ? "charge" : "run in"; }
                break;
            }
            case "play": {
                const b = c.buddy ?? c.owner;
                if (b) { const ang = r() * Math.PI * 2; spot(b.x + Math.sin(ang) * 4, b.z + Math.cos(ang) * 4); a.phase = r() < .5 ? "chase" : "hop"; }
                else { spot(a.x + (r() - .5) * 20, a.z + (r() - .5) * 20); a.phase = "alone"; }
                break;
            }
            case "follow": {
                const b = c.owner && a.traits.pet > .4 ? c.owner : c.mom?.alive ? c.mom : this.centre(c.g, a);
                if (b) { spot(b.x + (r() - .5) * 4, b.z + (r() - .5) * 4); a.phase = b === c.owner ? "owner" : b === c.mom ? "mother" : "group"; }
                break;
            }
            case "investigate": {
                const n = c.novel!;
                const d = Math.hypot(n.x - a.x, n.z - a.z), stop = 6 + a.state.fear * 20 + a.traits.wary * 10;
                if (d > stop) { spot(n.x, n.z); a.phase = "approach"; } else { a.target = undefined; a.heading = Math.atan2(n.x - a.x, n.z - a.z); a.phase = "look"; }
                break;
            }
            case "wander": {
                if (keep(2)) break;
                const g = c.g, centre = this.centre(g, a);
                // herds wander round the group, the young further out (curious), loners anywhere, biased to their biomes
                const radius = g && g.members.length > 1 ? 8 + (1 - a.traits.flock) * 40 + a.traits.curiosity * (a.young ? 30 : 10) : 30;
                let best: [number, number] | undefined, bv = -1;
                for (let i = 0; i < 4; i++) {
                    const ang = r() * Math.PI * 2, d = radius * Math.sqrt(r());
                    const x = (centre?.x ?? a.x) + Math.sin(ang) * d, z = (centre?.z ?? a.z) + Math.cos(ang) * d;
                    if (w.inside?.(x, z) === false || !this.medium(a, x, z)) continue;
                    const v = (a.preset.biomes?.[w.biome?.(x, z) ?? ""] ?? .1) + r() * .3;
                    if (v > bv) { bv = v; best = [x, z]; }
                }
                if (best) spot(best[0], best[1]);
                a.phase = a.young && radius > 30 ? "wander off" : "";
                break;
            }
            default: a.target = undefined;
        }
    }

    private centre(g: Group | undefined, a: Animal) {
        if (!g || g.members.length < 2) return a.preset.social === "swarm" && g ? { x: g.home.x, z: g.home.z } : undefined;
        let x = 0, z = 0, n = 0;
        for (const m of g.members) if (m.alive && m !== a) { x += m.x; z += m.z; n++; }
        if (a.preset.social === "swarm") { x += g.home.x * n; z += g.home.z * n; n *= 2; }
        return n ? { x: x / n, z: z / n } : undefined;
    }

    private findWater(a: Animal) {
        const w = this.world;
        const tr = w.drink?.(a.x, a.z, 300);
        if (tr) return { x: tr.x, z: tr.z };
        if (!w.water) return null;
        for (let r = 10; r < 400; r *= 1.5) for (let i = 0; i < 12; i++) {
            const ang = i / 12 * Math.PI * 2, x = a.x + Math.sin(ang) * r, z = a.z + Math.cos(ang) * r;
            if (w.water(x, z) !== null) {
                // step back to the shore
                for (let k = 0; k < 8; k++) { const t = 1 - k / 10, xs = a.x + Math.sin(ang) * r * t, zs = a.z + Math.cos(ang) * r * t; if (w.water(xs, zs) === null) return { x: xs, z: zs }; }
                return { x, z };
            }
        }
        return null;
    }

    /** can it be at x / z (land on land, fish in water) */
    private medium(a: Animal, x: number, z: number) {
        const wat = this.world.water?.(x, z) ?? null;
        if (a.preset.medium === "water") return wat !== null && wat - this.world.height(x, z) > 1;
        if (a.preset.medium === "land") return wat === null || wat - this.world.height(x, z) < .3;
        return true;
    }

    // ---------------------------------------------------------------- move
    // ---------------------------------------------------------------- obstacles
    private obs = new Map<number, { c: Circle[]; s: Segment[] }>();
    /** trees, rocks (circles) and fences, walls (segments) the animals walk round and never through */
    setObstacles(o: Obstacles) {
        this.obs.clear();
        const cell = (i: number, j: number) => { const k = (i + 4096) * 8192 + j + 4096; let c = this.obs.get(k); if (!c) this.obs.set(k, c = { c: [], s: [] }); return c; };
        const cover = (x0: number, z0: number, x1: number, z1: number, f: (c: { c: Circle[]; s: Segment[] }) => void) => {
            for (let i = Math.floor(x0 / CELL); i <= Math.floor(x1 / CELL); i++) for (let j = Math.floor(z0 / CELL); j <= Math.floor(z1 / CELL); j++) f(cell(i, j));
        };
        for (const c of o.circles ?? []) cover(c.x - c.r, c.z - c.r, c.x + c.r, c.z + c.r, k => k.c.push(c));
        const segs = [...(o.segments ?? []), ...(o.boxes ?? []).flatMap(boxSegments)];
        for (const s of segs) cover(Math.min(s.ax, s.bx) - 1, Math.min(s.az, s.bz) - 1, Math.max(s.ax, s.bx) + 1, Math.max(s.az, s.bz) + 1, k => k.s.push(s));
    }
    private stamp = 0;
    private seen = new WeakMap<object, number>();
    /** each obstacle near x / z once: f(nx, nz, gap) with the push direction and the distance to its surface */
    private obstacles(x: number, z: number, r: number, f: (nx: number, nz: number, gap: number, seg?: Segment) => void) {
        if (!this.obs.size) return;
        const st = ++this.stamp, n = Math.ceil(r / CELL), ci = Math.floor(x / CELL), cj = Math.floor(z / CELL);
        for (let i = -n; i <= n; i++) for (let j = -n; j <= n; j++) {
            const c = this.obs.get((ci + i + 4096) * 8192 + cj + j + 4096);
            if (!c) continue;
            for (const o of c.c) {
                if (this.seen.get(o) === st) continue; this.seen.set(o, st);
                const dx = x - o.x, dz = z - o.z, d = Math.hypot(dx, dz) || .001;
                if (d - o.r < r) f(dx / d, dz / d, d - o.r);
            }
            for (const s of c.s) {
                if (this.seen.get(s) === st) continue; this.seen.set(s, st);
                const ex = s.bx - s.ax, ez = s.bz - s.az, l2 = ex * ex + ez * ez || 1;
                const t = clamp(((x - s.ax) * ex + (z - s.az) * ez) / l2);
                const px = s.ax + ex * t, pz = s.az + ez * t, dx = x - px, dz = z - pz, d = Math.hypot(dx, dz) || .001;
                if (d < r) f(dx / d, dz / d, d, s);
            }
        }
    }
    /** true when the step a -> b crosses a fence */
    private crosses(ax: number, az: number, bx: number, bz: number) {
        let hit = false;
        this.obstacles(bx, bz, Math.hypot(bx - ax, bz - az) + 1, (_x, _z, _g, s) => {
            if (!s || hit) return;
            const side = (px: number, pz: number) => Math.sign((s.bx - s.ax) * (pz - s.az) - (s.bz - s.az) * (px - s.ax));
            const other = (px: number, pz: number) => Math.sign((bx - ax) * (pz - az) - (bz - az) * (px - ax));
            if (side(ax, az) !== side(bx, bz) && other(s.ax, s.az) !== other(s.bx, s.bz)) hit = true;
        });
        return hit;
    }

    private around: Animal[] = [];
    private move(a: Animal, dt: number) {
        const w = this.world, t = a.traits, act = a.action;
        // follow a moving target
        if (a.target?.animal) { const b = this.byId.get(a.target.animal); if (b) { a.target.x = b.x; a.target.z = b.z; } }
        if (a.target?.entity) { const e = this.entities.find(e => e.id === a.target!.entity); if (e) { a.target.x = e.x; a.target.z = e.z; } }
        const run = act === "flee" || act === "defend" || act === "attack" || (act === "hunt" && a.phase !== "stalk") || (act === "play" && a.phase === "chase");
        let speed = a.speed(run);
        if (act === "eat" && a.phase === "graze") speed *= .35;
        if (act === "hunt" && a.phase === "stalk") speed *= .6;
        if (act === "play") speed = a.speed(false) + (a.speed(true) - a.speed(false)) * .4;
        if (act === "flee" && a.phase === "away") speed = a.speed(false) * 1.5 + (a.speed(true) - a.speed(false)) * a.state.fear;
        if (a.young && act === "follow") speed = a.speed(true) * .5;
        const tired = ramp(a.state.tired, .7, 1);
        if (run) speed *= 1 - tired * .4;
        let dx = 0, dz = 0;
        if (a.target && act !== "sleep" && act !== "dead") {
            const ox = a.target.x - a.x, oz = a.target.z - a.z, d = Math.hypot(ox, oz);
            // attacking you: run in to nose contact (centre is half a body back), not into your feet
            const prey = a.target.animal ? this.byId.get(a.target.animal) : undefined;
            const stop = (act === "attack" || act === "defend" || act === "hunt") && (a.target.entity || prey) ? a.body.size * .45 + (prey ? prey.body.size * .25 : .3) : act === "hunt" || act === "attack" || act === "defend" ? 0 : act === "follow" ? 3 : .5;
            if (d > stop) { const k = Math.min(1, (d - stop) / 3); dx = ox / d * speed * k; dz = oz / d * speed * k; }
            else if (act === "wander" || act === "play" || act === "investigate") a.target = undefined;
        }
        // flock + personal space (near / mid only, a few neighbours)
        const social = a.preset.social;
        if (a.tier !== "far" && act !== "sleep") {
            const space = Math.max(.15, a.body.size * 1.2), r = Math.max(space * 3, social === "swarm" ? 1.5 : 6);
            let sx = 0, sz = 0, cx = 0, cz = 0, ax = 0, az = 0, n = 0, seen = 0;
            for (const b of this.near(a.x, a.z, r, this.around)) {
                if (b === a || !b.alive) continue;
                if (++seen > 10) break;
                const ox = a.x - b.x, oz = a.z - b.z, d = Math.hypot(ox, oz) || .01;
                const gap = space + b.body.size * .6;
                if (d < gap) { const k = (gap - d) / gap; sx += ox / d * k; sz += oz / d * k; }
                if (b.group === a.group) { cx += b.x; cz += b.z; ax += b.vx; az += b.vz; n++; }
            }
            const walk = a.speed(false);
            dx += sx * walk * 3; dz += sz * walk * 3;
            if (n) {
                const swarm = social === "swarm" || social === "school";
                const fl = t.flock * (swarm ? 1.2 : act === "flee" ? 1 : act === "eat" || act === "rest" ? .15 : .4);
                cx = cx / n - a.x; cz = cz / n - a.z;
                const cl = Math.hypot(cx, cz) || 1;
                dx += cx / cl * walk * fl * ramp(cl, space * 2, space * 8); dz += cz / cl * walk * fl * ramp(cl, space * 2, space * 8);
                dx += (ax / n - a.vx) * fl * (swarm ? .8 : .3); dz += (az / n - a.vz) * fl * (swarm ? .8 : .3);
            }
            if (social === "swarm") { dx += (a.rnd() - .5) * a.body.run; dz += (a.rnd() - .5) * a.body.run; }
        }
        // walk round trees / along fences
        if (a.preset.medium === "land") {
            const reach = 1.5 + Math.hypot(a.vx, a.vz) * .7 + a.body.size * .5, walk = Math.max(a.speed(false), speed * .7);
            this.obstacles(a.x, a.z, reach, (nx, nz, gap) => {
                const k = 1 - Math.max(0, gap) / reach;
                // push off + slide along (to the side the animal already leans to)
                const side = Math.sign(nx * a.vz - nz * a.vx) || 1;
                dx += (nx * 1.6 - nz * side * .8) * walk * k; dz += (nz * 1.6 + nx * side * .8) * walk * k;
            });
        }
        // stay in its medium + the map
        const look = 2 + Math.hypot(a.vx, a.vz) * .8;
        const hx = a.x + Math.sin(a.heading) * look, hz = a.z + Math.cos(a.heading) * look;
        if (!this.medium(a, hx, hz) || w.inside?.(hx, hz) === false) {
            const back = Math.max(speed, 1.5);
            dx -= Math.sin(a.heading) * back * 1.5; dz -= Math.cos(a.heading) * back * 1.5;
            dx += Math.cos(a.heading) * back; dz -= Math.sin(a.heading) * back;
            if (a.target && !this.medium(a, a.target.x, a.target.z)) a.target = undefined;
        }
        // tethered: pulled home near the edge
        const tt = a.tether;
        if (tt) {
            const ox = a.x - tt.x, oz = a.z - tt.z, d = Math.hypot(ox, oz);
            if (d > tt.r * .7) { const k = (d - tt.r * .7) / (tt.r * .3 || 1), walk = a.speed(false); dx -= ox / d * walk * 2 * k; dz -= oz / d * walk * 2 * k; }
            if (a.target && Math.hypot(a.target.x - tt.x, a.target.z - tt.z) > tt.r + 2 && !a.target.entity && !a.target.animal) a.target = undefined;
        }
        if (a.still) { dx = 0; dz = 0; }
        // tiny wishes = stand still (settles a herd instead of shuffling)
        if (Math.hypot(dx, dz) < a.body.walk * .15) { dx = 0; dz = 0; }
        // limited push + turn, heavier = slower to change
        const acc = (3 + 15 / (1 + Math.cbrt(a.body.mass) / 3)) * dt;
        let ex = dx - a.vx, ez = dz - a.vz;
        const el = Math.hypot(ex, ez);
        if (el > acc) { ex *= acc / el; ez *= acc / el; }
        a.vx += ex; a.vz += ez;
        const v = Math.hypot(a.vx, a.vz), top = Math.max(a.body.run * a.ability.speed * 1.1, .3);
        if (v > top) { a.vx *= top / v; a.vz *= top / v; }
        const nx = a.x + a.vx * dt, nz = a.z + a.vz * dt;
        const solid = a.preset.medium === "land" && this.crosses(a.x, a.z, nx, nz);
        if (!solid && (this.medium(a, nx, nz) || !this.medium(a, a.x, a.z))) { a.x = nx; a.z = nz; } else { a.vx *= -.3; a.vz *= -.3; }
        if (tt) { const ox = a.x - tt.x, oz = a.z - tt.z, d = Math.hypot(ox, oz); if (d > tt.r) { a.x = tt.x + ox / d * tt.r; a.z = tt.z + oz / d * tt.r; } }
        if (a.preset.medium === "land") {
            const rad = Math.max(.15, a.body.size * .3);
            this.obstacles(a.x, a.z, rad, (nx, nz, gap) => { if (gap < rad) { a.x += nx * (rad - gap); a.z += nz * (rad - gap); } });
        }
        // pressing on a fence / tree for long: give the spot up
        const wantV = Math.hypot(dx, dz);
        a.stuck = wantV > .5 && Math.hypot(a.vx, a.vz) < wantV * .25 ? a.stuck + dt : Math.max(0, a.stuck - dt);
        if (a.stuck > 2.5) { a.stuck = 0; a.target = undefined; a.next = Math.min(a.next, this.time + .1); }
        // face where it really goes (no twitching from small shoves while standing)
        const fight = a.target && (act === "attack" || act === "defend" || act === "hunt" || (a.still && act !== "sleep" && act !== "rest"));
        const slow = v <= Math.max(.1, a.body.walk * .3);
        if (!slow || (fight && Math.hypot(a.target!.x - a.x, a.target!.z - a.z) > .3)) {
            const want = slow ? Math.atan2(a.target!.x - a.x, a.target!.z - a.z) : Math.atan2(a.vx, a.vz), turn = 8 / (1 + Math.cbrt(a.body.mass) / 4) * dt;
            let dh = want - a.heading;
            dh = Math.atan2(Math.sin(dh), Math.cos(dh));
            a.heading += clamp(dh * Math.min(1, dt * 5), -turn, turn);
        }
        a.y = this.groundY(a, undefined, dt);
        // contact: bites / kicks, eating, drinking
        const tg = a.target?.animal ? this.byId.get(a.target.animal) : undefined;
        if (tg && (act === "hunt" || act === "attack" || act === "defend") && tg.alive) {
            const d = Math.hypot(tg.x - a.x, tg.z - a.z);
            if (d < a.body.reach + tg.body.size * .5 + .3) this.hurt(tg, a.body.damage * Math.sqrt(a.body.mass / tg.body.mass) * dt * (.5 + t.aggression), a.id);
        }
        const te = a.target?.entity ? this.entities.find(e => e.id === a.target!.entity) : undefined;
        if (te && (act === "attack" || act === "defend" || act === "hunt")) {
            const ox = te.x - a.x, oz = te.z - a.z, d = Math.hypot(ox, oz) || .01;
            const last = this.lastStrike.get(a.id) ?? -9;
            // range from the nose (size is nose to tail), facing it
            const facing = (Math.sin(a.heading) * ox + Math.cos(a.heading) * oz) / d > .5;
            if (d < a.body.size * .5 + a.body.reach * .3 + .5 && facing && this.time - last > 1.1) {
                this.lastStrike.set(a.id, this.time); a.struck = this.time;
                const closing = Math.max(0, (a.vx * ox + a.vz * oz) / d);
                this.onstrike?.(a, te, { speed: closing, damage: clamp(a.body.damage * Math.sqrt(a.body.mass / 80) * (.6 + t.aggression) * (1 + closing * .15)), direction: [ox / d, oz / d] });
                // butted: back off a step, then come again
                a.vx -= ox / d * 2; a.vz -= oz / d * 2;
            }
        }
        if (tg && act === "hunt" && !tg.alive) { const pk = a.group ? this.groups.get(a.group) : undefined; if (pk) { pk.feast = tg.id; pk.hunt = undefined; for (const m of pk.members) m.next = Math.min(m.next, this.time + .3); } a.action = "eat"; a.phase = "carcass"; a.since = 0; this.emit({ kind: "call", x: a.x, y: a.y, z: a.z, loud: 120, source: a.id }); }
        if (act === "eat") {
            const h = dt * this.o.hours;
            if (a.phase === "graze") { const k = h * 6 * (w.food?.(a.x, a.z, a.preset.diet) ?? .6); a.state.hunger = clamp(a.state.hunger - k); a.state.full = clamp(a.state.full + k * 1.2); }
            if (a.phase === "carcass" && tg && Math.hypot(tg.x - a.x, tg.z - a.z) < a.body.reach + tg.body.size) {
                const left = this.meat.get(tg.id) ?? 0, bite = Math.min(left, a.body.mass * h * .3);
                this.meat.set(tg.id, left - bite);
                a.state.hunger = clamp(a.state.hunger - bite / (a.body.mass * .08)); a.state.full = clamp(a.state.full + bite / (a.body.mass * .06));
            }
            if (a.state.hunger < .05) a.next = Math.min(a.next, this.time);
        }
        if (act === "drink" && a.phase === "drinking") { a.state.thirst = clamp(a.state.thirst - dt * this.o.hours * 8); if (a.state.thirst < .05) a.next = this.time; }
    }

    /** height for its medium: ground, a depth under the surface, a band in the air (down to ground / branch when it rests) */
    private groundY(a: Animal, lead?: number, dt = 1) {
        const w = this.world, ground = w.height(a.x, a.z);
        const p = a.preset;
        let want = ground;
        if (p.medium === "water") {
            const s = w.water?.(a.x, a.z) ?? ground;
            const band = p.swim ?? { low: .5, high: 3 };
            const depth = band.low + (band.high - band.low) * ((a.id * 0.618) % 1);
            want = Math.max(ground + .3, s - Math.min(depth, (s - ground) * .7));
        } else if (p.medium === "air") {
            const sat = a.action === "sleep" || a.action === "rest" || a.action === "shelter" || a.action === "eat" || a.action === "drink" || a.action === "scan" || a.action === "dead";
            const tg = a.target;
            if (sat && tg && Math.hypot(tg.x - a.x, tg.z - a.z) < 3) want = tg.y;
            else if (sat && !tg) want = ground;
            else {
                const band = p.fly ?? { low: 3, high: 20 };
                const lift = a.action === "flee" ? 1 : p.social === "swarm" ? ((a.id * 0.618) % 1) : .35 + ((a.id * 0.618) % 1) * .3;
                want = Math.max(ground, w.water?.(a.x, a.z) ?? ground) + band.low + (band.high - band.low) * lift;
            }
            if (lead !== undefined) return lead;
            return a.y + (want - a.y) * Math.min(1, dt * 1.5);
        }
        if (lead !== undefined && p.medium !== "land") return lead;
        return want;
    }
}

/** a box footprint as wall segments (minus its open sides) */
function boxSegments(b: Box): Segment[] {
    const c = Math.cos(b.yaw ?? 0), s = Math.sin(b.yaw ?? 0), hw = b.w / 2, hd = b.d / 2;
    const p = (x: number, z: number) => [b.x + x * c + z * s, b.z - x * s + z * c];
    const sides: [string, number, number, number, number][] = [["+z", -hw, hd, hw, hd], ["-z", -hw, -hd, hw, -hd], ["+x", hw, -hd, hw, hd], ["-x", -hw, -hd, -hw, hd]];
    return sides.filter(q => !b.open?.includes(q[0])).map(([, x0, z0, x1, z1]) => { const [ax, az] = p(x0, z0), [bx, bz] = p(x1, z1); return { ax, az, bx, bz }; });
}
