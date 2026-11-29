export type Zone = "head" | "torso" | "armL" | "armR" | "legL" | "legR" | "footL" | "footR";
export const ZONES: Zone[] = ["head", "torso", "armL", "armR", "legL", "legR", "footL", "footR"];

/** per zone: its own hp, how much of a hit reaches the whole body (head x3), a hit past `sever` x hp in one go takes it off */
export type ZoneSpec = { hp: number; body: number; sever?: number; bleed: number };
export const BODY: Record<Zone, ZoneSpec> = {
    head: { hp: 30, body: 3, bleed: 2 },
    torso: { hp: 120, body: 1, bleed: 1.5 },
    armL: { hp: 45, body: .45, sever: 1.6, bleed: .8 }, armR: { hp: 45, body: .45, sever: 1.6, bleed: .8 },
    legL: { hp: 55, body: .55, sever: 1.6, bleed: 1 }, legR: { hp: 55, body: .55, sever: 1.6, bleed: 1 },
    footL: { hp: 25, body: .35, sever: 1.3, bleed: .6 }, footR: { hp: 25, body: .35, sever: 1.3, bleed: .6 },
};

export type ZoneState = { hp: number; lost: boolean };
/** plain data (network / save) */
export type HealthState = { hp: number; bleed: number; dead: boolean; zones: Record<Zone, ZoneState> };

/**
 * One body's health (headless): 100 hp, zones that wear down on their own, bleeding (hp/s, from every wound, slowly
 * clotting), limbs that come off (a hit past `sever` x the zone's hp: blasts, big rounds). `mobility` says what the body can
 * still do (speed scale, hop on one leg, down on none, aim shake from a lost arm). `ondeath` once, `reset()` to respawn.
 * Zones by height on a standing body: `zoneAt(height, side)`.
 */
export class Health {
    hp = 100;
    bleed = 0;
    dead = false;
    zones = Object.fromEntries(ZONES.map(z => [z, { hp: BODY[z].hp, lost: false }])) as Record<Zone, ZoneState>;
    ondeath?: (cause: string) => void;
    onlose?: (zone: Zone) => void;
    onhurt?: (zone: Zone, damage: number) => void;
    /** seconds since the last hurt (heals a little after a while when not bleeding) */
    private quiet = 0;

    constructor(readonly spec: Record<Zone, ZoneSpec> = BODY) {}

    /** a hit on a zone: `damage` hp to the zone (bullets: joules / 30 is about right), the body takes its share */
    hit(zone: Zone, damage: number, cause = "hit"): void {
        if (this.dead || damage <= 0) return;
        const s = this.spec[zone], z = this.zones[zone];
        if (z.lost && zone !== "torso" && zone !== "head")
        {
            // a stump: the leg above takes it
            const up: Partial<Record<Zone, Zone>> = { footL: "legL", footR: "legR" };
            if (up[zone]) return this.hit(up[zone]!, damage * .6, cause);
        }
        z.hp -= damage;
        this.quiet = 0;
        this.bleed += damage / 30 * s.bleed;
        if (s.sever && !z.lost && -z.hp > s.sever * s.hp * .5 && damage > s.sever * s.hp * .6) this.lose(zone);
        this.onhurt?.(zone, damage);
        this.hp -= damage * s.body * (zone === "head" && z.hp <= 0 ? 4 : 1);
        if (this.hp <= 0) this.die(cause);
    }

    /** a blast on the body: `damage` spread over the zones, the low ones (feet, legs) most when it went off on the ground */
    blast(damage: number, low = true) {
        if (this.dead || damage <= 0) return;
        const share: Record<Zone, number> = low
            ? { head: .06, torso: .24, armL: .08, armR: .08, legL: .15, legR: .15, footL: .12, footR: .12 }
            : { head: .14, torso: .4, armL: .12, armR: .12, legL: .08, legR: .08, footL: .03, footR: .03 };
        // one side nearer the blast: a lumpy share
        const side = Math.random() < .5 ? "L" : "R";
        for (const z of ZONES) this.hit(z, damage * share[z] * (z.endsWith(side) ? 1.6 : z.endsWith("L") || z.endsWith("R") ? .4 : 1) * (.7 + Math.random() * .6), "blast");
    }

    /** a fall: landing speed m/s, hurts past ~8 m/s (3 m drop), feet / legs first */
    fall(speed: number) {
        const over = speed - 8;
        if (over <= 0) return;
        const d = over * over * 2.2;
        for (const z of ["footL", "footR", "legL", "legR"] as Zone[]) this.hit(z, d * .5, "fall");
        this.hp -= d * .3;
        if (this.hp <= 0) this.die("fall");
    }

    lose(zone: Zone) {
        const z = this.zones[zone];
        if (z.lost) return;
        z.lost = true;
        this.bleed += 3;
        // a lost leg takes the foot with it
        if (zone === "legL") this.zones.footL.lost = true;
        if (zone === "legR") this.zones.footR.lost = true;
        this.onlose?.(zone);
    }

    die(cause: string) {
        if (this.dead) return;
        this.dead = true; this.hp = 0;
        this.ondeath?.(cause);
    }

    update(dt: number) {
        if (this.dead) return;
        this.quiet += dt;
        if (this.bleed > 0)
        {
            this.hp -= this.bleed * dt;
            // clots: small wounds stop, lost limbs keep bleeding longer
            const stumps = ZONES.filter(z => this.zones[z].lost).length;
            this.bleed = Math.max(stumps * .4, this.bleed - dt * .08);
            if (this.hp <= 0) this.die("bleeding");
        }
        else if (this.quiet > 8 && this.hp < 100) this.hp = Math.min(100, this.hp + dt * 1.5);
    }

    /** what the body can do: speed scale (walk / run), hop (one leg / foot gone), down (no legs: crawl), shake (aim) */
    get mobility() {
        const z = this.zones, legs = +!z.legL.lost + +!z.legR.lost, feet = +!z.footL.lost + +!z.footR.lost;
        const hurtLegs = Math.min(1, (Math.max(0, z.legL.hp) + Math.max(0, z.legR.hp)) / (this.spec.legL.hp + this.spec.legR.hp) + .4);
        const hop = legs === 1 || (legs === 2 && feet < 2);
        const down = legs === 0 || (feet === 0);
        const speed = down ? .18 : hop ? .4 * hurtLegs : hurtLegs;
        const arms = +!z.armL.lost + +!z.armR.lost;
        return { speed, run: !hop && !down && hurtLegs > .7, hop, down, arms, shake: (2 - arms) * .5 + (100 - this.hp) / 200 };
    }

    /** zone on a standing body by the hit's height above the feet (m) and side (-1 left .. 1 right) */
    static zoneAt(height: number, side = 0): Zone {
        const s = side < 0 ? "L" : "R";
        if (height > 1.5) return "head";
        if (height > .85) return Math.abs(side) > .55 ? `arm${s}` as Zone : "torso";
        if (height > .12) return `leg${s}` as Zone;
        return `foot${s}` as Zone;
    }

    get state(): HealthState { return { hp: this.hp, bleed: this.bleed, dead: this.dead, zones: JSON.parse(JSON.stringify(this.zones)) }; }
    set state(s: HealthState) { this.hp = s.hp; this.bleed = s.bleed; this.dead = s.dead; this.zones = JSON.parse(JSON.stringify(s.zones)); }

    reset() {
        this.hp = 100; this.bleed = 0; this.dead = false; this.quiet = 0;
        for (const z of ZONES) this.zones[z] = { hp: this.spec[z].hp, lost: false };
    }
}
