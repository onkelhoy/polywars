// Online (rough first pass): the game from the online page (resumed here). Each player sends where they are 10x a
// second; the host runs the bots and sends their states + the rounds they fire; guests' hits on bots go to the host.
// Your rounds on another player go to them as a hit (zone, damage); they apply it to their own health.
import { connect } from '@polywar/net';
import { Health } from '@polywar/health';
import { Character } from '@polywar/characters';
import { Model } from '@polywar/renderer';
import { Matrix4 } from '@papit/matrix';

const RATE = .1;

export async function online({ gl, renderer, player, hurt, character, host, meta }) {
    const net = connect();
    await net.start();
    if (host && !net.game) await net.host({ name: `${host}'s war`, public: true, max: 8, meta });
    const game = net.game ?? await new Promise(done => net.on('game', g => g && done(g)));
    if (!game) return undefined;
    const look = await Character.load(character);
    const others = new Map(); // id -> { at, yaw, dead, model, time, speed }
    let send = 0, fight;
    const body = async id => {
        let o = others.get(id);
        if (!o) { o = { at: [0, -999, 0], yaw: 0, dead: false, speed: 0, time: 0, model: null }; others.set(id, o); o.model = await Model.load(gl, look.model, { skin: look.skin }); }
        return o;
    };
    game.onMessage('me', (data, from) => body(from).then(o => { o.speed = Math.hypot(data.at[0] - o.at[0], data.at[2] - o.at[2]) / RATE; Object.assign(o, data); }));
    game.onMessage('hit', data => hurt.health.hit(data.zone, data.damage));
    game.onMessage('bots', data => fight?.apply(data));
    game.onMessage('botshot', data => fight?.shot(data));
    game.onMessage('bothit', data => fight?.remoteHit(data));
    game.on('left', p => others.delete(p?.id ?? p));
    const me = () => ({ at: [...player.mover.feet], yaw: player.yaw, dead: hurt.health.dead });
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
            for (const o of others.values()) o.time += dt * Math.max(.6, o.speed / 3.2);
            if ((send -= dt) > 0) return;
            send = RATE;
            game.broadcast('me', me());
            if (game.isHost && fight) game.broadcast('bots', fight.snapshot());
        },
        draw() {
            for (const o of others.values())
            {
                const m = o.model;
                if (!m || o.at[1] < -900) continue;
                const k = o.speed < .3 ? ['Idle', 'idle'] : o.speed < 3 ? ['Walking', 'walk'] : ['Run', 'run'];
                if (!o.dead) m.pose(k.find(n => m.animation(n)), o.time, true);
                m.skin?.update?.();
                const c = Math.cos(o.yaw), s = Math.sin(o.yaw), f = o.at;
                m.draw(renderer, Matrix4.create(o.dead ? [c, 0, -s, 0, s, 0, c, 0, 0, -1, 0, 0, f[0], f[1] + .15, f[2], 1] : [c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, f[0], f[1], f[2], 1]));
            }
        },
    };
}
