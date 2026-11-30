import { Mover, type Collider } from "@polywar/mover";
import { Health, type Zone } from "@polywar/health";

type V3 = [number, number, number];

/** someone a bot can see / shoot: the player, another bot (eye height above `at`) */
export type Body = { id: string; team: string; at: V3; alive: boolean; eye?: number };
export type Role = "guard" | "patrol" | "scout" | "ally" | "assault";
export type BotState = "idle" | "patrol" | "alert" | "fight" | "search" | "follow" | "dead";

export type BotSpec = {
    team: string; role: Role; at: V3;
    /** patrol: points to walk round; scout: wanders `radius` round `home` */
    route?: [number, number][]; home?: [number, number]; radius?: number;
    /** sight (m), reaction (s before the first shot), aim spread (rad), shots per burst, interval (s) */
    sight?: number; reaction?: number; spread?: number; burst?: number; interval?: number;
    /** 0 (green) .. 1 (veteran): scales reaction, aim spread, cover use (default: the setting's, else .5) */
    skill?: number;
};

export type Bot = Required<Pick<BotSpec, "team" | "role">> & {
    id: string; spec: BotSpec; mover: Mover; health: Health;
    yaw: number; state: BotState;
    /** who it fights / follows, where it last saw them */
    target?: Body; seen?: V3; lost: number;
    /** seconds aimed at the target (fires past `reaction`), shots left in the burst, cooldown */
    aimed: number; left: number; cool: number;
    leg: number; wander?: [number, number]; think: number;
    /** in a fight: the spot it hides behind (out of the target's sight), until when; ducked = low (shorter body) */
    cover?: [number, number]; hide: number; ducked: boolean; nextCover: number;
    /** riding (a jeep seat): where it sits each step (feet); it thinks / fires from there but doesn't walk */
    ride?: () => V3;
    /** assault: detours taken round what it got stuck on */
    detours?: number;
    /** 0..1 (see BotSpec.skill) */
    skill: number;
    /** from the wounds (update): limp 0..1 (legs), arms 0..1 hurt (aim shakes, slower fire), disarmed (both arms out: no rifle), down (crawls) */
    limp: number; arms: number; disarmed: boolean; down: boolean;
    /** bleeding out: 1 sits, 2 lies (no moving, no firing) */
    slump: number;
    /** speed now (m/s) for the walk / run clip */
    readonly speed: number;
};

export type BotsSetting = {
    ground: (x: number, z: number, below?: number) => number;
    colliders?: (x: number, z: number) => Iterable<Collider>;
    /** true when nothing solid is between (sight lines) */
    clear: (from: V3, to: V3) => boolean;
    /** everyone not a bot that bots see (the player) */
    others: () => Body[];
    /** a bot fires: from the muzzle along `direction` (the host flies the round) */
    fire: (bot: Bot, from: V3, direction: V3) => void;
    /** who allies follow */
    leader?: () => Body | undefined;
    /** default skill 0..1 for every bot (spec.skill wins) */
    skill?: number;
};

const WALK = 1.6, RUN = 4.2;

/**
 * Soldier bots (headless): each on its own `@polywar/mover` with a `@polywar/health`. Roles: guard (stands, looks round),
 * patrol (walks a route), scout (wanders far round its home), ally (follows the leader), assault (goes along `route`
 * to its last point and holds there; squads taking an area, raids). They see enemies in a cone
 * (sight lines by `clear`), hear shots (`heard`), turn, take a moment, fire bursts (`fire`, the host flies the rounds),
 * close in / hold at range, search the last place they saw someone, then go back. `hit(bot, zone, damage)` hurts.
 * Draw them from `list` (position, yaw, state, speed). State is plain data for the network later.
 */
export class Bots {
    readonly list: Bot[] = [];
    ondeath?: (bot: Bot) => void;
    /** a bot took a hit (flinch, blood) */
    onhurt?: (bot: Bot, zone: Zone, damage: number) => void;

    constructor(readonly setting: BotsSetting) {}

    add(spec: BotSpec): Bot {
        const mover = new Mover({ ground: this.setting.ground, colliders: this.setting.colliders, radius: .35 }, spec.at);
        const bot = {
            id: `bot${this.list.length}`, team: spec.team, role: spec.role, spec, mover, health: new Health(),
            yaw: Math.random() * Math.PI * 2, state: (spec.role === "patrol" || spec.role === "assault" ? "patrol" : spec.role === "ally" ? "follow" : "idle") as BotState,
            lost: 0, aimed: 0, left: 0, cool: 0, leg: 0, limp: 0, arms: 0, disarmed: false, down: false, slump: 0, think: Math.random(), hide: 0, ducked: false, nextCover: 0,
            get speed() { return mover.speed; },
        } as Bot;
        // skill: reaction 1.3 s (0) .. .35 s (1), spread x2 .. x.5, cover chance 30% .. 100%
        const k = Math.max(0, Math.min(1, spec.skill ?? this.setting.skill ?? .5));
        bot.skill = k;
        spec.reaction ??= 1.3 - k * .95;
        spec.spread ??= .012 * (2 - k * 1.5);
        bot.health.ondeath = () => { bot.state = "dead"; this.ondeath?.(bot); };
        this.list.push(bot);
        return bot;
    }

    /** bodies of the bots (for the others to see, for bullets) */
    bodies(): Body[] { return this.list.map(b => ({ id: b.id, team: b.team, at: b.mover.feet, alive: b.state !== "dead", eye: 1.6 })); }

    /** a shot heard at `at` (m): bots within `range` turn there and come looking */
    heard(at: V3, range = 80, team?: string) {
        for (const b of this.list) if (b.state !== "dead" && b.team !== team && b.state !== "fight" && dist(b.mover.feet, at) < range) { b.seen = [...at]; b.state = "alert"; b.lost = 0; }
    }

    hit(bot: Bot, zone: Zone, damage: number) {
        if (bot.state === "dead") return;
        bot.health.hit(zone, damage);
        this.onhurt?.(bot, zone, damage);
        if ((bot.state as BotState) !== "dead" && bot.state !== "fight") { bot.state = "alert"; bot.lost = 0; bot.yaw += Math.PI * (Math.random() - .5); }
        // shot at: look for cover now
        bot.nextCover = 0;
    }

    /** the bot whose body (capsule .3 m) the segment passes, and the zone */
    pierce(from: V3, to: V3): { bot: Bot; zone: Zone; t: number } | null {
        let best: { bot: Bot; zone: Zone; t: number } | null = null;
        for (const b of this.list)
        {
            if (b.state === "dead") continue;
            const f = b.mover.feet, dx = to[0] - from[0], dz = to[2] - from[2], L = dx * dx + dz * dz;
            const t = L > 1e-9 ? Math.max(0, Math.min(1, ((f[0] - from[0]) * dx + (f[2] - from[2]) * dz) / L)) : 0;
            const px = from[0] + dx * t, py = from[1] + (to[1] - from[1]) * t, pz = from[2] + dz * t;
            if (Math.hypot(px - f[0], pz - f[2]) > .3 || py < f[1] || py > f[1] + (b.ducked ? 1.1 : 1.8)) continue;
            const side = ((px - f[0]) * Math.cos(b.yaw) - (pz - f[2]) * Math.sin(b.yaw)) / .3;
            if (!best || t < best.t) best = { bot: b, zone: Health.zoneAt(py - f[1], side), t };
        }
        return best;
    }

    update(dt: number) {
        const everyone = [...this.setting.others(), ...this.bodies()];
        for (const b of this.list)
        {
            b.health.update(dt);
            if (b.state === "dead") { b.mover.update(dt, { x: 0, z: 0 }); continue; }
            const f = b.mover.feet, mob = b.health.mobility;
            this.wounds(b);
            if (b.down) b.ducked = true;
            if (b.slump) { b.mover.update(dt, { x: 0, z: 0 }); continue; }
            // look for enemies a few times a second
            if ((b.think -= dt) <= 0)
            {
                b.think = .25;
                const enemy = this.spot(b, everyone);
                if (enemy) { b.target = enemy; b.seen = [...enemy.at]; b.lost = 0; if (b.state !== "fight") { b.state = "fight"; b.aimed = 0; } }
                else if (b.state === "fight" && !b.ducked) { b.state = "search"; b.lost = 0; b.cover = undefined; b.hide = 0; }
            }
            let want: [number, number] | undefined, speed = WALK;
            switch (b.state)
            {
                case "idle": {
                    // guards look round slowly, back to their spot
                    b.yaw += Math.sin(performance.now() / 3000 + b.think * 9) * dt * .4;
                    // and now and then take a few steps round their spot
                    const home = b.spec.home ?? [b.spec.at[0], b.spec.at[2]];
                    if (!b.wander || Math.hypot(b.wander[0] - f[0], b.wander[1] - f[2]) < .8) { b.leg -= dt; if (b.leg <= 0) { b.leg = 3 + Math.random() * 6; const a = Math.random() * 6.28, d = 1 + Math.random() * 5; b.wander = [home[0] + Math.cos(a) * d, home[1] + Math.sin(a) * d]; } else b.wander = undefined; }
                    if (b.wander) want = b.wander;
                    if (b.role === "scout") b.state = "patrol";
                    break;
                }
                case "patrol": {
                    if (b.role === "scout")
                    {
                        const home = b.spec.home ?? [b.spec.at[0], b.spec.at[2]], r = b.spec.radius ?? 120;
                        if (!b.wander || Math.hypot(b.wander[0] - f[0], b.wander[1] - f[2]) < 2) { const a = Math.random() * 6.28, d = r * Math.sqrt(Math.random()); b.wander = [home[0] + Math.cos(a) * d, home[1] + Math.sin(a) * d]; }
                        want = b.wander;
                    }
                    else if (b.role === "assault" && b.spec.route?.length)
                    {
                        // assault: on to the goal (the last point), at a jog, then hold there
                        const p = b.spec.route[Math.min(b.leg, b.spec.route.length - 1)];
                        if (Math.hypot(p[0] - f[0], p[1] - f[2]) < 2.5 && b.leg < b.spec.route.length - 1) b.leg++;
                        if (Math.hypot(p[0] - f[0], p[1] - f[2]) > 2.5) { want = p; speed = RUN * .7; }
                        // stuck (a slope, a wall): on to the next point, or hold where it got to
                        b.hide = b.speed < .6 && want ? b.hide + dt : 0;
                        if (b.hide > 3) {
                            b.hide = 0;
                            // a detour: a point off to the side (up to 8), then on to the same point; after that hold here
                            b.detours = (b.detours ?? 0) + 1;
                            if (b.detours <= 8) {
                                const dx = p[0] - f[0], dz = p[1] - f[2], L = Math.hypot(dx, dz) || 1, side = Math.random() < .5 ? -1 : 1, r = 15 + Math.random() * 20;
                                b.spec.route.splice(b.leg, 0, [f[0] + (dx / L) * 8 - (dz / L) * side * r, f[2] + (dz / L) * 8 + (dx / L) * side * r]);
                            }
                            else if (b.leg < b.spec.route.length - 1) b.leg++;
                            else b.spec.route[b.leg] = [f[0], f[2]];
                        }
                    }
                    else if (b.spec.route?.length)
                    {
                        const p = b.spec.route[b.leg % b.spec.route.length];
                        if (Math.hypot(p[0] - f[0], p[1] - f[2]) < 1.5) b.leg++;
                        want = p;
                    }
                    break;
                }
                case "follow": {
                    const l = this.setting.leader?.();
                    if (l && Math.hypot(l.at[0] - f[0], l.at[2] - f[2]) > 5) { want = [l.at[0] + (Math.random() - .5), l.at[2] + (Math.random() - .5)]; speed = Math.hypot(l.at[0] - f[0], l.at[2] - f[2]) > 14 ? RUN : WALK; }
                    break;
                }
                case "alert": case "search": {
                    // go where it was last seen / heard, look round there, give up after a while
                    b.lost += dt;
                    if (b.seen && Math.hypot(b.seen[0] - f[0], b.seen[2] - f[2]) > 2) { want = [b.seen[0], b.seen[2]]; speed = RUN * .8; }
                    else b.yaw += dt * 1.2;
                    if (b.lost > 25) { b.state = b.role === "patrol" || b.role === "scout" || b.role === "assault" ? "patrol" : b.role === "ally" ? "follow" : "idle"; b.seen = undefined; }
                    break;
                }
                case "fight": {
                    const t = b.target!, d = Math.hypot(t.at[0] - f[0], t.at[2] - f[2]);
                    b.yaw = turn(b.yaw, Math.atan2(-(t.at[0] - f[0]), -(t.at[2] - f[2])), dt * 5);
                    // cover: now and then (and when shot at) find a spot near that hides it from the target,
                    // run there, duck, then come up to shoot a burst, duck again
                    b.nextCover -= dt;
                    if (!b.ride && !b.cover && b.nextCover <= 0 && d > 10) { b.nextCover = 6 + Math.random() * 6; b.cover = Math.random() < .3 + b.skill * .7 ? this.findCover(b, t) : undefined; }
                    if (b.cover) {
                        const away = Math.hypot(b.cover[0] - f[0], b.cover[1] - f[2]);
                        if (away > .8) {
                            want = b.cover; speed = RUN; b.ducked = false;
                            // stuck on the way: give up on it
                            b.hide += b.speed < .8 ? dt : 0;
                            if (b.hide > 2) { b.cover = undefined; b.hide = 0; want = undefined; }
                        }
                        else {
                            // a cycle: ~2.5 s down, ~2 s up (shooting)
                            if (!b.ducked && b.hide < 2.5) b.hide = 0;
                            b.hide += dt;
                            const up = b.hide % 4.5 > 2.5;
                            b.ducked = !up;
                            if (!up) { b.aimed = Math.min(b.aimed, (b.spec.reaction ?? .7) * .5); }
                            if (b.hide > 18 || d < 6) { b.cover = undefined; b.hide = 0; b.ducked = false; }
                        }
                    }
                    // close in from far, hold at mid range (guards hold their ground), stand to shoot
                    else if (d > 60 && b.role !== "guard") { want = [t.at[0], t.at[2]]; speed = RUN; }
                    else if (d > 25 && b.role !== "guard" && b.aimed > 2.5 && b.aimed % 6 < 2) { want = [t.at[0], t.at[2]]; speed = RUN; }
                    b.aimed += dt;
                    b.cool -= dt;
                    if (b.aimed > (b.spec.reaction ?? .7) && b.cool <= 0 && (!want || b.ride) && !b.ducked && !b.disarmed)
                    {
                        if (b.left <= 0) b.left = b.spec.burst ?? 3;
                        b.left--;
                        b.cool = (b.left > 0 ? (b.spec.interval ?? .15) : 1 + Math.random() * 1.5) * (1 + b.arms * 1.5);
                        const eye: V3 = [f[0], f[1] + 1.45, f[2]], aim: V3 = [t.at[0], t.at[1] + (t.eye ?? 1.6) * .7, t.at[2]];
                        // worse when moving / hurt / far
                        const s = (b.spec.spread ?? .012) * (1 + mob.shake + b.arms * 3) * (1 + d / 250);
                        const dir = unit([aim[0] - eye[0] + gauss() * s * d, aim[1] - eye[1] + gauss() * s * d, aim[2] - eye[2] + gauss() * s * d]);
                        this.setting.fire(b, [eye[0] + dir[0] * .6, eye[1] + dir[1] * .6, eye[2] + dir[2] * .6], dir);
                    }
                    break;
                }
            }
            // walk / run toward `want`
            let vx = 0, vz = 0;
            if (want)
            {
                const dx = want[0] - f[0], dz = want[1] - f[2], L = Math.hypot(dx, dz);
                if (L > .3)
                {
                    const v = Math.min(speed * mob.speed * (.6 + .4 * Math.max(0, b.health.hp) / 100) * (1 - .4 * b.limp), L * 2);
                    vx = dx / L * v; vz = dz / L * v;
                    if (b.state !== "fight") b.yaw = turn(b.yaw, Math.atan2(-dx, -dz), dt * 4);
                }
            }
            if (b.ride) { const p = b.ride(); b.mover.place(p[0], p[2], p[1]); }
            else b.mover.update(dt, { x: vx, z: vz });
        }
    }

    /** per zone effects: legs limp (one out: limp 1), both legs / feet out: down; arms hurt: shake + slow fire, both out: disarmed */
    private wounds(b: Bot) {
        const z = b.health.zones, sp = b.health.spec, part = (k: "armL" | "armR" | "legL" | "legR") => z[k].lost ? 1 : 1 - Math.max(0, z[k].hp) / sp[k].hp;
        const aL = part("armL"), aR = part("armR"), lL = part("legL"), lR = part("legR");
        b.arms = Math.min(1, (aL + aR) * .6);
        b.disarmed = aL >= 1 && aR >= 1;
        b.limp = Math.min(1, Math.max(lL, lR, z.footL.lost || z.footR.lost ? 1 : 0) * 1.4);
        b.down = b.health.mobility.down || (lL >= 1 && lR >= 1);
        // bleeding out: weak (< 40 hp, still bleeding) sits down, then (< 20) lies there, no more fighting
        const h = b.health, out = h.bleed > .25 && h.hp < 40;
        b.slump = out ? (h.hp < 20 ? 2 : 1) : 0;
        if (b.slump) b.down = true;
    }

    /** a spot 3..14 m off where a low body (1 m) can't be seen from the target but standing (1.6 m) sees it; nearest wins */
    private findCover(b: Bot, t: Body): [number, number] | undefined {
        const f = b.mover.feet, aim: V3 = [t.at[0], t.at[1] + (t.eye ?? 1.6), t.at[2]];
        let best: [number, number] | undefined, bd = Infinity;
        for (let i = 0; i < 14; i++) {
            const a = i / 14 * Math.PI * 2 + Math.random() * .4, r = 3 + Math.random() * 11;
            const x = f[0] + Math.cos(a) * r, z = f[2] + Math.sin(a) * r, y = this.setting.ground(x, z);
            // walkable on the way (no steep slope: halfway and the end)
            const mid = this.setting.ground((f[0] + x) / 2, (f[2] + z) / 2);
            if (Math.abs(mid - f[1]) / (r / 2) > .5 || Math.abs(y - mid) / (r / 2) > .5) continue;
            // not toward the target
            if (Math.hypot(t.at[0] - x, t.at[2] - z) < Math.hypot(t.at[0] - f[0], t.at[2] - f[2]) - 4) continue;
            if (this.setting.clear([x, y + 1, z], aim)) continue;
            if (!this.setting.clear([x, y + 1.7, z], aim) && Math.random() < .7) continue;
            if (r < bd) { bd = r; best = [x, z]; }
        }
        return best;
    }

    /** the nearest enemy in sight: in the cone (or close), in range, a clear line */
    private spot(b: Bot, everyone: Body[]): Body | undefined {
        const f = b.mover.feet, sight = b.spec.sight ?? 140, eye: V3 = [f[0], f[1] + 1.6, f[2]];
        let best: Body | undefined, bd = Infinity;
        for (const o of everyone)
        {
            if (!o.alive || o.team === b.team || o.id === b.id) continue;
            const dx = o.at[0] - f[0], dz = o.at[2] - f[2], d = Math.hypot(dx, dz);
            if (d > sight || d > bd) continue;
            // cone: ±70° ahead (fighting: all round), anyone within 6 m is felt
            const ahead = Math.cos(Math.atan2(-dx, -dz) - b.yaw);
            if (b.state !== "fight" && d > 6 && ahead < .34) continue;
            if (!this.setting.clear(eye, [o.at[0], o.at[1] + (o.eye ?? 1.6) * .8, o.at[2]])) continue;
            best = o; bd = d;
        }
        return best;
    }
}

const dist = (a: V3, b: V3) => Math.hypot(a[0] - b[0], a[2] - b[2]);
const unit = (v: V3): V3 => { const l = Math.hypot(...v) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
const gauss = () => (Math.random() + Math.random() + Math.random() - 1.5) / 1.5;
function turn(from: number, to: number, step: number) {
    let d = to - from;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    return from + Math.max(-step, Math.min(step, d));
}
