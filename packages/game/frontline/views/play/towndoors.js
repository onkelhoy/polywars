// The towns' doors swing (World `swingDoors`: the kit drawer leaves them out): every door leaf of the settlements in
// @polywar/doors (E opens / shuts, away from you), drawn swinging near the camera, solid for you when shut.
// Online: a use goes to the others (`door`: index, from where).
import { worldDoors, compose, kitSource } from '@polywar/building-builder';
import { Doors } from '@polywar/doors';
import { Model } from '@polywar/renderer';
import { Matrix4 } from '@papit/matrix';

const KIT = '/assets/models/buildings/modular-village';
const C = 16;
const mul = (a, b) => { const o = new Array(16).fill(0); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k]; return o; };

export async function townDoors({ gl, renderer, world }) {
    const doors = new Doors(), leaves = worldDoors(world.doorPieces), source = kitSource(KIT), models = new Map();
    const list = leaves.map(l => ({ door: doors.add({ hinge: l.hinge, end: l.end, height: l.height, thick: l.thick }), piece: l.piece, closed: l.matrix }));
    await Promise.all([...new Set(leaves.map(l => l.piece))].map(async name => {
        try { models.set(name, new Model(gl, await compose([{ piece: name, matrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1] }], source))); } catch (e) { console.warn('door', name, e); }
    }));
    // a 16 m grid of doors for colliders / reach
    const grid = new Map();
    for (const d of list) { const k = Math.floor(d.door.hinge[0] / C) + ',' + Math.floor(d.door.hinge[2] / C); (grid.get(k) ?? grid.set(k, []).get(k)).push(d); }
    const nearList = (x, z) => { const out = []; const i = Math.floor(x / C), j = Math.floor(z / C); for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const d of grid.get((i + a) + ',' + (j + b)) ?? []) out.push(d); return out; };
    const solo = new Doors();
    return {
        doors, count: list.length,
        /** shut leaves near x / z (the mover's turned boxes) */
        colliders(x, z) {
            const near = nearList(x, z);
            if (!near.length) return [];
            solo.list.length = 0; for (const d of near) solo.list.push(d.door);
            return solo.colliders(x, z);
        },
        /** E: the door in reach; true when one was there. `onuse(index, x, z)` for the network */
        use(feet) {
            const d = doors.near(feet[0], feet[1] + 1, feet[2]);
            if (!d) return false;
            doors.use(d, feet[0], feet[2]);
            this.onuse?.(doors.list.indexOf(d), feet[0], feet[2]);
            return true;
        },
        /** bots open a shut door they walk up to (they have no E): feet positions; on the host / offline */
        botsAt(feet) {
            for (const f of feet) for (const d of nearList(f[0], f[2])) {
                if (d.door.target !== 0 || d.door.locked) continue;
                const h = d.door.hinge, mx = h[0] + Math.cos(d.door.yaw) * d.door.width / 2, mz = h[2] - Math.sin(d.door.yaw) * d.door.width / 2;
                if (Math.hypot(f[0] - mx, f[2] - mz) > 1.3 || Math.abs(f[1] - h[1]) > 1.5) continue;
                doors.use(d.door, f[0], f[2]);
                this.onuse?.(list.indexOf(d), f[0], f[2]);
            }
        },
        /** someone else used door `i` from x / z */
        remote(i, x, z) { const d = list[i]; if (d) doors.use(d.door, x, z); },
        update(dt) { doors.update(dt); },
        draw(camera) {
            const cx = camera?.position?.[0] ?? 0, cz = camera?.position?.[2] ?? 0;
            for (const d of list) if (Math.abs(d.door.hinge[0] - cx) < 80 && Math.abs(d.door.hinge[2] - cz) < 80) models.get(d.piece)?.draw(renderer, Matrix4.create(mul(doors.swing(d.door), d.closed)));
        },
    };
}
