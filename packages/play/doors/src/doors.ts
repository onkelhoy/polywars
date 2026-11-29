type V3 = [number, number, number];

/** a door in the world: the hinge and the free edge (both at the foot, closed), height, leaf thickness */
export type DoorSpec = { hinge: V3; end: V3; height: number; thick?: number; locked?: boolean; open?: boolean; id?: string };

export type Door = {
    id: string;
    hinge: V3;
    /** leaf length (m) and its direction closed (yaw, radians: Y rotation of +X) */
    width: number; yaw: number; height: number; thick: number;
    locked: boolean;
    /** swing now / wanted (radians, + = turns like yaw), the side it opens to */
    angle: number; target: number;
};

/** box collider (as `@polywar/mover` takes it: unturned extent round its centre + yaw) */
export type DoorBox = { kind: "box"; min: V3; max: V3; yaw: number; door: Door };

const OPEN = 1.65, SPEED = 3.2;

/**
 * Doors (headless): open / close / locked, swing eased, a turned box per leaf for the mover (and bullets) where it is now.
 * `use(door, x, z)` opens it away from whoever stands at x / z. Draw a leaf with `swing(door)` (rotation round the hinge,
 * column-major 4x4) times the leaf's closed matrix. State (`angle`, `target`, `locked`) is plain data for the network.
 */
export class Doors {
    readonly list: Door[] = [];
    /** after a door was used / tried: `opened` false = it is locked */
    onuse?: (door: Door, opened: boolean) => void;

    add(spec: DoorSpec): Door {
        const dx = spec.end[0] - spec.hinge[0], dz = spec.end[2] - spec.hinge[2];
        const d: Door = {
            id: spec.id ?? `door${this.list.length}`, hinge: [...spec.hinge], width: Math.hypot(dx, dz), yaw: Math.atan2(-dz, dx),
            height: spec.height, thick: spec.thick ?? .08, locked: !!spec.locked, angle: 0, target: 0,
        };
        if (spec.open) d.angle = d.target = OPEN;
        this.list.push(d);
        return d;
    }

    /** the nearest door whose leaf middle is within `reach` of x / y / z */
    near(x: number, y: number, z: number, reach = 1.6): Door | undefined {
        let best: Door | undefined, bd = reach;
        for (const d of this.list)
        {
            const [cx, cz] = this.middle(d), dy = y - (d.hinge[1] + d.height / 2);
            const r = Math.hypot(x - cx, z - cz, dy * .5);
            if (r < bd) { bd = r; best = d; }
        }
        return best;
    }

    /** open (away from x / z) or close; locked doors stay shut */
    use(d: Door, x: number, z: number) {
        if (d.locked) { this.onuse?.(d, false); return false; }
        if (d.target !== 0) d.target = 0;
        else
        {
            // which side of the closed leaf the user is: swing the other way
            const a = d.yaw, side = -(x - d.hinge[0]) * Math.sin(a) - (z - d.hinge[2]) * Math.cos(a);
            d.target = side > 0 ? -OPEN : OPEN;
        }
        this.onuse?.(d, true);
        return true;
    }

    update(dt: number) {
        for (const d of this.list) if (d.angle !== d.target)
        {
            const step = SPEED * dt;
            d.angle = Math.abs(d.target - d.angle) <= step ? d.target : d.angle + Math.sign(d.target - d.angle) * step;
        }
    }

    private middle(d: Door): [number, number] {
        const a = d.yaw + d.angle;
        return [d.hinge[0] + Math.cos(a) * d.width / 2, d.hinge[2] - Math.sin(a) * d.width / 2];
    }

    /** leaf boxes near x / z (within `range`) */
    colliders(x: number, z: number, range = 4): DoorBox[] {
        const out: DoorBox[] = [];
        for (const d of this.list)
        {
            const [cx, cz] = this.middle(d);
            if (Math.abs(cx - x) > range || Math.abs(cz - z) > range) continue;
            const hw = d.width / 2 - .03, ht = d.thick / 2;
            out.push({ kind: "box", door: d, yaw: d.yaw + d.angle, min: [cx - hw, d.hinge[1], cz - ht], max: [cx + hw, d.hinge[1] + d.height, cz + ht] });
        }
        return out;
    }

    /** rotation by the swing round the hinge (column-major 4x4): times the leaf's closed world matrix to draw it */
    swing(d: Door): number[] {
        const c = Math.cos(d.angle), s = Math.sin(d.angle), [hx, , hz] = d.hinge;
        return [c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, hx - c * hx - s * hz, 0, hz + s * hx - c * hz, 1];
    }
}
