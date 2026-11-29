import { PIECES, type PieceName } from "./catalog";
import type { Building, Placement } from "./types";

type V3 = [number, number, number];
/** a box in building space (axis aligned: kit pieces turn in 90° steps); `kind` what it is */
export type SolidBox = { min: V3; max: V3; kind: "wall" | "floor" | "step" | "prop"; /** index into `building.pieces` */ piece?: number };
/** a box placed in the world: unturned extent round its centre, turned by `yaw` (radians, Y rotation) */
export type PlacedBox = SolidBox & { yaw: number };
/** a door leaf: `matrix` the kit piece's (building space), hinge + swing width in the piece's own frame */
export type DoorLeaf = { piece: PieceName; matrix: number[]; hinge: V3; width: number; height: number; thick: number };

/** piece (local) box: what of its bounds is solid, by name; undefined = not solid (roofs, trims, lamps, signs) */
function shape(name: string): { boxes: [V3, V3][]; kind: SolidBox["kind"] } | undefined {
    const b = PIECES[name as PieceName] as readonly number[] | undefined;
    if (!b) return;
    const [x0, y0, z0, x1, y1, z1] = b;
    // walls stand on the -X edge, facing +X: a slab .25 thick
    const slab = (a: number, c: number): [V3, V3] => [[x0, y0, a], [Math.min(x1, x0 + .25), y1, c]];
    // doorways and arches (an opening framed in stone): two jambs, the opening between
    if (/Doorway|Arch/.test(name))
    {
        // two jambs, the opening between them (full storey height: the floor above is another piece)
        const j = name.includes("Wide") || name.includes("Arch") ? .25 : .15;
        return { kind: "wall", boxes: [slab(z0, z0 + j), slab(z1 - j, z1)] };
    }
    if (/^Stucco_Block|^Stucco_Window|^Kit_Window|^Stone_Wall/.test(name)) return { kind: "wall", boxes: [name.startsWith("Stucco_Block") ? [[x0, y0, z0], [x1, y1, z1]] : slab(z0, z1)] };
    if (/Floor/.test(name) && !/^Cobblestone|^Dirt/.test(name)) return { kind: "floor", boxes: [[[x0, y0, z0], [x1, y1, z1]]] };
    if (/Steps|Stone_Pillar|Post_Large/.test(name)) return { kind: "step", boxes: [[[x0, y0, z0], [x1, y1, z1]]] };
    if (/^Prop_(Barrel|Crate|Cart|Well_1|Hay|Boat)/.test(name)) return { kind: "prop", boxes: [[[x0, y0, z0], [x1, y1, z1]]] };
}

/** a point through a column-major 4x4 */
const apply = (m: number[], x: number, y: number, z: number): V3 => [m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13], m[2] * x + m[6] * y + m[10] * z + m[14]];

function boxOf(p: Placement, lo: V3, hi: V3): [V3, V3] {
    const a = apply(p.matrix, lo[0], lo[1], lo[2]), b = apply(p.matrix, hi[0], hi[1], hi[2]);
    return [[Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.min(a[2], b[2])], [Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.max(a[2], b[2])]];
}

/**
 * What of a house is solid, in building space: wall slabs (doorways leave the opening), floors, steps, props; and its door leaves.
 * Rough: windows are full walls, roofs are not solid (no climbing), upper storeys have no stairs.
 */
export function solids(b: Building): { boxes: SolidBox[]; doors: DoorLeaf[] } {
    const boxes: SolidBox[] = [], doors: DoorLeaf[] = [];
    b.pieces.forEach((p, i) => {
        if (p.piece.startsWith("Wall_Prop_Door"))
        {
            // the leaf fills the doorway it sits in (2 cells wide = 1.5 m, a storey tall), hinged on its -Z edge
            const [x0, , z0, x1] = PIECES[p.piece] as readonly number[];
            doors.push({ piece: p.piece, matrix: p.matrix, hinge: [(x0 + x1) / 2, 0, -.75], width: 1.5, height: 2, thick: Math.max(.06, x1 - x0) });
            return;
        }
        const s = shape(p.piece);
        if (!s) return;
        for (const [lo, hi] of s.boxes) { const [min, max] = boxOf(p, lo, hi); boxes.push({ min, max, kind: s.kind, piece: i }); }
    });
    return { boxes, doors };
}

/** yaw (radians) of a matrix's Y rotation */
export const yawOf = (m: number[]) => Math.atan2(-m[2], m[0]);

/** building space boxes into the world by the house's matrix (any yaw, uniform scale): each keeps its extent, turned round its new centre */
export function place(boxes: SolidBox[], m: number[]): PlacedBox[] {
    const yaw = yawOf(m), k = Math.hypot(m[0], m[1], m[2]);
    return boxes.map(b => {
        const c = apply(m, (b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2, (b.min[2] + b.max[2]) / 2);
        const hx = (b.max[0] - b.min[0]) / 2 * k, hy = (b.max[1] - b.min[1]) / 2 * k, hz = (b.max[2] - b.min[2]) / 2 * k;
        return { kind: b.kind, piece: b.piece, yaw, min: [c[0] - hx, c[1] - hy, c[2] - hz], max: [c[0] + hx, c[1] + hy, c[2] + hz] };
    });
}

/** a house's door leaves into the world (house matrix): hinge + free edge at the foot, the leaf's closed matrix to draw */
export function leaves(doors: DoorLeaf[], m: number[]) {
    const mul = (a: number[], b: number[]) => { const o = new Array(16).fill(0); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k]; return o; };
    return doors.map(d => {
        const w = mul(m, d.matrix), [hx, hy, hz] = d.hinge, k = Math.hypot(m[0], m[1], m[2]);
        return { piece: d.piece, matrix: w, hinge: apply(w, hx, hy, hz), end: apply(w, hx, hy, hz + d.width), height: d.height * k, thick: d.thick * k };
    });
}

/**
 * Solid boxes of kit pieces already placed in the world (a settlement's `pieces`, any yaw, uniform scale): each box
 * keeps its extent round its world centre, turned by the piece's yaw (`@polywar/mover` turned boxes). Doorways stay open.
 */
export function worldSolids(placements: { piece: string; matrix: number[] }[]): PlacedBox[] {
    const out: PlacedBox[] = [];
    for (const p of placements)
    {
        const s = shape(p.piece.slice(p.piece.lastIndexOf("/") + 1));
        if (!s) continue;
        const m = p.matrix, k = Math.hypot(m[0], m[1], m[2]), yaw = yawOf(m);
        for (const [lo, hi] of s.boxes)
        {
            const c = apply(m, (lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2);
            const hx = (hi[0] - lo[0]) / 2 * k, hy = (hi[1] - lo[1]) / 2 * k, hz = (hi[2] - lo[2]) / 2 * k;
            out.push({ kind: s.kind, yaw, min: [c[0] - hx, c[1] - hy, c[2] - hz], max: [c[0] + hx, c[1] + hy, c[2] + hz] });
        }
    }
    return out;
}

/**
 * Door leaves of kit pieces already placed in the world (a settlement's `pieces`): piece name (without its folder),
 * closed world matrix, hinge + free edge at the foot, height, thickness (`@polywar/doors` specs; draw the leaf with
 * `swing(door)` times `matrix`).
 */
export function worldDoors(placements: { piece: string; matrix: number[] }[]) {
    const out: { piece: PieceName; matrix: number[]; hinge: V3; end: V3; height: number; thick: number }[] = [];
    for (const p of placements)
    {
        const name = p.piece.slice(p.piece.lastIndexOf("/") + 1);
        if (!name.startsWith("Wall_Prop_Door")) continue;
        const b = PIECES[name as PieceName] as readonly number[] | undefined;
        if (!b) continue;
        const [x0, , , x1] = b, m = p.matrix, k = Math.hypot(m[0], m[1], m[2]), hx = (x0 + x1) / 2;
        out.push({ piece: name as PieceName, matrix: m, hinge: apply(m, hx, 0, -.75), end: apply(m, hx, 0, .75), height: 2 * k, thick: Math.max(.06, x1 - x0) * k });
    }
    return out;
}
