// ---- trees round the camp: placed by rules (no paint), `assets/models/nature` trees through @polywar/scatter ----
// Out from the camp ground's edge: none in the first strip, thicker toward the hills, thinning on the mountains.
// Never on steep ground, never on solids (buildings, lanes' berms) or the camp's own ground.
import { Scatter } from '@polywar/scatter';
import { simplex } from '@polywar/noise';

const KINDS = ['CommonTree', 'BirchTree', 'PineTree'];

/** `around`: surroundings() (height, bounds), `blocked(x, z)`: true where no tree may stand */
export async function trees(renderer, around, blocked, { seed = 11, count = 2600, gap = 12, reach = 700, top = 260 } = {}) {
    const [x0, z0, x1, z1] = around.bounds, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, hw = (x1 - x0) / 2, hd = (z1 - z0) / 2;
    let s = seed >>> 0; const rnd = () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296;
    const n = simplex(seed);
    const lists = new Map();
    for (let tries = 0; tries < count * 12 && [...lists.values()].reduce((a, l) => a + l.length, 0) < count; tries++) {
        const a = rnd() * Math.PI * 2, ux = Math.cos(a), uz = Math.sin(a);
        const k = Math.min(hw / Math.max(1e-6, Math.abs(ux)), hd / Math.max(1e-6, Math.abs(uz)));
        const d = gap + rnd() * reach, x = cx + ux * (k + d), z = cz + uz * (k + d);
        // denser outward (edge -> hills), patchy by noise
        const want = Math.min(1, d / 250) * (.35 + .65 * Math.max(0, n(x / 120, z / 120) * .5 + .5));
        if (rnd() > want) continue;
        const y = around.height(x, z);
        if (y - around.height(cx + ux * k, cz + uz * k) > top) continue;
        const e = 2, slope = Math.hypot(around.height(x + e, z) - around.height(x - e, z), around.height(x, z + e) - around.height(x, z - e)) / (2 * e);
        if (slope > .6 || blocked(x, z)) continue;
        // pines higher up, birch / common low
        const kind = y > 60 || rnd() < .25 ? 'PineTree' : KINDS[rnd() < .6 ? 0 : 1];
        const model = `${kind}_${1 + Math.floor(rnd() * 5)}`;
        if (!lists.has(model)) lists.set(model, []);
        lists.get(model).push([x, y - .2, z, .8 + rnd() * .6, rnd() * Math.PI * 2, .85 + rnd() * .3]);
    }
    const scatter = new Scatter(renderer, (name, lod) => `/assets/models/nature/${name}${lod ? `.lod${lod}` : ''}.glb`, { distance: { tree: 1400 } });
    await scatter.place([...lists].map(([model, list]) => {
        const data = new Float32Array(list.length * 8);
        list.forEach(([x, y, z, k, yaw, tint], i) => data.set([x, y, z, k, yaw, tint, .3, 0], i * 8));
        return { model, kind: 'tree', data, count: list.length };
    }));
    return scatter;
}
