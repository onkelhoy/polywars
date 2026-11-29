// A small war (rough first pass): an enemy outpost (guards, a patrol, scouts round it) at the nearest military camp
// that isn't the airfield, three allies following you. Bots (@polywar/bots) fire real rounds (@polywar/ballistics):
// through you (health), through each other. Your rounds hit them by zone (a rifle round to a foot takes it off).
import { Bots } from '@polywar/bots';
import { Bullets } from '@polywar/ballistics';
import { Character } from '@polywar/characters';
import { Model } from '@polywar/renderer';
import { Matrix4 } from '@papit/matrix';
import { jeeps as jeepSetup } from './jeeps.js';

/** a bot's round: 7.92 mm ball, ~3500 J at the muzzle */
const ROUND = { speed: 760, drag: .0011, life: 2.5, mass: .0128 };
const CLIPS = { idle: ['Idle', 'idle'], walk: ['Walking', 'walk'], run: ['Run', 'run'] };

export async function war({ gl, renderer, ground, world, player, hurt, shots, spawn, characters, link, colliders, fleet }) {
    // the outpost: a military site that isn't the airfield, nearest the start
    const sites = world.military.map(m => m.layout).filter(l => l.kind !== 'airfield');
    sites.sort((a, b) => Math.hypot(a.area.x - spawn[0], a.area.z - spawn[2]) - Math.hypot(b.area.x - spawn[0], b.area.z - spawn[2]));
    const post = sites[0]?.area ?? { x: spawn[0] + 300, z: spawn[2], radius: 40 };
    const me = { id: 'player', team: 'allies', get at() { return player.mover.feet; }, get alive() { return !hurt.health.dead; }, eye: 1.65 };
    // online: the other players are allies the bots see too (host side)
    const mates = () => [...(link?.others ?? new Map())].map(([id, o]) => ({ id, team: 'allies', at: o.at, alive: !o.dead, eye: 1.65 }));
    const guest = link && !link.host;
    let bots;
    const bullets = new Bullets((from, to) => shots(from, to), 2);
    bots = new Bots({
        ground, colliders, clear: (from, to) => !shots(from, to),
        others: () => [me, ...mates()], leader: () => me,
        fire: (bot, from, dir) => {
            const b = bullets.fire({ from, direction: dir, speed: ROUND.speed, drag: ROUND.drag, life: ROUND.life, tracer: Math.random() < .3, data: { mass: ROUND.mass, bot } });
            link?.send('botshot', { from, dir, tracer: b.tracer, bot: bot.id });
        },
    });
    const at = (x, z) => [x, ground(x, z), z];
    const r = Math.max(15, Math.min(40, post.radius * .5));
    for (let i = 0; i < 4; i++) { const a = i / 4 * Math.PI * 2; bots.add({ team: 'axis', role: 'guard', at: at(post.x + Math.cos(a) * r * .6, post.z + Math.sin(a) * r * .6) }); }
    const route = [0, 1, 2, 3].map(i => { const a = i / 4 * Math.PI * 2 + .4; return [post.x + Math.cos(a) * r, post.z + Math.sin(a) * r]; });
    for (let i = 0; i < 2; i++) bots.add({ team: 'axis', role: 'patrol', at: at(...route[i * 2]), route: i ? [...route].reverse() : route });
    for (let i = 0; i < 3; i++) bots.add({ team: 'axis', role: 'scout', at: at(post.x + 30 * i, post.z - 30), home: [post.x, post.z], radius: 260, sight: 180 });
    for (let i = 0; i < 3; i++) bots.add({ team: 'allies', role: 'ally', at: at(spawn[0] + 4 + i * 4, spawn[2] + 4 + (i % 2) * 3) });

    // a jeep with a crew (driver + gunner) on a loop round the outpost: chases you when it spots you
    const motor = fleet ? await jeepSetup({ gl, renderer, fleet, bots, ground, post, target: () => player.mover.feet, roads: world.roads?.roads?.network?.roads ?? [] }).catch(e => { console.warn('jeep', e); return undefined; }) : undefined;

    // rounds: through you, through bots, then the ground
    bullets.onhit = () => {};
    let lastShots = player.shots ?? 0;
    // bodies: one skinned model each, walk / run / idle by speed, lying when dead
    const looks = await Promise.all(characters.map(u => Character.load(u)));
    const models = await Promise.all(bots.list.map(b => { const c = looks[b.team === 'axis' ? 0 : Math.min(1, looks.length - 1)]; return Model.load(gl, c.model, { skin: c.skin }); }));
    const clip = (m, k) => CLIPS[k].find(n => m.animation(n));
    const time = bots.list.map(() => Math.random() * 3);
    window.bots = bots;
    const api = {
        bots, post, motor,
        /** the jeeps' drive inputs (before the fleet step) */
        control(dt, inputs) { if (!guest) motor?.control(dt, inputs); },
        /** the player's rounds: the bot hit (zone), for `shots` */
        cast(from, to) {
            const p = bots.pierce(from, to);
            if (!p) return null;
            const point = [from[0] + (to[0] - from[0]) * p.t, from[1] + (to[1] - from[1]) * p.t, from[2] + (to[2] - from[2]) * p.t];
            return { t: p.t, point, normal: [0, 1, 0], surface: 'flesh', target: p };
        },
        /** the player's round landed on a bot */
        hit(bullet, hit) {
            const p = hit.target;
            if (!p?.bot) return;
            const v = bullet.velocity, sp = Math.hypot(...v), mass = bullet.data?.mass ?? .0115;
            const damage = .5 * mass * sp * sp / 30;
            if (guest) link.toHost('bothit', { bot: p.bot.id, zone: p.zone, damage });
            else bots.hit(p.bot, p.zone, damage);
        },
        /** host: bot states for the guests */
        snapshot: () => bots.list.map(b => [Math.round(b.mover.feet[0] * 100) / 100, Math.round(b.mover.feet[2] * 100) / 100, Math.round(b.yaw * 100) / 100, b.state, Math.round(b.speed * 10) / 10, Math.round(b.health.hp), b.ducked ? 1 : 0]),
        /** guest: take the host's bot states */
        apply(list) { list.forEach(([x, z, yaw, state, speed, , ducked], i) => { const b = bots.list[i]; if (!b) return; b.mover.place(x, z); b.yaw = yaw; b.state = state; b.netSpeed = speed; b.ducked = !!ducked; }); },
        /** guest: a round the host's bot fired (flies here too, hurts me) */
        shot({ from, dir, tracer, bot }) { bullets.fire({ from, direction: dir, speed: ROUND.speed, drag: ROUND.drag, life: ROUND.life, tracer, data: { mass: ROUND.mass, bot: bots.list.find(b => b.id === bot) } }); },
        /** host: a guest's round on a bot */
        remoteHit({ bot, zone, damage }) { const b = bots.list.find(x => x.id === bot); if (b) bots.hit(b, zone, damage); },
        update(dt) {
            // your shots are heard
            if ((player.shots ?? 0) > lastShots) { lastShots = player.shots; bots.heard([...player.mover.feet], 150, 'allies'); }
            if (!guest) bots.update(dt);
            const before = bullets.list.map(b => [...b.position]);
            bullets.update(dt);
            bullets.list.forEach((b, i) => {
                if (b.through) return;
                const from = before[i] ?? b.position, sp = Math.hypot(...b.velocity), j = .5 * ROUND.mass * sp * sp;
                if (b.data?.bot?.team !== 'allies' && hurt.round(from, b.position, j)) { b.through = true; return; }
                const p = bots.pierce(from, b.position);
                if (p && p.bot !== b.data?.bot) { b.through = true; if (!guest) bots.hit(p.bot, p.zone, j / 30); }
            });
            bots.list.forEach((b, i) => { const sp = guest ? b.netSpeed ?? 0 : b.speed; time[i] += dt * (sp > 3 ? sp / 7 : Math.max(.6, sp / 3.2)); });
            if (bullets.list.length) player.impacts.tracers([...(player.bullets?.list ?? []), ...bullets.list].filter(b => b.tracer));
        },
        draw() {
            motor?.draw();
            bots.list.forEach((b, i) => {
                const m = models[i], f = b.mover.feet, sp = guest ? b.netSpeed ?? 0 : b.speed, k = sp < .3 ? 'idle' : sp < 3 ? 'walk' : 'run';
                if (b.state !== "dead") m.pose(clip(m, k), time[i], true);
                m.skin?.update?.();
                const c = Math.cos(b.yaw), s = Math.sin(b.yaw);
                // dead: on its back (turned round its own x)
                const mat = b.state === 'dead' ? [c, 0, -s, 0, s, 0, c, 0, 0, -1, 0, 0, f[0], f[1] + .15, f[2], 1] : [c, 0, -s, 0, 0, b.ducked ? .62 : 1, 0, 0, s, 0, c, 0, f[0], f[1], f[2], 1]; // ducked: squashed (no crouch clip yet)
                m.draw(renderer, Matrix4.create(mat));
            });
        },
        /** alive per side */
        get count() { const n = t => bots.list.filter(b => b.team === t && b.state !== 'dead').length; return { axis: n('axis'), allies: n('allies') }; },
    };
    link?.attach(api);
    return api;
}
