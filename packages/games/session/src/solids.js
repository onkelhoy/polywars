// Military buildings + props solid (rough): each placed piece a turned box from its model's bounds (loaded once per
// asset), into `world.addSolids` (walking, rounds, sight lines). Hangars keep their open middle: two side walls only.
import { Model } from '@polywar/renderer';

export async function militarySolids({ gl, world, base }) {
    const pieces = world.military.flatMap(m => m.layout.pieces).filter(p => p.kind !== 'pad' && !/flag|siren|light|windsock|fence/.test(p.asset));
    const bounds = new Map();
    await Promise.all([...new Set(pieces.map(p => p.asset))].map(async a => {
        try { const m = await Model.load(gl, `${base}${a}.glb`); bounds.set(a, m.bounds); m.destroy?.(); } catch { /* no model: not solid */ }
    }));
    const boxes = [];
    for (const p of pieces) {
        const b = bounds.get(p.asset);
        if (!b) continue;
        const k = p.scale ?? 1, yaw = -p.yaw, c = Math.cos(yaw), s = Math.sin(yaw), y0 = p.y ?? world.terrain.groundAt(p.x, p.z);
        // a local box (model space, scaled) into the world: centre turned, extent kept
        const put = (min, max) => {
            const lx = (min[0] + max[0]) / 2 * k, lz = (min[2] + max[2]) / 2 * k;
            const cx = p.x + lx * c + lz * s, cz = p.z - lx * s + lz * c, hx = (max[0] - min[0]) / 2 * k, hz = (max[2] - min[2]) / 2 * k;
            boxes.push({ kind: 'wall', yaw, min: [cx - hx, y0 + min[1] * k, cz - hz], max: [cx + hx, y0 + max[1] * k, cz + hz] });
        };
        if (/hangar/.test(p.asset)) {
            // the arch's long sides (the long axis is open at both ends)
            const longX = b.max[0] - b.min[0] > b.max[2] - b.min[2], t = .6, h = [b.min[1], b.min[1] + (b.max[1] - b.min[1]) * .45];
            if (longX) { put([b.min[0], h[0], b.min[2]], [b.max[0], h[1], b.min[2] + t]); put([b.min[0], h[0], b.max[2] - t], [b.max[0], h[1], b.max[2]]); }
            else { put([b.min[0], h[0], b.min[2]], [b.min[0] + t, h[1], b.max[2]]); put([b.max[0] - t, h[0], b.min[2]], [b.max[0], h[1], b.max[2]]); }
        }
        else put(b.min, b.max);
    }
    world.addSolids(boxes);
    return boxes.length;
}
