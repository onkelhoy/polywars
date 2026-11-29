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
    // one model per side, posed before each body is drawn (bots can join any time: squads, raids)
    const looksOf = await Promise.all(looks.map(c => Model.load(gl, c.model, { skin: c.skin })));
    const modelOf = b => looksOf[b.team === 'axis' ? 0 : Math.min(1, looksOf.length - 1)];
    const clip = (m, k) => CLIPS[k].find(n => m.animation(n));
    window.bots = bots;

    // ---- the front: areas to take, squads, raids ----
    // areas: the outpost (axis) and the airfield (allies). Taken when a side has bodies inside and the other none.
    const field = world.military.find(m => m.layout.kind === 'airfield')?.layout.area ?? { x: spawn[0], z: spawn[2], radius: 60 };
    const areas = [
        { name: 'outpost', x: post.x, z: post.z, r: Math.max(35, post.radius * .8), owner: 'axis' },
        { name: 'airfield', x: field.x, z: field.z, r: Math.max(60, field.radius * .6), owner: 'allies' },
    ];
    let news = '', newsTime = 0;
    const say = text => { news = text; newsTime = 6; };
    const inside = (a, f) => Math.hypot(f[0] - a.x, f[2] - a.z) < a.r;
    function hold(dt) {
        for (const a of areas) {
            const here = t => bots.list.some(b => b.team === t && b.state !== 'dead' && inside(a, b.mover.feet)) || (t === 'allies' && !hurt.health.dead && inside(a, player.mover.feet));
            const ax = here('axis'), al = here('allies');
            const taker = ax && !al ? 'axis' : al && !ax ? 'allies' : undefined;
            a.clock = taker && taker !== a.owner ? (a.clock ?? 0) + dt : 0;
            if (a.clock > 8) { a.owner = taker; a.clock = 0; say(`${a.name} taken by the ${taker}`); }
        }
    }
    // a squad of `n` walks from `from` to the area (spread round its middle)
    const squad = (team, n, from, area) => {
        for (let i = 0; i < n; i++) {
            const a = i / n * Math.PI * 2, gx = area.x + Math.cos(a) * area.r * .4, gz = area.z + Math.sin(a) * area.r * .4;
            const sx = from[0] + (Math.random() - .5) * 8, sz = from[1] + (Math.random() - .5) * 8;
            // halfway point offset so they don't walk in a line
            const mx = (sx + gx) / 2 + (Math.random() - .5) * 40, mz = (sz + gz) / 2 + (Math.random() - .5) * 40;
            bots.add({ team, role: 'assault', at: at(sx, sz), route: [[mx, mz], [gx, gz]], sight: 160 });
        }
    };
    // a spot `d` m from the area, on the far side from `away` (where raids come in from)
    const edge = (area, away, d) => { const a = Math.atan2(area.z - away.z, area.x - away.x) + (Math.random() - .5) * 1.2; return [area.x + Math.cos(a) * d, area.z + Math.sin(a) * d]; };
    // allies: a squad off to take the outpost now; raids: an axis squad on the airfield every few minutes,
    // allied reinforcements when the outpost is theirs to hold
    if (!guest) { squad('allies', 4, [spawn[0] + 10, spawn[2] + 10], areas[0]); say('an allied squad moves on the outpost'); }
    let raid = 150, wave = 0;
    const alive = t => bots.list.filter(b => b.team === t && b.state !== 'dead').length;
    function front(dt) {
        hold(dt);
        newsTime -= dt;
        if (guest) return;
        raid -= dt;
        if (raid > 0) return;
        raid = 150 + Math.random() * 90;
        if (alive('axis') > 24) return;
        wave++;
        // raid whatever the allies hold, from beyond the outpost
        const target = areas.find(a => a.owner === 'allies' && a.name === 'outpost') ?? (areas[1].owner === 'allies' ? areas[1] : undefined);
        if (target) { squad('axis', 4 + Math.min(4, wave), edge(target, target === areas[1] ? areas[0] : areas[1], 220), target); say(`enemy raid on the ${target.name}!`); }
        // allied reinforcements: hold what's theirs, else take back the airfield, else the outpost
        const lost = areas.find(a => a.owner === 'axis' && a.name === 'airfield') ?? areas[0];
        if (alive('allies') < 10) { squad('allies', 3, [spawn[0] + 10, spawn[2] + 10], lost.owner === 'axis' ? lost : areas[1]); if (!target) say(`allied squad on the ${lost.name}`); }
    }
    const api = {
        bots, post, motor, areas,
        /** the latest front news (an area taken, a raid), for the HUD */
        get news() { return newsTime > 0 ? news : ''; },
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
        snapshot: () => bots.list.map(b => [Math.round(b.mover.feet[0] * 100) / 100, Math.round(b.mover.feet[2] * 100) / 100, Math.round(b.yaw * 100) / 100, b.state, Math.round(b.speed * 10) / 10, Math.round(b.health.hp), b.ducked ? 1 : 0, b.team]),
        /** guest: take the host's bot states */
        apply(list) { list.forEach(([x, z, yaw, state, speed, , ducked, team], i) => { const b = bots.list[i] ?? bots.add({ team, role: 'patrol', at: [x, ground(x, z), z] }); b.mover.place(x, z); b.yaw = yaw; b.state = state; b.netSpeed = speed; b.ducked = !!ducked; }); },
        /** guest: a round the host's bot fired (flies here too, hurts me) */
        shot({ from, dir, tracer, bot }) { bullets.fire({ from, direction: dir, speed: ROUND.speed, drag: ROUND.drag, life: ROUND.life, tracer, data: { mass: ROUND.mass, bot: bots.list.find(b => b.id === bot) } }); },
        /** host: a guest's round on a bot */
        remoteHit({ bot, zone, damage }) { const b = bots.list.find(x => x.id === bot); if (b) bots.hit(b, zone, damage); },
        update(dt) {
            // your shots are heard
            if ((player.shots ?? 0) > lastShots) { lastShots = player.shots; bots.heard([...player.mover.feet], 150, 'allies'); }
            if (!guest) bots.update(dt);
            front(dt);
            const before = bullets.list.map(b => [...b.position]);
            bullets.update(dt);
            bullets.list.forEach((b, i) => {
                if (b.through) return;
                const from = before[i] ?? b.position, sp = Math.hypot(...b.velocity), j = .5 * ROUND.mass * sp * sp;
                if (b.data?.bot?.team !== 'allies' && hurt.round(from, b.position, j)) { b.through = true; return; }
                const p = bots.pierce(from, b.position);
                if (p && p.bot !== b.data?.bot) { b.through = true; if (!guest) bots.hit(p.bot, p.zone, j / 30); }
            });
            for (const b of bots.list) { const sp = guest ? b.netSpeed ?? 0 : b.speed; b.clipTime = (b.clipTime ?? Math.random() * 3) + dt * (sp > 3 ? sp / 7 : Math.max(.6, sp / 3.2)); }
            if (bullets.list.length) player.impacts.tracers([...(player.bullets?.list ?? []), ...bullets.list].filter(b => b.tracer));
        },
        draw() {
            motor?.draw();
            for (const b of bots.list) {
                const m = modelOf(b), f = b.mover.feet, sp = guest ? b.netSpeed ?? 0 : b.speed, k = sp < .3 ? 'idle' : sp < 3 ? 'walk' : 'run';
                m.pose(clip(m, b.state === 'dead' ? 'idle' : k), b.state === 'dead' ? 0 : b.clipTime ?? 0, true);
                m.skin?.update?.();
                const c = Math.cos(b.yaw), s = Math.sin(b.yaw);
                // dead: on its back (turned round its own x)
                const mat = b.state === 'dead' ? [c, 0, -s, 0, s, 0, c, 0, 0, -1, 0, 0, f[0], f[1] + .15, f[2], 1] : [c, 0, -s, 0, 0, b.ducked ? .62 : 1, 0, 0, s, 0, c, 0, f[0], f[1], f[2], 1]; // ducked: squashed (no crouch clip yet)
                m.draw(renderer, Matrix4.create(mat));
            }
        },
        /** alive per side */
        get count() { const n = t => bots.list.filter(b => b.team === t && b.state !== 'dead').length; return { axis: n('axis'), allies: n('allies') }; },
    };
    link?.attach(api);
    return api;
}
