// Animals in the world (rough first pass, ported from the animal sandbox): farm herds in their pens, wild game
// across the map by biome. They see / hear you and the soldiers (entities), flee shots, predators strike you.
// Your rounds hit them (a cylinder per animal); `kills` counts what you shot (hunter mode).
import { Animals, PRESETS } from '@polywar/animal';
import { Model } from '@polywar/renderer';
import { Matrix4 } from '@papit/matrix';
import { castCylinder } from '@polywar/ballistics';
import { AnimalAudio } from '@polywar/animal-audio';

const MODELS = {
    cattle: a => a.sex === 'male' && !a.young ? 'ultimate/Bull' : 'ultimate/Cow', sheep: () => 'farm/Sheep', pig: () => 'farm/Pig', horse: () => 'ultimate/Horse',
    deer: a => a.sex === 'male' && !a.young ? 'ultimate/Stag' : 'ultimate/Deer', wolf: () => 'ultimate/Wolf', fox: () => 'ultimate/Fox', dog: () => 'ultimate/Husky',
    chicken: () => 'birds/Goose', goose: () => 'birds/Goose', goat: () => 'ultimate/Alpaca',
};
const CLIPS = {
    run: ['Gallop', 'Run'], walk: ['Walk', 'WalkSlow'], slow: ['WalkSlow', 'Walk'], eat: ['Eating', 'Idle_Headlow', 'Idle_2_HeadLow', 'Idle'],
    rest: ['Idle_Headlow', 'Idle_2_HeadLow', 'Idle_2', 'Idle'], idle: ['Idle'], attack: ['Attack_Headbutt', 'Attack', 'Attack_Kick', 'Gallop', 'Run'], dead: ['Death'],
};
const clipOf = (model, kind) => { for (const n of CLIPS[kind]) { const c = model.animation(n) ?? model.animations?.find(a => a.name.endsWith('_' + n) && !(kind !== 'dead' && a.name.endsWith('_Death'))); if (c) return c; } return model.animations?.find(a => /idle/i.test(a.name)) ?? model.animations?.[0]; };
const FOOD = {
    grass: { grassland: 1, savanna: .7, hills: .8, plateau: .6, forest: .3, beach: .1, mountain: .2 },
    omni: { grassland: .7, forest: .8, hills: .6, savanna: .5, beach: .3, river: .4 },
};
const PEN = { cow: 'cattle', sheep: 'sheep', horse: 'horse', pig: 'pig', chicken: 'chicken' };

/** `wild`: wild groups per kind (hunter mode: more); `near`: wild groups kept within ~150 m of you (warfare: fewer) */
export async function wildlife({ gl, renderer, world, player, hurt, others = () => [], wild = { deer: 6, wolf: 3, fox: 4, goose: 3, goat: 2 }, near = 5, mixer }) {
    const terrain = world.terrain, ground = (x, z) => terrain.groundAt(x, z), SIZE = terrain.options.size;
    const models = {};
    await Promise.all([...new Set(Object.values(MODELS).flatMap(f => [f({ sex: 'male' }), f({ sex: 'female' })]))].map(async name => {
        try { models[name] = await Model.load(gl, `/assets/models/animals/${name}.glb`); } catch (e) { console.warn('no model', name); }
    }));
    // trees as obstacles + cover
    const trees = [], cover = [];
    for (const bt of world.ecosystem.batches) {
        if (bt.kind !== 'tree' && bt.kind !== 'palm') continue;
        for (let i = 0; i < bt.count; i += 2) { const d = bt.data, k = i * 8, sc = d[k + 3]; trees.push({ x: d[k], z: d[k + 2], r: Math.max(.2, .18 * sc) }); cover.push({ x: d[k], y: d[k + 1], z: d[k + 2], h: bt.height * sc }); }
    }
    const nearestCover = (x, z, r) => { let best = null, bd = r * r; for (const c of cover) { const d = (c.x - x) ** 2 + (c.z - z) ** 2; if (d < bd) { bd = d; best = c; } } return best; };
    const adapter = {
        height: ground,
        water: (x, z) => terrain.surfaceAt(x, z),
        biome: (x, z) => terrain.biomeAt(x, z),
        temperature: (x, z) => terrain.climateAt(x, z).temperature,
        night: () => 0, season: () => .4, rain: () => 0,
        food: (x, z, diet) => terrain.surfaceAt(x, z) !== null ? 0 : (FOOD[diet] ?? FOOD.omni)[terrain.biomeAt(x, z)] ?? 0,
        shelter: (x, z, r) => nearestCover(x, z, r),
        inside: (x, z) => Math.abs(x) < SIZE / 2 - 10 && Math.abs(z) < SIZE / 2 - 10,
    };
    const sim = new Animals(adapter, { hours: .02 });
    // farm fences + buildings as walls, a herd per pasture
    const segments = [];
    for (const f of world.farms) {
        const L = f.layout;
        for (const line of L.fences ?? []) for (let i = 1; i < line.length; i++) segments.push({ ax: line[i - 1][0], az: line[i - 1][1], bx: line[i][0], bz: line[i][1] });
        for (const bd of L.buildings ?? []) {
            const c = Math.cos(bd.yaw), sn = Math.sin(bd.yaw), q = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([u, v]) => [bd.x + u * bd.w / 2 * c - v * bd.d / 2 * sn, bd.z + u * bd.w / 2 * sn + v * bd.d / 2 * c]);
            for (let i = 0; i < 4; i++) segments.push({ ax: q[i][0], az: q[i][1], bx: q[(i + 1) % 4][0], bz: q[(i + 1) % 4][1], wall: true });
        }
        for (const p of L.pastures ?? []) {
            const id = PEN[p.animal];
            if (!id || !p.herd) continue;
            sim.spawn(PRESETS[id], p.herd.x, p.herd.z, { count: p.herd.count });
        }
    }
    sim.setObstacles({ segments, circles: trees });
    for (const [id, n] of Object.entries(wild)) {
        const p = PRESETS[id];
        if (!p) continue;
        for (let k = 0; k < n; k++) {
            let best, bv = -1;
            for (let i = 0; i < 60; i++) {
                const x = (Math.random() - .5) * SIZE * .9, z = (Math.random() - .5) * SIZE * .9;
                if (terrain.surfaceAt(x, z) !== null) continue;
                const v = (p.biomes?.[terrain.biomeAt(x, z)] ?? 0) + Math.random() * .3;
                if (v > bv) { bv = v; best = [x, z]; }
            }
            if (best) sim.spawn(p, best[0], best[1]);
        }
    }
    // around you: keep `near` wild groups within ~150 m (spawn them 70-150 m off where the land suits them, cap +80)
    const NEAR = Object.keys(wild).filter(id => PRESETS[id] && (id !== 'wolf' || wild.wolf)), farm = new Set(sim.animals);
    let extra = 0, nearT = 0;
    const keepNear = () => {
        const f = player.mover.feet, groups = new Set();
        for (const a of sim.animals) if (a.alive && !farm.has(a) && Math.hypot(a.x - f[0], a.z - f[2]) < 160) groups.add(a.group ?? a.id);
        for (let n = groups.size; n < near && extra < 80; n++) {
            const p = PRESETS[NEAR[Math.random() * NEAR.length | 0]];
            let best, bv = -1;
            for (let i = 0; i < 20; i++) {
                const ang = Math.random() * 6.28, d = 70 + Math.random() * 80, x = f[0] + Math.cos(ang) * d, z = f[2] + Math.sin(ang) * d;
                if (!adapter.inside(x, z) || terrain.surfaceAt(x, z) !== null) continue;
                const v = (p.biomes?.[terrain.biomeAt(x, z)] ?? .1) + Math.random() * .3;
                if (v > bv) { bv = v; best = [x, z]; }
            }
            if (!best) break;
            const before = sim.animals.length; sim.spawn(p, best[0], best[1]); extra += sim.animals.length - before;
        }
    };
    keepNear();
    // calls (animal-audio): each species its own set, 3D
    const voices = mixer ? new AnimalAudio({ mixer, alias: { goat: 'goat' } }) : undefined;
    voices?.preload([...new Set(sim.animals.map(a => a.preset.id))]);
    let callCount = 0;
    sim.oncall = (a, kind, range) => { callCount++; voices?.play(a, kind, Math.max(range, 120)); };
    // predators strike you
    sim.onstrike = (a, e, hit) => { if (e.id === 'you') hurt.health.hit(Math.random() < .5 ? 'leg.L' : 'torso', hit.damage * 60); };
    const you = { id: 'you', kind: 'human', x: 0, y: 0, z: 0, danger: .7 };
    const anim = new Map();
    let lastShots = player.shots ?? 0, kills = 0;
    window.sim = sim;
    const out = {
        sim,
        /** fn(animal) when your round kills one */
        onkill: undefined,
        get kills() { return kills; },
        get calls() { return callCount; },
        /** your rounds: the animal it passes */
        cast(from, to) {
            let best = null;
            for (const a of sim.animals) {
                if (!a.alive || Math.abs(a.x - from[0]) > 2000) continue;
                const r = Math.max(.15, a.body.size * .25), h = castCylinder(a.x, a.z, r, a.y, a.y + Math.max(.3, a.body.size * .55), from, to);
                if (h && (!best || h.t < best.t)) best = { ...h, surface: 'flesh', target: { animal: a } };
            }
            return best;
        },
        hit(bullet, hit) {
            const a = hit.target?.animal;
            if (!a) return false;
            const sp = Math.hypot(...bullet.velocity), j = .5 * (bullet.data?.mass ?? .0115) * sp * sp;
            const was = a.alive;
            sim.hurt(a, Math.min(1, j / 3000 / Math.max(.3, Math.cbrt(a.body.mass / 60))), 'you');
            if (was && !a.alive) { kills++; out.onkill?.(a); }
            return true;
        },
        update(dt) {
            const f = player.mover.feet;
            you.x = f[0]; you.y = f[1]; you.z = f[2];
            sim.focus = you;
            sim.entities = [you, ...others()];
            if ((player.shots ?? 0) > lastShots) { lastShots = player.shots; sim.emit({ kind: 'gunshot', x: f[0], y: f[1] + 1.5, z: f[2], loud: 900, source: 'you' }); }
            if ((nearT -= dt) < 0) { nearT = 5; keepNear(); }
            if (voices) voices.listener = [...f]; // range check only (the player sets the ear)
            sim.update(Math.min(dt, .1));
            voices?.update();
            for (const a of sim.animals) { const st = anim.get(a.id); if (st) st.t += dt * (st.rate ?? 1); }
        },
        draw(camera) {
            const cx = camera?.position?.[0] ?? you.x, cz = camera?.position?.[2] ?? you.z;
            for (const a of sim.animals) {
                const name = MODELS[a.preset.id]?.(a), model = name && models[name];
                if (!model) continue;
                const d = Math.hypot(a.x - cx, a.z - cz);
                if (d > Math.min(450, 220 + a.body.size * 40)) continue;
                const k = a.body.size / (model.size[2] || 1), h = a.heading, c = Math.cos(h), sn = Math.sin(h);
                const v = Math.hypot(a.vx, a.vz), act = a.action;
                const kind = !a.alive ? 'dead' : sim.time - a.struck < .8 ? 'attack' : v > a.body.walk * 2.2 ? 'run' : v > a.body.walk * .6 ? 'walk' : v > .12 ? 'slow' : act === 'eat' ? 'eat' : act === 'sleep' || act === 'rest' ? 'rest' : 'idle';
                let st = anim.get(a.id);
                if (!st || st.kind !== kind) anim.set(a.id, st = { kind, clip: clipOf(model, kind), t: kind === 'dead' ? 0 : Math.random() * 2 });
                const dur = st.clip?.duration || 1, per = (kind === 'run' ? 1.6 : .6) * a.body.size;
                st.rate = kind === 'run' || kind === 'walk' || kind === 'slow' ? Math.min(4, Math.max(.2, v / per * dur)) : 1;
                if (d < 120 || kind === 'dead') model.pose(st.clip, kind === 'dead' ? Math.min(st.t, dur - .01) : st.t, kind !== 'dead');
                // no death clip: on its side
                const side = kind === 'dead' && !model.animation('Death') && !model.animations?.some(x => x.name.endsWith('_Death'));
                // rolled 90° round its own forward (z) axis: x column = up, y column = -x
                const m = side ? [0, k, 0, 0, -c * k, 0, sn * k, 0, sn * k, 0, c * k, 0, a.x, a.y + a.body.size * .2, a.z, 1] : [c * k, 0, -sn * k, 0, 0, k, 0, 0, sn * k, 0, c * k, 0, a.x, a.y, a.z, 1];
                model.draw(renderer, Matrix4.create(m));
            }
        },
    };
    return out;
}
