// Warfare (moved from frontline war.js, rough first pass): areas to capture (the outpost, the airfield, towns), tickets
// per side. A side loses a ticket per death and bleeds tickets while the other holds more areas; it loses when its
// tickets or areas are gone. Bots (@polywar/bots) fire real rounds (@polywar/ballistics): through you (health), through
// each other. Bots get orders from the areas: guards + scouts (max 120 m) hold theirs, squads assault the nearest
// area the other side holds.
import { Bots } from '@polywar/bots';
import { Bullets } from '@polywar/ballistics';
import { jeeps as jeepSetup } from './jeeps.js';
import { soldier } from '@polywar/session';
import { Debris } from '@polywar/debris';
import { Box } from '@papit/rigidbody';

/** a bot's round: 7.92 mm ball, ~3500 J at the muzzle */
const ROUND = { speed: 760, drag: .0011, life: 2.5, mass: .0128 };
/** tickets per side at the start; one area up bleeds the other side 1 ticket every BLEED s */
const MAX_BODIES = 30;
const TICKETS = 150, BLEED = 6, TAKE = 8, SCOUT = 120;

/** setup: the menu's (readSetup): bots (per side, roughly), vehicles */
export async function war({ gl, renderer, ground, world, player, hurt, shots, spawn, characters, link, colliders, fleet, setup = {} }) {
    const BOTS = Math.max(4, setup.bots ?? 16);
    // the outpost: a military site that isn't the airfield, nearest the start
    const sites = world.military.map(m => m.layout).filter(l => l.kind !== 'airfield');
    sites.sort((a, b) => Math.hypot(a.area.x - spawn[0], a.area.z - spawn[2]) - Math.hypot(b.area.x - spawn[0], b.area.z - spawn[2]));
    const post = sites[0]?.area ?? { x: spawn[0] + 300, z: spawn[2], radius: 40 };
    const me = { id: 'player', get team() { return link && !link.ffa ? link.team ?? 'allies' : 'allies'; }, get at() { return player.mover.feet; }, get alive() { return !hurt.health.dead; }, eye: 1.65 };
    // online: the other players are allies the bots see too (host side)
    const mates = () => [...(link?.others ?? new Map())].map(([id, o]) => ({ id, team: link.ffa ? 'allies' : o.team ?? 'allies', at: o.at, alive: !o.dead, eye: 1.65 }));
    const guest = link && !link.host;
    // kill feed (12.9): who shot whom with what; `api.onkill({ killer, victim, weapon, killerTeam, victimTeam, you })`, `api.onnews(text)`
    let onkill, onnews, myKiller;
    const GUN = { axis: 'Kar98k', allies: 'M1 Garand' };
    const botName = b => `${b.team === 'axis' ? 'Axis' : 'Allied'} soldier ${b.id}`;
    const bullets = new Bullets((from, to) => shots(from, to), 2);
    const bots = new Bots({
        ground, colliders, clear: (from, to) => !shots(from, to), skill: setup.skill ?? .5,
        others: () => [me, ...mates()], leader: () => me,
        fire: (bot, from, dir) => {
            const b = bullets.fire({ from, direction: dir, speed: ROUND.speed, drag: ROUND.drag, life: ROUND.life, tracer: Math.random() < .3, data: { mass: ROUND.mass, bot } });
            link?.send('botshot', { from, dir, tracer: b.tracer, bot: bot.id });
        },
    });
    const at = (x, z) => [x, ground(x, z), z];

    // ---- the areas: outpost (axis), airfield (allies), towns: the 2 nearer the airfield allied, the rest axis ----
    const fieldArea = world.military.find(m => m.layout.kind === 'airfield')?.layout.area ?? { x: spawn[0], z: spawn[2], radius: 60 };
    const areas = [
        { name: 'outpost', x: post.x, z: post.z, r: Math.max(35, post.radius * .8), owner: 'axis' },
        { name: 'airfield', x: fieldArea.x, z: fieldArea.z, r: Math.max(60, fieldArea.radius * .6), owner: 'allies' },
    ];
    const towns = [...world.settlements].sort((a, b) => Math.hypot(a.x - spawn[0], a.z - spawn[2]) - Math.hypot(b.x - spawn[0], b.z - spawn[2])).slice(0, 4);
    towns.forEach((t, i) => areas.push({ name: `town ${String.fromCharCode(65 + i)}`, x: t.x, z: t.z, r: Math.max(40, Math.min(90, t.radius * .5)), owner: i < 1 ? 'allies' : 'axis' }));
    const tickets = { axis: TICKETS, allies: TICKETS };
    let result, news = '', newsTime = 0, bleed = 0;
    const say = text => { news = text; newsTime = 6; onnews?.(text); };
    const other = t => t === 'axis' ? 'allies' : 'axis';
    const inside = (a, f) => Math.hypot(f[0] - a.x, f[2] - a.z) < a.r;
    const held = t => areas.filter(a => a.owner === t);
    const nearestOf = (list, x, z) => list.reduce((b, a) => !b || Math.hypot(a.x - x, a.z - z) < Math.hypot(b.x - x, b.z - z) ? a : b, undefined);
    // a squad of `n` walks from `from` to the area (spread round its middle)
    const squad = (team, n, from, area) => {
        for (let i = 0; i < n; i++) {
            const a = i / n * Math.PI * 2, gx = area.x + Math.cos(a) * area.r * .4, gz = area.z + Math.sin(a) * area.r * .4;
            const sx = from[0] + (Math.random() - .5) * 8, sz = from[1] + (Math.random() - .5) * 8;
            const mx = (sx + gx) / 2 + (Math.random() - .5) * 40, mz = (sz + gz) / 2 + (Math.random() - .5) * 40;
            bots.add({ team, role: 'assault', at: at(sx, sz), route: [[mx, mz], [gx, gz]], sight: 160 });
        }
    };
    // holders: guards in the area, scouts round it (no further than SCOUT m)
    const garrison = (area, guards, scouts) => {
        for (let i = 0; i < guards; i++) { const a = i / guards * Math.PI * 2, d = area.r * .5; bots.add({ team: area.owner, role: 'guard', at: at(area.x + Math.cos(a) * d, area.z + Math.sin(a) * d) }); }
        for (let i = 0; i < scouts; i++) bots.add({ team: area.owner, role: 'scout', at: at(area.x + 10 * i, area.z - 10), home: [area.x, area.z], radius: Math.min(SCOUT, area.r + 60), sight: 180 });
    };
    if (!guest) {
        const per = Math.max(2, Math.round(BOTS / areas.length));
        for (const a of areas) if (a.name !== 'airfield') garrison(a, Math.ceil(per / 2), Math.floor(per / 2));
        // the outpost: a patrol loop as before
        const r = Math.max(15, Math.min(40, post.radius * .5));
        const route = [0, 1, 2, 3].map(i => { const a = i / 4 * Math.PI * 2 + .4; return [post.x + Math.cos(a) * r, post.z + Math.sin(a) * r]; });
        for (let i = 0; i < 2; i++) bots.add({ team: 'axis', role: 'patrol', at: at(...route[i * 2]), route: i ? [...route].reverse() : route });
        for (let i = 0; i < 3; i++) bots.add({ team: 'allies', role: 'ally', at: at(spawn[0] + 4 + i * 4, spawn[2] + 4 + (i % 2) * 3) });
    }
    // deaths cost tickets (bots here, the player's own death below; guests: the host's count arrives in the snapshot)
    const clock = () => performance.now() / 1000;
    bots.onhurt = b => { b.hurtAt = clock(); };
    // deaths: the body goes limp (a ragdoll from its pose + the hit's push); the host tells the guests the push
    const look = b => sides[b.team === 'axis' ? 0 : 1];
    const fall = (b, push = [0, 0, 0]) => { if (!b.rifle) dropRifle(b); if (!b.doll) look(b)?.fall(b, b.mover.feet, b.yaw, { push, ground, cast: (x, y) => shots(x, y) }); };
    // a round's push on a body: its direction, ~1.5 m/s + more for big rounds (3500 J ~ 3.8 m/s)
    const shove = (b, v, joules) => { const L = Math.hypot(...v) || 1, k = 1.5 + joules / 1500; b.push = [v[0] / L * k, v[1] / L * k + .4, v[2] / L * k]; };
    // the dead drop their rifle: a loose debris piece in the player's physics world (not drawn by the hand)
    const rifles = new Debris({ world: player.feel.world, ground, cap: MAX_BODIES, life: 180, roll: 3 });
    const dropRifle = b => {
        const g = !b.rifle && look(b)?.gunPiece(b.mover.feet, b.yaw);
        if (!g) return;
        const p = b.push ?? [0, 0, 0], r = () => Math.random() - .5;
        b.rifle = rifles.spawn('rifle', { shape: new Box(Math.max(.04, g.size[0]), Math.max(.04, g.size[1]), Math.max(.06, g.size[2])), mass: 4,
            position: g.position, rotation: g.rotation, local: g.local, velocity: [p[0] * .6 + r(), p[1] * .3 + .8, p[2] * .6 + r()], angularVelocity: [r() * 6, r() * 4, r() * 8], friction: .9, restitution: .1, data: b });
    };
    const rifleMatrix = new Float32Array(16);
    bots.ondeath = b => { onkill?.({ killer: b.by?.name, killerTeam: b.by?.team, weapon: b.by?.weapon, victim: botName(b), victimTeam: b.team, you: b.by?.name === 'you' }); b.diedAt = clock(); b.fallFront = Math.random() < .4; fall(b, b.push); if (link?.host) link.send('botdeath', { bot: b.id, push: b.push ?? [0, 0, 0] }); if (!guest) tickets[b.team] = Math.max(0, tickets[b.team] - 1); };
    let wasDead = false;

    // a jeep with a crew (driver + gunner) on a loop round the outpost: chases you when it spots you
    const motor = fleet && setup.vehicles !== false ? await jeepSetup({ gl, renderer, fleet, bots, ground, post, target: () => player.mover.feet, roads: world.roads?.roads?.network?.roads ?? [] }).catch(e => { console.warn('jeep', e); return undefined; }) : undefined;
    bullets.onhit = () => {};
    let lastShots = player.shots ?? 0;
    const sides = await Promise.all([soldier(gl, characters[0], 'kar98k'), soldier(gl, characters[Math.min(1, characters.length - 1)], 'm1-garand')]);
    window.bots = bots;

    function hold(dt) {
        for (const a of areas) {
            const here = t => bots.list.some(b => b.team === t && b.state !== 'dead' && inside(a, b.mover.feet)) || (t === 'allies' && (!hurt.health.dead && inside(a, player.mover.feet) || mates().some(m => m.alive && inside(a, m.at))));
            const ax = here('axis'), al = here('allies');
            const taker = ax && !al ? 'axis' : al && !ax ? 'allies' : undefined;
            a.clock = taker && taker !== a.owner ? (a.clock ?? 0) + dt : 0;
            if (a.clock > TAKE) { a.owner = taker; a.clock = 0; say(`${a.name} taken by the ${taker}`); }
        }
    }
    // orders: every wave each side sends a squad on the nearest area the other holds (from its nearest own area)
    let wave = 20;
    const alive = t => bots.list.filter(b => b.team === t && b.state !== 'dead').length;
    function orders() {
        for (const team of ['axis', 'allies']) {
            const mine = held(team), theirs = held(other(team));
            if (!mine.length || !theirs.length || alive(team) > BOTS * 1.2 || tickets[team] <= 0) continue;
            const from = mine[Math.floor(Math.random() * mine.length)], target = nearestOf(theirs, from.x, from.z);
            squad(team, 4, [from.x, from.z], target);
            if (team === 'axis') say(`enemy attack on the ${target.name}!`); else say(`allied squad moves on the ${target.name}`);
        }
    }
    function front(dt) {
        newsTime -= dt;
        if (result) return;
        // the player's death costs a ticket
        if (hurt.health.dead && !wasDead) onkill?.({ killer: myKiller?.name, killerTeam: myKiller?.team, weapon: myKiller?.weapon, victim: 'you', victimTeam: 'allies', you: true });
        if (hurt.health.dead && !wasDead && !guest) tickets.allies = Math.max(0, tickets.allies - 1);
        if (!hurt.health.dead && wasDead) myKiller = undefined;
        wasDead = hurt.health.dead;
        if (guest) { if (tickets.axis <= 0 || tickets.allies <= 0) result = tickets.axis <= 0 ? 'allies' : 'axis'; return; }
        hold(dt);
        // bleed: the side holding fewer areas loses tickets
        if ((bleed -= dt) <= 0) { bleed = BLEED; const d = held('axis').length - held('allies').length; if (d) tickets[d > 0 ? 'allies' : 'axis'] = Math.max(0, tickets[d > 0 ? 'allies' : 'axis'] - 1); }
        for (const t of ['axis', 'allies']) if (tickets[t] <= 0 || !held(t).length) { result = other(t); say(`the ${result} win!`); newsTime = 1e9; return; }
        if ((wave -= dt) <= 0) { wave = 90 + Math.random() * 60; orders(); }
    }
    // wounds: a severed piece flies off (a small chunk), bleeding bodies drip a dark trail, the dead leave a pool
    const BLOOD = [.22, .02, .02], RIM = [.32, .05, .04];
    const PART = { armL: ['forearm.L', .5], armR: ['forearm.R', .5], legL: ['shin.L', .9], legR: ['shin.R', .9], footL: ['foot.L', 1.6], footR: ['foot.R', 1.6] };
    const CUTS = Object.keys(PART);
    function wounds(dt) {
        const fx = player.impacts;
        if (!fx) return;
        for (const b of bots.list) {
            const f = b.mover.feet, z = b.health.zones;
            b.cut ??= {};
            for (const k of Object.keys(PART)) if (z[k].lost && !b.cut[k]) {
                b.cut[k] = true;
                const up = 1.65 - PART[k][1], v = b.push ?? [0, 0, 0];
                for (let i = 0; i < 3; i++) fx.emit([f[0], f[1] + up, f[2]], [v[0] * 1.5 + (Math.random() - .5) * 2, 2 + Math.random() * 2, v[2] * 1.5 + (Math.random() - .5) * 2], { life: 1.6, size: i ? .05 : .12, colour: i ? BLOOD : [.35, .3, .25], drag: .2, gravity: 9.8 });
            }
            const bleed = b.health.bleed;
            if (bleed < .2 || b.health.hp <= -50) continue;
            b.drip = (b.drip ?? Math.random()) - dt * Math.min(4, bleed);
            if (b.drip > 0) continue;
            b.drip = 1;
            const x = f[0] + (Math.random() - .5) * .4, zz = f[2] + (Math.random() - .5) * .4;
            fx.mark([x, ground(x, zz), zz], [0, 1, 0], b.state === 'dead' ? .25 + Math.random() * .2 : .05 + Math.min(.1, bleed * .03), BLOOD, RIM);
        }
    }
    const api = {
        bots, post, motor, areas, tickets, looks: sides,
        /** fn({ killer, victim, weapon, killerTeam, victimTeam, you }) on every death (kill feed) */
        set onkill(fn) { onkill = fn; },
        /** fn(text) on front news (an area taken, the round won) */
        set onnews(fn) { onnews = fn; },
        /** the winning side once the round is over */
        get result() { return result; },
        /** host: areas + tickets for the guests */
        frontSnap: () => ({ owners: areas.map(a => a.owner), tickets, news: newsTime > 0 ? news : '' }),
        /** guest: the host's areas + tickets */
        applyFront(d) { d.owners.forEach((o, i) => { if (areas[i]) areas[i].owner = o; }); Object.assign(tickets, d.tickets); if (d.news && d.news !== news) say(d.news); },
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
            shove(p.bot, v, damage * 30);
            if (p.bot.state !== 'dead') p.bot.by = { name: 'you', team: 'allies', weapon: player.gun?.spec?.name };
            if (guest) link.toHost('bothit', { bot: p.bot.id, zone: p.zone, damage, push: p.bot.push });
            else bots.hit(p.bot, p.zone, damage);
        },
        /** host: bot states for the guests */
        snapshot: () => bots.list.map(b => [Math.round(b.mover.feet[0] * 100) / 100, Math.round(b.mover.feet[2] * 100) / 100, Math.round(b.yaw * 100) / 100, b.state, Math.round(b.speed * 10) / 10, Math.round(b.health.hp), b.ducked ? 1 : 0, b.team,
            // wounds (5.7): limp, lost limbs (bits by CUTS), sitting / lying, no rifle, bleeding
            Math.round((b.limp ?? 0) * 10) / 10, CUTS.reduce((m, k, i) => m | (b.health.zones[k].lost ? 1 << i : 0), 0), b.slump ?? 0, b.disarmed ? 1 : 0, Math.round(b.health.bleed * 10) / 10]),
        /** host: the jeeps (position, rotation, velocity) */
        jeepSnap: () => (motor?.list ?? []).map(j => { const b = j.car.body, r = v => Math.round(v * 100) / 100; return [...[b.position.x, b.position.y, b.position.z].map(r), ...Array.from(b.rotation).map(v => Math.round(v * 1e4) / 1e4), ...[b.velocity.x, b.velocity.y, b.velocity.z].map(r)]; }),
        /** guest: the host's jeeps (the physics carries them on between updates) */
        applyJeeps(list) {
            list.forEach((d, i) => {
                const b = motor?.list[i]?.car.body;
                if (!b) return;
                b.position.x = d[0]; b.position.y = d[1]; b.position.z = d[2];
                for (let k = 0; k < 4; k++) b.rotation[k] = d[3 + k];
                b.velocity.x = d[7]; b.velocity.y = d[8]; b.velocity.z = d[9];
            });
        },
        /** guest: take the host's bot states */
        apply(list) { list.forEach(([x, z, yaw, state, speed, hp, ducked, team, limp = 0, cuts = 0, slump = 0, disarmed = 0, bleed = 0], i) => {
            const b = bots.list[i] ?? bots.add({ team, role: 'patrol', at: [x, ground(x, z), z] }); b.mover.place(x, z); b.yaw = yaw; b.state = state; b.netSpeed = speed; b.ducked = !!ducked;
            b.limp = limp; b.slump = slump; b.disarmed = !!disarmed; b.health.hp = hp; b.health.bleed = bleed;
            CUTS.forEach((k, j) => { if (cuts & 1 << j) b.health.zones[k].lost = true; });
        }); },
        /** guest: a round the host's bot fired (flies here too, hurts me) */
        shot({ from, dir, tracer, bot }) { bullets.fire({ from, direction: dir, speed: ROUND.speed, drag: ROUND.drag, life: ROUND.life, tracer, data: { mass: ROUND.mass, bot: bots.list.find(b => b.id === bot) } }); },
        /** host: a guest's round on a bot */
        remoteHit({ bot, zone, damage, push }) { const b = bots.list.find(x => x.id === bot); if (b) { if (push) b.push = push; bots.hit(b, zone, damage); } },
        /** guest: a bot died on the host, with the push that killed it */
        remoteDeath({ bot, push }) { const b = bots.list.find(x => x.id === bot); if (b) { b.state = 'dead'; fall(b, push); } },
        /** a blast at `at` (joules-ish power): pushes bodies near it (and the dead fly) */
        blast(at, power = 2e5) {
            for (const b of bots.list) {
                const f = b.mover.feet, d = [f[0] - at[0], f[1] + 1 - at[1], f[2] - at[2]], r = Math.hypot(...d) || 1;
                if (r > 12) continue;
                const k = Math.min(14, Math.sqrt(power) / 40 / r);
                b.push = [d[0] / r * k, d[1] / r * k + k * .6, d[2] / r * k];
                if (b.doll) { b.doll.doll.moving(b.push); b.dollAge = 0; }
                else if (!guest) { if (b.state !== 'dead') b.by = { name: 'blast', weapon: 'explosion' }; bots.hit(b, 'torso', power / 2000 / (r * r)); }
            }
        },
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
                const by = b.data?.bot ? { name: botName(b.data.bot), team: b.data.bot.team, weapon: GUN[b.data.bot.team] } : undefined;
                if (b.data?.bot?.team !== 'allies' && hurt.round(from, b.position, j)) { b.through = true; if (!hurt.health.dead || !myKiller) myKiller = by; return; }
                const p = bots.pierce(from, b.position);
                if (p && p.bot !== b.data?.bot) { b.through = true; if (p.bot.state !== 'dead' && by) p.bot.by = by; if (!guest) { shove(p.bot, b.velocity, j); bots.hit(p.bot, p.zone, j / 30); } }
            });
            // guests too: the host's cuts / bleeding (snapshot) fly off and drip here
            wounds(dt);
            rifles.update(dt);
            // bodies: settle ~20 s then sleep; past MAX_BODIES the oldest freeze
            const dolls = bots.list.filter(b => b.doll).sort((a, b) => a.dollAge - b.dollAge);
            dolls.forEach((b, i) => { b.dollAge += dt; if (i < MAX_BODIES && b.dollAge < 20) { b.doll.update(dt); look(b)?.settle(b, ground, dt); } });
            if (guest) for (const b of bots.list) if (b.state === 'dead' && !b.doll && (b.deadFor = (b.deadFor ?? 0) + dt) > .6) fall(b);
            for (const b of bots.list) sides[b.team === 'axis' ? 0 : 1].step(b.gait ??= {}, guest ? b.netSpeed ?? 0 : b.speed, b.yaw, dt);
            if (bullets.list.length) player.impacts.tracers([...(player.bullets?.list ?? []), ...bullets.list].filter(b => b.tracer));
        },
        draw() {
            motor?.draw();
            const now = performance.now() / 1000;
            for (const b of bots.list) sides[b.team === 'axis' ? 0 : 1].draw(renderer, b.mover.feet, b.yaw, { speed: guest ? b.netSpeed ?? 0 : b.speed, gait: b.gait, hurt: b.hurtAt !== undefined ? now - b.hurtAt : undefined, died: b.diedAt !== undefined ? now - b.diedAt : b.slump === 2 ? now - (b.slumpAt ??= now) : undefined, front: b.fallFront, doll: b.doll, ground, limp: b.limp, lost: b.cut, disarmed: b.disarmed || b.slump > 0, gunOff: !!b.rifle, aim: b.state === 'fight' ? 1 : 0, dead: b.state === 'dead' || b.slump === 2, ducked: b.ducked });
            for (const p of rifles.pieces) look(p.data)?.drawGun(renderer, rifles.matrix(p, rifleMatrix));
        },
        /** alive per side */
        get count() { const n = t => bots.list.filter(b => b.team === t && b.state !== 'dead').length; return { axis: n('axis'), allies: n('allies') }; },
    };
    link?.attach(api);
    return api;
}
