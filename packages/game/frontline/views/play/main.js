// The generated world, playable (rough first pass): spawn at the airfield by the tower, walk, E into a fighter on the
// apron, fly (camp plane.js: controls, guns, sound, vapour). Health as in the camp (camp/health.js). The world code in
// the hash (as the world editor's) picks the map; empty = the default world.
import '@polywar/viewport';
import { Camera } from '@papit/game-engine';
import { Renderer, Model } from '@polywar/renderer';
import { Matrix4 } from '@papit/matrix';
import { loadNature } from '@polywar/nature-assets';
import { World } from '@polywar/world';
import { linear } from '@polywar/terrain-material';
import { Player } from '@polywar/player';
import { CHARACTERS } from '@polywar/characters';
import { GUNS as GUN_SPECS } from '@polywar/weapons';
import { Vehicles } from '@polywar/vehicle';
import { castGround, nearest } from '@polywar/ballistics';
// shared with the camp until they move into packages of their own
import { planes as planeSetup } from '../../../training-camp/views/camp/plane.js';
import { campHealth } from '../../../training-camp/views/camp/health.js';
import { war as warSetup } from './war.js';
import { online } from './sync.js';
import { wildlife } from './wildlife.js';
import { militarySolids } from './solids.js';
import { townDoors } from './towndoors.js';

const $ = s => document.querySelector(s);
// the game's setup: ?mode=war|flight|walk&guns=a,b,c&quality=..&sense=.. (the menu writes it, a new game reloads)
const q = new URLSearchParams(location.search);
const MODE = q.get('mode') ?? 'war', GUNS = (q.get('guns') ?? 'kar98k,m1911,mp40').split(','), QUALITY = q.get('quality') ?? 'medium';
const demo = $('pw-viewport');
await demo.ready;
const layer = demo.layer, gl = layer.gl;
const renderer = new Renderer(layer);
renderer.light.fogDensity = .0004;
renderer.light.fogColor = linear('#a9bfd3');
renderer.light.sunDirection = [.45, .64, .62];
const SKY = [...renderer.light.fogColor.map(c => Math.pow(c, 1 / 2.2)), 1];

// ---- the world: generated, then wait until it stands ----
const t0 = performance.now();
const nature = await loadNature();
const hash = decodeURIComponent(location.hash.slice(1));
const world = new World(layer, renderer, nature, hash || {}, { quality: QUALITY, swingDoors: true });
window.world = world;
const { terrain } = world;
terrain.onprogress = p => { $('#info').value = `generating · ${p.stage} ${(p.done * 100).toFixed(0)}%`; };
await new Promise(done => { const was = world.onchange; world.onchange = () => { was?.(); done(); }; });
$('#code').value = world.code;
const ground = (x, z) => terrain.groundAt(x, z);

// ---- where to start: the airfield (else the middle) ----
const field = world.military.find(m => m.layout.kind === 'airfield')?.layout;
const spawn = field?.spawn ? [field.spawn.x, ground(field.spawn.x, field.spawn.z), field.spawn.z] : [0, ground(0, 0), 0];
$('#info').value = `world ready in ${((performance.now() - t0) / 1000).toFixed(1)} s · ${field ? 'airfield' : 'no airfield (start in the middle)'} · ${world.settlements.length} towns · ${world.farms.length} farms · ${world.military.length} military sites`;

// ---- vehicles: fighters parked on the apron ----
const fleet = window.fleet = new Vehicles({ ground: (x, z) => ground(x, z), solids: [] });
const PLANE = { travel: .3, frequency: 1.4, damping: .45, grip: 1, brake: 3.5, steer: 30, steerFade: 8, freeRoll: .005, roll: .6, antiRoll: 0 };
const FIGHTER = '/assets/models/vehicles/ww2-fighter/';
const fighterSpec = await (await fetch(FIGHTER + 'vehicle.json')).json();
const fighterModel = await Model.load(gl, FIGHTER + fighterSpec.model);
const cars = (field?.parking ?? []).map(p => {
    const car = fleet.add({ spec: fighterSpec, ...PLANE }, [p.x, ground(p.x, p.z) + .6, p.z], Math.atan2(-p.dx, -p.dz));
    return { car, spec: fighterSpec, model: fighterModel, awake: 0 };
});
window.cars = cars;

// ---- the player ----
// rounds: ground + planes (bots see / shoot through this), and the bots' bodies for your rounds
const groundShots = nearest((from, to) => castGround(ground, from, to, 2), fleet.cast, (from, to) => world.cast(from, to));
// houses / walls / castles of the towns are solid
const colliders = (x, z) => world.colliders(x, z);
// town doors swing (E), shut ones stop you (bots walk the world without them: they don't open doors yet)
const doorsT = await townDoors({ gl, renderer, world }).catch(e => { console.warn('doors', e); return undefined; });
window.townDoors = doorsT;
let doorTick = 0;
const playerColliders = (x, z) => { const a = world.colliders(x, z), d = doorsT?.colliders(x, z) ?? []; return d.length ? [...a, ...d] : a; };
const solidCount = await militarySolids({ gl, world, base: nature.base.replace(/[^/]+\/$/, '') }).catch(e => { console.warn('solids', e); return 0; });
let fight, link, fauna;
const shots = nearest(groundShots, (from, to) => fight?.cast(from, to) ?? null, (from, to) => link?.cast(from, to) ?? null, (from, to) => fauna?.cast(from, to) ?? null);
const carMatrix = Matrix4.create();
const drawCars = () => { for (const c of cars) c.model.draw(renderer, c.car.matrix(carMatrix)); };
const player = new Player(layer, renderer, {
    ground, colliders: playerColliders, cast: shots,
    scene: view => { world.draw(view, renderer.light, demo.time); doorsT?.draw(view); drawCars(); fight?.draw(); link?.draw(); fauna?.draw(view); },
    character: CHARACTERS['ww2-soldier-us'].url,
    guns: GUNS,
    sensitivity: .0022 * +(localStorage.getItem('polywar.sense') ?? 1),
}, { exit: () => document.body.classList.remove('playing'), hit: (bullet, hit) => link?.hit(bullet, hit) || fauna?.hit(bullet, hit) || fight?.hit(bullet, hit) }, spawn);
window.player = player;
await player.ready;
const planes = planeSetup({ cars, player, shots, nades: undefined, range: { ground }, hit: () => {} });
window.planes = planes;
const hurt = campHealth({ player, range: { cast: shots }, spawn, dev: false });
window.health = hurt.health;
planes.body = (from, to, joules) => !driving && hurt.round(from, to, joules);
// online: ?game=<code> (from the online page) resumes the game here
link = q.get('game') || q.get('host') ? await online({ gl, renderer, player, hurt, character: CHARACTERS['ww2-soldier-us'].url, host: q.get('host'), meta: { world: world.code, mode: MODE } }).catch(e => { console.warn('online', e); return undefined; }) : undefined;
window.link = link;
if (link && doorsT) { doorsT.onuse = (i, x, z) => link.send('door', { i, x, z }); link.game.onMessage('door', d => doorsT.remote(d.i, d.x, d.z)); }
if (link) $('#info').value += ` · online ${link.game.code}${link.host ? ' (host)' : ''}`;
fight = MODE !== 'war' ? undefined : await warSetup({ gl, renderer, ground, world, player, hurt, shots: groundShots, colliders: playerColliders, fleet, spawn, characters: [CHARACTERS['ww2-soldier-german'].url, CHARACTERS['ww2-soldier-allied'].url], link });
window.fight = fight;
// animals: farm herds + wild game everywhere; hunter mode: lots of game, no war
fauna = MODE === 'flight' ? undefined : await wildlife({ gl, renderer, world, player, hurt,
    others: () => fight ? fight.bots.list.filter(b => b.state !== 'dead').map(b => ({ id: b.id, kind: 'human', x: b.mover.feet[0], y: b.mover.feet[1], z: b.mover.feet[2], danger: .7 })) : [],
    ...(MODE === 'hunter' ? { wild: { deer: 30, wolf: 8, fox: 12, goose: 10, goat: 8 } } : {}) }).catch(e => { console.warn('animals', e); return undefined; });
window.fauna = fauna;

// ---- getting in / out ----
let driving, seatCam = false;
const chase = [0, 0, 0];
const nearPlane = () => { const f = player.mover.feet; return cars.find(c => { const p = c.car.body.position; return Math.hypot(p.x - f[0], p.z - f[2]) < 7; }); };
function enter(c) {
    driving = c;
    if (player.held && !player.down) player.stow(c.car.matrix(Matrix4.create()).multiply(Matrix4.create([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, ...c.spec.seat, 1])));
    const p = planes.of(c); p.air.engine(true); p.air.controls.throttle = 0; p.air.controls.flaps = 1; planes.reset();
}
function leave() {
    const out = driving.car.toWorld(driving.spec.exit);
    if (player.down?.fixed) player.takeBack();
    const p = planes.of(driving); p.air.engine(false); p.guns.trigger = false;
    driving = undefined;
    player.mover.place(out[0], out[2]);
}
addEventListener('keydown', e => {
    if (!document.body.classList.contains('playing')) return;
    const k = e.key.toLowerCase();
    if (k === 'v' && driving) seatCam = !seatCam;
    if (k === 'i' && driving) { const a = planes.of(driving).air; a.engine(!a.running); }
    if (k !== 'e') return;
    if (driving) { if (Math.abs(driving.car.speed) < 2) leave(); return; }
    const c = nearPlane();
    if (c) enter(c);
    else doorsT?.use(player.mover.feet);
});

// ---- the camera: the player's on foot, a chase / cockpit cam in the plane ----
const walkCam = player.controller;
function flyCamera(camera, dt) {
    const { car, spec } = driving, { dx, dy } = player.input?.consume() ?? { dx: 0, dy: 0 };
    planes.mouse(dx, dy, !!player.input?.key('c')); planes.look(dt);
    const f0 = car.toWorld([0, 0, -1], undefined, 0), p = car.body.position;
    const yaw = Math.atan2(-f0[0], -f0[2]) + planes.aim.yaw;
    const pitch = Math.max(-1.45, Math.min(1.45, Math.asin(Math.max(-1, Math.min(1, f0[1]))) * .8 + planes.aim.pitch));
    const cp = Math.cos(pitch), d = [-Math.sin(yaw) * cp, Math.sin(pitch), -Math.cos(yaw) * cp];
    let eye;
    if (seatCam) eye = car.toWorld(spec.eye);
    else
    {
        const [back, up] = spec.chase ?? [24, 5.5], fast = Math.min(1, Math.max(0, (planes.of(driving).air.airspeed - 40) / 80));
        chase[0] = p.x - d[0] * back; chase[1] = Math.max(p.y - d[1] * back + up * (1 - .65 * fast), ground(p.x - d[0] * back, p.z - d[2] * back) + 1); chase[2] = p.z - d[2] * back;
        eye = chase;
    }
    camera.position.set(eye); camera.rotation.set([pitch, yaw, 0]);
    player.feel.mixer.setListener({ x: eye[0], y: eye[1], z: eye[2] }, { x: d[0], y: d[1], z: d[2] });
}
const seat = {
    start: c => walkCam.start?.(c),
    update: (c, dt) => {
        dt = Math.min(dt, .1);
        const inputs = new Map();
        if (driving) { const p = driving.car.body.position; player.mover.place(p.x, p.z); }
        planes.control(dt, driving, player.input, inputs);
        fight?.control(dt, inputs);
        fleet.update(dt, inputs);
        planes.update(dt, driving);
        hurt.update(dt);
        fight?.update(dt);
        if (fight && !(link && !link.host) && (demo.time * 4 | 0) !== (doorTick | 0)) { doorTick = demo.time * 4; doorsT?.botsAt(fight.bots.list.filter(b => b.state !== "dead" && !b.ride).map(b => b.mover.feet)); }
        doorsT?.update(dt);
        fauna?.update(dt);
        if (driving) { player.impacts.update(dt); flyCamera(c, dt); }
        else walkCam.update(c, dt);
    },
    destroy: () => walkCam.destroy?.(),
};
// ---- the menu (Esc): mode, guns, quality, mouse; a new game reloads with them ----
const gunNames = Object.entries(GUN_SPECS).map(([id, g]) => `<option value="${id}">${g.name}</option>`).join('');
['gun1', 'gun2', 'gun3'].forEach((id, i) => { $('#' + id).innerHTML = gunNames; $('#' + id).value = GUNS[i] ?? GUNS[0]; });
$('#mode').value = MODE; $('#quality').value = QUALITY; $('#sense').value = localStorage.getItem('polywar.sense') ?? 1;
$('#mouseflight').checked = planes.mouseFlight; $('#mouseflight').onchange = e => { planes.mouseFlight = e.target.checked; };
$('#sense').oninput = e => { localStorage.setItem('polywar.sense', e.target.value); if (player.setting) player.setting.sensitivity = .0022 * +e.target.value; };
$('#apply').onclick = () => {
    const p = new URLSearchParams({ mode: $('#mode').value, guns: ['gun1', 'gun2', 'gun3'].map(id => $('#' + id).value).join(','), quality: $('#quality').value });
    location.href = `?${p}#${$('#code').value}`; location.reload();
};
$('#play').disabled = false;
$('#play').onclick = () => {
    document.body.classList.add('playing');
    layer.camera = new Camera({ near: .2, far: 40000, controllers: [seat] });
};
demo.look([spawn[0] - 30, spawn[1] + 14, spawn[2] + 30], spawn);
// free flight: straight into the first plane
if (MODE === 'flight' && cars[0]) { $('#play').onclick(); enter(cars[0]); }

// ---- loop ----
let lastTick = performance.now();
demo.tick = () => {
    const now = performance.now(); link?.update(Math.min(.1, (now - lastTick) / 1000)); lastTick = now;
    if (!document.body.classList.contains('playing')) return;
    const g = player.gun;
    if (driving) { $('#prompt').value = `E get out (stopped) · V cockpit / chase · shift / ctrl throttle · W nose down · S nose up · A / D roll · Q / E rudder${planes.mouseFlight ? ' · mouse steers (C looks)' : ' · mouse looks'} · hold click fire`; $('#ammo').value = planes.hud(driving); return; }
    const n = fight?.count, d = fight && Math.round(Math.hypot(fight.post.x - player.mover.feet[0], fight.post.z - player.mover.feet[2]));
    $('#prompt').value = (nearPlane() ? 'E  fly the fighter\n' : '') + (fight ? `outpost ${d} m (${fight.areas[0].owner}) · airfield (${fight.areas[1].owner}) · axis ${n.axis} · allies ${n.allies}${fight.news ? '\n' + fight.news : ''}` : MODE === 'hunter' && fauna ? `hunt · ${fauna.kills} down · ${fauna.sim.animals.filter(a => a.alive).length} animals` : '');
    $('#ammo').value = `${g.spec.name}\n${g.reloading > 0 ? 'reloading…' : `${g.rounds} / ${g.spec.magazine}`}`;
};
demo.draw = camera => {
    renderer.begin(camera, SKY);
    world.draw(camera, renderer.light, demo.time);
    doorsT?.draw(camera);
    drawCars();
    fight?.draw();
    link?.draw();
    fauna?.draw(camera);
    if (!document.body.classList.contains('playing')) { renderer.reset(); return; }
    if (driving) { player.impacts.draw(camera); renderer.reset(); }
    else player.draw(camera);
};
