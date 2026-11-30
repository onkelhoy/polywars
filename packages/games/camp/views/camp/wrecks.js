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

/** `lights`: a `@polywar/light` Lights (renderer.lights): a burning wreck is a flickering fire light (lights the ground, the reflex sees it) */
export function vehicleDamage({ cars, nades, onwreck, fling, air = () => undefined, lights }) {
    const smoke = (at, colour, size, life, rise) => nades.smoke.burst({ layers: [{ count: 1, shape: 'sphere', radius: .15, direction: [0, 1, 0], spread: .3, speed: [rise * .7, rise], life: [life * .8, life * 1.2], size: [size * .7, size * 1.3], grow: 2.5, drag: 1.2, lift: .5, swirl: .5, stretch: .05, colour, bright: .6, dim: .3 }] }, at, { velocity: [0, rise, 0], colour, opacity: .9 });
    for (const c of cars) {
        const kind = c.spec.kind ?? 'car', s = c.spec.size ?? [2, 2, 4];
        // the engine: up front (nose -z), a bit up; a bike's sits in the middle
        c.engineAt = kind === 'bike' ? [0, .5, 0] : [0, (c.spec.centre?.[1] ?? 1.2) * .6, -s[2] * .33];
        c.damage = new Damage({ hp: HP[kind] ?? HP.car, armour: ARMOUR[kind] ?? 0, burn: kind === 'plane' ? 5 : 8, onstate: st => changed(c, st) });
        c.puffs = 0;
        // dents: the frame squeezed along each local axis (1 = whole), a lean of the top (shear) from side hits
        c.squeeze = [1, 1, 1]; c.shear = [0, 0];
        // planes: each wing's own hp (bullets past the fuselage), gone = rolls onto that side
        c.wings = [WING, WING];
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
        // its parts fly: every node but the body (the biggest): wheels, a turret, a fork, a propeller, the windscreen
        const parts = c.model.parts, byNode = new Map();
        for (const pt of parts) { if (!byNode.has(pt.name)) byNode.set(pt.name, []); byNode.get(pt.name).push(pt); }
        const vol = list => list.reduce((a, pt) => { const b = pt.data.bounds; return a + (b ? [0, 1, 2].reduce((v, k) => v * (ax(b.max, k) - ax(b.min, k)), 1) : 0); }, 0);
        const body = [...byNode.entries()].sort((a, b) => vol(b[1]) - vol(a[1]))[0]?.[0];
        const world = c.car.matrix(new Float32Array(16)), v = b.velocity;
        c.lost = [];
        for (const [name, list] of byNode) {
            if (name === body || /body|hull|track|base|truck(front|back)$/i.test(name)) continue;
            const bd = list[0].data.bounds, size = bd ? [0, 1, 2].map(k => Math.max(.1, ax(bd.max, k) - ax(bd.min, k))) : [.5, .5, .5];
            const turret = /turret/i.test(name), up = turret ? 9 : 4 + Math.random() * 4;
            fling?.(list.map(pt => ({ mesh: pt.mesh, maps: pt.maps })), mul(world, list[0].matrix), size,
                [v.x + (Math.random() - .5) * 6, up, v.z + (Math.random() - .5) * 6], [(Math.random() - .5) * 8, (Math.random() - .5) * 8, (Math.random() - .5) * 8], Math.max(20, m * .05));
            c.lost.push(name);
        }
        onwreck?.(c);
    }
    const engine = c => c.car.toWorld(c.engineAt);
    /** world vector to the car's local axes */
    const local = (c, v) => { const m = c.car.matrix(tmp); return [0, 1, 2].map(k => m[k * 4] * v[0] + m[k * 4 + 1] * v[1] + m[k * 4 + 2] * v[2]); };
    function dent(c, dir, amount) {
        if (c.spec.kind === 'tank' || c.spec.kind === 'plane' || amount <= 0) return;
        const d = local(c, dir), n = Math.hypot(...d) || 1;
        for (let k = 0; k < 3; k++) c.squeeze[k] = Math.max(.72, c.squeeze[k] - amount * Math.abs(d[k] / n));
        c.shear[0] = Math.max(-.12, Math.min(.12, c.shear[0] + amount * .5 * d[0] / n));
        c.shear[1] = Math.max(-.12, Math.min(.12, c.shear[1] + amount * .5 * d[2] / n));
    }
    function wingOff(c, i) {
        c.wings[i] = 0;
        const a = air(c);
        if (a) a.wingLoss = i ? 1 : -1;
        c.wingGone = i;
        // a wing node in the model (Wing.L / Wing.R) flies off; else only the flight shows it (the wings sit in Body)
        const name = c.model.parts.map(pt => pt.name).find(n => new RegExp(`wing[._ ]?${i ? 'r' : 'l'}`, 'i').test(n));
        if (name) {
            const list = c.model.parts.filter(pt => pt.name === name), b = list[0].data.bounds, v = c.car.body.velocity;
            const size = b ? [0, 1, 2].map(k => Math.max(.1, ax(b.max, k) - ax(b.min, k))) : [3, .3, 1.5];
            fling?.(list.map(pt => ({ mesh: pt.mesh, maps: pt.maps })), mul(c.car.matrix(new Float32Array(16)), list[0].matrix), size, [v.x, v.y + 2, v.z], [3, 1, 3], 60);
            (c.lost ??= []).push(name);
        }
        c.damage.hit(c.damage.hp * .3, .6);
    }
    return {
        /** a bullet hit (player's hit callback): `hit.vehicle` the car */
        hit(bullet, hit) {
            const c = hit.vehicle && cars.find(x => x.car === hit.vehicle);
            if (!c) return;
            const v = bullet.velocity, speed = Math.hypot(...v), mass = bullet.data?.mass ?? .0115;
            const e = engine(c), d = Math.hypot(hit.point[0] - e[0], hit.point[1] - e[1], hit.point[2] - e[2]);
            const dmg = .5 * mass * speed * speed * PER_JOULE;
            c.damage.hit(dmg, Math.max(0, 1 - d / .9));
            // a plane's wing: rounds out past the fuselage wear that wing down
            if (c.spec.kind === 'plane' && c.wingGone === undefined) {
                const p = c.car.body.position, x = local(c, [hit.point[0] - p.x, hit.point[1] - p.y, hit.point[2] - p.z])[0];
                if (Math.abs(x) > 1.2) { const i = x > 0 ? 1 : 0; c.wings[i] -= dmg; if (c.wings[i] <= 0) wingOff(c, i); }
            }
            dent(c, v.map(x => x / speed), Math.min(.01, mass * speed * .0004));
        },
        /** a tank shell on a vehicle (tank.js onarmour): through = knocked out-ish (hull + engine), else a dent / ring */
        shell(car, r) {
            const c = cars.find(x => x.car === car);
            if (!c) return;
            const hp = HP[c.spec.kind] ?? HP.car;
            if (c.spec.kind !== 'tank') { c.damage.hit(hp * (r.shell === 'AP' ? .5 : .25), .5); return; }
            if (r.through) c.damage.hit(hp * (.45 + Math.random() * .4), r.face === 'rear' ? .9 : .5);
            else c.damage.hit(hp * (r.shell === 'HE' ? .01 : .03), 0);
            c.lastShell = r;
        },
        /** a crash at `impact` m/s (vehicle oncrash): dents along the way it was going */
        crash(c, impact) {
            if (impact < 5) return;
            const v = c.car.crashVelocity, n = Math.hypot(v[0], v[1], v[2]);
            if (n > .5) dent(c, [v[0] / n, v[1] / n, v[2] / n], (impact - 5) * .012);
        },
        /** the draw matrix with the dents (squeeze + lean), in place */
        bent(c, m) {
            const q = c.squeeze, sh = c.shear;
            if (!q || (q[0] === 1 && q[1] === 1 && q[2] === 1 && !sh[0] && !sh[1])) return m;
            for (let k = 0; k < 3; k++) for (let r = 0; r < 3; r++) m[k * 4 + r] *= q[k];
            // the top leans: up axis gets some of right / forward
            for (let r = 0; r < 3; r++) m[4 + r] += m[r] * sh[0] + m[8 + r] * sh[1];
            return m;
        },
        /** a blast (kg TNT) */
        blast(at, power) {
            for (const c of cars) {
                const p = c.car.body.position, r = Math.min(...(c.spec.size ?? [2, 2, 4])) / 2;
                const d = Math.max(0, Math.hypot(at[0] - p.x, at[1] - p.y, at[2] - p.z) - r);
                const amount = blastDamage(power, d * d) * PER_BLAST;
                if (amount > 1) c.damage.hit(amount, .3);
                if (amount > 20) { const dx = p.x - at[0], dy = p.y - at[1], dz = p.z - at[2], n = Math.hypot(dx, dy, dz) || 1; dent(c, [-dx / n, -dy / n, -dz / n], Math.min(.15, amount / (HP[c.spec.kind] ?? HP.car) * .4)); }
                // a plane in a near blast loses a wing
                if (c.spec.kind === 'plane' && c.wingGone === undefined && amount > 300) wingOff(c, Math.random() < .5 ? 0 : 1);
            }
        },
        update(dt) {
            for (const c of cars) {
                const st = c.damage.state;
                // a wing off: smoke + debris trail from the stub
                if (c.wingGone !== undefined && !c.dead && Math.random() < dt * 10) {
                    const sp = c.spec.wing?.span ?? 10, e = c.car.toWorld([(c.wingGone ? 1 : -1) * Math.min(2, sp * .18), c.spec.wing?.height ?? 1, 0]);
                    smoke(e, [.15, .14, .14], .7, 2.5, .8);
                }
                // a plane's engine burning: it quits (glide down)
                if (c.spec.kind === 'plane' && st === 'burning') { const a = air(c); if (a?.running) a.engine(false); }
                if (st === 'ok') continue;
                c.damage.update(dt);
                if (c.dead) c.burnt += dt;
                // fire light: on while burning and a while after the blast, flickers, fades out
                const fire = st === 'burning' ? 1 : c.dead ? Math.max(0, 1 - c.burnt / 40) : 0;
                if (lights && fire > 0) {
                    const p = c.car.body.position;
                    c.fire ??= lights.add({ position: [p.x, p.y + 1, p.z], color: [1, .55, .2], strength: 0, range: 14 });
                    c.fire.position = [p.x, p.y + 1.2, p.z];
                    c.fire.strength = fire * (1.6 + .5 * Math.sin(performance.now() * .023) * Math.sin(performance.now() * .0071));
                }
                else if (c.fire) { lights.remove(c.fire); c.fire = undefined; }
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

const WING = 220, tmp = new Float32Array(16);

/** a x b, column major 4x4 */
function mul(a, b) {
    const o = new Float32Array(16);
    for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k];
    return o;
}

const ax = (v, k) => v[k] ?? v['xyz'[k]];
