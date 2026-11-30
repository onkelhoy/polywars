// The shared game session (moved from frontline play/main.js): world load, player, health, planes on the airfield,
// town doors, military solids, HUD base, pause menu (Esc), online sync, wildlife. Modes add their own `parts`
// (war, goals, map) with `s.add(part)`: { cast, hit, draw(view), update(dt), control(dt, inputs), others(), feet() }.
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
import { online } from './sync.js';
import { wildlife } from './wildlife.js';
import { atmos } from './atmos.js';
import { soundscape } from './soundscape.js';
import { militarySolids } from './solids.js';
import { townDoors } from './towndoors.js';
export { soldier } from './soldier.js';
export { worldMap } from './map.js';

// shared with the camp until they move into packages of their own (runtime url: outside this package's build)
const CAMP = new URL('../../camp/views/camp/', import.meta.url).href;

const HTML = `
<pw-viewport near=".2" far="40000" no-bar no-axes no-origin>
<div id="hud">
    <div id="cross"><i></i><i></i><i></i><i></i></div>
    <output id="goal"></output>
    <output id="prompt"></output>
    <output id="ammo"></output>
    <div id="nose"></div>
</div>
<aside id="menu">
    <h1 id="title"></h1>
    <output id="info">generating the world…</output>
    <p id="help"></p>
    <label>world code <input id="code" spellcheck="false" readonly /></label>
    <label>guns <select id="gun1"></select> <select id="gun2"></select> <select id="gun3"></select></label>
    <label>mouse <input id="sense" type="range" min=".3" max="2.5" step=".05" value="1" /></label>
    <label><input id="mouseflight" type="checkbox" /> mouse flies the plane (C looks)</label>
    <div class="row"><button id="apply" type="button">restart with these guns</button> <a id="back" href="/packages/games/menu/views/menu/">menu</a></div>
    <button id="play" type="button" disabled>play</button>
</aside>
</pw-viewport>`;
const HELP = 'WASD walk · shift run · mouse aim / fire · R reload · <b>E</b> plane / doors · in the plane: shift / ctrl throttle, W nose down, S nose up, A / D roll, Q / E rudder, I engine, V cockpit, mouse looks · Esc menu';

/**
 * settings: { title, mode, guns: string[], quality, animals, wild (counts per kind), planes, flight (start in a
 * plane), help, host / game (online), character }
 */
export async function session(settings = {}) {
    const q = new URLSearchParams(location.search);
    const MODE = settings.mode ?? 'explore', GUNS = settings.guns ?? (q.get('guns') ?? 'kar98k,m1911,mp40').split(','), QUALITY = settings.quality ?? q.get('quality') ?? 'medium';
    const css = document.createElement('link'); css.rel = 'stylesheet'; css.href = new URL('../asset/session.css', import.meta.url).href; document.head.append(css);
    document.body.insertAdjacentHTML('beforeend', HTML);
    const $ = s => document.querySelector(s);
    $('#title').textContent = settings.title ?? MODE;
    $('#help').innerHTML = `<b>click play</b> · ${settings.help ? settings.help + ' · ' : ''}${HELP}`;
    const [{ planes: planeSetup }, { campHealth }] = await Promise.all([import(CAMP + 'plane.js'), import(CAMP + 'health.js')]);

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
    // settings.world: the menu's switches the code doesn't carry (roads / rail / towns off), over the code's settings
    const world = new World(layer, renderer, nature, { ...(hash ? World.parse(hash) : {}), ...(settings.world ?? {}) }, { quality: QUALITY, swingDoors: true });
    window.world = world;
    const { terrain } = world;
    terrain.onprogress = p => { $('#info').value = `generating · ${p.stage} ${(p.done * 100).toFixed(0)}%`; };
    await new Promise(done => { const was = world.onchange; world.onchange = () => { was?.(); done(); }; });
    $('#code').value = world.code;
    // terrain + bridge decks / tunnel floors (`below`: feet + step)
    const ground = (x, z, below) => world.groundAt(x, z, below);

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
    const cars = (settings.planes === false ? [] : field?.parking ?? []).map(p => {
        const car = fleet.add({ spec: fighterSpec, ...PLANE }, [p.x, ground(p.x, p.z) + .6, p.z], Math.atan2(-p.dx, -p.dz));
        return { car, spec: fighterSpec, model: fighterModel, awake: 0 };
    });
    window.cars = cars;

    // ---- the parts modes add ----
    const parts = [];
    let link, fauna;
    // rounds: ground + planes + houses (bots see / shoot through this)
    const groundShots = nearest((from, to) => castGround(ground, from, to, 2), fleet.cast, (from, to) => world.cast(from, to));
    // town doors swing (E), shut ones stop you
    const doorsT = await townDoors({ gl, renderer, world }).catch(e => { console.warn('doors', e); return undefined; });
    window.townDoors = doorsT;
    let doorTick = 0;
    const playerColliders = (x, z) => { const a = world.colliders(x, z), d = doorsT?.colliders(x, z) ?? []; return d.length ? [...a, ...d] : a; };
    await militarySolids({ gl, world, base: nature.base.replace(/[^/]+\/$/, '') }).catch(e => { console.warn('solids', e); return 0; });
    const partCast = (from, to) => { let best = null; for (const p of parts) { const h = p.cast?.(from, to); if (h && (!best || h.t < best.t)) best = h; } return best; };
    const shots = nearest(groundShots, partCast, (from, to) => link?.cast(from, to) ?? null, (from, to) => fauna?.cast(from, to) ?? null);
    const carMatrix = Matrix4.create();
    const drawCars = () => { for (const c of cars) c.model.draw(renderer, c.car.matrix(carMatrix)); };
    const drawAll = view => { world.draw(view, renderer.light, demo.time); doorsT?.draw(view); drawCars(); for (const p of parts) p.draw?.(view); link?.draw(); fauna?.draw(view); };
    const character = settings.character ?? CHARACTERS['ww2-soldier-us'].url;
    const player = new Player(layer, renderer, {
        ground, colliders: playerColliders, cast: shots,
        scene: drawAll,
        character,
        guns: GUNS,
        sensitivity: .0022 * +(localStorage.getItem('polywar.sense') ?? 1),
    }, { exit: () => document.body.classList.remove('playing'), hit: (bullet, hit) => link?.hit(bullet, hit) || fauna?.hit(bullet, hit) || parts.some(p => p.hit?.(bullet, hit)) }, spawn);
    window.player = player;
    await player.ready;
    // weather + time (atmos.js): sky, clouds, rain, lightning, its sound; pause menu sets it
    const air = await atmos({ layer, renderer, mixer: player.feel.mixer, world, settings });
    window.weather = air.weather;
    const sky = air.sky;
    const planes = planeSetup({ cars, player, shots, nades: undefined, range: { ground }, hit: () => {} });
    window.planes = planes;
    const hurt = campHealth({ player, range: { cast: shots }, spawn, dev: false, renderer, sky });
    window.health = hurt.health; window.hurt = hurt;
    let driving, seatCam = false;
    planes.body = (from, to, joules) => !driving && hurt.round(from, to, joules);
    // online: ?game=<code> resumes the game here, ?host=<name> hosts it once the world stands
    const host = settings.host ?? q.get('host'), code = settings.game ?? q.get('game');
    link = code || host ? await online({ gl, renderer, player, hurt, character, host, code, meta: { world: world.code, mode: MODE } }).catch(e => { console.warn('online', e); return undefined; }) : undefined;
    window.link = link;
    air.link(link);
    if (link && doorsT) { doorsT.onuse = (i, x, z) => link.send('door', { i, x, z }); link.game.onMessage('door', d => doorsT.remote(d.i, d.x, d.z)); }
    if (link) $('#info').value += ` · online ${link.game.code}${link.host ? ' (host)' : ''}`;
    // animals: farm herds + wild game everywhere (`wild` counts per kind)
    fauna = settings.animals === false ? undefined : await wildlife({ gl, renderer, world, player, hurt, mixer: player.feel.mixer, near: settings.nearAnimals ?? (MODE === 'warfare' ? 2 : 5),
        others: () => parts.flatMap(p => p.others?.() ?? []),
        ...(settings.wild ? { wild: settings.wild } : {}) }).catch(e => { console.warn('animals', e); return undefined; });
    window.fauna = fauna;

    // world sound (soundscape.js): steps, birds, crows, crickets, frogs, fireflies
    const sound = await soundscape({ layer, mixer: player.feel.mixer, world, player, air, others: () => parts.flatMap(p => p.others?.() ?? []) }).catch(e => { console.warn('soundscape', e); return undefined; });
    window.soundscape = sound;
    // ---- getting in / out ----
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
    const keys = new Map();
    addEventListener('keydown', e => {
        if (!document.body.classList.contains('playing')) return;
        const k = e.key.toLowerCase();
        keys.get(k)?.(e);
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
            for (const p of parts) p.control?.(dt, inputs);
            fleet.update(dt, inputs);
            planes.update(dt, driving);
            hurt.update(dt);
            for (const p of parts) p.update?.(dt);
            if (!(link && !link.host) && (demo.time * 4 | 0) !== (doorTick | 0)) { doorTick = demo.time * 4; const feet = parts.flatMap(p => p.feet?.() ?? []); if (feet.length) doorsT?.botsAt(feet); }
            doorsT?.update(dt);
            fauna?.update(dt);
            if (driving) { player.impacts.update(dt); flyCamera(c, dt); }
            else walkCam.update(c, dt);
        },
        destroy: () => walkCam.destroy?.(),
    };
    // ---- the pause menu (Esc): guns, mouse; restart reloads with the guns ----
    const gunNames = Object.entries(GUN_SPECS).map(([id, g]) => `<option value="${id}">${g.name}</option>`).join('');
    ['gun1', 'gun2', 'gun3'].forEach((id, i) => { $('#' + id).innerHTML = gunNames; $('#' + id).value = GUNS[i] ?? GUNS[0]; });
    $('#sense').value = localStorage.getItem('polywar.sense') ?? 1;
    $('#mouseflight').checked = planes.mouseFlight; $('#mouseflight').onchange = e => { planes.mouseFlight = e.target.checked; };
    $('#sense').oninput = e => { localStorage.setItem('polywar.sense', e.target.value); if (player.setting) player.setting.sensitivity = .0022 * +e.target.value; };
    $('#apply').onclick = () => {
        const p = new URLSearchParams(location.search); p.set('guns', ['gun1', 'gun2', 'gun3'].map(id => $('#' + id).value).join(','));
        location.href = `?${p}#${$('#code').value}`; location.reload();
    };
    if (!location.pathname.includes('/packages/')) $('#back').href = '../';
    const play = () => {
        document.body.classList.add('playing');
        layer.camera = new Camera({ near: .2, far: 40000, controllers: [seat] });
    };
    $('#play').disabled = false;
    $('#play').onclick = play;
    demo.look([spawn[0] - 30, spawn[1] + 14, spawn[2] + 30], spawn);

    // ---- loop ----
    const ticks = [], drawTicks = [], afterDraws = [];
    const hud = {
        prompt: $('#prompt'), ammo: $('#ammo'), goal: $('#goal'), info: $('#info'),
        /** the mode's status line under the prompt (a function, called every frame) */
        line: undefined,
    };
    let lastTick = performance.now();
    demo.tick = () => {
        const now = performance.now(), dt = Math.min(.1, (now - lastTick) / 1000); lastTick = now;
        link?.update(dt);
        if (!document.body.classList.contains('playing')) return;
        for (const fn of ticks) fn(dt);
        const g = player.gun;
        if (driving) { hud.prompt.value = `E get out (stopped) · V cockpit / chase · shift / ctrl throttle · W nose down · S nose up · A / D roll · Q / E rudder${planes.mouseFlight ? ' · mouse steers (C looks)' : ' · mouse looks'} · hold click fire`; hud.ammo.value = planes.hud(driving); return; }
        hud.prompt.value = (nearPlane() ? 'E  fly the fighter\n' : '') + (hud.line?.() ?? '');
        hud.ammo.value = `${g.spec.name}\n${g.reloading > 0 ? 'reloading…' : `${g.rounds} / ${g.spec.magazine}`}`;
    };
    let lastDraw = performance.now();
    demo.draw = camera => {
        const now = performance.now(), frame = Math.min(.1, (now - lastDraw) / 1000); lastDraw = now;
        air.weather.step(camera, frame, driving ? { vehicle: 1 } : {}, driving ? .8 : 0);
        for (const fn of drawTicks) fn(camera, frame);
        if (document.body.classList.contains('playing')) { const e = camera.worldPosition ?? { x: 0, y: 0, z: 0 }; sound?.update(frame, [e.x, e.y, e.z], driving); }
        renderer.begin(camera, SKY);
        air.weather.drawSky(camera);
        drawAll(camera);
        air.weather.drawAfter(camera);
        for (const fn of afterDraws) fn(camera);
        sound?.draw(camera);
        if (!document.body.classList.contains('playing')) { renderer.reset(); return; }
        if (driving) { player.impacts.draw(camera); renderer.reset(); }
        else player.draw(camera);
        // shock vision last (bleeding grey / bright, death white, waking)
        hurt.drawShock?.();
    };

    const s = {
        mode: MODE, settings, world, terrain, ground, player, hurt, health: hurt.health, fleet, cars, planes, fauna, link, doors: doorsT,
        layer, gl, renderer, demo, hud, spawn, field, air,
        /** fn(camera, dt) each frame before drawing; fn(camera) after the world */
        drawTicks, afterDraws,
        /** rounds through ground, planes and houses (no bodies): for bots */
        groundShots, shots, colliders: playerColliders,
        get driving() { return driving; },
        /** a mode part: { cast, hit, draw, update, control, others, feet } */
        add(part) { parts.push(part); return part; },
        /** fn(dt) every frame while playing */
        tick(fn) { ticks.push(fn); },
        /** a key (lower case) while playing */
        key(k, fn) { keys.set(k, fn); },
        enter, leave, play,
    };
    window.session = s;
    // free flight: straight into the first plane
    if (settings.flight && cars[0]) { play(); enter(cars[0]); }
    return s;
}
