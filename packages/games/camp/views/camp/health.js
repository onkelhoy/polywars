// You can get hurt and die (@polywar/health): blasts (by distance, cover), falls, rounds through the body.
// A lost foot / leg: you go down, get up and hop (slow, no running); no legs: you stay down and crawl. Dead: down,
// screen fades, back at the spawn after 5 s. HUD: hp bar + bleeding + lost limbs. Console: `health`.
import { Health } from '@polywar/health';
import { ShockVision } from '@polywar/shock-vision';
import { Reflex } from '@polywar/reflex';

/** `armour()`: share of a blast that gets through to you (a tank's crew: .15), squared for the damage */
/** `lights()`: bright things in the scene for the eye reflex ([{ at | direction, brightness }]) */
/** `sky` (@polywar/sky) + `renderer` (its `lights`): sun, moon and lamps go to the reflex by themselves */
export function campHealth(o) {
    const { player, range, spawn, dev, armour = () => 1, renderer, lights = () => [] } = o;
    const health = new Health();
    // shock vision (bleeding, death, waking) + the eye shield reflex (5.6 / 7.12)
    const shock = new ShockVision(player.layer), reflex = new Reflex();
    let shutFor = 0;
    const view = () => {
        const w = player.layer.camera?.worldMatrix;
        if (!w) return;
        const eye = [w[12], w[13], w[14]];
        return { eye, look: [-w[8], -w[9], -w[10]], lights: [...lights(), ...seen()], sensitivity: 1 + shock.expose, clear: (a, b) => { const h = range.cast?.(a, b); return !h || Math.hypot(h.point[0] - b[0], h.point[1] - b[1], h.point[2] - b[2]) < .4; } };
    };
    // the sun (bright, less under cloud), the moon (only for dazed / just woken eyes), lamps / fires (point lights: strength x range)
    const seen = () => {
        const out = [], st = o.sky?.state;
        if (st?.sun?.[1] > -.02) out.push({ direction: st.sun, brightness: 4 * (1 - .85 * (st.cover ?? 0)) * Math.min(1, (st.sun[1] + .02) * 8) });
        else if (!st && renderer?.light?.sunDirection?.[1] > 0) { const d = renderer.light.sunDirection, l = Math.hypot(...d); out.push({ direction: d.map(x => x / l), brightness: 4 }); }
        if (st?.moon?.[1] > 0) out.push({ direction: st.moon, brightness: .6 * (1 - (st.cover ?? 0)) });
        for (const l of renderer?.lights?.list ?? []) if (l.on !== false && l.strength > 0) out.push({ at: l.position, brightness: l.strength * l.range * 3 });
        return out;
    };
    const hud = Object.assign(document.createElement('div'), { id: 'health' });
    hud.style.cssText = 'position:fixed;left:16px;bottom:44px;width:180px;font:12px monospace;color:#fff;text-shadow:0 1px 2px #000;pointer-events:none';
    hud.innerHTML = '<div style="height:8px;background:#0006;border-radius:4px;overflow:hidden"><i style="display:block;height:100%;background:#c33;width:100%"></i></div><span></span>';
    document.body.appendChild(hud);
    const veil = Object.assign(document.createElement('div'), { textContent: 'You died' });
    veil.style.cssText = 'position:fixed;inset:0;display:grid;place-items:center;font:600 42px sans-serif;color:#433;background:transparent;opacity:0;pointer-events:none;transition:opacity 1.5s';
    document.body.appendChild(veil);
    const bar = hud.querySelector('i'), text = hud.querySelector('span');

    // ears (12.7): world sound through a low-pass (muffled by blasts, knock-outs, dying), ringing, the heart monitor;
    // the body sounds go round the filter (bus "vitals" straight to the speakers)
    const mixer = player.feel?.mixer, ctx = mixer?.context;
    let muffle, vitals;
    if (ctx) {
        muffle = ctx.createBiquadFilter(); muffle.type = 'lowpass'; muffle.frequency.value = 20000; muffle.Q.value = .5;
        const out = mixer.master.gain; out.disconnect(); out.connect(muffle); muffle.connect(ctx.destination);
        vitals = mixer.bus('vitals'); vitals.gain.disconnect(); vitals.gain.connect(ctx.destination);
        const BODY = '/assets/audio/effects/body/';
        for (const n of ['beep-1', 'flatline-1', 'ringing-1', 'ringing-2']) mixer.load('body/' + n, BODY + n + '.wav').catch(e => console.warn('body sound', n, e));
    }
    const ears = { muffle: 0, ring: undefined, flat: undefined, beepIn: 0, beeps: 0, log: [] };
    const sound = (n, o = {}) => { ears.log.push(n); if (!mixer?.has?.('body/' + n)) return; try { return mixer.play('body/' + n, { bus: 'vitals', ...o }); } catch { return undefined; } };
    const ringOut = (seconds) => { ears.ring?.fadeTo?.(0, { seconds: .3 }); ears.ring = sound(Math.random() < .5 ? 'ringing-1' : 'ringing-2', { volume: .5 }); };
    // dead: the camera leaves the head and floats up over the body (third person), ~5 s
    const ctrl = player.controller, walk = ctrl.update;
    const lift = { from: undefined };
    ctrl.update = (c, dt) => {
        walk(c, dt);
        if (!health.dead) { if (lift.from) { player.thirdPerson = undefined; lift.from = undefined; } return; }
        const head = Array.from(c.worldMatrix);
        lift.from ??= [head[12], head[13], head[14]];
        player.thirdPerson = head;
        const k = Math.min(1, deadFor / 4.5), e = k * k * (3 - 2 * k), b = player.ragdoll?.doll?.at?.('pelvis') ?? lift.from;
        const bx = b.x ?? b[0], by = b.y ?? b[1], bz = b.z ?? b[2], yaw = player.yaw ?? 0;
        const up = 1 + e * 5, back = e * 2.5;
        c.position.set([bx + Math.sin(yaw) * back, by + up, bz + Math.cos(yaw) * back]);
        c.rotation.set([-Math.PI / 2 * (.35 + .5 * e), yaw, 0]);
    };

    let deadFor = 0, upIn = 0;
    const baseSpeed = player.setting.speed ?? 4.2, baseRun = player.setting.run ?? 2;
    health.onlose = () => { player.limp([0, 0, 0]); upIn = 2.5; };
    // your own body (5.7): every hit flinches the view; arms shake the aim / both arms can't aim + drop the gun;
    // legs limp (mobility.speed), both legs hurt / gone = down + crawl
    health.onhurt = (zone, dmg) => player.flinch?.(Math.min(1, dmg / 25));
    let armsGone = false, legsGone = false;
    health.ondeath = () => { player.limp([0, 0, 0]); deadFor = 0; ears.beeps = 0; ears.beepIn = 0; ringOut(); };

    return {
        health,
        /** a blast (kg TNT) at `at`: hurts by distance, a wall between takes most of it */
        blast(at, power) {
            { const v = view(); if (v) reflex.flash(at, power, v); }
            if (dev || health.dead) return;
            const f = player.mover.feet, d = Math.max(.5, Math.hypot(at[0] - f[0], at[1] - f[1] - .9, at[2] - f[2]));
            let dmg = 900 * Math.cbrt(power) ** 2 / (d * d) * armour() ** 2;
            if (dmg < 2) return;
            const h = range.cast([at[0], at[1] + .3, at[2]], [f[0], f[1] + 1, f[2]]);
            if (h && Math.hypot(h.point[0] - f[0], h.point[1] - f[1] - 1, h.point[2] - f[2]) > .6) dmg *= .15;
            health.blast(dmg, at[1] < f[1] + .6);
        },
        /** a flash / blast seen: the arm may snap up over the eyes */
        flash(at, power) { const v = view(); if (v) reflex.flash(at, power, v); },
        shock, reflex, view, ears,
        get muffle() { return muffle?.frequency.value; },
        /** last thing in the frame (after the daze): grey / bright / white / waking */
        drawShock() { shock.draw(); },
        /** thrown off / out of a vehicle at `speed` m/s: hurts past 8 m/s (bruises), 12+ breaks bones, 25+ likely dead */
        fling(speed) {
            if (dev || health.dead || speed < 8) return;
            const d = (speed - 8) ** 2 * .9;
            health.blast(d, false);
        },
        /** a crash you sit through (jeep / tank / plane belly): `impact` m/s past the vehicle's crashAt, `cover` share that gets through */
        crash(impact, crashAt = 7, cover = 1) {
            if (dev || health.dead || impact <= crashAt) return;
            health.blast((impact - crashAt) ** 2 * 1.2 * cover, false);
        },
        /** a round passing: hits when it went through the body (a capsule, .25 m) this step; `energy` joules */
        round(from, to, energy) {
            if (dev || health.dead) return false;
            const f = player.mover.feet, dx = to[0] - from[0], dz = to[2] - from[2], L = dx * dx + dz * dz;
            const t = L > 1e-9 ? Math.max(0, Math.min(1, ((f[0] - from[0]) * dx + (f[2] - from[2]) * dz) / L)) : 0;
            const px = from[0] + dx * t, py = from[1] + (to[1] - from[1]) * t, pz = from[2] + dz * t;
            if (Math.hypot(px - f[0], pz - f[2]) > .25 || py < f[1] || py > f[1] + 1.8) return false;
            // side: which side of the facing the round passed
            const yaw = player.yaw ?? 0, side = ((px - f[0]) * Math.cos(yaw) - (pz - f[2]) * Math.sin(yaw)) / .25;
            health.hit(Health.zoneAt(py - f[1], side), energy / 30, 'shot');
            return true;
        },
        update(dt) {
            health.update(dt);
            // eyes: out cold (lids shut > 1.2 s, Knockdown via player.setting.pose) then open = waking, washed out
            const lid = player.setting.pose?.()?.blink ?? 0;
            if (lid > .9) { if (shutFor === 0 && !health.dead) ringOut(); shutFor += dt; } else { if (shutFor > 1.2 && !health.dead) shock.wake(); shutFor = 0; }
            const v = view();
            if (v) reflex.update(dt, v);
            const up = health.dead ? 0 : reflex.raise;
            if (up > .02 && (!player.busyHand || player.busyHand.shield)) player.busyHand = { weight: up, at: [-.03, .03, -.17], shield: true };
            else if (player.busyHand?.shield) player.busyHand = undefined;
            shock.set({ blood: health.dead ? .3 : Math.max(0, (100 - Math.max(0, health.hp)) / 100), dead: health.dead && deadFor > 5, shield: up * .8 });
            shock.update(dt);
            const landed = player.mover.landed;
            if (landed && !dev) health.fall(landed);
            const mob = health.mobility, z = health.zones;
            const armHurt = a => z[a].lost ? 1 : 1 - Math.max(0, z[a].hp) / health.spec[a].hp;
            const legOut = l => z[l].lost || z[l].hp <= 0;
            const aL = armHurt('armL'), aR = armHurt('armR');
            player.armWound = Math.max(aL, aR);
            player.woundShake = health.dead ? 0 : (aL + aR) * .35 + Math.max(0, 60 - health.hp) / 120;
            const noArms = aL >= 1 && aR >= 1;
            if (noArms && !armsGone && !health.dead) { const y = player.yaw ?? 0; player.knockGun?.([-Math.sin(y), 0, -Math.cos(y)], .2); }
            armsGone = noArms; player.noAim = noArms;
            const noLegs = legOut('legL') && legOut('legR');
            if (noLegs && !legsGone && !health.dead && player.stance !== 'prone') player.setStance?.('prone');
            legsGone = noLegs;
            player.setting.speed = baseSpeed * (noLegs && !mob.down ? .18 : mob.speed);
            player.setting.run = mob.run && !noLegs ? baseRun : 1;
            if (upIn > 0 && !health.dead) { upIn -= dt; if (upIn <= 0 && !mob.down) player.rise(); }
            // muffle: deaf (blasts), out cold, dying: 20 kHz open -> ~350 Hz, opens again slowly
            const want = health.dead ? Math.min(1, deadFor / 3) : Math.max(player.deaf ?? 0, shutFor > 0 ? .85 : 0, mob.down ? .4 : 0);
            ears.muffle += (want - ears.muffle) * Math.min(1, dt * (want > ears.muffle ? 4 : .35));
            if (muffle) muffle.frequency.setTargetAtTime(350 * Math.pow(20000 / 350, 1 - ears.muffle), ctx.currentTime, .05);
            if (health.dead)
            {
                deadFor += dt;
                if (deadFor > 5) veil.style.opacity = '.75';
                // heart monitor: beeps slowing (.8 s -> 1.6 s apart), then the flat line
                if (!ears.flat && (ears.beepIn -= dt) <= 0) {
                    if (ears.beeps < 4) { sound('beep-1', { volume: .7 }); ears.beepIn = .8 + ears.beeps * .3; ears.beeps++; }
                    else ears.flat = sound('flatline-1', { volume: .55 }) ?? true;
                }
                if (deadFor > 6.5)
                {
                    health.reset(); player.rise(); player.mover.place(spawn[0], spawn[2]);
                    ears.flat?.fadeTo?.(0, { seconds: .4 }); ears.flat = undefined; ears.ring?.fadeTo?.(0, { seconds: 1 }); ears.ring = undefined;
                    veil.style.opacity = '0';
                }
            }
            bar.style.width = `${Math.max(0, health.hp)}%`;
            const lost = Object.entries(health.zones).filter(([, z]) => z.lost).map(([k]) => k);
            text.textContent = `${Math.max(0, health.hp).toFixed(0)} hp${health.bleed > .3 ? ' · bleeding' : ''}${lost.length ? ' · lost ' + lost.join(' ') : ''}`;
        },
    };
}
