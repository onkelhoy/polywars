// Fighters in the camp (@polywar/aircraft on the vehicle body): fly, six .50 wing guns, vapour off the tips on hard
// pulls, engine + prop + wind sound (@polywar/vehicle-audio PlaneSound).
// Keys: Shift / Ctrl throttle (a lever). Ground: W gas (full while held), S / Space brake (stopped: back up), A / D
// steer. Air: A / D roll, W nose down, S nose up (eased in, arrows too), Q / E rudder. The mouse looks round (springs back
// behind the plane); mouse flight (the mouse is the stick, C looks) is an option: `planes.mouseFlight` (saved). Flaps by speed. I engine, hold click fires. Wind: `planes.wind` (m/s, world), gusts `planes.gust`.
import { Matrix4 } from '@papit/matrix';
import { Aircraft, Guns, Pilot } from '@polywar/aircraft';
import { Bullets } from '@polywar/ballistics';
import { PlaneSound } from '@polywar/vehicle-audio';
import { Trail } from '@polywar/impacts';

/** .50 M2 ball: drag per metre (≈ 870 m/s, loses a third by 1 km) */
const BULLET = { drag: .00045, life: 4, data: { mass: .046 } };

/** the plane's nose, world (unit) */
function nose(c) {
    const a = c.car.toWorld([0, 0, 0]), b = c.car.toWorld([0, 0, -1]);
    return [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
}

/** `hit(bullet, hit)` the camp's bullet hit (breakables, vehicle damage): a .50 carries ~4x a rifle round's energy */
export function planes({ cars, player, shots, nades, range, hit: onhit }) {
    const list = new Map();
    /** whose guns fire this step: its own airframe isn't a target (the muzzles sit in the wings) */
    let shooter;
    const bullets = new Bullets((from, to) => {
        const hit = shots(from, to);
        if (!hit || hit.vehicle !== shooter) return hit;
        // pushed just past the own hull, cast again
        const d = [to[0] - from[0], to[1] - from[1], to[2] - from[2]], t = hit.t + .001;
        if (t >= 1) return null;
        const rest = shots([from[0] + d[0] * t, from[1] + d[1] * t, from[2] + d[2] * t], to);
        return rest && rest.vehicle !== shooter ? { ...rest, t: t + rest.t * (1 - t) } : null;
    }, 8);
    for (const c of cars)
    {
        if (c.spec.kind !== 'plane') continue;
        // feel per plane (vehicle.json `handling`): turn rates rad/s [pitch, roll, yaw], `stick` how fast the controls
        // ease in (1/s), `spool` throttle per second (a bomber is slow on all three)
        const h = { rates: [1.4, 3, .5], stick: 3.5, spool: .5, ...c.spec.handling };
        const air = new Aircraft(c.car, { wing: c.spec.wing, gust: 1, assist: 1, ...c.spec.air, rates: h.rates });
        const guns = new Guns(c.car, { muzzles: c.spec.guns });
        guns.onshot = s => bullets.fire({ ...s, ...BULLET });
        list.set(c, { air, guns, h, sound: undefined });
    }
    bullets.onhit = (b, hit) => {
        // .50 rounds: bigger hits, seen from the air (dust + bits out to ~4x the rifle reach)
        player.impacts.hit(hit.point, hit.normal, hit.surface, b.direction, hit.carrier, 2);
        onhit?.(b, hit);
        const car = hit.vehicle;
        if (car) { const v = b.velocity, k = .046; car.body.applyImpulse({ x: v[0] * k, y: v[1] * k, z: v[2] * k }); }
    };
    // the gun sound: the M2 set (double deuce) at a fixed beat for all guns together (one voice per round: thousands
    // of 3D voices choke the mixer), from the middle of the guns
    const BEAT = 1 / 12;
    let beat = 0;
    void player.feel.audio.load('double-deuce');
    /** the mouse look: yaw / pitch off the plane's nose, springs back when the mouse rests */
    const aim = { yaw: 0, pitch: 0, rest: 0 };
    /** mouse flight: a virtual stick (-1..1) the mouse pushes, it centres again when the mouse rests; hold C to look round instead */
    const mstick = { pitch: 0, roll: 0 };
    let target;
    let mouseFlight = localStorage.getItem('polywar.mouseFlight') === '1';

    return {
        list,
        bullets,
        get wind() { return [...list.values()][0]?.air.wind; },
        set gust(g) { for (const p of list.values()) p.air.s.gust = g; },
        of: c => list.get(c),
        aim,
        /** look along the nose (on getting in) */
        reset() { aim.yaw = aim.pitch = 0; aim.rest = 0; for (const p of list.values()) { p.lever = 0; p.stick = 0; p.side = 0; p.spool = 0; } },
        /** mouse flight on / off (saved) */
        get mouseFlight() { return mouseFlight; },
        set mouseFlight(v) { mouseFlight = !!v; localStorage.setItem('polywar.mouseFlight', v ? '1' : '0'); },
        /** the mouse looks round (mouse flight: it steers, `free` (C held) looks) */
        mouse(dx, dy, free) {
            if (mouseFlight && !free) { mstick.roll = Math.max(-1, Math.min(1, mstick.roll + dx * .006)); mstick.pitch = Math.max(-1, Math.min(1, mstick.pitch + dy * .006)); return; }
            if (dx || dy) aim.rest = 0;
            aim.yaw = Math.max(-2.6, Math.min(2.6, aim.yaw - dx * .0022)); aim.pitch = Math.max(-1.2, Math.min(1.2, aim.pitch - dy * .0022));
        },
        /** the look a frame: after a second still it eases back behind the plane */
        look(dt) {
            const c = Math.exp(-dt * 4); mstick.pitch *= c; mstick.roll *= c;
            aim.rest += dt;
            if (aim.rest > 1) { const k = Math.exp(-dt * 3); aim.yaw *= k; aim.pitch *= k; }
        },
        /** an enemy plane: `c` (a parked plane) up in the air `height` m over `at` [x, z], flying, a bot at the stick */
        enemy(c, at, height = 350) {
            const p = list.get(c);
            if (!p) return;
            const b = c.car.body, y = range.ground(at[0], at[1]) + height;
            b.position.x = at[0]; b.position.y = y; b.position.z = at[1];
            const f = nose(c), V = 85;
            b.velocity.x = f[0] * V; b.velocity.y = 0; b.velocity.z = f[2] * V;
            p.air.engine(true); p.air.rpm = p.air.s.idle * 3;
            p.pilot = new Pilot(p.air);
            c.awake = 1e9;
            return p.pilot;
        },
        /** who the bots hunt: `() => ({ at, velocity })` */
        set target(f) { target = f; },
        /** the throttle lever, 0..1 (phone slider) */
        throttle(c, v) { const p = list.get(c); if (p) p.lever = Math.max(0, Math.min(1, v)); },
        /** before the vehicles step: controls in, wheel input out (`inputs`) */
        control(dt, driving, input, inputs) {
            for (const [c, p] of list)
            {
                const flying = c === driving, k = n => (flying && input?.key(n)) ? 1 : 0, ctl = p.air.controls;
                if (flying)
                {
                    const grounded = c.car.wheels.some(w => w.grounded), a = p.air;
                    // stick eased in / out (~.3 s), so the nose follows with a slight delay
                    const ease = (from, to, rate) => from + Math.max(-rate * dt, Math.min(rate * dt, to - from));
                    p.stick = ease(p.stick ?? 0, grounded ? 0 : (k('s') || k('arrowdown')) - (k('w') || k('arrowup')), p.h.stick); p.side = ease(p.side ?? 0, k('d') - k('a'), p.h.stick * 1.7);
                    const side = p.side, stick = p.stick;
                    // throttle: a lever (0..1), shift up, ctrl down (phone: a slider sets `planes.throttle`); W on the ground: full gas while held
                    const lever = (k('shift') || (grounded && k('w'))) - k('control');
                    p.lever = Math.max(0, Math.min(1, (p.lever ?? 0) + lever * dt * .6));
                    // the engine spools: the throttle follows (W on the ground winds it up, not a jump)
                    p.spool = ease(p.spool ?? 0, grounded && k('w') ? 1 : p.lever, p.h.spool);
                    ctl.throttle = p.spool;
                    // flaps by speed: down slow (take off, landing), up fast
                    const high = c.car.body.position.y - range.ground(c.car.body.position.x, c.car.body.position.z);
                    ctl.flaps = grounded || (high < 25 && a.airspeed < 60) ? 1 : 0;
                    // rudder by hand (Q / E); on the ground A / D steer the tail wheel
                    const rudder = k('e') - k('q');
                    if (grounded && a.airspeed < 30)
                    {
                        // taxi: W gas, A / D steer, S / Space brake (still: S backs up slowly)
                        ctl.yaw = k('d') - k('a') || rudder; ctl.roll = 0;
                        ctl.brake = !!(k('s') || k(' ')) && a.airspeed < 25;
                        ctl.pitch = 0;
                        p.reverse = k('s') && Math.abs(c.car.speed) < 1.5 || (p.reverse && k('s'));
                    }
                    else
                    {
                        // air: W nose down, S nose up, A / D roll (mouse flight: + mouse), Q / E rudder, shift / ctrl throttle
                        ctl.roll = Math.max(-1, Math.min(1, side + mstick.roll)); ctl.pitch = Math.max(-1, Math.min(1, stick + mstick.pitch)); ctl.yaw = rudder;
                        // fast on the ground still: A / D steer (no rolling a wing into the runway)
                        if (grounded) { ctl.yaw = side || rudder; ctl.roll = 0; }
                        ctl.brake = grounded && !!k(' '); p.reverse = false;
                    }
                }
                else if (p.pilot && !c.dead)
                {
                    // a bot pilot: after the plane you fly, else you on foot
                    const tc = target?.();
                    p.pilot.fly(tc?.at, tc?.velocity, range.ground(c.car.body.position.x, c.car.body.position.z));
                    p.guns.trigger = p.pilot.trigger;
                    inputs.set(c.car, p.air.drive(true));
                    continue;
                }
                else { ctl.pitch = ctl.roll = ctl.yaw = 0; p.guns.trigger = false; }
                // backing up on the ground: the wheels pull (a tug, really), slowly
                inputs.set(c.car, flying && p.reverse ? { throttle: -1, steer: ctl.yaw } : p.air.drive(flying));
            }
        },
        /** after the step: guns, sound, vapour */
        update(dt, driving) {
            for (const [c, p] of list)
            {
                shooter = c.car;
                p.guns.update(dt);
                // muzzle flashes on the wings, flying with the plane (every other round: they overlap anyway)
                const v = c.car.body.velocity;
                p.guns.fired.forEach((n, i) => {
                    if (!n || (p.flashes = (p.flashes ?? 0) + 1) % 2) return;
                    player.impacts.flash(c.car.toWorld(c.spec.guns[i]), nose(c), .35, [v.x, v.y, v.z]);
                });
                if (c === driving)
                {
                    beat -= dt;
                    if (p.guns.fired.some(n => n) && beat <= 0) { beat = BEAT; player.feel.audio.shot('double-deuce', c.car.toWorld([0, 0, -1]), { volume: 1.4 }); }
                }
                if (p.air.running && !p.sound) p.sound = new PlaneSound(player.feel.mixer);
                if (!p.air.running && p.sound) { p.sound.stop(); p.sound = undefined; }
                const pos = c.car.body.position;
                p.sound?.update({ rpm: p.air.rpm, load: p.air.power, airspeed: p.air.airspeed, position: [pos.x, pos.y, pos.z] });
                // wing tip vapour: a smooth ribbon behind each tip on hard pulls
                p.trails ??= c.spec.wing.tips.map(() => new Trail(2.2, 1.5));
                // plus the cut: how fast a tip moves across its wing (up / down through the air), faster = thicker
                const o = c.car.toWorld([0, 0, 0]), u = c.car.toWorld([0, 1, 0]), up = [u[0] - o[0], u[1] - o[1], u[2] - o[2]];
                const vb = c.car.body.velocity, fast = Math.min(1, Math.max(0, (p.air.airspeed - 30) / 40));
                p.tipsWas ??= [];
                c.spec.wing.tips.forEach((tip, i) => {
                    const w = c.car.toWorld(tip), was = p.tipsWas[i];
                    let cut = 0;
                    if (was && dt > 0)
                    {
                        // the tip's own speed across the wing (the plane's flight taken off)
                        const rx = (w[0] - was[0]) / dt - vb.x, ry = (w[1] - was[1]) / dt - vb.y, rz = (w[2] - was[2]) / dt - vb.z;
                        cut = Math.min(1, Math.max(0, (Math.abs(rx * up[0] + ry * up[1] + rz * up[2]) - 1.5) / 8)) * fast;
                    }
                    p.tipsWas[i] = [w[0], w[1], w[2]];
                    p.cut ??= [];
                    // eased so a twitch doesn't flicker
                    p.cut[i] = (p.cut[i] ?? 0) + (cut - (p.cut[i] ?? 0)) * Math.min(1, dt * 8);
                    // a faint streak whenever the wing cuts the air fast (cruise), thicker on pulls / cuts
                    const cruise = .25 * Math.min(1, Math.max(0, (p.air.airspeed - 40) / 30));
                    p.trails[i].add(w, Math.max(cruise, p.air.vapour, p.cut[i]));
                    p.trails[i].update(dt);
                });
            }
            player.impacts.ribbons([...list.values()].flatMap(p => (p.trails ?? []).map(trail => ({ trail, width: .12, opacity: .7 }))));
            shooter = driving?.car;
            bullets.update(dt);
            // rounds passing close by the head scare (once each)
            const f = player.mover.feet, ey = f[1] + 1.6;
            // rounds through you (main sets `planes.body(from, to, joules)`)
            if (this.body) for (const b of bullets.list) if (!b.through) {
                const v = b.velocity, sp = Math.hypot(v[0], v[1], v[2]), from = [b.position[0] - v[0] * dt, b.position[1] - v[1] * dt, b.position[2] - v[2] * dt];
                if (Math.hypot(b.position[0] - f[0], b.position[2] - f[2]) < sp * dt + 1 && this.body(from, b.position, .5 * .046 * sp * sp)) b.through = true;
            }
            for (const b of bullets.list) if (!b.snapped) {
                const d = Math.hypot(b.position[0] - f[0], b.position[1] - ey, b.position[2] - f[2]);
                if (d < 3) { b.snapped = true; player.stress.push({ kind: 'snap', distance: d }); }
            }
            // tracers from every plane, plus the hand guns' (one streak list: the player set it this frame already)
            if (bullets.list.length) player.impacts.tracers([...(player.bullets?.list ?? []), ...bullets.list].filter(b => b.tracer));
        },
        fire(c, on) {
            const p = list.get(c);
            if (!p) return;
            p.guns.trigger = on && p.guns.total > 0;
        },
        /** propeller + wheels onto a plane's model */
        pose(c, model) {
            const p = list.get(c);
            if (!p) return;
            (c.spec.propellers ?? [c.spec.propeller]).forEach((pr, i) => {
                // each a little out of step (engines never quite match); round the nose axis (z) through the hub
                const a = p.air.propeller * (1 + i * .013) + i * 1.7, cs = Math.cos(a), sn = Math.sin(a), [x, y] = pr.position;
                model.move(pr.node, Matrix4.create([cs, sn, 0, 0, -sn, cs, 0, 0, 0, 0, 1, 0, x - (cs * x - sn * y), y - (sn * x + cs * y), 0, 1]));
            });
        },
        /**
         * the prop blur: a see-through disc per propeller (world matrix, alpha), thicker the faster it turns; draw in a
         * blended pass (with the glass)
         */
        discs(c) {
            const p = list.get(c);
            if (!p || !p.air.rpm) return [];
            const a = Math.min(1, Math.max(0, (p.air.rpm - 500) / 1500)) * .32;
            const m = c.car.matrix(Matrix4.create());
            return (c.spec.propellers ?? [c.spec.propeller]).map(pr => {
                const r = (pr.radius ?? 1.4) * 2, [x, y, z] = pr.position;
                return { alpha: a, matrix: Matrix4.create(m).multiply(Matrix4.create([r, 0, 0, 0, 0, r, 0, 0, 0, 0, .02, 0, x, y, z - .05, 1])) };
            });
        },
        /** a plane's HUD line */
        hud(c) {
            const p = list.get(c), a = p.air, h = c.car.body.position.y;
            return `${(a.airspeed * 3.6).toFixed(0)} km/h · ${h.toFixed(0)} m · thr ${(a.controls.throttle * 100).toFixed(0)}% · ${a.g.toFixed(1)} g${a.controls.flaps ? ' · flaps' : ''}${a.stalled ? ' · STALL' : ''} · ammo ${p.guns.total}`;
        },
    };
}
