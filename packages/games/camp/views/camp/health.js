// You can get hurt and die (@polywar/health): blasts (by distance, cover), falls, rounds through the body.
// A lost foot / leg: you go down, get up and hop (slow, no running); no legs: you stay down and crawl. Dead: down,
// screen fades, back at the spawn after 5 s. HUD: hp bar + bleeding + lost limbs. Console: `health`.
import { Health } from '@polywar/health';

/** `armour()`: share of a blast that gets through to you (a tank's crew: .15), squared for the damage */
export function campHealth({ player, range, spawn, dev, armour = () => 1 }) {
    const health = new Health();
    const hud = Object.assign(document.createElement('div'), { id: 'health' });
    hud.style.cssText = 'position:fixed;left:16px;bottom:44px;width:180px;font:12px monospace;color:#fff;text-shadow:0 1px 2px #000;pointer-events:none';
    hud.innerHTML = '<div style="height:8px;background:#0006;border-radius:4px;overflow:hidden"><i style="display:block;height:100%;background:#c33;width:100%"></i></div><span></span>';
    document.body.appendChild(hud);
    const veil = Object.assign(document.createElement('div'), { textContent: 'You died' });
    veil.style.cssText = 'position:fixed;inset:0;display:grid;place-items:center;font:600 42px sans-serif;color:#eee;background:#300;opacity:0;pointer-events:none;transition:opacity 1.5s';
    document.body.appendChild(veil);
    const bar = hud.querySelector('i'), text = hud.querySelector('span');

    let deadFor = 0, upIn = 0;
    const baseSpeed = player.setting.speed ?? 4.2, baseRun = player.setting.run ?? 2;
    health.onlose = () => { player.limp([0, 0, 0]); upIn = 2.5; };
    health.ondeath = () => { player.limp([0, 0, 0]); deadFor = 0; veil.style.opacity = '.75'; };

    return {
        health,
        /** a blast (kg TNT) at `at`: hurts by distance, a wall between takes most of it */
        blast(at, power) {
            if (dev || health.dead) return;
            const f = player.mover.feet, d = Math.max(.5, Math.hypot(at[0] - f[0], at[1] - f[1] - .9, at[2] - f[2]));
            let dmg = 900 * Math.cbrt(power) ** 2 / (d * d) * armour() ** 2;
            if (dmg < 2) return;
            const h = range.cast([at[0], at[1] + .3, at[2]], [f[0], f[1] + 1, f[2]]);
            if (h && Math.hypot(h.point[0] - f[0], h.point[1] - f[1] - 1, h.point[2] - f[2]) > .6) dmg *= .15;
            health.blast(dmg, at[1] < f[1] + .6);
        },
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
            const landed = player.mover.landed;
            if (landed && !dev) health.fall(landed);
            const mob = health.mobility;
            player.setting.speed = baseSpeed * mob.speed;
            player.setting.run = mob.run ? baseRun : 1;
            if (upIn > 0 && !health.dead) { upIn -= dt; if (upIn <= 0 && !mob.down) player.rise(); }
            if (health.dead)
            {
                deadFor += dt;
                if (deadFor > 5)
                {
                    health.reset(); player.rise(); player.mover.place(spawn[0], spawn[2]);
                    veil.style.opacity = '0';
                }
            }
            bar.style.width = `${Math.max(0, health.hp)}%`;
            const lost = Object.entries(health.zones).filter(([, z]) => z.lost).map(([k]) => k);
            text.textContent = `${Math.max(0, health.hp).toFixed(0)} hp${health.bleed > .3 ? ' · bleeding' : ''}${lost.length ? ' · lost ' + lost.join(' ') : ''}`;
        },
    };
}
