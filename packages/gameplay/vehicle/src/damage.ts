export type DamageState = "ok" | "smoking" | "burning" | "destroyed";

export type DamageOptions = {
    /** hull hp */
    hp: number;
    /** engine hp (default hp / 4): hits close to it count here, at 0 it catches fire */
    engine?: number;
    /** seconds burning before it blows (default 8) */
    burn?: number;
    /** damage under this per hit is shrugged off (armour: a tank ignores rifle rounds) */
    armour?: number;
    onstate?: (state: DamageState) => void;
};

/**
 * A vehicle's damage, headless: hull and engine hp. Half gone (either): it smokes; engine dead or the hull nearly:
 * it burns, and after `burn` seconds (or right away at 0 hull) it is destroyed. The host shows the smoke / fire /
 * blast and stops the vehicle; `onstate` says when.
 */
export class Damage {
    hp: number;
    engine: number;
    state: DamageState = "ok";
    burning = 0;
    constructor(readonly options: DamageOptions) {
        this.hp = options.hp;
        this.engine = options.engine ?? options.hp / 4;
    }

    get maxEngine() { return this.options.engine ?? this.options.hp / 4; }

    /** `amount` hp; `engineShare` 0..1 how much of it lands on the engine (a hit right at it: 1) */
    hit(amount: number, engineShare = 0) {
        if (this.state === "destroyed" || amount <= (this.options.armour ?? 0)) return;
        this.hp -= amount;
        this.engine -= amount * engineShare * 2;
        this.check();
    }

    update(dt: number) {
        if (this.state !== "burning") return;
        this.burning += dt;
        // the fire eats the hull too
        this.hp -= this.options.hp * .04 * dt;
        if (this.burning >= (this.options.burn ?? 8)) this.hp = 0;
        this.check();
    }

    private check() {
        const o = this.options;
        let s: DamageState = this.state;
        if (this.hp <= 0) s = "destroyed";
        else if (s !== "burning" && (this.engine <= 0 || this.hp < o.hp * .15)) s = "burning";
        else if (s === "ok" && (this.engine < this.maxEngine * .5 || this.hp < o.hp * .5)) s = "smoking";
        if (s === this.state) return;
        this.state = s;
        o.onstate?.(s);
    }
}
