import { Weather } from '@polywar/weather';
// close strikes land as explosions (false = thunder alone)
const EXPLODE = true;
import { Sky } from '@polywar/sky';
import { Precipitation } from '@polywar/precipitation';
import { Lightning } from '@polywar/lightning';
import { WeatherAudio } from '@polywar/weather-audio';

/**
 * The camp's weather: sky (day / night), rain / snow, lightning + thunder, weather sound. One mild climate.
 * URL `?hour=22`, `?weather=rain|storm|clear|snow`. Menu: `weather.mode(name)`, `weather.set({ hour, day })`.
 * Console: `weather.set({ hour, wetness, storm, speed, day })`.
 */
/** `cover(x, y, z)`: top surface below (roofs, vehicles, trees), rain stops there */
/** `surfaces`: materials that get `wetness` / `snowCover` (terrain, grass) */
export function campWeather({ layer, renderer, mixer, ground, blast, cover, surfaces = [] }) {
    const q = new URLSearchParams(location.search);
    const mode = q.get('weather');
    const climate = { temperature: mode === 'snow' ? .15 : .55, moisture: .5 };
    const weather = new Weather({ climate: () => climate, speed: 5 });
    const sky = new Sky(layer), rain = new Precipitation(layer, { ground, cover }), bolts = new Lightning(layer, { ground });
    const sound = new WeatherAudio({ mixer });
    const clear = { ...renderer.light };
    const s = { hour: q.has('night') ? 23 : +(q.get('hour') ?? 14), day: 0, wetness: 0, storm: null, mode: 'auto' };
    /** auto (changes by itself) | clear | cloudy | rain | storm | snow */
    const setMode = m => {
        s.mode = m;
        climate.temperature = m === 'snow' ? .15 : .55;
        s.wetness = { clear: -1, cloudy: .3, rain: .7, storm: .75, snow: .7 }[m] ?? 0;
        s.storm = m === 'storm' ? .8 : m === 'auto' ? null : 0;
    };
    setMode(mode ?? 'auto');
    let eye = [0, 0, 0], right = [1, 0, 0];
    let slant;
    bolts.onstrike = b => {
        const dx = b.position[0] - eye[0], dz = b.position[2] - eye[2], d = Math.hypot(dx, b.position[1] - eye[1], dz);
        sound.thunder(d, (dx * right[0] + dz * right[2]) / (Math.hypot(dx, dz) || 1));
        // close: it lands like a shell (`blast(at)`: the camp's explosion + its sound)
        if (EXPLODE && b.kind === 'ground' && d < 350) setTimeout(() => blast?.(b.position), b.hit * 1000 + 80);
    };
    return {
        weather, sky, rain, bolts, sound,
        mode: setMode,
        get state() { return s; },
        set(o) { if (o.speed != null) weather.o.speed = o.speed; Object.assign(s, o); },
        /** every frame before drawing; `under` what the player is under ({ vehicle: 1 }), `inside` 0..1 */
        step(camera, dt, under = {}, inside = 0) {
            const e = camera.worldPosition ?? { x: 0, y: 0, z: 0 }, v = camera.viewMatrix;
            eye = [e.x, e.y, e.z]; right = [v[0], v[4], v[8]];
            s.hour = (s.hour + s.day * dt) % 24;
            sky.setTime(s.hour);
            weather.o.bias = s.wetness;
            weather.update(dt);
            const w = weather.at(e.x, e.z);
            // only a real storm counts (a trace of one gave far thunder under a calm sky)
            const raw = s.storm ?? w.storm, storm = raw < .3 ? 0 : (raw - .3) / .7;
            bolts.storm = storm; bolts.base = w.base;
            bolts.update(dt);
            Object.assign(sky.state, { cover: Math.max(w.cover, storm * .9), grey: Math.max(w.grey, storm * .8), drift: weather.drift, base: w.base, flash: bolts.flash, flashAt: bolts.flashAt, storm, wet: w.snow ? 0 : Math.max(w.precipitation, storm * .7) });
            sky.light(clear, renderer.light);
            const k = Math.max(w.precipitation, storm * .7);
            // the rain's slant follows the wind slowly (~20 s): a steady direction that drifts, no jumps
            // the wind here (weather: turns / strengthens slowly, more in storms), eased so a jump never shows
            slant ??= [w.wind[0] * .4, w.wind[1] * .4];
            const f = Math.min(1, dt / 20);
            slant[0] += (w.wind[0] * .4 - slant[0]) * f; slant[1] += (w.wind[1] * .4 - slant[1]) * f;
            Object.assign(rain.state, { intensity: k, snow: w.snow, wind: [...slant], temperature: climate.temperature });
            rain.update(dt);
            // a roof / tent / tree over the head (5 probes round the eye): heard close as `under.roof`
            if (cover && !Object.keys(under).length && k > .01) {
                let over = 0;
                for (const [ox, oz] of [[0, 0], [1.5, 0], [-1.5, 0], [0, 1.5], [0, -1.5]]) {
                    const top = cover(e.x + ox, e.y + 40, e.z + oz);
                    if (top != null && top > e.y + .3) over++;
                }
                if (over) under = { roof: over / 5 };
            }
            for (const m of surfaces) { m.wetness = rain.wetness; m.snowCover = rain.snowCover; }
            // sound only for rain you can see (the beds rise with √rain: a trace was loud)
            const heard = Math.max(0, (k - .12) / .88) * .5;
            Object.assign(sound.state, { rain: w.snow ? 0 : heard, snow: w.snow ? heard : 0, wind: Math.min(1, Math.max(0, w.cover - .3) * .5 + storm * .5), surfaces: { ground: 1, leaves: .3 }, under, inside });
            sound.update(dt);
            return w;
        },
        /** right after `renderer.begin` */
        drawSky(camera) { sky.draw(camera); renderer.reset(); },
        /** after the world (see-through, depth tested) */
        drawAfter(camera) { bolts.draw(camera); rain.draw(camera); renderer.reset(); },
    };
}
