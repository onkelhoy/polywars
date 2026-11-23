// vehicle damage in the camp (@polywar/vehicle Damage): bullets and blasts wear the hull / engine down; half gone it
// smokes grey, engine dead it burns (black smoke) and blows after a few seconds: a blast, the wreck kicked up, burnt
// dark, dead (no driving), smouldering a while. Blasts from a wreck hurt the others (chain reaction).
import { Damage } from '@polywar/vehicle';
import { blastDamage } from '@polywar/destruction';

/** hull hp per kind; a tank shrugs off rifle rounds (armour) */
const HP = { car: 1500, bike: 500, truck: 2600, plane: 1100, tank: 30000 };
const ARMOUR = { tank: 2000 };
/** bullet energy (J) to hull hp, blast damage (destruction's scale) to hull hp */
const PER_JOULE = .03, PER_BLAST = .02;

export function vehicleDamage({ cars, nades, onwreck }) {
    const smoke = (at, colour, size, life, rise) => nades.smoke.burst({ layers: [{ count: 1, shape: 'sphere', radius: .15, direction: [0, 1, 0], spread: .3, speed: [rise * .7, rise], life: [life * .8, life * 1.2], size: [size * .7, size * 1.3], grow: 2.5, drag: 1.2, lift: .5, swirl: .5, stretch: .05, colour, bright: .6, dim: .3 }] }, at, { velocity: [0, rise, 0], colour, opacity: .9 });
    for (const c of cars) {
        const kind = c.spec.kind ?? 'car', s = c.spec.size ?? [2, 2, 4];
        // the engine: up front (nose -z), a bit up; a bike's sits in the middle
        c.engineAt = kind === 'bike' ? [0, .5, 0] : [0, (c.spec.centre?.[1] ?? 1.2) * .6, -s[2] * .33];
        c.damage = new Damage({ hp: HP[kind] ?? HP.car, armour: ARMOUR[kind] ?? 0, burn: kind === 'plane' ? 5 : 8, onstate: st => changed(c, st) });
        c.puffs = 0;
    }
    function changed(c, st) {
        if (st !== 'destroyed') return;
        c.dead = true;
        const b = c.car.body, p = b.position;
        nades.explosion.explode([p.x, p.y + .5, p.z], { power: c.spec.kind === 'tank' ? 8 : 3, tag: 'vehicle' });
        // kicked up, turning over a bit
        const m = c.spec.mass ?? 1000;
        b.applyImpulse({ x: (Math.random() - .5) * m * 2, y: m * (c.spec.kind === 'tank' ? 2 : 6), z: (Math.random() - .5) * m * 2 });
        b.angularVelocity.x += (Math.random() - .5) * 3; b.angularVelocity.z += (Math.random() - .5) * 3;
        c.burnt = 0;
        onwreck?.(c);
    }
    const engine = c => c.car.toWorld(c.engineAt);
    return {
        /** a bullet hit (player's hit callback): `hit.vehicle` the car */
        hit(bullet, hit) {
            const c = hit.vehicle && cars.find(x => x.car === hit.vehicle);
            if (!c) return;
            const v = bullet.velocity, speed = Math.hypot(...v), mass = bullet.data?.mass ?? .0115;
            const e = engine(c), d = Math.hypot(hit.point[0] - e[0], hit.point[1] - e[1], hit.point[2] - e[2]);
            c.damage.hit(.5 * mass * speed * speed * PER_JOULE, Math.max(0, 1 - d / .9));
        },
        /** a blast (kg TNT) */
        blast(at, power) {
            for (const c of cars) {
                const p = c.car.body.position, r = Math.min(...(c.spec.size ?? [2, 2, 4])) / 2;
                const d = Math.max(0, Math.hypot(at[0] - p.x, at[1] - p.y, at[2] - p.z) - r);
                const amount = blastDamage(power, d * d) * PER_BLAST;
                if (amount > 1) c.damage.hit(amount, .3);
            }
        },
        update(dt) {
            for (const c of cars) {
                const st = c.damage.state;
                if (st === 'ok') continue;
                c.damage.update(dt);
                if (c.dead) c.burnt += dt;
                // puffs a second: thin grey, thick black while it burns, then smouldering for a minute
                const rate = st === 'smoking' ? 5 : st === 'burning' ? 14 : c.burnt < 60 ? 4 : 0;
                c.puffs += dt * rate;
                for (; c.puffs >= 1; c.puffs--) {
                    const e = c.dead ? (({ x, y, z }) => [x, y + .3, z])(c.car.body.position) : engine(c);
                    if (st === 'smoking') smoke([e[0], e[1] + .3, e[2]], [.45, .45, .45], .5, 2.5, 1.2);
                    else smoke([e[0], e[1] + .3, e[2]], [.08, .07, .07], st === 'burning' ? 1 : 1.4, st === 'burning' ? 3 : 5, st === 'burning' ? 2.5 : 1.6);
                }
            }
        },
        /** draw tint: dark once burnt out */
        tint(c) { return c.dead ? [.18, .16, .15, 1] : undefined; },
    };
}
