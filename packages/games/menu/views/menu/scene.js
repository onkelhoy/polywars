// The menu background: loads the baked scene (tools/menu-scene.mjs -> assets/menu/scene.glb + scene.json),
// draws it under the sky and drifts the camera through one random preset per screen / mode.
import { Renderer, Model } from '@polywar/renderer';
import { Sky } from '@polywar/sky';
import { Matrix4 } from '@papit/matrix';
import { Skeleton } from '@polywar/skeleton';

const place = (at, yaw, s) => {
    const c = Math.cos(yaw) * s, n = Math.sin(yaw) * s;
    return Matrix4.create([c, 0, -n, 0, 0, s, 0, 0, n, 0, c, 0, at[0], at[1], at[2], 1]);
};

export async function menuScene(viewport, { base = '/assets/menu/' } = {}) {
    await viewport.ready;
    const layer = viewport.layer, gl = layer.gl ?? viewport.gl;
    const renderer = new Renderer(layer);
    const sky = new Sky(layer);
    const clear = { ...renderer.light };
    const scene = await (await fetch(base + 'scene.json')).json();
    const urls = [base + 'scene.glb', ...new Set(scene.props.map(p => p.model))];
    // rigged props (a clip to play) bring their rig.json next to the glb
    const rigged = new Set(scene.props.filter(p => p.clip).map(p => p.model));
    const load = async url => {
        const rig = rigged.has(url) ? await fetch(url.replace(/\.glb$/, '.rig.json')).then(r => r.ok ? r.json() : undefined).catch(() => undefined) : undefined;
        return Model.load(gl, url, rigged.has(url) ? { skin: gltf => new Skeleton(gltf, rig) } : {});
    };
    const models = new Map(await Promise.all(urls.map(async url => [url, await load(url).catch(e => (console.warn(url, e), null))])));
    const ground = models.get(base + 'scene.glb');
    const props = scene.props.map(p => ({ ...p, model: models.get(p.model), matrix: place(p.at, p.yaw, p.scale) })).filter(p => p.model);

    // ---- camera: a preset of the key, drifting slowly sideways ----
    let shot, since = 0;
    const pick = key => {
        const list = scene.cameras[key] ?? scene.cameras.start;
        shot = list[Math.floor(Math.random() * list.length)];
        since = 0;
    };
    pick('start');

    // time of day from the local clock (state.clock = false to set state.hour by hand)
    const now = () => { const d = new Date(); return d.getHours() + d.getMinutes() / 60; };
    const state = { hour: now(), clock: true };
    setInterval(() => { if (state.clock) state.hour = now(); }, 60000);
    viewport.draw = camera => {
        since += 1 / 60;
        const { eye, at } = shot, dx = at[0] - eye[0], dz = at[2] - eye[2], l = Math.hypot(dx, dz) || 1;
        const side = Math.sin(since * .05) * Math.min(20, l * .25);
        viewport.look([eye[0] - dz / l * side, eye[1] + Math.sin(since * .07) * .3, eye[2] + dx / l * side], at);
        sky.setTime(state.hour);
        sky.light(clear, renderer.light);
        renderer.begin(camera, [...renderer.light.fogColor.map(c => Math.pow(c, 1 / 2.2)), 1]);
        sky.draw(camera);
        renderer.reset();
        ground?.draw(renderer);
        const t = viewport.time ?? performance.now() / 1000;
        for (const p of props)
        {
            if (p.clip) p.model.pose(p.clip, t);
            p.model.draw(renderer, p.matrix);
        }
    };
    return { pick, sky, renderer, state, scene };
}
