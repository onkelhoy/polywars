/**
 * Gun points for the hands, per gun from its model.glb (+ weapon.json): `mag` (well), `magBottom`, `bolt` (handle / slide rear),
 * `grip` / `fore` when missing. Bones win (`mag`, `bolt` / `action`, `trigger`), else the mesh is read. Adds only missing points
 * to weapon.json (`--write`), never changes the owner's. `--paths <file>`: also dumps each gun's generated hand paths
 * (`@polywar/gun-hands`, frames at 24 fps) for `tools/blender/packs/gun-hands-seed.py`.
 *
 *   node tools/weapons/hand-points.mjs [--write] [--paths /tmp/hand-paths.json] [ids...]
 */
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const GUNS_DIR = path.join(ROOT, "assets/models/weapons/guns");
const { GUNS, actionOf, reloadCues, cycleCues } = await import(path.join(ROOT, "packages/gameplay/weapons/lib/bundle.js"));
const { GunHands, CALM } = await import(path.join(ROOT, "packages/animation/gun-hands/lib/bundle.js"));

const args = process.argv.slice(2);
const write = args.includes("--write");
const pathsAt = args.includes("--paths") ? args[args.indexOf("--paths") + 1] : undefined;
const ids = args.filter((a, i) => !a.startsWith("--") && args[i - 1] !== "--paths");

// ---- glb: node world matrices, bone heads, mesh vertices (model space)
function glb(file) {
    const b = fs.readFileSync(file), n = b.readUInt32LE(12), json = JSON.parse(b.subarray(20, 20 + n));
    const binAt = 20 + n + 8, bin = b.subarray(binAt);
    const mul = (a, c) => { const o = new Array(16).fill(0); for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) for (let k = 0; k < 4; k++) o[j * 4 + i] += a[k * 4 + i] * c[j * 4 + k]; return o; };
    const trs = nd => {
        if (nd.matrix) return nd.matrix;
        const [x, y, z, w] = nd.rotation ?? [0, 0, 0, 1], [sx, sy, sz] = nd.scale ?? [1, 1, 1], t = nd.translation ?? [0, 0, 0];
        return [(1 - 2 * (y * y + z * z)) * sx, 2 * (x * y + z * w) * sx, 2 * (x * z - y * w) * sx, 0, 2 * (x * y - z * w) * sy, (1 - 2 * (x * x + z * z)) * sy, 2 * (y * z + x * w) * sy, 0,
            2 * (x * z + y * w) * sz, 2 * (y * z - x * w) * sz, (1 - 2 * (x * x + y * y)) * sz, 0, t[0], t[1], t[2], 1];
    };
    const world = new Map();
    const walk = (i, parent) => { const m = mul(parent, trs(json.nodes[i])); world.set(i, m); for (const c of json.nodes[i].children ?? []) walk(c, m); };
    for (const r of json.scenes[json.scene ?? 0].nodes) walk(r, [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
    const bones = {};
    json.nodes.forEach((nd, i) => { const m = world.get(i); if (m && nd.name) bones[nd.name] ??= [m[12], m[13], m[14]]; });
    const verts = [];
    json.nodes.forEach((nd, i) => {
        if (nd.mesh === undefined) return;
        const m = nd.skin !== undefined ? [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1] : world.get(i);
        for (const p of json.meshes[nd.mesh].primitives)
        {
            const a = json.accessors[p.attributes.POSITION], v = json.bufferViews[a.bufferView];
            const f = new Float32Array(bin.buffer, bin.byteOffset + (v.byteOffset ?? 0) + (a.byteOffset ?? 0), a.count * 3);
            for (let k = 0; k < f.length; k += 3) verts.push([m[0] * f[k] + m[4] * f[k + 1] + m[8] * f[k + 2] + m[12], m[1] * f[k] + m[5] * f[k + 1] + m[9] * f[k + 2] + m[13], m[2] * f[k] + m[6] * f[k + 1] + m[10] * f[k + 2] + m[14]]);
        }
    });
    return { bones, verts };
}

const r4 = v => v.map(x => Math.round(x * 1e4) / 1e4);

function pointsFor(id, spec, file) {
    const { bones, verts } = glb(path.join(GUNS_DIR, id, "model.glb"));
    const p = { ...(file.points ?? {}) }, added = {};
    const set = (k, v) => { if (!p[k] && v) { p[k] = r4(v); added[k] = p[k]; } };
    const pistol = spec.kind === "pistol";
    let minZ = Infinity, maxZ = -Infinity, minY = Infinity;
    for (const v of verts) { minZ = Math.min(minZ, v[2]); maxZ = Math.max(maxZ, v[2]); minY = Math.min(minY, v[1]); }
    const trigger = p.trigger ?? bones.trigger ?? [0, minY * .3, minZ + (maxZ - minZ) * (pistol ? .55 : .6)];
    // grip: behind the trigger, a little down (pistols: down the grip)
    set("grip", pistol ? [trigger[0], trigger[1] - .03, trigger[2] + .03] : [trigger[0], trigger[1] - .005, trigger[2] + .06]);
    if (!pistol) set("fore", [0, trigger[1] + .015, trigger[2] - Math.min(.32, (trigger[2] - minZ) * .45)]);
    // mag: the lowest point in a band just ahead of the trigger (rifles / smgs), under the grip (pistols)
    const mz = bones.mag?.[2];
    const band = mz !== undefined ? [mz - .03, mz + .03] : pistol ? [p.grip[2] - .03, p.grip[2] + .03] : [trigger[2] - .2, trigger[2] - .03];
    let low;
    for (const v of verts) if (Math.abs(v[0]) < .035 && v[2] > band[0] && v[2] < band[1] && (!low || v[1] < low[1])) low = v;
    const magBone = bones.mag;
    const hasMag = magBone || (low && low[1] < trigger[1] - (pistol ? .04 : .06));
    if (hasMag && low)
    {
        set("magBottom", [0, low[1] + .005, low[2]]);
        set("mag", [0, Math.min(trigger[1] - .005, magBone ? magBone[1] + .1 : 1), low[2]]);
    }
    // bolt: its bone, else on the right of the action above the trigger (bolt guns: the handle sits out right)
    const action = actionOf(spec);
    const bb = bones.bolt ?? bones.action ?? bones.slide, hand = action === "bolt" || action === "straight-pull";
    set("bolt", pistol ? [0, bb?.[1] ?? p.rear?.[1] ?? trigger[1] + .04, maxZ - .012]
        : hand ? (bb ? [bb[0] + .055, bb[1] - .02, bb[2]] : [.055, trigger[1] + .03, trigger[2] - .02])
        : bb ?? [-.03, trigger[1] + .045, trigger[2] - .08]);
    return { points: p, added };
}

const out = {};
const done = new Set();
for (const [key, spec] of Object.entries(GUNS))
{
    const id = spec.model;
    if (done.has(id) || (ids.length && !ids.includes(id))) continue;
    done.add(id);
    const wf = path.join(GUNS_DIR, id, "weapon.json");
    if (!fs.existsSync(wf) || !fs.existsSync(path.join(GUNS_DIR, id, "model.glb"))) { console.log("skip", id); continue; }
    const file = JSON.parse(fs.readFileSync(wf, "utf8"));
    const { points, added } = pointsFor(id, spec, file);
    if (write && Object.keys(added).length) { file.points = points; fs.writeFileSync(wf, JSON.stringify(file, null, 4).replace(/\[\s+([^\[\]{}]*?)\s+\]/g, (_, a) => "[" + a.split(/,\s+/).join(", ") + "]") + "\n"); }
    console.log(id, Object.keys(added).length ? "added " + Object.keys(added).join(", ") : "ok");
    if (!pathsAt) continue;
    const action = actionOf({ ...spec, action: file.action ?? spec.action });
    const hands = new GunHands({ kind: spec.kind, action, points });
    const clips = {};
    const bake = (name, length, fn) => {
        const n = Math.max(2, Math.round(length * 24));
        clips[name] = Array.from({ length: n + 1 }, (_, f) => fn(f / n));
    };
    const mag = spec.magazine;
    bake("reload", spec.reload, t => hands.reload(t, reloadCues(spec, action, false, Math.ceil(mag / 2)), CALM));
    bake("reload-empty", spec.reloadEmpty ?? spec.reload, t => hands.reload(t, reloadCues(spec, action, true, mag), CALM));
    if (["bolt", "straight-pull", "lever", "pump"].includes(action)) bake("cycle", spec.interval, t => hands.cycle(t, cycleCues(spec, action), CALM));
    out[id] = { points, clips };
}
if (pathsAt) { fs.writeFileSync(pathsAt, JSON.stringify(out)); console.log("paths ->", pathsAt, Object.keys(out).length, "guns"); }
