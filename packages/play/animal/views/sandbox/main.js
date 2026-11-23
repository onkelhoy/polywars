import '@polywar/viewport';
import { MeshBuilder, upload } from '@papit/game-mesh';
import { Renderer } from '@polywar/renderer';
import { MAPS, Terrain } from '@polywar/terrain';
import { linear } from '@polywar/terrain-material';
import { Animals, PRESETS, STATES, TRAITS, ABILITIES } from '@polywar/animal';

const $ = s => document.querySelector(s);
const demo = $('pw-viewport');
await demo.ready;
const layer = demo.layer;
const renderer = new Renderer(layer);
renderer.light.fogDensity = .0006;
const terrain = new Terrain(layer, { ...MAPS['small island'], seed: 11 });
await terrain.ready;
const SIZE = terrain.options.size;
const box = upload(layer.gl, new MeshBuilder().box([1, 1, 1, 1]).build());

// ---- world for the animals ----
const ui = { hour: 10, rain: 0, season: .4, danger: .7 };
const sunHeight = () => Math.sin((ui.hour - 6) / 12 * Math.PI);
const FOOD = {
    grass: { grassland: 1, savanna: .7, hills: .8, plateau: .6, forest: .3, beach: .1, mountain: .2 },
    omni: { grassland: .7, forest: .8, hills: .6, savanna: .5, beach: .3, river: .4 },
    nectar: { grassland: .8, forest: .6, hills: .5, lake: .4, river: .5 },
    insect: { grassland: .7, forest: .8 },
};
// forest spots = cover / branches
const cover = [];
for (let x = -SIZE / 2; x < SIZE / 2; x += 10) for (let z = -SIZE / 2; z < SIZE / 2; z += 10) if (terrain.biomeAt(x, z) === 'forest') cover.push({ x, y: terrain.groundAt(x, z), z });
const nearestCover = (x, z, r) => {
    let best = null, bd = r * r;
    for (const c of cover) { const d = (c.x - x) ** 2 + (c.z - z) ** 2; if (d < bd) { bd = d; best = c; } }
    return best;
};
const world = {
    height: (x, z) => terrain.groundAt(x, z),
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
    perch: (x, z, r) => { const c = nearestCover(x, z, r); return c && { x: c.x, y: c.y + 7, z: c.z }; },
    inside: (x, z) => Math.abs(x) < SIZE / 2 - 10 && Math.abs(z) < SIZE / 2 - 10,
};
const sim = new Animals(world, { hours: .05 });
window.sim = sim;
const you = { id: 'you', kind: 'human', x: 0, y: 0, z: 0, danger: ui.danger };
sim.entities.push(you);

// ---- where the camera looks (ground under the screen centre) ----
const groundHit = (o, d) => {
    let prev = 0;
    for (let t = 1; t < 4000; t += Math.max(1, t * .01)) {
        const x = o[0] + d[0] * t, y = o[1] + d[1] * t, z = o[2] + d[2] * t;
        const g = Math.max(terrain.groundAt(x, z), terrain.surfaceAt(x, z) ?? -1e9);
        if (y < g) { for (let k = 0; k < 8; k++) { const m = (prev + t) / 2, ym = o[1] + d[1] * m; if (ym < terrain.groundAt(o[0] + d[0] * m, o[2] + d[2] * m)) t = m; else prev = m; } return [o[0] + d[0] * t, 0, o[2] + d[2] * t]; }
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
    const wat = terrain.surfaceAt(x, z), g = terrain.groundAt(x, z);
    if (p.medium === 'water') return wat !== null && wat - g > 3;
    if (wat !== null) return false;
    return true;
};
const spawnAt = (id, x, z) => {
    const p = PRESETS[id];
    // fish / dolphins: find water near; land animals: land near
    for (let i = 0; i < 300; i++) {
        const r = i * 2, a = i * 2.4, px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r;
        if (okFor(p, px, pz)) return sim.spawn(p, px, pz, { owner: id === 'dog' ? 'you' : undefined });
    }
};
const HOW_MANY = { cattle: 3, sheep: 3, pig: 2, horse: 2, deer: 3, wolf: 2, fox: 3, bear: 1, cat: 1, fish: 8, dolphin: 2, shark: 1, crow: 3, midges: 5 };
const populate = () => {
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
for (const id of Object.keys(PRESETS)) {
    const b = Object.assign(document.createElement('button'), { textContent: id, type: 'button' });
    b.onclick = () => { const c = centre(); if (c) spawnAt(id, c[0], c[2]); };
    $('#spawn').append(b);
}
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
bind('danger', v => you.danger = v);

// ---- picking ----
const pick = (cx, cy) => {
    const r = demo.ray(cx, cy);
    if (!r) return null;
    let best = null, bt = Infinity;
    for (const a of sim.animals) {
        const s = Math.max(a.body.size, .3) * .7;
        const px = a.x - r.origin[0], py = a.y + s * .5 - r.origin[1], pz = a.z - r.origin[2];
        const t = px * r.direction[0] + py * r.direction[1] + pz * r.direction[2];
        if (t < 0 || t > bt) continue;
        const d2 = px * px + py * py + pz * pz - t * t;
        const tol = Math.max(s, t * .006);
        if (d2 < tol * tol) { bt = t; best = a; }
    }
    return best;
};
let hover = null, selected = null, down = null;
const canvas = demo;
canvas.addEventListener('pointermove', e => { hover = pick(e.clientX, e.clientY); });
canvas.addEventListener('pointerdown', e => { down = [e.clientX, e.clientY]; });
canvas.addEventListener('pointerup', e => {
    if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 4 || e.button !== 0) return;
    const a = pick(e.clientX, e.clientY), mode = $('#click').value;
    if (mode !== 'select') sim.emit({ kind: 'gunshot', x: you.x, y: you.y + 1.6, z: you.z, loud: 900, source: 'you' });
    if (a && mode === 'shoot') sim.hurt(a, .45, 'you');
    if (a) selected = a;
});
addEventListener('keydown', e => { if (e.key === 'Escape') selected = null; });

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
demo.tick = dt => {
    const c = centre();
    if (c) { you.x = c[0]; you.z = c[2]; you.y = terrain.groundAt(c[0], c[2]); }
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

demo.draw = camera => {
    const sun = sunHeight(), day = Math.max(0, Math.min(1, sun * 3 + .3)), wet = 1 - ui.rain * .45;
    const az = (ui.hour / 24) * Math.PI * 2;
    renderer.light.sunDirection = [Math.cos(az) * .6, Math.max(.05, sun), Math.sin(az) * .6];
    renderer.light.sunStrength = day * wet;
    renderer.light.ambient = (.15 + .45 * day) * (1 - ui.rain * .2);
    const sky = [.62 * day * wet + .03, .72 * day * wet + .04, .82 * day * wet + .08];
    renderer.light.fogColor = sky;
    renderer.begin(camera, [...sky.map(v => Math.pow(v, 1 / 2.2)), 1]);
    terrain.draw(camera, renderer.light, demo.time);
    const tiers = $('#tiers').checked;
    for (const a of sim.animals) {
        const sz = Math.max(a.body.size, .12), w = sz * .42, hgt = sz * (a.action === 'sleep' || a.action === 'rest' ? .3 : .5);
        const tint = tiers ? TIER[a.tier] : a === (selected ?? hover) ? [1, 1, 1, 1] : colour(a.preset);
        renderer.draw(box, place(a, w, hgt, sz), { tint: a.alive ? tint : [.25, .2, .2, 1] });
        if (sz > .3) renderer.draw(box, place(a, w * .6, hgt * .6, sz * .3, hgt * .5, sz * .5), { tint: tint.map((v, i) => i < 3 ? v * .55 : 1) });
    }
    // you
    m.set([.5, 0, 0, 0, 0, 1.8, 0, 0, 0, 0, .5, 0, you.x, you.y + .9, you.z, 1]);
    renderer.draw(box, m, { tint: [1, .85, .1, 1], unlit: true });
    // labels
    const on = $('#showlabels').checked;
    let n = 0;
    if (on) for (const a of sim.animals) {
        if (n >= 160) break;
        const d = Math.hypot(a.x - camera.position[0], a.y - camera.position[1], a.z - camera.position[2]);
        if (d > 160 + a.body.size * 40 && a !== selected) continue;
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
};

populate();
const c0 = sim.animals.find(a => a.preset.id === 'cattle') ?? sim.animals[0];
if (c0) demo.look([c0.x + 40, c0.y + 35, c0.z + 50], [c0.x, c0.y, c0.z]);
else demo.look([SIZE * .4, SIZE * .4, SIZE * .5], [0, 0, 0]);
if (c0) spawnAt('dog', c0.x + 20, c0.z + 20);
