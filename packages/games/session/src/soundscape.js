// The living world's sound (rough first pass): camp ambience (crickets, frogs, fireflies, your steps), songbirds in
// trees (generated calls, tools/audio/birds.mjs: dawn chorus loudest, quiet at night), crows cawing from trees and
// flocks flying over, others' steps in 3D. Gunshots scare the birds up: a flock flies off cawing. `counts` logs it.
import { AnimalAudio } from '@polywar/animal-audio';
import { nightness } from '@polywar/ambience-audio';
const CAMP = new URL('../../camp/views/camp/', import.meta.url).href;
const GRASSY = { grassland: 1, savanna: 1, hills: 1, plateau: 1, forest: 1 };

export async function soundscape({ layer, mixer, world, player, air, others = () => [] }) {
    const { campAmbience } = await import(CAMP + 'ambience.js');
    const terrain = world.terrain, ground = (x, z) => terrain.groundAt(x, z);
    const grassy = (x, z) => terrain.surfaceAt(x, z) === null && !!GRASSY[terrain.biomeAt(x, z)];
    const around = c => ({ min: [c[0] - 260, c[2] - 260], max: [c[0] + 260, c[2] + 260] });
    let centre = [...player.mover.feet];
    const amb = campAmbience({ layer, mixer, ground, grassy, bounds: around(centre) });
    const birds = new AnimalAudio({ mixer, voices: 10 });
    birds.preload(['songbird', 'crow']);
    const trees = [];
    for (const bt of world.ecosystem.batches) {
        if (bt.kind !== 'tree' && bt.kind !== 'palm' && bt.kind !== 'bush') continue;
        for (let i = 0; i < bt.count; i++) { const d = bt.data, k = i * 8; trees.push([d[k], d[k + 1] + (bt.height ?? 6) * d[k + 3] * .7, d[k + 2]]); }
    }
    const counts = { steps: 0, songbird: 0, crow: 0, flocks: 0, crickets: 0, others: 0 };
    let id = 1e6;
    const caller = (kind, at, size = .15) => ({ id: id++, x: at[0], y: at[1], z: at[2], preset: { id: kind }, body: { size } });
    // a tree near the ear (else a spot in the air)
    const perch = (e, r) => {
        for (let i = 0; i < 12; i++) { const t = trees[Math.random() * trees.length | 0]; if (t && Math.hypot(t[0] - e[0], t[2] - e[2]) < r) return t; }
        const a = Math.random() * 6.28, d = 20 + Math.random() * r; return [e[0] + Math.cos(a) * d, ground(e[0] + Math.cos(a) * d, e[2] + Math.sin(a) * d) + 4, e[2] + Math.sin(a) * d];
    };
    const flocks = [];
    const flock = (e, scared) => {
        const a = Math.random() * 6.28, from = scared ? perch(e, 60) : [e[0] + Math.cos(a) * 250, 0, e[2] + Math.sin(a) * 250];
        from[1] = ground(from[0], from[2]) + (scared ? 8 : 35);
        const dir = scared ? Math.random() * 6.28 : a + Math.PI + (Math.random() - .5);
        flocks.push({ c: caller('crow', from, .4), v: [Math.cos(dir) * 12, scared ? 3 : 0, Math.sin(dir) * 12], life: 22, next: 0, scared });
        counts.flocks++;
    };
    // steps: the player's (campAmbience) + bots' / remotes' in 3D
    const steps = new Map();
    const loadedSteps = amb.steps.ready;
    let song = 0, caw = 4, overhead = 20, lastShots = player.shots ?? 0;
    const origStep = amb.steps.step.bind(amb.steps);
    amb.steps.step = (...a) => { counts.steps++; origStep(...a); };
    const out = {
        counts, birds,
        update(dt, eye, driving) {
            const st = air.state, hour = st.hour, w = air.weather.weather.at(eye[0], eye[2]), rain = w.snow ? 0 : w.precipitation;
            // crickets: new emitters when you've moved far
            if (Math.hypot(eye[0] - centre[0], eye[2] - centre[2]) > 160) { centre = [...eye]; amb.sound.emitters(rebuild(centre)); }
            amb.update(dt, { eye, hour, rain, mover: driving ? null : player.mover });
            if (nightness(hour) > .5 && rain < .5) counts.crickets += dt;
            birds.listener = eye; // range check only (the player sets the ear)
            // songbirds: dawn chorus (5-8) loudest, day busy, dusk some, night none; rain quiets them
            const h = hour % 24, dawn = Math.exp(-(((h - 6.5) / 1.3) ** 2)), day = h > 6 && h < 19.5 ? .55 : 0, dusk = Math.exp(-(((h - 19) / 1) ** 2)) * .5;
            const rate = (dawn * 3 + day + dusk) * (1 - Math.min(.9, rain * 1.5)) * 2.2; // calls / s
            song -= dt * rate;
            while (song < 0) { song += Math.random() * 2; birds.play(caller('songbird', perch(eye, 70)), 'idle', 90); counts.songbird++; }
            // crows: by day, from trees, every few seconds; a flock over now and then
            if (h > 5.5 && h < 20) {
                caw -= dt * (1 - rain * .6);
                if (caw < 0) { caw = 3 + Math.random() * 7; const c = caller('crow', perch(eye, 140), .4); for (let k = 0, n = 1 + Math.random() * 3 | 0; k < n; k++) setTimeout(() => birds.play(c, 'idle', 250), k * 700); counts.crow++; }
                if ((overhead -= dt) < 0) { overhead = 30 + Math.random() * 50; flock(eye, false); }
            }
            // a shot near: the birds go up
            if ((player.shots ?? 0) > lastShots) { lastShots = player.shots; if (h > 5 && h < 20.5 && flocks.filter(f => f.scared).length < 3) flock(eye, true); for (let k = 0; k < 4; k++) setTimeout(() => birds.play(caller('songbird', perch(eye, 50)), 'alarm', 80), k * 150); }
            for (const f of flocks) {
                f.life -= dt; f.c.x += f.v[0] * dt; f.c.y += f.v[1] * dt; f.c.z += f.v[2] * dt; if (f.scared) f.v[1] = Math.max(0, f.v[1] - dt);
                if ((f.next -= dt) < 0) { f.next = f.scared ? .4 + Math.random() * .8 : 1 + Math.random() * 2.5; birds.play({ ...f.c, id: id++ }, f.scared ? 'alarm' : 'idle', 300); counts.crow++; }
            }
            for (let i = flocks.length; i--;) if (flocks[i].life < 0) flocks.splice(i, 1);
            birds.update();
            // others' steps (bots, remotes): a step every ~0.5 m / s
            for (const o of others()) {
                const at = o.at ?? (o.x != null ? [o.x, o.y, o.z] : null); if (!at) continue;
                const key = o.id ?? o, s = steps.get(key) ?? { p: [...at], t: 0 }; steps.set(key, s);
                const moved = Math.hypot(at[0] - s.p[0], at[2] - s.p[2]); s.p = [...at]; s.t += moved;
                if (s.t > 1.4 && Math.hypot(at[0] - eye[0], at[2] - eye[2]) < 60) {
                    s.t = 0; counts.others++;
                    mixer.play(`step-${1 + Math.random() * 6 | 0}`, { bus: 'sfx', volume: .5, rate: .9 + Math.random() * .2, spatial: { position: { x: at[0], y: at[1], z: at[2] }, refDistance: 3, rolloff: 1, maxDistance: 60 } });
                }
            }
        },
        draw(camera) { amb.draw(camera); },
    };
    function rebuild(c) {
        const list = [], b = around(c);
        for (let x = b.min[0]; x <= b.max[0]; x += 14) for (let z = b.min[1]; z <= b.max[1]; z += 14) {
            const px = x + (Math.random() - .5) * 8, pz = z + (Math.random() - .5) * 8, y = ground(px, pz);
            if (terrain.surfaceAt(px + 6, pz) !== null && ((x / 14 + z / 14) & 1)) list.push({ name: 'frogs', at: [px, y + .2, pz], volume: .8 });
            else if (grassy(px, pz)) list.push({ name: 'crickets', at: [px, y + .2, pz], volume: .6 + Math.random() * .5 });
        }
        return list;
    }
    amb.sound.emitters(rebuild(centre));
    void loadedSteps;
    return out;
}
