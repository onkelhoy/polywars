// Online (rough first pass): the game from the online page (resumed here). Each player sends where they are 10x a
// second; the host runs the bots and sends their states + the rounds they fire; guests' hits on bots go to the host.
// Your rounds on another player go to them as a hit (zone, damage); they apply it to their own health.
import { connect } from '@polywar/net';
import { Health } from '@polywar/health';
import { soldier } from './soldier.js';

const RATE = .1;

export async function online({ gl, renderer, player, hurt, character, host, code, meta }) {
    const net = connect();
    await net.start();
    if (code && !net.game && !host) await net.join(code);
    if (host && !net.game) await net.host({ name: `${host}'s war`, public: true, max: 8, meta });
    const game = net.game ?? await new Promise(done => net.on('game', g => g && done(g)));
    if (!game) return undefined;
    // remote players: one look (soldier.js: rifle in both hands)
    const look = await soldier(gl, character, 'm1-garand');
    const others = new Map(); // id -> { at, yaw, dead, model, time, speed }
    let send = 0, fight;
    const body = async id => {
        let o = others.get(id);
        if (!o) { o = { at: [0, -999, 0], yaw: 0, dead: false, speed: 0, time: 0 }; others.set(id, o); }
        return o;
    };
    game.onMessage('me', (data, from) => body(from).then(o => { o.speed = Math.hypot(data.at[0] - o.at[0], data.at[2] - o.at[2]) / RATE; Object.assign(o, data); }));
    game.onMessage('hit', data => hurt.health.hit(data.zone, data.damage));
    game.onMessage('bots', data => fight?.apply(data));
    game.onMessage('botshot', data => fight?.shot(data));
    game.onMessage('jeeps', data => fight?.applyJeeps(data));
    game.onMessage('front', data => fight?.applyFront?.(data));
    game.onMessage('bothit', data => fight?.remoteHit(data));
    game.onMessage('botdeath', data => fight?.remoteDeath?.(data));
    game.on('left', p => others.delete(p?.id ?? p));
    // wounds (5.7): limp 0..1, lost limbs, bleeding (others draw them, drip blood under you)
    const me = () => { const h = hurt.health; return { at: [...player.mover.feet], yaw: player.yaw, dead: h.dead, limp: Math.round((1 - h.mobility.speed) * 10) / 10,
        lost: Object.fromEntries(Object.entries(h.zones).filter(([, z]) => z.lost).map(([k]) => [k, true])), bleed: Math.round(h.bleed * 10) / 10 }; };
    return {
        game, others,
        get host() { return game.isHost; },
        /** war hooks the bots in */
        attach(f) { fight = f; },
        send: (type, data) => game.broadcast(type, data),
        toHost: (type, data) => game.send(game.host, type, data),
        /** my round through another player: who, zone, t */
        cast(from, to) {
            let best = null;
            for (const [id, o] of others)
            {
                if (o.dead) continue;
                const f = o.at, dx = to[0] - from[0], dz = to[2] - from[2], L = dx * dx + dz * dz;
                const t = L > 1e-9 ? Math.max(0, Math.min(1, ((f[0] - from[0]) * dx + (f[2] - from[2]) * dz) / L)) : 0;
                const px = from[0] + dx * t, py = from[1] + (to[1] - from[1]) * t, pz = from[2] + dz * t;
                if (Math.hypot(px - f[0], pz - f[2]) > .3 || py < f[1] || py > f[1] + 1.8) continue;
                const side = ((px - f[0]) * Math.cos(o.yaw) - (pz - f[2]) * Math.sin(o.yaw)) / .3;
                if (!best || t < best.t) best = { t, point: [px, py, pz], normal: [0, 1, 0], surface: 'flesh', target: { player: id, zone: Health.zoneAt(py - f[1], side) } };
            }
            return best;
        },
        hit(bullet, hit) {
            const p = hit.target;
            if (!p?.player) return false;
            const sp = Math.hypot(...bullet.velocity), mass = bullet.data?.mass ?? .0115;
            game.send(p.player, 'hit', { zone: p.zone, damage: .5 * mass * sp * sp / 30 });
            return true;
        },
        update(dt) {
            const ground = player.setting?.ground;
            for (const o of others.values()) {
                look?.step?.(o.gait ??= {}, o.speed ?? 0, o.yaw ?? 0, dt);
                // dead: limp (own ragdoll here, no sync after), up again: drop it
                if (o.dead && !o.doll && o.at[1] > -900 && ground) look.fall(o, o.at, o.yaw, { ground });
                if (!o.dead) o.doll = undefined;
                if (o.doll && (o.dollAge += dt) < 20) o.doll.update(dt);
                // bleeding: a drip under them now and then
                if (ground && (o.bleed ?? 0) > .2 && o.at[1] > -900 && (o.drip = (o.drip ?? 1) - dt * Math.min(4, o.bleed)) <= 0) {
                    o.drip = 1;
                    const x = o.at[0] + (Math.random() - .5) * .4, z = o.at[2] + (Math.random() - .5) * .4;
                    player.impacts?.mark([x, ground(x, z), z], [0, 1, 0], .05 + Math.min(.1, o.bleed * .03), [.22, .02, .02], [.32, .05, .04]);
                }
            }
            if ((send -= dt) > 0) return;
            send = RATE;
            game.broadcast('me', me());
            if (game.isHost && fight) { game.broadcast('bots', fight.snapshot()); if (fight.motor) game.broadcast('jeeps', fight.jeepSnap()); if (fight.frontSnap) game.broadcast('front', fight.frontSnap()); }
        },
        draw() {
            for (const o of others.values()) if (o.at[1] > -900) look.draw(renderer, o.at, o.yaw, { speed: o.speed, gait: o.gait, dead: o.dead, doll: o.doll, ground: player.setting?.ground, limp: o.limp ?? 0, lost: o.lost, disarmed: !!(o.lost?.armL && o.lost?.armR) });
        },
    };
}
