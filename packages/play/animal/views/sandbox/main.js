import '@polywar/viewport';
import { MeshBuilder, upload } from '@papit/game-mesh';
import { Renderer, Model } from '@polywar/renderer';
import { Matrix4 } from '@papit/matrix';
import { Camera } from '@papit/game-engine';
import { nearest, castGround, castCylinder } from '@polywar/ballistics';
import { Daze, Knockdown } from '@polywar/explosion';
import { QuadrupedRagdoll } from '@polywar/ragdoll';
import { MAPS } from '@polywar/terrain';
import { World } from '@polywar/world';
import { loadNature } from '@polywar/nature-assets';
import { WaterScreen } from '@polywar/water';
import { linear } from '@polywar/terrain-material';
import { Animals, PRESETS, STATES, TRAITS, ABILITIES } from '@polywar/animal';
import { AudioMixer } from '@papit/audio';
import { AnimalAudio } from '@polywar/animal-audio';

const $ = s => document.querySelector(s);
const demo = $('pw-viewport');
await demo.ready;
const layer = demo.layer;
const renderer = new Renderer(layer);
renderer.light.fogDensity = .0006;
// a real small world: terrain, grass, forests (ecosystem), one farm with pastures in the middle
const base = MAPS['small island'];
const nature = await loadNature();
const W = new World(layer, renderer, nature, {
    terrain: { ...base, seed: 11, size: 1024, quality: 'low', cities: { ...base.cities, count: 1, spacing: 400 } },
    ecosystem: {}, sites: { farm: { perTown: 0, perVillage: 0, near: [1.5, 4], radius: 18, maxSlope: .2 } }, farms: [{ x: 0, z: 0, radius: 130 }],
}, { quality: 'low' });
window.world = W;
await new Promise(r => W.onchange = r);
const waterScreen = new WaterScreen(layer);
const terrain = W.terrain;
const ground = (x, z) => W.heightAt(x, z);
const SIZE = terrain.options.size;
const box = upload(layer.gl, new MeshBuilder().box([1, 1, 1, 1]).build());

// ---- real meshes per preset (cube when none); clips picked from what the model has ----
const MODELS = {
    cattle: a => a.sex === 'male' && !a.young ? 'ultimate/Bull' : 'ultimate/Cow', sheep: () => 'farm/Sheep', pig: () => 'farm/Pig', horse: () => 'ultimate/Horse',
    deer: a => a.sex === 'male' && !a.young ? 'ultimate/Stag' : 'ultimate/Deer', wolf: () => 'ultimate/Wolf', fox: () => 'ultimate/Fox', dog: () => 'ultimate/Husky', chicken: () => 'birds/Goose', goose: () => 'birds/Goose', goat: () => 'ultimate/Alpaca',
    fish: () => 'fish/Fish1', dolphin: () => 'fish/Dolphin', shark: () => 'fish/Shark', trex: () => 'dinosaurs/Trex', velociraptor: () => 'dinosaurs/Velociraptor', triceratops: () => 'dinosaurs/Triceratops', stegosaurus: () => 'dinosaurs/Stegosaurus', apatosaurus: () => 'dinosaurs/Apatosaurus', parasaurolophus: () => 'dinosaurs/Parasaurolophus',
};
const models = {};
await Promise.all([...new Set(Object.values(MODELS).flatMap(f => [f({ sex: 'male' }), f({ sex: 'female' })]))].map(async name => {
    try { models[name] = await Model.load(layer.gl, `/assets/models/animals/${name}.glb`); } catch (e) { console.warn('no model', name, e); }
}));
const CLIPS = {
    run: ['Gallop', 'Run', 'Swim'], walk: ['Walk', 'WalkSlow', 'Swim'], slow: ['WalkSlow', 'Walk', 'Swim'], eat: ['Eating', 'Idle_Headlow', 'Idle_2_HeadLow', 'Idle', 'Swim'],
    rest: ['Idle_Headlow', 'Idle_2_HeadLow', 'Idle_2', 'Idle', 'Swim'], idle: ['Idle', 'Swim'], attack: ['Attack_Headbutt', 'Attack', 'Attack_Kick', 'Gallop', 'Run', 'Swim'], dead: ['Death'],
};
const clipOf = (model, kind) => { for (const n of CLIPS[kind]) { const c = model.animation(n) ?? model.animations?.find(a => a.name.endsWith('_' + n) && !(kind !== 'dead' && a.name.endsWith('_Death'))); if (c) return c; } return model.animations?.find(a => /idle/i.test(a.name)) ?? model.animations?.[0]; };
const anim = new Map();
/** per animal: one clip loop covers this many body lengths (walk / run); tune live: `gait.sheep.run = 1.2` */
const gait = {
    default: { walk: .6, run: 1.6 },
    cattle: { walk: .55, run: 1.5 }, horse: { walk: .6, run: 1.8 }, sheep: { walk: .5, run: 1.2 }, goat: { walk: .5, run: 1.3 }, pig: { walk: .45, run: 1.1 },
    deer: { walk: .6, run: 1.9 }, wolf: { walk: .7, run: 1.8 }, fox: { walk: .7, run: 1.8 }, dog: { walk: .7, run: 1.8 },
    trex: { walk: .45, run: .9 }, velociraptor: { walk: .6, run: 1.4 }, triceratops: { walk: .4, run: .9 }, stegosaurus: { walk: .4, run: .8 }, apatosaurus: { walk: .3, run: .6 }, parasaurolophus: { walk: .45, run: 1 },
};
window.gait = gait;
/** id -> { doll, k } ragdoll of a dead one (null: no four legs found) */
const dolls = new Map();
window.dolls = dolls;
window.models = models;
window.PRESETS = PRESETS;

// ---- world for the animals ----
const ui = { hour: 10, rain: 0, season: .4, danger: .7 };
const sunHeight = () => Math.sin((ui.hour - 6) / 12 * Math.PI);
const FOOD = {
    grass: { grassland: 1, savanna: .7, hills: .8, plateau: .6, forest: .3, beach: .1, mountain: .2 },
    omni: { grassland: .7, forest: .8, hills: .6, savanna: .5, beach: .3, river: .4 },
    nectar: { grassland: .8, forest: .6, hills: .5, lake: .4, river: .5 },
    insect: { grassland: .7, forest: .8 },
};
// trees + rocks from the ecosystem (and the farm's hedge trees): obstacles, cover, branches
const trees = [], cover = [];
for (const bt of W.ecosystem.batches) {
    const tree = bt.kind === 'tree' || bt.kind === 'palm', rock = bt.kind === 'rock';
    if (!tree && !rock) continue;
    for (let i = 0; i < bt.count; i++) {
        const d = bt.data, k = i * 8, sc = d[k + 3];
        if (tree) { const t = { x: d[k], z: d[k + 2], r: Math.max(.2, .18 * sc), h: bt.height * sc }; trees.push(t); cover.push({ x: t.x, y: d[k + 1], z: t.z, h: t.h }); }
        else if (bt.radius * sc > .6) trees.push({ x: d[k], z: d[k + 2], r: bt.radius * sc * .8, h: bt.height * sc, rock: true });
    }
}
const farmLayout = W.farms[0]?.layout;
for (const t of farmLayout?.trees ?? []) { trees.push({ x: t.x, z: t.z, r: .35, h: 9 }); cover.push({ x: t.x, y: W.heightAt(t.x, t.z), z: t.z, h: 9 }); }
const nearestCover = (x, z, r) => {
    let best = null, bd = r * r;
    for (const c of cover) { const d = (c.x - x) ** 2 + (c.z - z) ** 2; if (d < bd) { bd = d; best = c; } }
    return best;
};
const world = {
    height: (x, z) => ground(x, z),
    water: (x, z) => terrain.surfaceAt(x, z),
    biome: (x, z) => terrain.biomeAt(x, z),
    temperature: (x, z) => terrain.climateAt(x, z).temperature,
    rain: () => ui.rain,
    night: () => Math.min(1, Math.max(0, .5 - sunHeight() * 2.5)),
    season: () => ui.season,
    food: (x, z, diet) => {
        if (diet === 'plankton' || diet === 'fish') return terrain.surfaceAt(x, z) !== null ? 1 : 0;
        if (terrain.surfaceAt(x, z) !== null) return 0;
        return (FOOD[diet] ?? FOOD.omni)[terrain.biomeAt(x, z)] ?? 0;
    },
    shelter: (x, z, r) => nearestCover(x, z, r),
    perch: (x, z, r) => { const c = nearestCover(x, z, r); return c && { x: c.x, y: c.y + c.h * .75, z: c.z }; },
    inside: (x, z) => Math.abs(x) < SIZE / 2 - 10 && Math.abs(z) < SIZE / 2 - 10,
};
const sim = new Animals(world, { hours: .05 });
window.sim = sim;
// ---- the farm: fences (gates stay open), building walls, a trough per pasture ----
const segments = [], troughs = [];
for (const line of farmLayout?.fences ?? []) for (let i = 1; i < line.length; i++) segments.push({ ax: line[i - 1][0], az: line[i - 1][1], bx: line[i][0], bz: line[i][1] });
for (const bd of farmLayout?.buildings ?? []) {
    const c = Math.cos(bd.yaw), sn = Math.sin(bd.yaw), corner = (u, v) => [bd.x + u * c - v * sn, bd.z + u * sn + v * c];
    const q = [corner(-bd.w / 2, -bd.d / 2), corner(bd.w / 2, -bd.d / 2), corner(bd.w / 2, bd.d / 2), corner(-bd.w / 2, bd.d / 2)];
    for (let i = 0; i < 4; i++) segments.push({ ax: q[i][0], az: q[i][1], bx: q[(i + 1) % 4][0], bz: q[(i + 1) % 4][1], wall: true });
    // the lee of a building is cover too
    cover.push({ x: bd.x + (bd.w / 2 + 1.5) * c, y: W.heightAt(bd.x, bd.z), z: bd.z + (bd.w / 2 + 1.5) * sn, h: 0 });
}
const cellOf = id => farmLayout.cells[id];
const inQuad = (q, x, z) => { let inside = false; for (let i = 0, j = q.length - 1; i < q.length; j = i++) { const [xi, zi] = q[i], [xj, zj] = q[j]; if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) inside = !inside; } return inside; };
const ANIMAL = { cow: 'cattle', sheep: 'sheep', horse: 'horse', pig: 'pig', chicken: 'chicken' };
// a fenced run (chickens) has no cells: its line is the pen (one cell made of it)
const pens = (farmLayout?.pastures ?? []).filter(p => ANIMAL[p.animal] && (p.cells.length || p.run?.length > 2)).map(p => {
    const cells = p.cells.length ? p.cells.map(cellOf) : [{ corners: p.run, x: p.run.reduce((s, q) => s + q[0], 0) / p.run.length, z: p.run.reduce((s, q) => s + q[1], 0) / p.run.length }];
    return { id: ANIMAL[p.animal], cells, count: p.cells.length ? Math.min(14, 3 + p.cells.length * 2) : 10 };
});
for (const p of pens) { const c = p.cells[Math.floor(p.cells.length / 2)]; troughs.push({ x: c.x, z: c.z, r: .5, pen: p }); p.x = p.cells[0].x; p.z = p.cells[0].z; }
const inPen = (x, z) => pens.find(p => p.cells.some(c => inQuad(c.corners, x, z)));
sim.setObstacles({ segments, circles: [...trees, ...troughs] });
world.drink = (x, z, r) => {
    const pen = inPen(x, z);
    const t = troughs.find(t => t.pen === pen);
    return pen && t && Math.hypot(t.x - x, t.z - z) < r ? { x: t.x + 1.2, y: ground(t.x + 1.2, t.z), z: t.z } : null;
};
const farm = [farmLayout?.court?.x ?? 0, farmLayout?.court?.z ?? 0];

const you = { id: 'you', kind: 'human', x: 0, y: 0, z: 0, danger: .7 };
let playing = false;

// ---- where the camera looks (ground under the screen centre) ----
const groundHit = (o, d) => {
    let prev = 0;
    for (let t = 1; t < 4000; t += Math.max(1, t * .01)) {
        const x = o[0] + d[0] * t, y = o[1] + d[1] * t, z = o[2] + d[2] * t;
        const g = Math.max(ground(x, z), terrain.surfaceAt(x, z) ?? -1e9);
        if (y < g) { for (let k = 0; k < 8; k++) { const m = (prev + t) / 2, ym = o[1] + d[1] * m; if (ym < ground(o[0] + d[0] * m, o[2] + d[2] * m)) t = m; else prev = m; } return [o[0] + d[0] * t, 0, o[2] + d[2] * t]; }
        prev = t;
    }
    return null;
};
const centre = () => {
    const s = demo.shadowRoot.querySelector('.stage').getBoundingClientRect();
    const r = demo.ray(s.left + s.width / 2, s.top + s.height / 2);
    return r && groundHit(r.origin, r.direction);
};

// ---- spawning ----
const okFor = (p, x, z) => {
    const wat = terrain.surfaceAt(x, z), g = ground(x, z);
    if (p.medium !== 'water' && inPen(x, z)) return false;
    if (p.medium === 'water') return wat !== null && wat - g > 3;
    if (wat !== null) return false;
    return true;
};
const spawnAt = (id, x, z, extra = {}, preset) => {
    const p = preset ?? PRESETS[id];
    // fish / dolphins: find water near; land animals: land near
    for (let i = 0; i < 300; i++) {
        const r = i * 2, a = i * 2.4, px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r;
        if (okFor(p, px, pz)) return sim.spawn(p, px, pz, { owner: id === 'dog' ? 'you' : undefined, ...extra });
    }
};
const HOW_MANY = { goose: 2, cattle: 2, sheep: 1, horse: 1, pig: 1, goat: 2, deer: 3, wolf: 2, fox: 3, bear: 1, cat: 1, fish: 8, dolphin: 2, shark: 1, crow: 3 };
const populate = () => {
    for (const p of pens) { const c = p.cells[Math.floor(p.cells.length / 2)]; sim.spawn(PRESETS[p.id], c.x, c.z, { count: p.count }); }
    for (const [id, n] of Object.entries(HOW_MANY)) {
        const p = PRESETS[id];
        for (let k = 0; k < n; k++) {
            let best, bv = -1;
            for (let i = 0; i < 60; i++) {
                const x = (Math.random() - .5) * SIZE * .9, z = (Math.random() - .5) * SIZE * .9;
                if (!okFor(p, x, z)) continue;
                const v = (p.biomes?.[terrain.biomeAt(x, z)] ?? 0) + Math.random() * .3;
                if (v > bv) { bv = v; best = [x, z]; }
            }
            if (best) sim.spawn(p, best[0], best[1]);
        }
    }
};
// ---- spawner: animal, count, pinned sex / age / hunger / traits ----
$('#kind').innerHTML = Object.keys(PRESETS).map(id => `<option>${id}</option>`).join('');
$('#kind').value = 'cattle';
// per trait two sliders: the range each spawned one rolls inside (filled from the picked preset)
const range = r => r === undefined ? [.3, .3] : typeof r === 'number' ? [r, r] : r;
const fillPins = () => {
    const p = PRESETS[$('#kind').value];
    $('#pins').innerHTML = TRAITS.map(k => { const [lo, hi] = range(p.traits[k]); return `<div class="mm">${k}<input data-k="${k}" data-e="0" type="range" min="0" max="1" step=".01" value="${lo}" /><input data-k="${k}" data-e="1" type="range" min="0" max="1" step=".01" value="${hi}" /><span>${lo.toFixed(2)}-${hi.toFixed(2)}</span></div>`; }).join('');
    for (const row of $('#pins').children) {
        const [a, b] = row.querySelectorAll('input'), span = row.querySelector('span');
        const f = e => { if (+a.value > +b.value) (e?.target === a ? b : a).value = e?.target.value; span.textContent = `${(+a.value).toFixed(2)}-${(+b.value).toFixed(2)}`; };
        a.oninput = b.oninput = f;
    }
    const age = range(p.body.lifespan);
    $('#age').max = Math.ceil(age[1]);
};
$('#kind').onchange = () => { fillPins(); $('#click').value = 'place'; };
$('#reset').onclick = fillPins;
for (const el of document.querySelectorAll('#age, #hunger')) { const f = () => el.nextElementSibling.textContent = (+el.value).toFixed(2); el.addEventListener('input', f); f(); }
fillPins();
const pinned = id => document.querySelector(`.pin[data-for="${id}"]`)?.checked;
const spawnPreset = () => {
    const p = PRESETS[$('#kind').value], traits = {};
    for (const k of TRAITS) traits[k] = [+$(`#pins input[data-k="${k}"][data-e="0"]`).value, +$(`#pins input[data-k="${k}"][data-e="1"]`).value];
    return { ...p, traits };
};
const spawnOptions = () => ({
    count: Math.max(1, +$('#count').value || 1), sex: $('#sex').value || undefined,
    tether: +$('#tether').value || undefined, still: $('#still').checked || undefined,
    age: pinned('age') ? +$('#age').value : undefined, state: pinned('hunger') ? { hunger: +$('#hunger').value } : undefined,
});
const placeAt = (x, z) => { const g = spawnAt($('#kind').value, x, z, spawnOptions(), spawnPreset()); if (g?.members.length === 1) selectAnimal(g.members[0]); };
$('#place').onclick = () => { const c = centre(); if (c) placeAt(c[0], c[2]); };
$('#populate').onclick = populate;
$('#clear').onclick = () => { for (const a of [...sim.animals]) sim.remove(a); };

// ---- sliders ----
const bind = (id, set) => {
    const el = $('#' + id), span = el.nextElementSibling;
    const f = () => { set(+el.value); if (span) span.textContent = (+el.value).toFixed(el.step < .1 ? 2 : 1); };
    el.oninput = f; f();
    return el;
};
const hourEl = bind('hour', v => ui.hour = v);
let daySpeed = .1, scale = 1;
bind('dayspeed', v => daySpeed = v);
bind('rain', v => ui.rain = v);
bind('season', v => ui.season = v);
bind('pace', v => sim.o.hours = v);
bind('scale', v => scale = v);
bind('near', v => sim.o.near = v);
bind('mid', v => sim.o.mid = v);

// ---- picking ----
const pick = (cx, cy) => {
    const r = demo.ray(cx, cy);
    if (!r) return null;
    // the one closest to the ray, measured in its own size (big ones easy, small ones still hittable far off)
    let best = null, bs = 1;
    for (const a of sim.animals) {
        const h = Math.max(a.body.size * .5, .3);
        const px = a.x - r.origin[0], py = a.y + h * .5 - r.origin[1], pz = a.z - r.origin[2];
        const t = px * r.direction[0] + py * r.direction[1] + pz * r.direction[2];
        if (t < 0) continue;
        const d2 = Math.max(0, px * px + py * py + pz * pz - t * t), tol = Math.max(a.body.size * .6, .5, t * .012);
        const score = d2 / (tol * tol) + t * 1e-5;
        if (score < bs) { bs = score; best = a; }
    }
    return best;
};
let hover = null, selected = null, down = null;
const canvas = demo;
canvas.addEventListener('pointermove', e => { hover = pick(e.clientX, e.clientY); });
canvas.addEventListener('pointerdown', e => { down = [e.clientX, e.clientY]; });
canvas.addEventListener('pointerup', e => {
    if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 4 || e.button !== 0) return;
    if (playing) return;
    const mode = $('#click').value;
    if (e.shiftKey || mode === 'place') { const r = demo.ray(e.clientX, e.clientY), h = r && groundHit(r.origin, r.direction); if (h) placeAt(h[0], h[2]); return; }
    const a = pick(e.clientX, e.clientY), cam = demo.camera.position;
    if (mode !== 'select') sim.emit({ kind: 'gunshot', x: cam[0], y: cam[1], z: cam[2], loud: 900, source: 'observer' });
    if (a && mode === 'shoot') sim.hurt(a, .45, 'observer');
    if (a) selectAnimal(a);
});
addEventListener('keydown', e => { if (e.key === 'Escape' && !playing) { selectAnimal(null); if ($('#click').value === 'place') $('#click').value = 'select'; } });
// selected: live sliders on its base traits
function selectAnimal(a) {
    selected = a;
    $('#tune').hidden = !a;
    if (!a) return;
    $('#tune legend').textContent = `${a.name} #${a.id}: base traits (live)`;
    $('#tuneRows').innerHTML = TRAITS.map(k => `<label>${k} <input data-k="${k}" type="range" min="0" max="1" step=".01" value="${a.base[k]}" /><span>${a.base[k].toFixed(2)}</span></label>`).join('');
    for (const el of $('#tuneRows').querySelectorAll('input')) el.oninput = () => { a.base[el.dataset.k] = +el.value; el.nextElementSibling.textContent = (+el.value).toFixed(2); a.next = 0; };
}

// ---- card ----
const bar = (label, v, base, tip = '') => `<div class="row" title="${tip}"><span style="text-align:left">${label}</span><div class="bar"><b style="width:${v * 100}%"></b>${base !== undefined ? `<s style="left:${base * 100}%"></s>` : ''}</div><span>${v.toFixed(2)}</span></div>`;
const card = a => {
    const d = a.describe();
    const sc = Object.entries(d.scores).slice(0, 7);
    const max = Math.max(...sc.map(s => s[1]), .01);
    $('#card').innerHTML = `
        <h2>${d.name} <small class="meta">#${d.id} ${d.preset}</small></h2>
        <div class="meta">${d.sex}, ${d.age.toFixed(1)} y · ${a.body.mass.toFixed(a.body.mass < 1 ? 3 : 0)} kg · ${a.body.size.toFixed(2)} m · ${d.tier}</div>
        <div><b>${d.action}</b> · ${a.since.toFixed(0)} s</div>
        <h3>body</h3>${bar('health', a.health)}
        ${STATES.map(k => bar(k, a.state[k])).join('')}
        <h3>why (scores)</h3>${sc.map(([k, v]) => bar(k, v / max, undefined, v.toFixed(2))).join('')}
        <h3>traits (bar live, tick base)</h3>${TRAITS.map(k => bar(k, a.traits[k], a.base[k])).join('')}
        <h3>ability (x)</h3>${ABILITIES.map(k => bar(k, Math.min(1, a.ability[k] / 2), .5, a.ability[k].toFixed(2))).join('')}
        <h3>signals</h3>${Object.entries(d.signals).map(([k, v]) => bar(k, v)).join('') || '<div class="meta">none</div>'}
        <div class="meta">esc to let go</div>`;
};

// ---- labels ----
const labels = $('#labels'), pool = [];
const ICON = { eat: '🌿', hunt: '🎯', drink: '💧', sleep: '💤', rest: '·', shelter: '⛺', flee: '❗', defend: '🛡', attack: '⚔', play: '♪', follow: '→', investigate: '?', scan: '👀', wander: '~', wait: '…', dead: '✝' };

// ---- loop ----
let cardClock = 0, frames = 0, fpsClock = 0, fps = 0, ms = 0;
let reported = false;
const report = e => { if (!reported) { reported = true; console.error(e.stack); } };
// calls: moos, bleats, roars now and then (files in assets/audio/animals/<id>/)
const mixer = new AudioMixer();
const calls = new AnimalAudio({ mixer, alias: { goat: 'sheep' } });
calls.preload(Object.keys(PRESETS).filter(id => PRESETS[id].voice));
sim.oncall = (a, kind, range) => calls.play(a, kind, range);
addEventListener('pointerdown', () => mixer.context.resume?.(), { capture: true });
window.calls = calls;
demo.tick = dt => { try { tick(dt); } catch (e) { report(e); } };
const tick = dt => {
    if (playing && player) playTick(dt);
    if (demo.camera) { const p = demo.camera.position, ry = demo.camera.rotation?.y ?? 0; calls.setListener([p[0], p[1], p[2]], [-Math.sin(ry), 0, -Math.cos(ry)]); calls.update(); }
    sim.focus = demo.camera ? { x: demo.camera.position[0], y: demo.camera.position[1], z: demo.camera.position[2] } : you;
    ui.hour = (ui.hour + dt * daySpeed) % 24;
    hourEl.value = ui.hour; hourEl.nextElementSibling.textContent = ui.hour.toFixed(1);
    const t0 = performance.now();
    for (let n = scale, step = dt; n > 0; n -= 1) sim.update(step * Math.min(1, n));
    ms = ms * .9 + (performance.now() - t0) * .1;
    frames++; fpsClock += dt;
    if (fpsClock > .5) { fps = frames / fpsClock; frames = fpsClock = 0; }
    const s = sim.stats, alive = sim.animals.filter(a => a.alive).length;
    $('#info').value = `${alive} alive · ${sim.animals.length - alive} dead · ${sim.groups.size} groups\nnear ${s.near} · mid ${s.mid} · far ${s.far} · ${s.thinks} thinks/s\nsim ${ms.toFixed(2)} ms · ${fps.toFixed(0)} fps · ${ui.hour.toFixed(1)} h${world.night() > .5 ? ' night' : ''}`;
    cardClock += dt;
    const shown = selected ?? hover;
    $('#card').hidden = !shown;
    if (shown && cardClock > .15) { cardClock = 0; card(shown); }
};

// fence posts every 2.5 m + two rails per side, troughs: static matrices
let lastDraw;
const troughParts = [];
for (const t of troughs) troughParts.push(new Float32Array([.8, 0, 0, 0, 0, .5, 0, 0, 0, 0, 2.2, 0, t.x, ground(t.x, t.z) + .25, t.z, 1]));

const TIER = { near: [.3, 1, .3, 1], mid: [1, .85, .2, 1], far: [1, .3, .25, 1] };
const colors = {};
const colour = p => colors[p.id] ??= [...linear(p.color ?? '#999'), 1];
const m = new Float32Array(16);
const place = (a, sx, sy, sz, lift = 0, fwd = 0) => {
    const h = a.heading, c = Math.cos(h), s = Math.sin(h);
    const dead = !a.alive;
    if (dead) m.set([0, sx, 0, 0, -c * sy, 0, s * sy, 0, s * sz, 0, c * sz, 0, a.x + s * fwd, a.y + sx * .5, a.z + c * fwd, 1]);
    else m.set([c * sx, 0, -s * sx, 0, 0, sy, 0, 0, s * sz, 0, c * sz, 0, a.x + s * fwd, a.y + sy * .5 + lift, a.z + c * fwd, 1]);
    return m;
};

demo.draw = camera => { try { draw(camera); } catch (e) { report(e); } };
const draw = camera => {
    const sun = sunHeight(), day = Math.max(0, Math.min(1, sun * 3 + .3)), wet = 1 - ui.rain * .45;
    const az = (ui.hour / 24) * Math.PI * 2;
    renderer.light.sunDirection = [Math.cos(az) * .6, Math.max(.05, sun), Math.sin(az) * .6];
    renderer.light.sunStrength = day * wet;
    renderer.light.ambient = (.15 + .45 * day) * (1 - ui.rain * .2);
    const sky = [.62 * day * wet + .03, .72 * day * wet + .04, .82 * day * wet + .08];
    renderer.light.fogColor = sky;
    renderer.begin(camera, [...sky.map(v => Math.pow(v, 1 / 2.2)), 1]);
    W.draw(camera, renderer.light, demo.time);
    // fences (posts + 2 rails), troughs, trees near the camera
    for (const t of troughParts) renderer.draw(box, t, { tint: [.35, .38, .42, 1] });
    const cx = camera.position[0], cz = camera.position[2];
    const now = demo.time, dt = Math.min(.1, now - (lastDraw ?? now)); lastDraw = now;
    const meshes = $('#meshes').checked, tiers = $('#tiers').checked;
    for (const a of sim.animals) {
        const name = meshes && MODELS[a.preset.id]?.(a), model = name && models[name];
        const tint = tiers ? TIER[a.tier] : a === (selected ?? hover) ? [1.6, 1.6, 1.6, 1] : undefined;
        const d = Math.hypot(a.x - cx, a.z - cz);
        // far or off screen: not drawn at all (big ones are seen further)
        if (d > Math.min(500, 120 + a.body.size * 25) && a !== selected) continue;
        if (d > 15) { const p = demo.project([a.x, a.y, a.z]); if (!p || p[0] < -200 || p[1] < -200 || p[0] > innerWidth + 200 || p[1] > innerHeight + 200) continue; }
        if (model) {
            const k = a.body.size / (model.size[2] || 1), h = a.heading, c = Math.cos(h), sn = Math.sin(h);
            const root = [c * k, 0, -sn * k, 0, 0, k, 0, 0, sn * k, 0, c * k, 0, a.x, a.y, a.z, 1];
            const skin = model.rig && { bones: model.rig.bones, update: () => model.rig.update() };
            // dead: a ragdoll from the pose it had (falls with its speed + the shot), else the death clip
            if (!a.alive && skin && !dolls.has(a.id) && d < 120) {
                const st0 = anim.get(a.id);
                model.pose(st0?.clip, st0?.t ?? 0, true);
                const doll = QuadrupedRagdoll.from(skin, root, model.skeletonMatrix, ground, a.body.size, { grip: .5 });
                if (doll) {
                    const hit = a.lastHit, side = a.rnd() < .5 ? 1 : -1, tip = Math.min(2.5, 1 + 3 / Math.cbrt(a.body.mass));
                    doll.doll.moving([a.vx, 0, a.vz]);
                    doll.doll.push('spine', [Math.cos(h) * side * tip + (hit ? hit.dir[0] * hit.kick : 0), 0, -sn * side * tip + (hit ? hit.dir[2] * hit.kick : 0)]);
                    dolls.set(a.id, { doll, k });
                } else dolls.set(a.id, null);
            }
            const rd = dolls.get(a.id);
            if (rd) {
                if (!rd.doll.resting) rd.doll.update(dt);
                model.pose(undefined, 0);
                rd.doll.pose(skin);
                model.draw(renderer, Matrix4.create(rd.doll.body), tint ? { tint } : {});
                continue;
            }
            // clip from what it does + how fast it goes
            const v = Math.hypot(a.vx, a.vz), act = a.action;
            const kind = !a.alive ? 'dead' : sim.time - a.struck < .8 ? 'attack' : (act === 'attack' || act === 'defend' || (act === 'hunt' && a.phase === 'bite')) && v < a.body.walk * 2 ? 'attack'
                : v > a.body.walk * 2.2 ? 'run' : v > a.body.walk * .6 ? 'walk' : v > .12 ? 'slow' : act === 'eat' ? 'eat' : act === 'sleep' || act === 'rest' ? 'rest' : 'idle';
            let st = anim.get(a.id);
            if (!st || st.kind !== kind) anim.set(a.id, st = { kind, clip: clipOf(model, kind), t: a.rnd() * 2 });
            // a strike: the attack clip from its start (the butt lands when you get hit)
            if (st.struck !== a.struck) { st.struck = a.struck; if (a.struck > 0 && kind === 'attack') st.t = 0; }
            // feet match the ground: loops per second = speed / (body lengths per loop x length)
            const g = gait[a.preset.id] ?? gait.default, per = (kind === 'run' ? g.run : g.walk) * a.body.size, dur = st.clip?.duration || 1;
            const rate = kind === 'run' || kind === 'walk' || kind === 'slow' ? Math.min(4, Math.max(.2, v / per * dur)) : 1;
            st.t += dt * rate;
            if (d < 120 || kind === 'dead') model.pose(st.clip, kind === 'dead' ? Math.min(st.t, (st.clip?.duration ?? 1) - .01) : st.t, kind !== 'dead');
            // no clips (the goose): waddle when walking, head down when eating, on its side dead
            if (!model.animations?.length) {
                const wob = Math.sin(st.t * 14) * .12 * Math.min(1, v / a.body.walk), pitch = !a.alive ? 0 : act === 'eat' ? .45 : act === 'sleep' ? -.1 : 0, roll = a.alive ? wob : 1.4;
                const cr = Math.cos(roll), sr = Math.sin(roll), cp = Math.cos(pitch), sp = Math.sin(pitch);
                // yaw * pitch(x) * roll(z), scaled
                const R = [cr, sr, 0, -sr * cp, cr * cp, sp, sr * sp, -cr * sp, cp];
                const Y = [c, 0, -sn, 0, 1, 0, sn, 0, c];
                const m3 = (A, B) => [0, 1, 2].flatMap(j => [0, 1, 2].map(i => A[i] * B[j * 3] + A[3 + i] * B[j * 3 + 1] + A[6 + i] * B[j * 3 + 2]));
                const M = m3(Y, R), bob = a.alive ? Math.abs(Math.sin(st.t * 14)) * .03 * a.body.size * Math.min(1, v) : 0;
                root.splice(0, 16, M[0] * k, M[1] * k, M[2] * k, 0, M[3] * k, M[4] * k, M[5] * k, 0, M[6] * k, M[7] * k, M[8] * k, 0, a.x, a.y + bob, a.z, 1);
            }
            const birdTint = a.preset.id === 'chicken' ? [1, .92, .78, 1] : undefined;
            model.draw(renderer, Matrix4.create(root), tint ? { tint } : birdTint ? { tint: birdTint } : {});
            continue;
        }
        const sz = Math.max(a.body.size, .12), w = sz * .42, hgt = sz * (a.action === 'sleep' || a.action === 'rest' ? .3 : .5);
        const col = tint ?? colour(a.preset);
        renderer.draw(box, place(a, w, hgt, sz), { tint: a.alive ? col : [.25, .2, .2, 1] });
        if (sz > .3) renderer.draw(box, place(a, w * .6, hgt * .6, sz * .3, hgt * .5, sz * .5), { tint: col.map((v, i) => i < 3 ? v * .55 : 1) });
    }
    // labels
    const on = $('#showlabels').checked && !playing;
    let n = 0;
    if (on) for (const a of sim.animals) {
        if (n >= 40) break;
        const d = Math.hypot(a.x - camera.position[0], a.y - camera.position[1], a.z - camera.position[2]);
        if (d > 80 + a.body.size * 15 && a !== selected) continue;
        const p = demo.project([a.x, a.y + Math.max(a.body.size, .12) * .7 + .3, a.z]);
        if (!p) continue;
        const el = pool[n] ??= labels.appendChild(document.createElement('div'));
        el.style.display = '';
        el.style.left = p[0] + 'px'; el.style.top = p[1] + 'px';
        el.style.opacity = Math.max(.35, 1 - d / 220);
        const txt = `<b>${a.name}</b><br><i>${ICON[a.action] ?? ''} ${a.action}${a.phase ? ' · ' + a.phase : ''}</i>`;
        if (el._t !== txt) { el.innerHTML = txt; el._t = txt; }
        n++;
    }
    for (let i = n; i < pool.length; i++) pool[i].style.display = 'none';
    if (playing && player) player.draw(camera);
    const under = camera.worldPosition && terrain.underwater(camera.worldPosition);
    waterScreen.draw(!!under, demo.time, terrain.water.look.under.shallow);
    if (playing && player) daze.draw();
};

// ---- play: walk + shoot in the sandbox; the animals see you, may charge you ----
let lastZone = '', player, menuCamera, health = 1, deadFor = 0, shots = 0;
const daze = new Daze(layer), knock = new Knockdown({ eye: 1.7 });
knock.onblink = () => daze.clear(.3);
const colliders = [
    ...trees.map(t => { const y = ground(t.x, t.z); return { kind: 'cylinder', x: t.x, z: t.z, radius: t.r, bottom: y - 1, top: y + Math.max(1, t.h) }; }),
    ...segments.filter(sg => sg.wall).flatMap(sg => {
        // diagonal fences as 1 m pieces (boxes are axis aligned)
        const l = Math.hypot(sg.bx - sg.ax, sg.bz - sg.az), n = Math.max(1, Math.ceil(l)), out = [], th = sg.wall ? .3 : .08;
        for (let i = 0; i < n; i++) {
            const x0 = sg.ax + (sg.bx - sg.ax) * i / n, z0 = sg.az + (sg.bz - sg.az) * i / n, x1 = sg.ax + (sg.bx - sg.ax) * (i + 1) / n, z1 = sg.az + (sg.bz - sg.az) * (i + 1) / n;
            const y = Math.min(ground(x0, z0), ground(x1, z1));
            out.push({ kind: 'box', min: [Math.min(x0, x1) - th, y - .5, Math.min(z0, z1) - th], max: [Math.max(x0, x1) + th, y + (sg.wall ? 6 : 1.15), Math.max(z0, z1) + th] });
        }
        return out;
    }),
    ...[].map(sg => { const y0 = Math.min(ground(sg.ax, sg.az), ground(sg.bx, sg.bz)), y1 = Math.max(ground(sg.ax, sg.az), ground(sg.bx, sg.bz));
        return { kind: 'box', min: [Math.min(sg.ax, sg.bx) - .08, y0 - .5, Math.min(sg.az, sg.bz) - .08], max: [Math.max(sg.ax, sg.bx) + .08, y1 + 1.15, Math.max(sg.az, sg.bz) + .08] }; }),
];
const height = a => Math.max(.3, a.body.size * (a.preset.medium === 'water' ? .3 : .6));
const cast = nearest(
    (f, t) => castGround((x, z) => ground(x, z), f, t, 1.5, 'ground'),
    (f, t) => {
        let best = null;
        const minX = Math.min(f[0], t[0]) - 5, maxX = Math.max(f[0], t[0]) + 5, minZ = Math.min(f[2], t[2]) - 5, maxZ = Math.max(f[2], t[2]) + 5;
        for (const a of sim.animals) {
            if (a.x < minX || a.x > maxX || a.z < minZ || a.z > maxZ) continue;
            const h = castCylinder(a.x, a.z, Math.max(.12, a.body.size * .25), a.y, a.y + height(a), f, t);
            if (h && (!best || h.t < best.t)) {
                h.target = a; h.surface = 'flesh'; best = h;
                // the wound rides on the animal (its root: position + heading)
                h.carrier = { matrix(out) {
                    const rd = dolls.get(a.id);
                    if (rd) { const b = rd.doll.body, k = 1 / rd.k; out.set([b[0] * k, b[1] * k, b[2] * k, 0, b[4] * k, b[5] * k, b[6] * k, 0, b[8] * k, b[9] * k, b[10] * k, 0, b[12], b[13], b[14], 1]); return out; }
                    const c = Math.cos(a.heading), sn = Math.sin(a.heading); out.set([c, 0, -sn, 0, 0, 1, 0, 0, sn, 0, c, 0, a.x, a.y, a.z, 1]); return out;
                } };
            }
        }
        return best;
    },
    ...trees.map(tr => (f, t) => { const y = ground(tr.x, tr.z), h = castCylinder(tr.x, tr.z, tr.r, y, y + tr.h * .45, f, t); if (h) h.surface = 'wood'; return h; }),
);
async function loadPlayer() {
    const { Player } = await import('@polywar/player');
    const { CHARACTERS } = await import('@polywar/characters');
    const at = [farm[0] - 40, 0, farm[1] + 10];
    at[1] = ground(at[0], at[2]);
    player = new Player(layer, renderer, {
        ground: (x, z) => ground(x, z), colliders: () => colliders, cast,
        character: CHARACTERS['ww2-soldier-us'].url, worldDrawn: () => demo.endOcclusion?.(),
        surface: () => 'dirt', guns: ['kar98k', 'stg-44', 'm1911'],
    }, {
        hit: (bullet, hit) => {
            const a = hit.target;
            if (!a?.preset) return;
            // where it hit counts: head kills, chest bleeds out, legs slow
            const dv = bullet.velocity ?? [0, 0, 0], dl = Math.hypot(dv[0], dv[1], dv[2]) || 1;
            // a rifle round's push (10 g at ~750 m/s) against the body's weight, a little more so small ones tumble
            a.lastHit = { dir: [dv[0] / dl, dv[1] / dl, dv[2] / dl], kick: Math.min(4, 7.5 / a.body.mass * 20) };
            lastZone = `${a.name}: ${sim.shot(a, hit.point, 1, 'you')}${a.alive ? '' : ' · dead'}`;
        },
        exit: stop,
    }, at);
    player.setting.pose = () => knock.active ? knock : undefined;
    await player.ready;
}
async function play() {
    if (!player) { $('#play').textContent = 'loading…'; await loadPlayer(); $('#play').textContent = 'play (walk + shoot)'; }
    playing = true; health = 1;
    document.body.classList.add('playing'); $('#hud').hidden = false;
    sim.entities = [you];
    menuCamera ??= layer.camera;
    layer.camera = new Camera({ near: .1, far: 6000, controllers: [player.controller] });
}
function stop() {
    playing = false; sim.entities = [];
    document.body.classList.remove('playing'); $('#hud').hidden = true;
    if (menuCamera) layer.camera = menuCamera;
}
$('#play').onclick = play;
window.play = play;
// an animal reached you: hurt, pushed, dazed; a heavy charge knocks you down
sim.onstrike = (a, e, hit) => {
    if (!playing || deadFor > 0) return;
    const push = Math.min(12, a.body.mass * (hit.speed + 1.5) / 80 * .12);
    const v = [hit.direction[0] * push, .4 + push * .25, hit.direction[1] * push];
    health = Math.max(0, health - hit.damage * .35);
    daze.hit(Math.min(1, .15 + push / 10));
    player.hit(v, 8 + push * 6);
    const r = layer.camera.rotation;
    if ((push > 3.5 || health <= 0) && knock.hit(Math.min(1, .25 + push / 10), v, r.y, r.x, health <= 0 ? 5 : 0)) player.limp(v);
    if (health <= 0) deadFor = 8;
};
const playTick = dt => {
    const f = player.mover.feet;
    you.x = f[0]; you.y = f[1]; you.z = f[2];
    if (player.shots > shots) { shots = player.shots; sim.emit({ kind: 'gunshot', x: f[0], y: f[1] + 1.6, z: f[2], loud: 900, source: 'you' }); }
    knock.update(dt, layer.camera ? layer.camera.rotation.x - knock.pitch : 0);
    if (player.ragdoll && knock.phase !== 'fall' && knock.phase !== 'down') player.rise();
    daze.blink = knock.blink;
    daze.update(dt);
    if (deadFor > 0 && (deadFor -= dt) <= 0) health = 1;
    else if (deadFor <= 0) health = Math.min(1, health + dt * .01);
    $('#hp b').style.width = health * 100 + '%';
    $('#hint').value = (lastZone ? lastZone + '\n' : '') + 'WASD walk · shift run · mouse fire / aim · R reload · 1-3 guns · Esc back to the sandbox';
};

populate();
const c0 = sim.animals.find(a => a.preset.id === 'cattle') ?? sim.animals[0];
if (c0) demo.look([c0.x + 40, c0.y + 35, c0.z + 50], [c0.x, c0.y, c0.z]);
else demo.look([SIZE * .4, SIZE * .4, SIZE * .5], [0, 0, 0]);
if (c0) spawnAt('dog', c0.x + 20, c0.z + 20);
