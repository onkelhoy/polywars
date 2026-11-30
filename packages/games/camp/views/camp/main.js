import { campWeather } from './weather.js';
import { campAmbience } from './ambience.js';
import '@polywar/viewport';
import { Camera } from '@papit/game-engine';
import { Renderer, Model } from '@polywar/renderer';
import { Matrix4 } from '@papit/matrix';
import { GUNS } from '@polywar/weapons';
import { armory } from './armory.js';
import { surroundings } from './surroundings.js';
import { trees } from './trees.js';
import { tankTracks } from './tracks.js';
import { Player, WeaponEditor } from '@polywar/player';
import { Optic } from '@polywar/viewmodel';
import { CHARACTERS } from '@polywar/characters';
const CHARACTER = 'polywar.character';
const characterId = localStorage.getItem(CHARACTER) ?? 'ww2-soldier-us';
import { RigidBody, Box } from '@papit/rigidbody';
import { TrainingCamp, buttonAt } from '@polywar/training-camp';
import { Vehicles, Dust, Exhaust, SteeringHands } from '@polywar/vehicle';
import { nearest } from '@polywar/ballistics';
import { EngineSound, ENGINES, TankSound, TANK_SOUND } from '@polywar/vehicle-audio';
import { CloseDark } from '@polywar/close-dark';
import '@polywar/gun-menu';
import { thumbnail } from '@polywar/renderer';
import { Grass } from '@polywar/grass';
import { TerrainMaterial, coverMap, BIOMES } from '@polywar/terrain-material';
import { Craters } from '@polywar/craters';
import { MeshBuilder, upload } from '@papit/game-mesh';
import { aimLines } from './aimline.js';
import { cans as canSetup } from './cans.js';
import { Lights, Glow } from '@polywar/light';
import { grenades } from './grenades.js';
import { vehicleDamage } from './wrecks.js';
import { campDestruction } from './destruction.js';
import { tankGun, GUN } from './tank.js';
import { insignia } from './insignia.js';
import { ladders } from './ladder.js';
import { planes as planeSetup } from './plane.js';
import { bombs as bombSetup } from './bombs.js';
import { houses as houseSetup } from './houses.js';
import { Debris } from '@polywar/debris';
import { campHealth } from './health.js';
import { Shadows } from '@polywar/shadows';
import { Scatter } from '@polywar/scatter';

const $ = s => document.querySelector(s);
const demo = $('pw-viewport');
await demo.ready;
const gl = demo.gl, layer = demo.layer, renderer = new Renderer(layer);
// height fog (@polywar/fog): thicker in the low ground, thins going up; tune live: renderer.light.fog*
renderer.light.fogDensity = .0009;
renderer.light.fogFalloff = .015;
renderer.light.fogBase = 0;
window.renderer = renderer;
// toon sun shadows (@polywar/shadows): sharp near, coarser further, gone by 45 m; tune live: shadows.*
const shadows = new Shadows(gl);
renderer.light.shadow = shadows;
window.shadows = shadows;
renderer.light.fogColor = [.62, .72, .84];
const SKY = [.62, .72, .84, 1];

const range = await TrainingCamp.load();
const model = await Model.load(gl, range.model), identity = Matrix4.create();
// the model's `Ground` and its earth (berms, earth banks / roofs) are drawn once, by the terrain material (its grass
// ground from a cover map), not by the model's own shader
// convention: a node with "earth" in its name is ground (painted like the terrain)
const EARTH = name => name === 'Ground' || /earth/i.test(name);
const NO_TERRAIN = { skip: model.gltf.nodes.map(n => n.name ?? '').filter(EARTH) };
window.range = range;
window.campModel = model;
// placed bombers (asset empties still baked as props until the next camp bake: ASSET_VEHICLES has them now) fly
{
    const BOMBER = 'assets/models/vehicles/ww2-bomber/model', list = range.data.props?.[BOMBER];
    // parked nose out, on the apron in front of its hangar (its wings don't fit through the door)
    // its baked solid box goes too (the flying bomber sat inside it: woken, the physics shot it out of the box into the sky)
    if (list) { range.removeSolids(s => /^Bomber/.test(s.name)); delete range.data.props[BOMBER]; range.data.vehicles = [...(range.data.vehicles ?? []), ...list.map(([x, y, z, yaw], i) => { const a = yaw - Math.PI / 2, fx = x - Math.sin(a) * 45, fz = z - Math.cos(a) * 45; return { name: `Bomber ${i}`, kind: 'ww2-bomber', at: [fx, range.ground(fx, fz), fz], yaw: a }; })]; }
}
// ---- props (range.json `props`): each model loaded once, all copies instanced (@polywar/scatter) ----
const props = new Scatter(renderer, (name, lod) => lod ? undefined : range.propUrl(name), { lods: [], distance: { prop: 2500 }, fade: .05, surface: { bands: 0, soft: 0 } });
// decor vehicles (parked trucks, guns: `assets/models/vehicles/*` props): own scatter with low poly lods (lod.py .3 / .1) from 50 / 150 m
const DECOR = b => b.model.includes('/vehicles/');
const decor = new Scatter(renderer, (name, lod) => lod ? `/${name}.lod${lod}.glb` : range.propUrl(name), { lods: [.02, .06], distance: { prop: 2500 }, fade: .05, surface: { bands: 0, soft: 0 } });
await props.place(range.propBatches().filter(b => !DECOR(b)));
await decor.place(range.propBatches().filter(DECOR));
window.props = props;
window.decor = decor;
// rigged props (tanks): a few, drawn one by one in rest pose
const rigged = await Promise.all(range.riggedProps().map(async ([url, at]) => [await Model.load(gl, url), at.map(m => Matrix4.create(m))]));
// a hamlet to walk into (camp/houses.js): its walls / doors join the camp's colliders
const hamlet = await houseSetup({ gl, renderer, ground: range.ground });
window.hamlet = hamlet;
/** your health (camp/health.js), made once the grenades exist */
let hurt, forest;
const colliders = (x, z) => { const a = range.colliders(x, z), b = hamlet.colliders(x, z); return b.length ? [...a, ...b] : a; };
/** the range model (no terrain) and its props */
const drawWorld = view => {
    model.draw(renderer, identity, {}, NO_TERRAIN);
    props.draw(view, performance.now() / 1000);
    decor.draw(view, performance.now() / 1000);
    forest?.draw(view, performance.now() / 1000);
    for (const [m, at] of rigged) for (const a of at) m.draw(renderer, a);
    wreck?.draw();
    tins?.draw();
    aims?.draw();
    hamlet.draw();
};
// breakable towers / fences (camp/destruction.js), made once the player's world exists
let wreck, harm;

// ---- lamps: a point light per bulb (range.json `lights`); ?night dims the sun to see them ----
renderer.lights = new Lights();
const glow = new Glow(layer);
for (const l of range.data.lights ?? []) renderer.lights.add({ ...l });
// ?night = hour 23 in the weather (camp/weather.js)

// ---- grass (@polywar/grass) by range.json zones: none wins over short over tall; planted round the camera ----
// ground map (assets/maps/camp-ground.png, painted; tools/ground-map.mjs baked it from the old zones): R grass density, G height, B fog
const groundMap = await (async () => {
    const meta = await (await fetch('/assets/maps/camp-ground.json')).json();
    const img = await createImageBitmap(await (await fetch('/assets/maps/camp-ground.png')).blob());
    const cv = new OffscreenCanvas(img.width, img.height), cx = cv.getContext('2d');
    cx.drawImage(img, 0, 0);
    const px = cx.getImageData(0, 0, img.width, img.height).data, w = img.width, h = img.height;
    const sx = w / (meta.max[0] - meta.min[0]), sz = h / (meta.max[1] - meta.min[1]);
    return (x, z) => {
        const i = Math.floor((x - meta.min[0]) * sx), j = Math.floor((z - meta.min[1]) * sz);
        if (i < 0 || j < 0 || i >= w || j >= h) return [1, 1, 0];
        const k = (j * w + i) * 4; return [px[k] / 255, px[k + 1] / 255, px[k + 2] / 255];
    };
})();
const bare = (x, z) => groundMap(x, z)[0] < .05;
const NONE = { density: 0, height: 0, dry: 0, flowers: 0 }, TALL = { density: 1, height: 1, dry: 0, flowers: 0 };
const growAt = (x, z) => { const [d, hgt] = groundMap(x, z); return { density: d, height: hgt, dry: 0, flowers: 0 }; };
// the look: exactly the grass view's (saved from it: assets/grass/range.json)
const grassLook = await (await fetch('/assets/grass/range.json')).json();
const grass = new Grass(layer, grassLook);
// everywhere on the ground (hills, banks too), tall by default; not under solids (buildings, sandbags, floors)
// earth on a roof (a bunker's turf): a solid just under the ground; `none` zones there mean the room under it, not the roof
const roofed = (x, z) => { const y = range.ground(x, z); return range.colliders(x, z).some(b => x >= b.min[0] && x <= b.max[0] && z >= b.min[2] && z <= b.max[2] && b.max[1] <= y + .05 && b.max[1] > y - 1.5 && b.max[1] > .5); };
const covered = (x, z) => { const y = range.ground(x, z); return range.colliders(x, z).some(b => x >= b.min[0] && x <= b.max[0] && z >= b.min[2] && z <= b.max[2] && b.max[1] > y - .1 && b.min[1] < y + 1); };
// the ground: the model's earth parts with the terrain material, grassy all over (edge -1) in the grass look's colours
const earth = model.parts.filter(p => EARTH(p.name));
// ---- craters (@polywar/craters): the ground's earth (range.json `ground`) drawn as tiles, re-meshed where a blast dug ----
// the model's own ground parts are not drawn (the tiles are them); other earth (a roof's turf as a solid) still is
const GROUND_PART = n => n === 'Ground' || n.startsWith('Berm earth') || n.startsWith('Bunker earth bank');
const earthKept = earth.filter(p => !GROUND_PART(p.name));
const craters = new Craters(range.data.ground);
range.dent = (x, z, y) => craters.dent(x, z, y);
window.craters = craters;
const tiles = new Map();
const SCORCH = BIOMES.indexOf('mountain');
function retile(list) {
    for (const t of list) {
        const old = tiles.get(t.key);
        old?.grass?.destroy(); old?.scorch?.destroy();
        tiles.set(t.key, {
            grass: t.grass.positions.length ? upload(gl, t.grass) : null,
            scorch: t.scorch.positions.length ? upload(gl, t.scorch) : null,
        });
    }
}
retile(craters.tiles());
const IDENTITY = Matrix4.create();
// land round the camp out to the mountains (views/camp/surroundings.js)
const around = (() => { const g = range.data.ground.flat(), xs = g.map(p => p[0]), zs = g.map(p => p[2]);
    return surroundings(gl, [Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs)], (x, z) => range.ground(x, z)); })();
// trees round it (views/camp/trees.js): not on solids
forest = new URLSearchParams(location.search).has('notrees') ? undefined
    : await trees(renderer, around, (x, z) => range.colliders(x, z).some(b => x >= b.min[0] - 3 && x <= b.max[0] + 3 && z >= b.min[2] - 3 && z <= b.max[2] + 3));
window.forest = forest;
function drawEarth() {
    around.draw(ground);
    for (const p of earthKept) ground.drawPart(p.mesh, p.matrix);
    for (const t of tiles.values()) {
        if (t.grass) ground.drawPart(t.grass, IDENTITY);
        if (t.scorch) ground.drawPart(t.scorch, IDENTITY, SCORCH, 1);
    }
}
const ground = new TerrainMaterial(layer, {
    colors: { grassland: grassLook.color },
    grass: { color: grassLook.color, dry: grassLook.dry, patches: grassLook.patches, blend: 1, darken: .8, edge: -1 },
    paint: { edge: 0, size: 30, washes: .001, rim: 0, warmth: 0, grain: 0, pixel: grassLook.size[0] / 24 },
    flat: true, variation: 0, bands: grassLook.bands ?? 3, lighting: grassLook.lighting ?? { wrap: 0, steepness: 1 },
});
window.ground = ground;
let bake = true;
{
    const xs = range.data.ground.flat().map(p => p[0]), zs = range.data.ground.flat().map(p => p[2]);
    const lo = [Math.min(...xs), Math.min(...zs)], hi = [Math.max(...xs), Math.max(...zs)];
    // the cover map (origin centred): the ground is grassy all over (edge -1), so a coarse one; the tufts keep the
    // exact zones (none wins over short over tall, not under solids)
    const size = 2 * Math.max(...lo.map(Math.abs), ...hi.map(Math.abs)) + 2;
    ground.cover(coverMap(size, 64, (x, z, out) => { out.density = 1; }));
    grass.plant({
        area: { x: lo[0], z: lo[1], width: hi[0] - lo[0], depth: hi[1] - lo[1] },
        height: (x, z) => range.ground(x, z),
        grow: (x, z) => craters.inside(x, z) || (bare(x, z) && !roofed(x, z)) || covered(x, z) ? NONE : bare(x, z) ? TALL : growAt(x, z),
        window: 215,
    });
}
function drawGrass(camera) {
    const e = camera.worldPosition;
    if (!e) return;
    grass.follow(e[0] ?? e.x, e[2] ?? e.z);
    if (bake) {
        const a = ground.bakeAlbedo(ground.coverData.size, 2048, drawEarth, renderer.light);
        if (a) { grass.ground(a); bake = false; }
    }
    if (!ground.useGround(camera, renderer.light)) return;
    // the earth: pushed back in depth steps, so roads / pads lying on it win (no z-fight)
    gl.enable(gl.POLYGON_OFFSET_FILL);
    gl.polygonOffset(2, 8);
    drawEarth();
    gl.disable(gl.POLYGON_OFFSET_FILL);
    renderer.reset();
}
// the tufts: after the SSAO pass (no AO on grass; depth is back on the canvas), and in the gun scope's picture
function drawTufts(camera) {
    const e = camera.worldPosition;
    if (!e) return;
    grass.draw(camera, renderer.light, performance.now() / 1000);
    renderer.reset();
}
window.grass = grass;

// cars share one world (they hit each other); bullets hit them too
const fleet = new Vehicles({ ground: range.ground, solids: range.colliders });
// tents' canvas too (wreck: set up later)
let tins;
const shots = nearest(range.cast, fleet.cast, (from, to) => wreck?.cast(from, to) ?? null, hamlet.cast, (from, to) => tins?.cast(from, to) ?? null);
const closeDark = new CloseDark(layer);
window.closeDark = closeDark;
window.fleet = fleet;
let lastHit = '';
const gunIds = new URLSearchParams(location.search).get('guns')?.split(',') ?? Object.keys(GUNS);
const player = new Player(layer, renderer, {
    ground: range.ground, colliders, cast: shots, surface: range.surface,
    scene: view => { drawWorld(view); drawStands(); drawGrass(view); drawTufts(view); },
    character: CHARACTERS[characterId]?.url ?? CHARACTERS['ww2-soldier-us'].url,
    worldDrawn: () => { demo.endOcclusion(); drawTufts(layer.camera); weather.drawAfter(layer.camera); drawGlass(); drawAir(layer.camera); },
    // ?guns=kar98k,svt-40@scope-3 for another loadout; the first ones go on the cases
    guns: gunIds,
}, {
    hit: (bullet, hit) => {
        if (tins?.hit(bullet, hit)) return;
        if (hamlet.hit(bullet, hit)) return;
        // steel plates ring
        if (hit.target && hit.surface === 'metal') player.feel.audio.target('steel', hit.point);
        wreck?.hit(bullet, hit);
        harm?.hit(bullet, hit);
        if (!hit.target) return;
        $('#marker').classList.add('on');
        requestAnimationFrame(() => requestAnimationFrame(() => $('#marker').classList.remove('on')));
        lastHit = `${hit.target.name} · ${bullet.travelled.toFixed(0)} m`;
    },
    exit: () => { if (!tuner?.open && !menuOpen) document.body.classList.remove('playing'); },
}, range.spawn);
window.player = player;
hamlet.debris = new Debris({ world: player.feel.world, ground: range.ground, cap: 160, life: 90 });
// panic slider: below 0 = live stress, else forced (reload fumbles, tremor)
$('#panic').oninput = e => { const v = +e.target.value; player.stressOverride = v < 0 ? undefined : v; $('#panicOut').value = v < 0 ? 'live' : v.toFixed(2); };
let tuner, menuOpen = false;
// cases bounce off every box (the player steps its own world)
for (const s of range.solids)
{
    const at = s.min.map((v, k) => (v + s.max[k]) / 2), size = s.min.map((v, k) => Math.max(.02, s.max[k] - v));
    player.feel.world.add(new RigidBody({ shape: new Box(...size), position: { x: at[0], y: at[1], z: at[2] } }));
}
await player.ready;
// tin cans on a plank by the spawn (window.tins.reset() stands them up)
tins = canSetup({ gl, renderer, world: player.feel.world, ground: range.ground, at: [range.spawn[0] - 5, 0, range.spawn[2] - 9], audio: player.feel.audio });
window.tins = tins;
// ---- aim tuning (T): the player's panel ----
tuner = new WeaponEditor(player, document.body, { active: () => document.body.classList.contains('playing') });

// ---- a gun over each case: turning slowly, muzzle along the case; F takes it ----
const stands = range.stands.map(s => ({ ...s, gun: -1 }));
// a picked gun per case, the rest on the armory racks (views/camp/armory.js)
armory(player, stands, gunIds.map(g => g.split('@')[0]));
const matrix = Matrix4.create();
function drawStands() {
    const t = performance.now() / 1000;
    for (const s of stands)
    {
        if (s.gun < 0 || player.loose.has(s.gun) || s.gun === player.current && document.body.classList.contains('playing')) continue;
        const m = player.carried[s.gun].model, c = m.center, a = Math.sin(t * .6 + s.at[0]) * .4 - Math.PI / 2;
        const cos = Math.cos(a), sin = Math.sin(a);
        // rotation about y, then lift so the gun floats a hand over the lid
        const at = [s.at[0], s.at[1] + m.size[1] / 2 + .12 + Math.sin(t * 1.5 + s.at[0]) * .02, s.at[2]];
        matrix.set([cos, 0, -sin, 0, 0, 1, 0, 0, sin, 0, cos, 0,
            at[0] - (cos * c[0] + sin * c[2]), at[1] - c[1], at[2] - (-sin * c[0] + cos * c[2]), 1]);
        m.draw(renderer, matrix);
    }
}
let near = -1, button;
// the put-down gun within reach (F takes it back)
addEventListener('keydown', e => {
    if (e.key.toLowerCase() !== 'f' || !document.body.classList.contains('playing')) return;
    // F does what the prompt says (set with it each frame)
    fAction?.();
});
let fAction;

// ---- optics: binoculars on the desks (F takes them, G raises them: shaky), spotting scopes in the nests (F: steady) ----
let nearOptic, binoculars = false, binocularNode, binocularFrom;
const hidden = Matrix4.create([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, -1000, 0, 1]);
function useOptic(o) {
    if (o.kind === 'binoculars') { binoculars = true; binocularNode = o.name; binocularFrom = Matrix4.create([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -o.at[0], -o.at[1], -o.at[2], 1]); model.move(o.name, hidden); return; }
    player.lookThrough(new Optic({ zoom: o.zoom, handheld: false }), o.eye);
    $('#optic').className = 'scope';
}
addEventListener('keydown', e => {
    if (e.key.toLowerCase() !== 'h' || !binoculars || !document.body.classList.contains('playing')) return;
    const on = !player.looking;
    player.lookThrough(on ? new Optic({ zoom: 7, handheld: true }) : undefined);
    if (on) $('#optic').className = 'binoculars';
});

// the tank gunner's sight: 1.5x .. 6x (wheel), a WW2 style reticle (centre chevron, range ticks, side stadia)
const sight = { zoom: 3 };
const reticle = Object.assign(document.createElement('div'), { id: 'reticle' });
reticle.style.cssText = 'position:fixed;inset:0;pointer-events:none;display:none;background:radial-gradient(circle at 50% 50%, transparent 0 40vh, #000e 46vh)';
reticle.innerHTML = '<svg viewBox="-100 -100 200 200" style="position:absolute;left:50%;top:50%;width:80vh;height:80vh;transform:translate(-50%,-50%)" fill="none" stroke="#111" stroke-width=".8"><path d="M-6 6 L0 0 L6 6"/><path d="M0 4 V40"/>' + [10, 18, 26, 34].map(y => `<path d="M-3 ${y + 4} H3"/>`).join('') + [-1, 1].map(s => [16, 28, 40, 52].map(x => `<path d="M${s * x - 2} 6 L${s * x} 0 L${s * x + 2} 6"/>`).join('')).join('') + '<path d="M-90 0 H-60 M60 0 H90"/></svg>';
document.body.appendChild(reticle);
addEventListener('wheel', e => { if (driving?.spec.kind === 'tank' && seatCam) sight.zoom = Math.max(1.5, Math.min(6, sight.zoom * Math.exp(-e.deltaY * .002))); }, { passive: true });
addEventListener('keydown', e => { if (e.key.toLowerCase() === 'r' && driving?.spec.kind === 'tank') gun?.swap(); });
// the mouse wheel zooms binoculars / spotting scopes (2x .. 25x)
let optic;
const look = player.lookThrough.bind(player);
player.lookThrough = (o, eye) => { optic = o; look(o, eye); };
addEventListener('wheel', e => {
    if (!optic) return;
    optic.setting.zoom = Math.max(2, Math.min(25, optic.setting.zoom * Math.exp(-e.deltaY * .002)));
}, { passive: true });

// ---- lane targets: slide, the drawn carrier + target and the marks on it come along ----
let lastSlide = performance.now();
function slideLanes() {
    const now = performance.now(), dt = Math.min(.1, (now - lastSlide) / 1000);
    lastSlide = now;
    for (const { lane, dz, box } of range.slide(dt))
    {
        const at = Matrix4.create([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, -lane.offset, 1]);
        for (const name of lane.names) model.move(name, at);
        if (box) player.impacts.shift(box.min, box.max, [0, 0, dz]);
    }
}

// ---- gun menu (Tab): every gun as a card with its side view, click to take it ----
await renderer.ready;
const gunMenu = $('pw-gun-menu');
// posed at rest (weapon.json `animation.rest`, else the first clip's frame 0): bind pose shows clips / mags off the gun
gunMenu.items = player.carried.map(c => {
    const rest = c.weapon?.animation?.rest, clip = rest && c.model.animation(rest) ? rest : c.model.animations?.[0]?.name;
    if (clip) c.model.pose(clip, 0, false);
    return { id: c.gun.spec.model, name: c.gun.spec.name, kind: c.gun.spec.kind, image: thumbnail(renderer, c.model) };
});
function showMenu(on) {
    menuOpen = on;
    gunMenu.classList.toggle('open', on);
    if (on) { gunMenu.current = player.current; gunMenu.filter = ''; document.exitPointerLock(); requestAnimationFrame(() => gunMenu.focusFilter()); }
    else player.input?.lock();
}
gunMenu.addEventListener('pick', e => { player.select(e.detail.index); showMenu(false); });
addEventListener('keydown', e => {
    if (!document.body.classList.contains('playing')) return;
    if (e.key === 'Tab') { e.preventDefault(); showMenu(!menuOpen); }
    else if (e.key === 'Escape' && menuOpen) showMenu(false);
});
document.addEventListener('pointerlockchange', () => { if (document.pointerLockElement && menuOpen) showMenu(false); });

// ---- menu ----
// ---- ambient occlusion: a setting kept in the browser (every playable view shares it) ----
const AO = 'polywar.ssao';
demo.ssao = localStorage.getItem(AO) !== 'off';
$('#ao').checked = demo.ssao;
$('#ao').onchange = e => { demo.ssao = e.target.checked; localStorage.setItem(AO, demo.ssao ? 'on' : 'off'); };
// painterly brush strokes over the world (the viewport's pass; grass tufts, glass and hands after it stay crisp)
const PAINT = 'polywar.paint';
demo.paint = localStorage.getItem(PAINT) === 'on';
$('#paint').checked = demo.paint;
$('#paint').onchange = e => { demo.paint = e.target.checked; localStorage.setItem(PAINT, demo.paint ? 'on' : 'off'); };
$('#paintAmount').oninput = e => { if (demo.painterly) demo.painterly.options.amount = +e.target.value; };
$('#character').innerHTML = Object.entries(CHARACTERS).map(([id, c]) => `<option value="${id}">${c.name}</option>`).join('');
$('#character').value = CHARACTERS[characterId] ? characterId : 'ww2-soldier-us';
$('#character').onchange = e => { localStorage.setItem(CHARACTER, e.target.value); void player.setCharacter(CHARACTERS[e.target.value].url); };
$('#body').onchange = e => { player.showBody = e.target.checked; };
$('#clear').onclick = () => { player.impacts.clear(); player.feel.debris.clear(); };
$('#play').onclick = () => {
    document.body.classList.add('playing');
    layer.camera = new Camera({ near: .25, far: 3000, controllers: [player.controller] });
};
demo.look([range.spawn[0] - 6, 3.5, range.spawn[2] + 1], [range.spawn[0], 1, -30]);

// ---- loop ----
demo.tick = () => {
    if (!document.body.classList.contains('playing')) return;
    tuner.update();
    const g = player.gun, m = player.mover, c = player.held, f = m.feet;
    const camera = layer.camera, fov = 2 * Math.atan(Math.tan(camera.fov / 2) / camera.zoom);
    const gap = Math.tan(player.spread) / Math.tan(fov / 2) * layer.element.clientHeight / 2;
    $('#cross').style.setProperty('--gap', `${Math.max(4, gap).toFixed(1)}px`);
    $('#cross').style.opacity = String(1 - g.aimed);
    slideLanes();
    // the spotting scope's ring blends in as the eye reaches the eyepiece
    $('#optic').style.opacity = String(player.opticBlend);
    if (!player.opticBlend && !player.looking) $('#optic').className = '';
    const i = range.standNear(f[0], f[2]);
    near = i >= 0 && stands[i].gun >= 0 && stands[i].gun !== player.current ? i : -1;
    const w = camera.worldMatrix;
    button = buttonAt(range.data, [w[12], w[13], w[14]], [-w[8], -w[9], -w[10]]);
    const lane = button && range.lanes.of(button.lane);
    nearOptic = (range.data.optics ?? []).find(o => (o.kind === 'fixed' || !binoculars) && Math.hypot(o.at[0] - f[0], o.at[2] - f[2]) < 1.4);
    // the first that applies: its prompt is shown, F runs its action (the two never disagree)
    const loose = player.nearLoose(), b = button, o = nearOptic, st = near;
    const [text, action] = player.looking ? [$('#optic').className === 'binoculars' ? 'G  lower the binoculars · wheel zoom' : 'F  step back · wheel zoom', () => player.lookThrough()]
        : b ? [`F  target ${b.dir < 0 ? 'nearer' : 'further'} (lane ${b.lane}, at ${range.lanes.stops[lane?.stop ?? 0]} m)`, () => range.lanes.press(b.lane, b.dir)]
        : loose >= 0 ? [`F  take ${player.carried[loose].gun.spec.name}${player.down ? '' : ' (swap)'}`, () => player.pickUp(loose)]
        : o ? [o.kind === 'fixed' ? 'F  look through the spotting scope' : 'F  take the binoculars', () => useOptic(o)]
        : binoculars ? ['G  look through the binoculars', undefined]
        : st >= 0 ? [`F  take ${player.carried[stands[st].gun].gun.spec.name}`, () => player.select(stands[st].gun)] : ['', undefined];
    $('#prompt').value = text;
    fAction = action;
    $('#ammo').value = `${g.spec.name}\n${g.reloading > 0 ? 'reloading…' : `${g.rounds} / ${g.spec.magazine}`}${c.scope && g.aimed > .5 ? `\n${c.scope.zoom.toFixed(1)}×` : ''}`;
    $('#state').value = `shots ${player.shots} · hits ${player.hits}\n${lastHit}${player.stress.value > .05 || player.stressOverride !== undefined ? `\nstress ${(player.stressOverride ?? player.stress.value).toFixed(2)}${player.stress.panic ? ' PANIC' : ''}` : ''}`;
};
demo.draw = camera => {
    // binoculars in the hands while raised (hidden otherwise)
    if (binocularNode) { const m = player.binocularsAt(camera); model.move(binocularNode, m ? m.multiply(binocularFrom) : hidden); }
    renderer.begin(camera, SKY);
    drawWorld(camera);
    drawStands();
   
    if (document.body.classList.contains('playing')) player.draw(camera);
    else { player.impacts.draw(camera); renderer.reset(); }
};

// ---- vehicles: parked jeeps, E in / out, W / S, A / D, Space handbrake, V seat / chase cam ----
// bike: lighter, revs higher, 4 gears
const BIKE = { accel: 4.5, gears: [.25, .45, .7, 1], pull: [1.8, 1.3, 1, .75], idle: 900, redline: 5200, steer: 30, steerFade: 4 };
// tank: 30 t, slow to pull away, 4 gears, a low revving diesel; stiff, well damped suspension (the hull pitches a little)
const TANK = { accel: 2.2, gears: [.22, .45, .72, 1], pull: [1.7, 1.25, 1, .8], idle: 500, redline: 2600, travel: .38, frequency: 1, damping: .32, grip: 1.3, brake: 5, reverse: 3, centre: .5, antiRoll: .3, roll: 1, shiftTime: .9 };
// fighter on its wheels: soft long legs, free rolling (the prop pulls it), a steerable tail wheel, gentle brakes
const PLANE = { travel: .3, frequency: 1.4, damping: .45, grip: 1, brake: 3.5, steer: 30, steerFade: 8, freeRoll: .005, roll: .6, antiRoll: 0 };
// every vehicle comes from the camp layout (range.json `vehicles`: jeeps, bikes, the tank, fighters)
// ?fast: quick test loads: no tank / planes / bomber, explosions without their effects (damage still lands)
const FAST = new URLSearchParams(location.search).has('fast') || localStorage.getItem('camp.dev') === '1';
window.DEV = FAST;
{ const box = document.getElementById('dev'); if (box) { box.checked = FAST; box.onchange = () => { localStorage.setItem('camp.dev', box.checked ? '1' : '0'); location.reload(); }; } }
const VEHICLES = (range.data.vehicles ?? []).filter(v => !FAST || !/fighter|bomber|planes\//.test(v.kind));
const SETTINGS = { bike: BIKE, tank: TANK, plane: PLANE };
const cars = await Promise.all(VEHICLES.map(async v => {
    const base = `/assets/models/vehicles/${v.kind}/`;
    const spec = await (await fetch(base + 'vehicle.json')).json();
    const car = fleet.add({ spec, ...(SETTINGS[spec.kind] ?? {}) }, v.at, v.yaw);
    const hands = spec.steeringWheel && new SteeringHands(spec.steeringWheel);
    return { car, spec, hands, model: await Model.load(gl, base + spec.model), awake: 0, engine: undefined };
}));
let driving, seatCam = true, nearCar;
// exhaust puffs while the engine runs, a little dust only when the tyres slide (coloured by the ground); both drawn by
// @polywar/smoke (the grenades' smoke)
const DUST_LAYER = { count: 1, shape: 'sphere', radius: .1, direction: [0, 1, 0], spread: .4, speed: [0, .2], life: [1, 1], size: [.3, .3], grow: 2, drag: 2, lift: .1, swirl: .4, stretch: .06, colour: [.5, .42, .32], bright: .7, dim: .4 };
const dustPuff = { layers: [DUST_LAYER] };
const DUST = { dirt: [.5, .42, .32], stone: [.6, .58, .54], wood: undefined, metal: undefined };
const puffOut = (at, v, puff) => {
    DUST_LAYER.life[0] = DUST_LAYER.life[1] = puff.life; DUST_LAYER.size[0] = puff.size * .6; DUST_LAYER.size[1] = puff.size * 1.4;
    DUST_LAYER.grow = puff.grow * 2; DUST_LAYER.drag = puff.drag;
    DUST_LAYER.delay = [puff.delay ?? 0, puff.delay ?? 0];
    // far away the trail reads bigger and lasts longer (a car seen driving in the distance)
    const e = layer.camera.worldPosition, far = e ? Math.min(2.5, 1 + Math.max(0, Math.hypot(at[0] - (e.x ?? e[0]), at[2] - (e.z ?? e[2])) - 25) / 60) : 1;
    DUST_LAYER.size[0] *= far; DUST_LAYER.size[1] *= far; DUST_LAYER.life[0] = DUST_LAYER.life[1] = puff.life * Math.sqrt(far);
    nades.smoke.burst(dustPuff, at, { velocity: [v[0], v[1], v[2]], colour: puff.colour, opacity: puff.opacity ?? 1 });
};
const exhaust = new Exhaust({ emit: puffOut });
window.exhaust = exhaust;
// wheel dust by the ground: dry dirt throws brownish dust, stone / gravel thin grey, grass hardly any; see-through (dither)
const DUST_GROUND = {
    dirt: { colour: [.5, .42, .32], amount: 1, opacity: .55, dry: .85 },
    stone: { colour: [.6, .59, .57], amount: .6, opacity: .4, dry: .6 },
    grass: { colour: [.5, .41, .3], amount: .3, opacity: .4, dry: .3 },
};
const dust = new Dust({
    rate: 4,
    emit: (at, v, puff) => {
        // stays a bit closer to the wheel than the default; size / life come from how dry the ground is
        v[0] *= .7; v[1] *= .7; v[2] *= .7;
        puffOut(at, v, puff);
    },
    ground: (x, z) => {
        const s = range.surface([x, range.ground(x, z) + .05, z]);
        if (s === 'wood' || s === 'metal') return undefined;
        if (s === 'stone') return DUST_GROUND.stone;
        // grass grows everywhere but the 'none' zones (lanes, yards): those are the bare dirt
        return bare(x, z) ? DUST_GROUND.dirt : DUST_GROUND.grass;
    },
});
window.dust = dust;
window.cars = cars;
for (const c of cars) c.car.oncrash = (speed, impact) => { harm?.crash(c, impact); thrown(c, speed, impact); };
const chase = { yaw: 0, pos: [0, 0, 0], look: [0, 0] };
/** the tank gun (set up after the grenades: it uses their explosions) */
let gun;
/** the fighters (set up after the grenades: smoke for the vapour) */
let planes;
/** bombers' bombs (bombs.js) */
let bombing;
const carMatrix = Matrix4.create();
const stars = insignia({ gl, renderer });
// a ladder up a lookout platform, 8 m right of the spawn (6.7)
const climb = ladders({ gl, renderer, range, player, at: [range.spawn[0] + 8, 0, range.spawn[2] - 4] });
window.climb = climb;
const forward = c => { const f = c.toWorld([0, 0, -1], undefined, 0); return Math.atan2(-f[0], -f[2]); };
// the player stands in the driven car: two cylinders per car for the mover (front / back half)
const baseColliders = colliders;
const withCars = (x, z) => {
    const list = baseColliders(x, z);
    const extra = cars.filter(c => c !== driving).flatMap(({ car }) => {
        const p = car.body.position, f = car.toWorld([0, 0, -1], undefined, 0);
        if (Math.hypot(p.x - x, p.z - z) > 8) return [];
        if (car.spec.kind === 'tank') return [-1.9, 0, 1.9].map(d => ({ kind: 'cylinder', x: p.x + f[0] * d, z: p.z + f[2] * d, radius: 1.45, bottom: p.y - 1, top: p.y + 2 }));
        const bike = car.spec.kind === 'bike', r = bike ? .35 : .85, d = bike ? .6 : .85;
        return [-d, d].map(d => ({ kind: 'cylinder', x: p.x + f[0] * d, z: p.z + f[2] * d, radius: r, bottom: p.y - 1, top: p.y + (bike ? .2 : .6) }));
    });
    return extra.length ? list.concat(extra) : list;
};
// the mover's colliders only (range.colliders stays boxes: surface / bullets use it)
player.mover.setting.colliders = withCars;
// the glass goes last (after the grass tufts): drawn earlier its depth would hide the grass behind it
const GLASS = ['Window'];
// tank track links (views/camp/tracks.js)
const links = tankTracks(gl);
function drawCars() {
    climb?.draw();
    for (const c of cars)
    {
        const { car, spec, model: m } = c;
        gun?.pose(c, m);
        planes?.pose(c, m);
        car.wheels.forEach((w, i) => m.move(w.spec.node, car.wheel(i, Matrix4.create())));
        const sw = car.steeringWheel(Matrix4.create());
        if (sw) m.move(spec.steeringWheel.node, sw);
        const fork = car.fork(Matrix4.create());
        if (fork) m.move(spec.fork.node, fork);
        const cm = harm ? harm.bent(c, car.matrix(carMatrix)) : car.matrix(carMatrix);
        m.draw(renderer, cm, { tint: harm?.tint(c) }, { skip: c.lost ? GLASS.concat(c.lost) : GLASS });
        stars.draw(c, cm);
        links.draw(renderer, c, cm);
    }
}
let PROP_DISC;
function drawGlass() {
    // after the SSAO pass / grass: blend + depth state back to the renderer's
    renderer.begin(layer.camera, null);
    for (const c of cars) if (!c.lost?.includes("Window")) c.model.draw(renderer, harm ? harm.bent(c, c.car.matrix(carMatrix)) : c.car.matrix(carMatrix), {}, { only: GLASS });
    // prop blur discs (planes)
    PROP_DISC ??= upload(gl, new MeshBuilder().cylinder('#8a8a86', { pitch: Math.PI / 2, scale: [1, 1, 1] }, 20).build());
    for (const c of cars) for (const d of planes?.discs(c) ?? []) renderer.draw(PROP_DISC, d.matrix, { tint: [1, 1, 1, d.alpha], unlit: true });
    renderer.reset();
}
// the driver: hips on the seat, feet on the pedals, knees up, hands on the rim (car space offsets from the seat)
const FEET = [[.17, -.42, -.62], [-.17, -.42, -.62]], KNEES = [[.22, .5, -1.2], [-.22, .5, -1.2]], ELBOWS = [[.8, -1, .3], [-.8, -1, .3]];
// the rider: feet on the pegs, knees bent to the tank, hands on the grips (which turn with the fork)
const PEGS = [[.2, -.55, -.3], [-.2, -.55, -.3]], BIKE_KNEES = [[.18, -.1, -.55], [-.18, -.1, -.55]], BIKE_ELBOWS = [[.8, -.6, .2], [-.8, -.6, .2]];
const lerp3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
/** getting on / off: 0 standing by the exit spot .. 1 seated; the hips swing up and over */
let mount = 1, mounting = 0;
const MOUNT = .9;
function seatOffset(spec) {
    // hips start standing at the exit spot, arc up over the seat
    const t = smooth(mount), s = spec.seat, from = [spec.exit[0], spec.exit[1] + .95, spec.exit[2]];
    const p = lerp3(from, s, t);
    p[1] += Math.sin(Math.PI * t) * .3;
    return p;
}
function drawRider(camera) {
    const { car, spec } = driving, s = seatOffset(spec), t = smooth(mount);
    const at = o => { const p = car.toWorld(o); return [p[0], p[1], p[2]]; };
    const dir = d => { const p = car.toWorld(d, undefined, 0); return [p[0], p[1], p[2]]; };
    const seatM = car.matrix(Matrix4.create()).multiply(Matrix4.create([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, s[0], s[1], s[2], 1]));
    // feet: the near (left) foot stays down then steps onto its peg; the right leg swings up high and over the seat
    const swing = smooth(Math.min(1, mount * 1.4)), step = smooth(Math.max(0, mount * 1.6 - .6));
    const feet = PEGS.map((p, i) => {
        const peg = [spec.seat[0] + p[0], spec.seat[1] + p[1], spec.seat[2] + p[2]];
        const ground = [spec.exit[0] + (i ? 0 : .3), spec.exit[1] + .05, spec.exit[2] + (i ? .1 : -.1)];
        if (i) return at(lerp3(ground, peg, step));
        const f = lerp3(ground, peg, swing);
        f[1] += Math.sin(Math.PI * swing) * (spec.seat[1] + .25);
        f[2] += Math.sin(Math.PI * swing) * .35;
        return at(f);
    });
    const knees = BIKE_KNEES.map(k => at([s[0] + k[0], s[1] + k[1], s[2] + k[2]]));
    const F = car.fork(Matrix4.create()), turn = q => [F[0] * q[0] + F[4] * q[1] + F[8] * q[2] + F[12], F[1] * q[0] + F[5] * q[1] + F[9] * q[2] + F[13], F[2] * q[0] + F[6] * q[1] + F[10] * q[2] + F[14]];
    const grips = spec.grips.map((g, i) => {
        const bar = turn(g), side = turn([g[0] + (i ? 1 : -1), g[1], g[2]]);
        return { at: at(bar), axis: dir([side[0] - bar[0], side[1] - bar[1], side[2] - bar[2]]), palm: dir([0, -.7, -.7]) };
    });
    // drawSeated takes the hands [right, left]; grips are [left, right]
    player.drawSeated(camera, seatM, { feet, knees, elbows: BIKE_ELBOWS.map(dir), hands: [grips[1], grips[0]], take: 0 }, seatCam, true);
    if (player.down?.fixed) stowBack();
}
/** the rifle slung across the rider's back, muzzle up over the right shoulder (stow lays a gun flat: undo its turn + lift) */
function stowBack() {
    const { car, spec } = driving, s = seatOffset(spec), size = (player.held ?? player.carried[player.current]).model.size;
    player.stow(car.matrix(Matrix4.create())
        .multiply(Matrix4.create([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, s[0], s[1] + .42, s[2] + .17, 1]))
        .multiply(Matrix4.rotationZ(-.64)).multiply(Matrix4.rotationX(Math.PI / 2))
        .multiply(Matrix4.rotationZ(-Math.PI / 2)).multiply(Matrix4.create([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, -size[0] / 2, 0, 1])));
}
function drawDriver(camera) {
    if (driving.spec.kind === 'bike') return drawRider(camera);
    // tank: the crew sits inside, out of sight
    if (driving.spec.kind === 'tank' || driving.spec.kind === 'plane') return;
    const { car, spec, hands } = driving, s = spec.seat;
    const at = o => { const p = car.toWorld([s[0] + o[0], s[1] + o[1], s[2] + o[2]]); return [p[0], p[1], p[2]]; };
    const dir = d => { const p = car.toWorld(d, undefined, 0); return [p[0], p[1], p[2]]; };
    const seatM = car.matrix(Matrix4.create()).multiply(Matrix4.create([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, s[0], s[1], s[2], 1]));
    const rim = hands ? hands.hands().map(h => { const p = car.toWorld(h.at); return { at: [p[0], p[1], p[2]], axis: dir(h.axis), palm: dir(h.palm) }; }) : [];
    player.drawSeated(camera, seatM, { feet: FEET.map(at), knees: KNEES.map(at), elbows: ELBOWS.map(dir), hands: rim, take: smooth(taking) }, seatCam, true);
}
// the gun rides on the passenger seat (spec.passenger, else the seat mirrored); E leans over and takes it, then out
let taking = -1, placing = false;
const TAKE = .6, smooth = t => t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t);
const passenger = spec => spec.passenger ?? [-spec.seat[0], spec.seat[1] - .08, spec.seat[2]];
function stowGun() {
    if (!driving || !player.down?.fixed || driving.spec.kind === 'bike' || driving.spec.kind === 'tank' || driving.spec.kind === 'plane') return;
    const p = passenger(driving.spec);
    player.stow(driving.car.matrix(Matrix4.create()).multiply(Matrix4.create([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, p[0], p[1], p[2], 1])));
}
function enter(c) {
    driving = c;
    taking = -1; placing = false;
    if (c.spec.kind === 'bike')
    {
        mount = 0; mounting = 1;
        if (c.car.fallen) c.car.raise();
        if (player.held && !player.down) stowBack();
    }
    else if (c.spec.kind === 'tank' || c.spec.kind === 'plane') { if (player.held && !player.down) player.stow(c.car.matrix(Matrix4.create()).multiply(Matrix4.create([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, ...c.spec.seat, 1]))); }
    else if (player.held && !player.down) { player.stow(Matrix4.create()); stowGun(); taking = 1; placing = true; }
    c.hands?.reset(c.car.wheelTurn);
    if (c.spec.kind === 'plane') { const p = planes.of(c); p.air.engine(true); p.air.controls.throttle = 0; p.air.controls.flaps = 1; seatCam = false; planes.reset(); }
    else c.engine ??= c.spec.kind === 'tank' ? new TankSound(player.feel.mixer, TANK_SOUND) : new EngineSound({ mixer: player.feel.mixer, ...(ENGINES[c.spec.kind] ?? {}) });
    chase.yaw = forward(c.car);
    // tank: the look is the gun's aim (world yaw / pitch), starts along the turret
    // tank: no inside view yet, so it starts in third person (V still swaps)
    if (c.spec.kind === 'tank') seatCam = false;
    if (c.spec.kind === 'tank') { const t = gun.turretOf(c); chase.aim = [chase.yaw + t.yaw, t.pitch]; }
    const p = c.car.body.position;
    chase.pos = [p.x + Math.sin(chase.yaw) * 7, p.y + 2.5, p.z + Math.cos(chase.yaw) * 7];
    chase.look = [0, 0];
}
function leave() {
    const c = driving.car, out = c.toWorld(driving.spec.exit);
    if ((driving.spec.kind === 'bike' || driving.spec.kind === 'tank' || driving.spec.kind === 'plane') && player.down?.fixed) player.takeBack();
    if (driving.spec.kind === 'plane') { const p = planes.of(driving); p.air.engine(false); p.guns.trigger = false; }
    driving.awake = 3;
    driving = undefined;
    mounting = 0; mount = 1;
    player.mover.place(out[0], out[2]);
}
/** crashed: thrown off / out where it is with its speed just before (jeep: open, no belts, only a hard one throws you) */
function thrown(c, speed, impact) {
    if (driving === c) hurt?.crash(impact, c.car.crashAt, c.spec.kind === 'tank' ? .2 : 1);
    if (driving !== c || c.spec.kind === 'tank') return;
    // a plane: a hard hit (into the ground, a belly landing too fast) blows it up and throws the pilot out
    if (c.spec.kind === 'plane')
    {
        if (impact < 14) return;
        const at = c.car.body.position;
        nades.explosion.explode([at.x, at.y + .5, at.z], { power: 4, tag: 'plane' });
        planes.of(c).air.engine(false);
    }
    // slow: the bike just stops / tips and you step off; the jeep keeps you in
    if (speed < 6) { if (c.car.fallen) leave(); return; }
    if (c.spec.kind !== 'bike' && speed < 8) return;
    const v = c.car.crashVelocity, at = c.car.toWorld(c.spec.seat);
    if (driving !== c) return; // the blast already threw us out
    if (player.down?.fixed) player.takeBack();
    c.awake = 3;
    driving = undefined;
    mounting = 0; mount = 1;
    player.mover.place(at[0], at[2]);
    // 6.2: the velocity just before can hold a bounce / solver spike (a rider once shot up high): flat speed capped
    // at the crash speed, up only a small hop (1.5-3.5 m/s), never down into the ground
    const flat = Math.hypot(v[0], v[2]), cap = Math.min(1, Math.min(speed, 30) / Math.max(1e-3, flat)) * .85;
    nades.fling([v[0] * cap, Math.min(3.5, Math.max(1.5, Math.min(v[1], 1) + 1.5 + speed * .04)), v[2] * cap], speed);
    hurt?.fling(speed);
}
addEventListener('keyup', e => { if (e.key.toLowerCase() === 'g') for (const c of cars) bombing?.drop(c, false); });
addEventListener('keydown', e => {
    if (e.key.toLowerCase() === 'v' && driving) seatCam = !seatCam;
    if (driving?.spec.bombs && e.key.toLowerCase() === 'g') { bombing?.drop(driving, true); return; }
    if (driving?.spec.kind === 'plane' && e.key.toLowerCase() === 'i') { const a = planes.of(driving).air; a.engine(!a.running); return; }
    if (e.key.toLowerCase() !== 'e' || !document.body.classList.contains('playing')) return;
    if (driving?.spec.kind === 'tank' || driving?.spec.kind === 'plane') { if (Math.abs(driving.car.speed) < 2) leave(); return; }
    if (driving?.spec.kind === 'bike') { if (!mounting && Math.abs(driving.car.speed) < 3) mounting = -1; return; }
    if (driving) { if (placing) return; if (player.down?.fixed) taking = Math.max(taking, 0); else leave(); }
    else if (hamlet.use(player.mover.feet)) return;
    else if (nearCar) enter(nearCar);
});
// ---- dev third person (M): camera behind / round the body; no daze or blink over it ----
let third = false;
const orbit = [0, 0];
addEventListener('keydown', e => {
    if (e.key.toLowerCase() !== 'm' || !document.body.classList.contains('playing')) return;
    third = !third; orbit[0] = orbit[1] = 0;
    if (!third) player.thirdPerson = undefined;
});
function thirdCamera(c) {
    if (!third) return;
    player.thirdPerson = Matrix4.create(Array.from(c.worldMatrix));
    const e = [c.position[0], c.position[1], c.position[2]], yaw = c.rotation.y + orbit[0], pitch = Math.max(-1.3, Math.min(1.3, c.rotation.x * .5 - .25 + orbit[1]));
    const cp = Math.cos(pitch), d = [-Math.sin(yaw) * cp, Math.sin(pitch), -Math.cos(yaw) * cp], dist = 3;
    const p = [e[0] - d[0] * dist + Math.cos(yaw) * .4, e[1] - d[1] * dist + .3, e[2] - d[2] * dist - Math.sin(yaw) * .4];
    p[1] = Math.max(p[1], range.ground(p[0], p[2]) + .3);
    c.position.set(p);
    c.rotation.set([pitch, yaw, 0]);
}
// the plane's nose marker (mouse aim: the crosshair is where you want to go, the ring where the guns point)
const nose = Object.assign(document.createElement('div'), { id: 'nose' });
Object.assign(nose.style, { position: 'fixed', width: '22px', height: '22px', margin: '-11px 0 0 -11px', border: '2px solid rgba(255,255,255,.8)', borderRadius: '50%', pointerEvents: 'none', display: 'none', zIndex: 5 });
document.body.append(nose);
function noseAt(at, camera) {
    const v = camera.viewMatrix, pm = camera.projectionMatrix;
    const x = v[0] * at[0] + v[4] * at[1] + v[8] * at[2] + v[12], y = v[1] * at[0] + v[5] * at[1] + v[9] * at[2] + v[13], z = v[2] * at[0] + v[6] * at[1] + v[10] * at[2] + v[14];
    const cx = pm[0] * x + pm[4] * y + pm[8] * z + pm[12], cy = pm[1] * x + pm[5] * y + pm[9] * z + pm[13], cw = pm[3] * x + pm[7] * y + pm[11] * z + pm[15];
    if (cw <= 0) { nose.style.display = 'none'; return; }
    nose.style.display = '';
    nose.style.left = `${(cx / cw * .5 + .5) * innerWidth}px`; nose.style.top = `${(.5 - cy / cw * .5) * innerHeight}px`;
}
function driveCamera(camera, dt) {
    const { car, spec } = driving, input = player.input;
    // the tank gunner's sight (V): zoomed, a reticle over it
    camera.zoom = spec.kind === 'tank' && seatCam ? sight.zoom : 1;
    const { dx, dy } = input?.consume() ?? { dx: 0, dy: 0 };
    let eye, yaw, pitch;
    if (spec.kind === 'plane')
    {
        // chase behind the nose (horizon level); the mouse looks round off it and springs back
        planes.mouse(dx, dy, !!player.input?.key('c')); planes.look(dt);
        const f0 = car.toWorld([0, 0, -1], undefined, 0), p = car.body.position;
        yaw = Math.atan2(-f0[0], -f0[2]) + planes.aim.yaw;
        pitch = Math.max(-1.45, Math.min(1.45, Math.asin(Math.max(-1, Math.min(1, f0[1]))) * .8 + planes.aim.pitch));
        const cp0 = Math.cos(pitch), d = [-Math.sin(yaw) * cp0, Math.sin(pitch), -Math.cos(yaw) * cp0];
        if (seatCam) eye = car.toWorld(spec.eye);
        else
        {
            // further back (vehicle.json `chase` [back, up], bigger planes further), and the faster the more centred
            // on the plane: the height above it sinks (a focus feel)
            const [back, up] = spec.chase ?? [24, 5.5], fast = Math.min(1, Math.max(0, (planes.of(driving).air.airspeed - 40) / 80));
            const lift = up * (1 - .65 * fast);
            const want = [p.x - d[0] * back, p.y - d[1] * back + lift, p.z - d[2] * back];
            want[1] = Math.max(want[1], range.ground(want[0], want[2]) + 1);
            // fixed to the plane (no easing: no lag)
            for (let i = 0; i < 3; i++) chase.pos[i] = want[i];
            eye = chase.pos;
        }
        camera.position.set(eye); camera.rotation.set([pitch, yaw, 0]);
        // where the nose (guns) points: a ring on screen, 400 m out
        const f = car.toWorld([0, 0, -1], undefined, 0);
        noseAt([p.x + f[0] * 400, p.y + f[1] * 400, p.z + f[2] * 400], camera);
        const cp = Math.cos(pitch);
        player.feel.mixer.setListener({ x: eye[0], y: eye[1], z: eye[2] }, { x: -Math.sin(yaw) * cp, y: Math.sin(pitch), z: -Math.cos(yaw) * cp });
        return;
    }
    if (spec.kind === 'tank')
    {
        // the mouse aims (world yaw / pitch); seat = the gunner's sight on the turret, chase = behind + over the turret
        chase.aim[0] -= dx * .0018;
        chase.aim[1] = Math.max(-.3, Math.min(.65, chase.aim[1] - dy * .0018));
        yaw = chase.aim[0]; pitch = chase.aim[1];
        const cp = Math.cos(pitch), d = [-Math.sin(yaw) * cp, Math.sin(pitch), -Math.cos(yaw) * cp];
        const t = gun.turretOf(driving);
        if (seatCam)
        {
            const m = t.turretMatrix(), e = spec.eye;
            eye = car.toWorld([m[0] * e[0] + m[4] * e[1] + m[8] * e[2] + m[12], m[1] * e[0] + m[5] * e[1] + m[9] * e[2] + m[13], m[2] * e[0] + m[6] * e[1] + m[10] * e[2] + m[14]]);
        }
        else
        {
            const r = car.toWorld(spec.turret.position);
            eye = [r[0] - d[0] * 11, r[1] + 3.2 - d[1] * 6, r[2] - d[2] * 11];
            eye[1] = Math.max(eye[1], range.ground(eye[0], eye[2]) + 1);
            // look a little down at the tank: the aim point stays at the crosshair (centre) far off
            const far = [r[0] + d[0] * 400, r[1] + d[1] * 400, r[2] + d[2] * 400], to = [far[0] - eye[0], far[1] - eye[1], far[2] - eye[2]];
            pitch = Math.atan2(to[1], Math.hypot(to[0], to[2]));
        }
        chase.lookDir = d;
    }
    else if (seatCam)
    {
        chase.look[0] = Math.max(-2.2, Math.min(2.2, chase.look[0] - dx * .0022));
        chase.look[1] = Math.max(-1.2, Math.min(1.2, chase.look[1] - dy * .0022));
        eye = car.toWorld(spec.kind === 'bike' ? lerp3([spec.exit[0], spec.exit[1] + 1.65, spec.exit[2]], spec.eye, smooth(mount)) : spec.eye);
        const f = car.toWorld([0, 0, -1], undefined, 0);
        yaw = forward(car) + chase.look[0];
        pitch = Math.asin(Math.max(-1, Math.min(1, f[1]))) + chase.look[1];
        // taking the gun: the eye leans over toward the passenger seat, looking down at it
        const k = smooth(taking * 1.4);
        if (k > 0)
        {
            const g = car.toWorld(passenger(spec)), lean = car.toWorld([spec.eye[0] * .3 + passenger(spec)[0] * .3, spec.eye[1] - .2, spec.eye[2] + .05]);
            for (let i = 0; i < 3; i++) eye[i] += (lean[i] - eye[i]) * k;
            const to = [g[0] - eye[0], g[1] - eye[1], g[2] - eye[2]];
            let dy = Math.atan2(-to[0], -to[2]) - yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
            yaw += dy * k;
            pitch += (Math.atan2(to[1], Math.hypot(to[0], to[2])) - pitch) * k;
        }
    }
    else
    {
        const p = car.body.position;
        let d = forward(car) - chase.yaw; d = Math.atan2(Math.sin(d), Math.cos(d));
        chase.yaw += d * Math.min(1, dt * 3);
        const want = [p.x + Math.sin(chase.yaw) * 7, 0, p.z + Math.cos(chase.yaw) * 7];
        want[1] = Math.max(p.y + 2.2, range.ground(want[0], want[2]) + 1);
        for (let i = 0; i < 3; i++) chase.pos[i] += (want[i] - chase.pos[i]) * Math.min(1, dt * 6);
        eye = chase.pos;
        const to = [p.x - eye[0], p.y + .8 - eye[1], p.z - eye[2]];
        yaw = Math.atan2(-to[0], -to[2]); pitch = Math.atan2(to[1], Math.hypot(to[0], to[2]));
    }
    camera.position.set(eye);
    camera.rotation.set([pitch, yaw, 0]);
    const cp = Math.cos(pitch);
    player.feel.mixer.setListener({ x: eye[0], y: eye[1], z: eye[2] }, { x: -Math.sin(yaw) * cp, y: Math.sin(pitch), z: -Math.cos(yaw) * cp });
}
// one camera: the player's controller on foot, the car's camera while driving (input + pointer lock stay)
const walkCam = player.controller;
const seat = {
    start: c => walkCam.start?.(c),
    update: (c, dt) => {
        dt = Math.min(dt, .1);
        // cars left rolling settle a few seconds, then park (no cost)
        const inputs = new Map();
        if (driving)
        {
            const input = player.input, k = n => input?.key(n) ? 1 : 0;
            const on = driving.spec.kind !== 'bike' || mount >= 1;
            if (driving.spec.kind === 'tank' || driving.spec.kind === 'plane') { const p = driving.car.body.position; player.mover.place(p.x, p.z); }
            inputs.set(driving.car, on ? { throttle: k('w') - k('s'), steer: k('d') - k('a'), handbrake: !!input?.key(' '), ridden: true } : { throttle: 0, steer: 0, parked: true, ridden: mount > .5 });
        }
        planes?.control(dt, driving, player.input, inputs);
        // fences / towers in a moving vehicle's way give (no crash on a fence)
        if (wreck) for (const c of fleet.list) {
            const b = c.body, v = b.velocity;
            wreck.ram([b.position.x + v.x * .25, b.position.y, b.position.z + v.z * .25], [v.x, v.y, v.z], c.spec.mass);
        }
        fleet.update(dt, inputs);
        planes?.update(dt, driving);
        bombing?.update(dt);
        hamlet.update(dt);
        hurt?.update(dt);
        climb?.update();
        gun?.update(dt, driving, driving?.spec.kind === 'tank' ? chase.lookDir : undefined);
        driving?.hands?.update(dt, driving.car.wheelTurn);
        if (mounting) { mount = Math.max(0, Math.min(1, mount + mounting * dt / MOUNT)); if (mount >= 1 && mounting > 0) mounting = 0; else if (mount <= 0 && mounting < 0) leave(); }
        if (driving && placing && (taking -= dt / TAKE) <= 0) { taking = -1; placing = false; }
        else if (driving && !placing && taking >= 0 && (taking += dt / TAKE) >= 1) { taking = -1; player.takeBack(); leave(); }
        for (const c2 of cars) { dust.update(dt, c2.car); if (c2.engine) exhaust.update(dt, c2.car); }
        // the player / grenades aren't ticked while driving: age the impacts + dust here
        if (driving) player.impacts.update(dt);
        for (const c2 of cars)
        {
            if (c2 !== driving && c2.awake > 0) c2.awake -= dt;
            // the engine runs while driven and a few seconds after (idling), then stops
            if (c2.engine)
            {
                const p = c2.car.body.position;
                const turn = c2 === driving ? Math.abs(inputs.get(c2.car)?.steer ?? 0) : 0;
                if (c2.spec.kind === 'tank') c2.engine.update({ rev: (c2.car.rpm - TANK.idle) / (TANK.redline - TANK.idle), load: Math.max(c2.car.power, turn * .7), tracks: Math.abs(c2.car.speed) + turn * 1.6, turn, turret: gun.turretOf(c2).rate, position: [p.x, p.y, p.z] });
                else c2.engine.update({ rpm: c2.car.rpm, load: c2.car.power, slip: c2.car.slip, position: [p.x, p.y, p.z] });
                if (c2 !== driving && c2.awake <= 0) { c2.engine.stop(.8); c2.engine = undefined; }
            }
        }
        if (driving) driveCamera(c, dt);
        else
        {
            // dev third person: hold Z to orbit (the mouse turns the camera, not you)
            if (third && player.input?.key('z')) { const { dx, dy } = player.input.consume(); orbit[0] -= dx * .004; orbit[1] = Math.max(-1.2, Math.min(1.2, orbit[1] - dy * .004)); }
            walkCam.update(c, dt);
            thirdCamera(c);
        }
    },
    destroy: () => walkCam.destroy?.(),
};
$('#play').onclick = () => {
    document.body.classList.add('playing');
    layer.camera = new Camera({ near: .2, far: 3000, controllers: [seat] });
};
// ---- grenades (H hold / let go, F at a crate): grenades.js ----
// smoke + explosions in the world's depth (before the hands, which clear it)
function drawAir(camera) { window.nades?.drawAir(camera); renderer.reset(); }
const nades = await grenades({ dev: FAST, layer, gl, renderer, range, player, playing: () => document.body.classList.contains('playing') && !driving, busy: () => binoculars || menuOpen || !!tuner?.open,
    // in the tank the hull takes a blast: the crew gets 15% of the shock
    armour: () => driving?.spec.kind === 'tank' ? .15 : 1 });
window.nades = nades;
hurt = campHealth({ player, range, spawn: range.spawn, dev: FAST, renderer, get sky() { return window.weather?.sky; }, armour: () => driving?.spec.kind === 'tank' ? .15 : 1 });
window.health = hurt.health; window.hurt = hurt;
{ const heard = nades.explosion.onexplode; nades.explosion.onexplode = b => { heard?.(b); hurt.blast([...b.position], b.power); }; }
var aims = FAST ? aimLines({ gl, renderer, cast: shots, eye: () => { const c = layer.camera.position; return [c[0] ?? c.x, c[1] ?? c.y, c[2] ?? c.z]; } }) : null;
if (FAST) nades.explosion.explode = (at, o = {}) => { const b = { position: [at[0], at[1], at[2]], power: Math.max(.01, o.power ?? 5), tag: o.tag }; nades.explosion.onexplode?.(b); return b; };
wreck = new URLSearchParams(location.search).has('nowreck') ? undefined : await campDestruction({ gl, renderer, range, props, model, hide: name => NO_TERRAIN.skip.push(name),
    // a tree torn out: a dent where its roots were
    dig: (x, z, y, r) => { if (craters.blast([x, y, z], (r / .8) ** 3, y)) retile(craters.dirty()); } });
window.wreck = wreck;
// vehicle damage: a wreck throws its driver out
harm = vehicleDamage({ cars, nades, lights: renderer.lights, air: c => planes?.of(c)?.air, fling: (...a) => wreck?.fling(...a), onwreck: c => {
    if (driving !== c) return;
    const v = c.car.body.velocity;
    leave();
    nades.fling([v.x, 4, v.z], 10);
    hurt?.fling(10);
} });
window.harm = harm;
// the ground's own dent (a scorched bowl) is the mark: no decal on top
nades.explosion.maxMarks = 0;
{ const heard = nades.explosion.onexplode; nades.explosion.onexplode = b => { heard?.(b); harm.blast([...b.position], b.power); }; }
// every blast (grenades, tank shells, planes, lightning) on the breakable props too (power: kg TNT)
// every blast digs a crater (on the ground under it, not on a roof's turf higher up)
{ const heard = nades.explosion.onexplode; nades.explosion.onexplode = b => { heard?.(b); const p = b.position; if (!roofed(p[0], p[2]) && craters.blast([p[0], p[1], p[2]], b.power, range.groundBase(p[0], p[2], p[1] + .5))) retile(craters.dirty()); }; }
{ const heard = nades.explosion.onexplode; nades.explosion.onexplode = b => { heard?.(b); hamlet.blast([...b.position], b.power); }; }
if (wreck) { const heard = nades.explosion.onexplode; nades.explosion.onexplode = b => { heard?.(b); wreck.blast([...b.position], b.power); }; }
// ---- tank gun (left click while in the tank): tank.js ----
gun = tankGun({ gl, renderer, nades, shots, dev: FAST, onarmour: (car, r) => harm?.shell(car, r), dust: (at, v) => { at[1] = range.ground(at[0], at[2]) + .3; puffOut(at, v, { life: 3.5, size: 2.2, grow: 1.2, drag: 1.4, colour: DUST_GROUND.dirt.colour, opacity: .6 }); } });
window.gun = gun;
// ---- fighters (hold click fires): plane.js ----
bombing = bombSetup({ gl, renderer, nades, shots, range, mixer: player.feel.mixer, bombers: cars.filter(c => c.spec.bombs).map(c => c.car), listener: () => { const p = layer.camera.position; return [p[0] ?? p.x, p[1] ?? p.y, p[2] ?? p.z]; } });
planes = planeSetup({ cars, player, shots, nades, range, hit: (b, h) => { wreck?.hit(b, h); harm?.hit(b, h); } });
window.planes = planes;
// enemy fighter (?enemy, or planes.enemy(c, [x, z]) in the console): the first parked fighter goes up with a bot pilot
planes.target = () => {
    const b = driving?.spec.kind === 'plane' ? driving.car.body : undefined, f = player.mover.feet;
    return b ? { at: [b.position.x, b.position.y, b.position.z], velocity: [b.velocity.x, b.velocity.y, b.velocity.z] } : { at: [f[0], f[1] + 1, f[2]], velocity: [0, 0, 0] };
};
if (new URLSearchParams(location.search).has('enemy')) { const c = cars.find(c => c.spec.kind === 'plane' && !c.spec.bombs); if (c) c.enemy = true; if (c) planes.enemy(c, [range.spawn[0] + 600, range.spawn[2] + 600]); }
planes.body = (from, to, joules) => !driving && hurt.round(from, to, joules);
addEventListener('mousedown', e => { if (e.button === 0 && driving?.spec.kind === 'plane') { planes.fire(driving, true); player.feel.mixer.context.resume?.(); } });
addEventListener('mouseup', e => { if (e.button === 0) for (const c of cars) planes.fire(c, false); });
window.TANK_SOUND = TANK_SOUND; // tune live: TANK_SOUND.tracks.links = 4 etc. (read on each update; band / tone set-up on getting in)
addEventListener('mousedown', e => {
    if (e.button !== 0 || driving?.spec.kind !== 'tank' || !document.body.classList.contains('playing')) return;
    if (gun.fire(driving)) player.feel.mixer.context.resume?.();
});
const walkTick = demo.tick;
demo.tick = dt => {
    wreck?.update(Math.min(dt, .05));
    harm?.update(Math.min(dt, .05));
    if (!driving) wreck?.touch(player.mover.feet);
    if (aims) { const t = driving && gun.turretOf(driving); aims.update(t ? { from: [...t.muzzle()], direction: [...t.direction()], speed: gun.shell.speed, drag: gun.shell.drag } : driving ? null : player.aimLine()); }
    if (driving)
    {
        if (!document.body.classList.contains('playing')) return;
        fAction = undefined;
        $('#prompt').value = `E  get ${driving.spec.kind === 'bike' ? 'off' : 'out'} · V ${seatCam ? 'chase' : 'seat'} cam`;
        $('#ammo').value = `${Math.abs(driving.car.speed * 3.6).toFixed(0)} km/h`;
        $('#cross').style.opacity = '0';
        if (driving.spec.kind !== 'plane') nose.style.display = 'none';
        if (driving.spec.kind === 'plane')
        {
            $('#prompt').value = `E get out (stopped) · V ${seatCam ? 'chase' : 'cockpit'} · Shift / Ctrl throttle · ground: W gas, S / Space brake (stopped: S back), A / D steer · air: W nose down, S nose up, A / D roll, Q / E rudder, mouse look · hold click fire`;
            $('#ammo').value = planes.hud(driving) + (driving.spec.bombs ? ` · bombs ${bombing.left(driving)} (G)` : '');
            $('#cross').style.opacity = '1';
        }
        if (driving.spec.kind === 'tank')
        {
            $('#prompt').value += ` · click fire · ${gun.shell.name}${gun.next !== gun.shell ? ` (next ${gun.next.name})` : ''} · R swap · V sight${seatCam ? ` ${sight.zoom.toFixed(1)}× wheel` : ''} · ${gun.loading > 0 ? `loading ${gun.loading.toFixed(1)} s` : 'loaded'}`;
            $('#cross').style.opacity = seatCam ? '0' : '1';
        }
        reticle.style.display = driving?.spec.kind === 'tank' && seatCam ? 'block' : 'none';
        nades.tick(dt);
        return;
    }
    nose.style.display = 'none';
    walkTick(dt);
    nades.tick(dt);
    $('#glare').style.opacity = nades.glare() * .9;
    if (nades.held()) $('#prompt').value = nades.prompt();
    const f = player.mover.feet;
    nearCar = cars.find(({ car, spec, dead }) => { if (dead) return false; const d = car.toWorld(spec.exit); return Math.hypot(d[0] - f[0], d[2] - f[2]) < 1.6; });
    if (nearCar && document.body.classList.contains('playing') && !$('#prompt').value) $('#prompt').value = nearCar.car.fallen ? 'E  lift the bike' : nearCar.spec.kind === 'bike' ? 'E  ride' : nearCar.spec.kind === 'tank' || nearCar.spec.kind === 'plane' ? 'E  climb in' : 'E  drive';
    if (!driving && document.body.classList.contains('playing') && !$('#prompt').value) $('#prompt').value = climb.prompt();
};
// ---- weather (camp/weather.js): sky, day / night, rain / snow, lightning, sound ----
const weather = campWeather({ layer, renderer, surfaces: [ground, grass.material], mixer: player.feel.mixer, ground: (x, z) => range.ground(x, z),
    blast: at => nades.explosion.explode(at, { power: 8, tag: 'lightning' }),
    cover: (x, y, z) => { const hit = shots([x, y, z], [x, y - 80, z]); return hit ? hit.point[1] : null; } });
window.weather = weather;
// ---- ambience (camp/ambience.js): crickets, frogs, fireflies, footsteps ----
const ambience = campAmbience({ layer, mixer: player.feel.mixer, ground: (x, z) => range.ground(x, z), grassy: (x, z) => !bare(x, z) && !covered(x, z) });
window.ambience = ambience;
// menu: weather, time of day, time runs (kept in localStorage; URL ?weather / ?hour win)
{
    const W = 'camp.weather', url = new URLSearchParams(location.search), saved = JSON.parse(localStorage.getItem(W) ?? '{}');
    const save = () => localStorage.setItem(W, JSON.stringify({ mode: weather.state.mode, hour: weather.state.hour, day: weather.state.day }));
    if (!url.has('weather') && saved.mode) weather.mode(saved.mode);
    if (!url.has('hour') && !url.has('night') && saved.hour != null) weather.set({ hour: saved.hour });
    if (saved.day) weather.set({ day: saved.day });
    const hourText = h => `${String(Math.floor(h) % 24).padStart(2, '0')}:${String(Math.round(h % 1 * 60) % 60).padStart(2, '0')}`;
    $('#weather').value = weather.state.mode;
    $('#weather').onchange = e => { weather.mode(e.target.value); save(); };
    $('#hour').value = weather.state.hour; $('#hourOut').value = hourText(weather.state.hour);
    $('#hour').oninput = e => { weather.set({ hour: +e.target.value % 24 }); $('#hourOut').value = hourText(+e.target.value); save(); };
    // a day in 20 minutes
    $('#dayRuns').checked = !!weather.state.day;
    $('#dayRuns').onchange = e => { weather.set({ day: e.target.checked ? 24 / 1200 : 0 }); save(); };
    setInterval(() => { if (weather.state.day) { $('#hour').value = weather.state.hour; $('#hourOut').value = hourText(weather.state.hour); save(); } }, 1000);
}
let lastFrame = performance.now();
demo.draw = camera => {
    const now = performance.now(), frame = Math.min(.1, (now - lastFrame) / 1000); lastFrame = now;
    const sky = weather.step(camera, frame, driving ? { vehicle: 1 } : {}, driving && driving.spec.kind !== 'bike' ? .8 : 0);
    {
        const e = camera.worldPosition ?? { x: 0, y: 0, z: 0 };
        ambience.update(frame, { eye: [e.x ?? e[0], e.y ?? e[1], e.z ?? e[2]], hour: weather.state.hour, rain: sky.snow ? 0 : sky.precipitation,
            mover: document.body.classList.contains('playing') && !driving && !player.ragdoll ? player.mover : null, inside: driving && driving.spec.kind !== 'bike' ? .8 : 0 });
    }
    // the casters into the shadow map first (range, gun stands, cars; grass doesn't cast)
    shadows.cast(camera, renderer.light.sunDirection, view => { renderer.begin(view, null); drawWorld(view); drawStands(); drawCars(); renderer.reset(); });
    renderer.begin(camera, SKY);
    weather.drawSky(camera);
    drawWorld(camera);
    drawStands();
    drawGrass(camera);
    drawCars();
    nades.draw();
    gun.draw();
    bombing?.draw();
    if (driving) { stowGun(); player.drawDown(); }
    glow.draw(camera, renderer.lights);
    ambience.draw(camera);
    renderer.reset();
    if (!document.body.classList.contains('playing')) { demo.endOcclusion(); drawTufts(camera); weather.drawAfter(camera); drawGlass(); player.impacts.draw(camera); renderer.reset(); drawAir(camera); }
    else if (driving) { drawDriver(camera); demo.endOcclusion(); drawTufts(camera); weather.drawAfter(camera); drawGlass(); player.impacts.draw(camera); renderer.reset(); drawAir(camera); }
    // rain (+ lightning) after the grass tufts, before the glass and the first person hands (which clear the depth):
    // drawn in each branch above / in `worldDrawn`
    else player.draw(camera);
    // face against something / lying: dark from the centre (first person only)
    const cam = layer.camera;
    if (cam && document.body.classList.contains('playing') && !third && (!driving || seatCam))
    {
        const e = cam.worldPosition, x = cam.rotation.x, y = cam.rotation.y, cx = Math.cos(x);
        closeDark.update(1 / 60, [e[0] ?? e.x, e[1] ?? e.y, e[2] ?? e.z], [-Math.sin(y) * cx, Math.sin(x), -Math.cos(y) * cx], driving ? range.cast : shots,
            // the floor under the eye (inside a bunker: its floor, not the earth on its roof)
            (x, z) => range.ground(x, z, (e[1] ?? e.y) + 1));
        // limp on the ground the eye is low: a closer near plane so the ground isn't cut open
        cam.near = player.ragdoll ? .04 : .25;
        closeDark.draw();
    }
    if (!third || driving) nades.drawDaze();
    hurt?.drawShock?.();
};

// ---- FPS (top left): frames counted over half a second ----
{
    let frames = 0, from = performance.now();
    const count = now => {
        frames++;
        if (now - from > 500) { $('#fps').value = `${Math.round(frames * 1000 / (now - from))} fps`; frames = 0; from = now; }
        requestAnimationFrame(count);
    };
    requestAnimationFrame(count);
}
