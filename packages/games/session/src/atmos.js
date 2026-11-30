// The modes' weather + time (camp weather.js, shared by runtime url): sky, sun / moon, clouds, rain / snow, lightning,
// weather sound. Settings: `hour` (<0 = now), `timeSpeed` (0 frozen, 1 real, 60 = a day in 24 min), `weather`
// (auto | clear | cloudy | rain | storm | snow). URL ?hour / ?timeSpeed / ?weather win. Pause menu changes them live.
// Online: the host sends { hour, speed, mode } every 2 s, guests follow.
const CAMP = new URL('../../camp/views/camp/', import.meta.url).href;
const HTML = `
<label>weather <select id="wmode"><option value="auto">changing</option><option value="clear">clear</option><option value="cloudy">cloudy</option><option value="rain">rain</option><option value="storm">storm</option><option value="snow">snow</option></select></label>
<label>time <input id="whour" type="range" min="0" max="24" step=".25" /> <output id="whourOut"></output></label>
<label>time speed <select id="wspeed"><option value="0">frozen</option><option value="1">real</option><option value="20">x20</option><option value="60">x60 (day in 24 min)</option><option value="360">x360</option></select></label>`;
const hourText = h => `${String(Math.floor(h) % 24).padStart(2, '0')}:${String(Math.round(h % 1 * 60) % 60).padStart(2, '0')}`;

export async function atmos({ layer, renderer, mixer, world, settings = {}, blast }) {
    const { campWeather } = await import(CAMP + 'weather.js');
    const q = new URLSearchParams(location.search), ground = (x, z) => world.terrain.groundAt(x, z);
    const cover = (x, y, z) => world.cast([x, y, z], [x, y - 60, z])?.point[1] ?? null;
    const w = campWeather({ layer, renderer, mixer, ground, blast, cover, surfaces: [] });
    let hour = q.has('hour') ? +q.get('hour') : settings.hour ?? 14;
    if (hour < 0) { const d = new Date(); hour = d.getHours() + d.getMinutes() / 60; }
    const speed = q.has('timeSpeed') ? +q.get('timeSpeed') : settings.timeSpeed ?? 0;
    // weather.js `day` = hours per second; speed 1 = real time
    const setSpeed = v => w.set({ day: v / 3600, speedX: v });
    w.mode(q.get('weather') ?? settings.weather ?? 'auto');
    w.set({ hour }); setSpeed(speed);
    const $ = s => document.querySelector(s);
    $('#menu .row')?.insertAdjacentHTML('beforebegin', HTML);
    const show = () => { $('#whour').value = w.state.hour; $('#whourOut').value = hourText(w.state.hour); };
    $('#wmode').value = w.state.mode; $('#wspeed').value = String(speed); show();
    $('#wmode').onchange = e => w.mode(e.target.value);
    $('#whour').oninput = e => { w.set({ hour: +e.target.value % 24 }); show(); };
    $('#wspeed').onchange = e => setSpeed(+e.target.value);
    setInterval(() => { if (w.state.day) show(); }, 1000);
    return {
        weather: w, get sky() { return w.sky; }, get state() { return w.state; },
        /** online: host sends, guests follow */
        link(link) {
            if (!link) return;
            if (link.host) setInterval(() => link.send('weather', { hour: w.state.hour, speed: w.state.speedX ?? 0, mode: w.state.mode }), 2000);
            else link.game.onMessage('weather', d => { w.set({ hour: d.hour }); setSpeed(d.speed); if (d.mode !== w.state.mode) w.mode(d.mode); $('#wmode').value = d.mode; });
        },
    };
}
