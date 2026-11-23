// Fighters in the camp (@polywar/aircraft on the vehicle body): fly, six .50 wing guns, vapour off the tips on hard
// pulls, engine + prop + wind sound (@polywar/vehicle-audio PlaneSound).
// Keys: Shift / Ctrl throttle (a lever). Ground: W gas (full while held), S / Space brake (stopped: back up), A / D
// steer. Air: A / D roll, W nose down, S nose up (eased in), Q / E rudder. The mouse looks round (springs back behind the plane). Flaps by speed. I engine, hold click fires. Wind: `planes.wind` (m/s, world), gusts `planes.gust`.
import { Matrix4 } from '@papit/matrix';
import { Aircraft, Guns } from '@polywar/aircraft';
import { Bullets } from '@polywar/ballistics';
import { PlaneSound } from '@polywar/vehicle-audio';
import { Trail } from '@polywar/impacts';

/** .50 M2 ball: drag per metre (≈ 870 m/s, loses a third by 1 km) */
const BULLET = { drag: .00045, life: 4 };

export function planes({ cars, player, shots, nades, range }) {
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
    });
    for (const c of cars)
    {
        if (c.spec.kind !== 'plane') continue;
        const air = new Aircraft(c.car, { wing: c.spec.wing, gust: 1, assist: 1 });
        const guns = new Guns(c.car, { muzzles: c.spec.guns });
        guns.onshot = s => bullets.fire({ ...s, ...BULLET });
        list.set(c, { air, guns, sound: undefined });
    }
    bullets.onhit = (b, hit) => {
        player.impacts.hit(hit.point, hit.normal, hit.surface, b.direction, hit.carrier);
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

    return {
        list,
        bullets,
        get wind() { return [...list.values()][0]?.air.wind; },
        set gust(g) { for (const p of list.values()) p.air.s.gust = g; },
        of: c => list.get(c),
        aim,
        /** look along the nose (on getting in) */
        reset() { aim.yaw = aim.pitch = 0; aim.rest = 0; for (const p of list.values()) { p.lever = 0; p.stick = 0; p.side = 0; } },
        /** the mouse looks round */
        mouse(dx, dy) {
            if (dx || dy) aim.rest = 0;
            aim.yaw = Math.max(-2.6, Math.min(2.6, aim.yaw - dx * .0022)); aim.pitch = Math.max(-1.2, Math.min(1.2, aim.pitch - dy * .0022));
        },
        /** the look a frame: after a second still it eases back behind the plane */
        look(dt) {
            aim.rest += dt;
            if (aim.rest > 1) { const k = Math.exp(-dt * 3); aim.yaw *= k; aim.pitch *= k; }
        },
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
                    p.stick = ease(p.stick ?? 0, k('s') - k('w'), 3.5); p.side = ease(p.side ?? 0, k('d') - k('a'), 6);
                    const side = p.side, stick = p.stick;
                    // throttle: a lever (0..1), shift up / ctrl down (phone: a slider sets `planes.throttle`); W on the ground: full gas while held
                    const lever = k('shift') - k('control');
                    p.lever = Math.max(0, Math.min(1, (p.lever ?? 0) + lever * dt * .6));
                    ctl.throttle = grounded && k('w') ? 1 : p.lever;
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
                        // air: A / D roll, W nose down, S nose up, Q / E rudder
                        ctl.roll = side; ctl.pitch = stick; ctl.yaw = rudder;
                        // fast on the ground still: A / D steer (no rolling a wing into the runway)
                        if (grounded) { ctl.yaw = side || rudder; ctl.roll = 0; }
                        ctl.brake = grounded && !!k(' '); p.reverse = false;
                    }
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
                c.spec.wing.tips.forEach((tip, i) => { p.trails[i].add(c.car.toWorld(tip), p.air.vapour); p.trails[i].update(dt); });
            }
            player.impacts.ribbons([...list.values()].flatMap(p => (p.trails ?? []).map(trail => ({ trail, width: .12, opacity: .7 }))));
            shooter = driving?.car;
            bullets.update(dt);
            if (driving && list.has(driving)) player.impacts.tracers(bullets.list.filter(b => b.tracer));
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
            const pr = c.spec.propeller, a = p.air.propeller, cs = Math.cos(a), sn = Math.sin(a), [x, y, z] = pr.position;
            // round the nose axis (z) through the hub
            model.move(pr.node, Matrix4.create([cs, sn, 0, 0, -sn, cs, 0, 0, 0, 0, 1, 0, x - (cs * x - sn * y), y - (sn * x + cs * y), 0, 1]));
        },
        /** a plane's HUD line */
        hud(c) {
            const p = list.get(c), a = p.air, h = c.car.body.position.y;
            return `${(a.airspeed * 3.6).toFixed(0)} km/h · ${h.toFixed(0)} m · thr ${(a.controls.throttle * 100).toFixed(0)}% · ${a.g.toFixed(1)} g${a.controls.flaps ? ' · flaps' : ''}${a.stalled ? ' · STALL' : ''} · ammo ${p.guns.total}`;
        },
    };
}
