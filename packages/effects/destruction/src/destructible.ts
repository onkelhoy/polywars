import type { Material, Quat, Point3 } from "./types";
import type { SplitPiece } from "./split";

/** what a part is for (from its node / material name): the game picks how it breaks */
export type Role = "post" | "plank" | "rung" | "pole" | "rope" | "canvas" | "wall" | "roof" | "wheel" | "door" | "hood" | "glass" | "shell";

/** one node of a baked model: its pieces (mesh data in the .bin) */
export type BakedPiece = Omit<SplitPiece, "mesh" | "role"> & {
    role: Role | SplitPiece["role"];
    /** the node's material name (as the model has it) */
    source?: string;
    mesh: { positions: [number, number]; normals: [number, number]; colors?: [number, number]; uvs?: [number, number]; part?: number };
    /** how much of its box the mesh fills (1 = a real box; a ramp ~.5) */
    fill?: number;
    /**
     * how it breaks, from material + shape: `snap` (long thin wood: in half, a split end), `splinter` (thick wood: a
     * few splinters), `bend` (metal: folds, comes off whole), `wall` (a concrete / stone slab: holes, crumbles),
     * `crumble` (a concrete / stone block: rubble), `tear` (cloth), `shatter` (glass), `snapRope`
     */
    break?: BreakMode;
    /** its surface sampled on a .15 m grid, piece frame, flat xyz: the host fits collision boxes to it (openings stay open) */
    shape?: number[];
};
export type BreakMode = "snap" | "splinter" | "bend" | "wall" | "crumble" | "tear" | "shatter" | "snapRope";

/** a triangle soup's volume over its box's: 1 a real box */
export function fillOf(positions: ArrayLike<number>, size: Point3) {
    let v = 0;
    for (let i = 0; i + 8 < positions.length; i += 9)
    {
        const a = [positions[i], positions[i + 1], positions[i + 2]], b = [positions[i + 3], positions[i + 4], positions[i + 5]], c = [positions[i + 6], positions[i + 7], positions[i + 8]];
        v += (a[0] * (b[1] * c[2] - b[2] * c[1]) + a[1] * (b[2] * c[0] - b[0] * c[2]) + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6;
    }
    return Math.min(1, Math.abs(v) / Math.max(1e-9, size[0] * size[1] * size[2]));
}

/** how a piece breaks: by material, then shape (long / thin vs chunky, slab vs block) */
export function breakOf(material: Material, size: Point3, fill: number): BreakMode {
    const s = [...size].sort((a, b) => b - a), long = s[0], thick = s[1];
    switch (material)
    {
        case "cloth": return "tear";
        case "rope": return "snapRope";
        case "glass": return "shatter";
        case "metal": return "bend";
        case "wood": return long > thick * 4 ? "snap" : "splinter";
        default: return fill > .85 && s[1] > .8 && s[2] < 1 ? "wall" : "crumble";
    }
}

/** `<name>.destructible.json`: per node name its pieces; `bin` the float data (offset, count in floats) */
export type Destructible = { version: 1; nodes: Record<string, BakedPiece[]> };

/** materials by keyword in a material / node name, first match wins */
export const MATERIAL_WORDS: [RegExp, Material][] = [
    [/canvas|cloth|fabric|tarp|tent/i, "cloth"],
    [/rope|cord|string|guy/i, "rope"],
    [/glass|window|pane/i, "glass"],
    [/metal|steel|iron|tin|zinc|corrugat|alu|rust|barrel|drum/i, "metal"],
    [/concrete|stone|brick|cement|rock|block/i, "concrete"],
    [/wood|plank|log|bark|timber|pole|stick|beam|board/i, "wood"],
];
export const ROLE_WORDS: [RegExp, Role][] = [
    [/rope|guy/i, "rope"], [/canvas|cloth|tarp/i, "canvas"], [/pole|stick|stake|peg/i, "pole"],
    [/wheel|tyre|tire/i, "wheel"], [/door/i, "door"], [/hood|bonnet/i, "hood"], [/glass|window/i, "glass"],
    [/barrel|drum|tank/i, "shell"], [/roof/i, "roof"], [/wall/i, "wall"],
    [/beam|post|pillar|column|leg/i, "post"], [/plank|board|rail|slat/i, "plank"], [/rung|step/i, "rung"],
];
/** the first name (most telling first: the material's, then the node's) any word matches */
export const wordOf = <T>(words: [RegExp, T][], ...names: (string | undefined)[]) => {
    for (const n of names) if (n) for (const [re, v] of words) if (re.test(n)) return v;
    return undefined;
};

/** a baked piece with its typed arrays (views into the .bin) */
export type LoadedPiece = Omit<BakedPiece, "mesh"> & { at: Point3; rotation: Quat; mesh: { positions: Float32Array; normals: Float32Array; colors?: Float32Array; uvs?: Float32Array; part?: number } };

/** fetch `<base>.destructible.json` + `.bin`: per node its pieces, or null when the asset has none baked */
export async function loadDestructible(base: string): Promise<Map<string, LoadedPiece[]> | null> {
    const [j, b] = await Promise.all([fetch(`${base}.destructible.json`), fetch(`${base}.destructible.bin`)]);
    if (!j.ok || !b.ok) return null;
    const json = await j.json() as Destructible, bin = await b.arrayBuffer();
    const view = (r?: [number, number]) => r ? new Float32Array(bin, r[0] * 4, r[1]) : undefined;
    const out = new Map<string, LoadedPiece[]>();
    for (const [node, pieces] of Object.entries(json.nodes))
        out.set(node, pieces.map(p => ({ ...p, mesh: { positions: view(p.mesh.positions)!, normals: view(p.mesh.normals)!, colors: view(p.mesh.colors), uvs: view(p.mesh.uvs), part: p.mesh.part } })));
    return out;
}

/** a mesh's surface as points on a `cell` grid (triangle soup or indexed), flat xyz */
export function surfacePoints(positions: ArrayLike<number>, indices?: ArrayLike<number>, cell = .15): number[] {
    const seen = new Set<string>(), out: number[] = [];
    const tri = indices ? indices.length : positions.length / 3;
    const P = (k: number) => { const i = (indices ? indices[k] : k) * 3; return [positions[i], positions[i + 1], positions[i + 2]]; };
    for (let t = 0; t + 2 < tri; t += 3)
    {
        const a = P(t), b = P(t + 1), c = P(t + 2);
        const n = Math.max(1, Math.ceil(Math.max(Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]), Math.hypot(c[0] - a[0], c[1] - a[1], c[2] - a[2])) / (cell * .5)));
        for (let i = 0; i <= n; i++) for (let j = 0; i + j <= n; j++)
        {
            const u = i / n, v = j / n, q = [0, 1, 2].map(k => a[k] + (b[k] - a[k]) * u + (c[k] - a[k]) * v);
            const g = q.map(x => Math.round(x / cell)), key = g.join(",");
            if (seen.has(key)) continue;
            seen.add(key);
            out.push(...g.map(x => +(x * cell).toFixed(3)));
        }
    }
    return out;
}

/**
 * boxes (axis aligned, world) fitted to points on a `cell` grid: runs along x, merged along z with the same span;
 * a sloped canvas becomes steps, an opening stays open
 */
export function fitBoxes(points: ArrayLike<number>, cell = .3): { min: Point3; max: Point3 }[] {
    const occ = new Set<string>();
    let lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (let k = 0; k + 2 < points.length; k += 3)
    {
        const g = [0, 1, 2].map(i => Math.floor(points[k + i] / cell));
        occ.add(g.join(","));
        lo = lo.map((v, i) => Math.min(v, g[i])); hi = hi.map((v, i) => Math.max(v, g[i]));
    }
    const flat: { min: Point3; max: Point3 }[] = [];
    for (let y = lo[1]; y <= hi[1]; y++)
    {
        // runs per z row
        let open = new Map<string, { x0: number; x1: number; z0: number; z1: number }>();
        for (let z = lo[2]; z <= hi[2] + 1; z++)
        {
            const next = new Map<string, { x0: number; x1: number; z0: number; z1: number }>();
            for (let x = lo[0]; x <= hi[0] && z <= hi[2]; x++)
            {
                if (!occ.has(`${x},${y},${z}`)) continue;
                let x1 = x;
                while (occ.has(`${x1 + 1},${y},${z}`)) x1++;
                const key = `${x},${x1}`, prev = open.get(key);
                next.set(key, prev ? { ...prev, z1: z } : { x0: x, x1, z0: z, z1: z });
                x = x1;
            }
            for (const [key, r] of open) if (!next.has(key) || next.get(key) !== undefined && next.get(key)!.z0 !== r.z0)
                flat.push({ min: [r.x0 * cell, y * cell, r.z0 * cell], max: [(r.x1 + 1) * cell, (y + 1) * cell, (r.z1 + 1) * cell] });
            open = next;
        }
    }
    // the same rectangle on the layer above: one taller box (walls, posts)
    const top = new Map<string, { min: Point3; max: Point3 }>(), out: { min: Point3; max: Point3 }[] = [];
    for (const b of flat)
    {
        const key = (y: number) => `${b.min[0]},${b.min[2]},${b.max[0]},${b.max[2]},${y.toFixed(3)}`;
        const below = top.get(key(b.min[1]));
        if (below) { top.delete(key(b.min[1])); below.max[1] = b.max[1]; top.set(key(below.max[1]), below); continue; }
        out.push(b);
        top.set(key(b.max[1]), b);
    }
    return out;
}
