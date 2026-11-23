import type { Material, Quat, Vec3 } from "./types";
import type { SplitPiece } from "./split";

/** what a part is for (from its node / material name): the game picks how it breaks */
export type Role = "post" | "plank" | "rung" | "pole" | "rope" | "canvas" | "wall" | "roof" | "wheel" | "door" | "hood" | "glass" | "shell";

/** one node of a baked model: its pieces (mesh data in the .bin) */
export type BakedPiece = Omit<SplitPiece, "mesh" | "role"> & {
    role: Role | SplitPiece["role"];
    /** the node's material name (as the model has it) */
    source?: string;
    mesh: { positions: [number, number]; normals: [number, number]; colors?: [number, number]; uvs?: [number, number]; part?: number };
};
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
];
/** the first name (most telling first: the material's, then the node's) any word matches */
export const wordOf = <T>(words: [RegExp, T][], ...names: (string | undefined)[]) => {
    for (const n of names) if (n) for (const [re, v] of words) if (re.test(n)) return v;
    return undefined;
};

/** a baked piece with its typed arrays (views into the .bin) */
export type LoadedPiece = Omit<BakedPiece, "mesh"> & { at: Vec3; rotation: Quat; mesh: { positions: Float32Array; normals: Float32Array; colors?: Float32Array; uvs?: Float32Array; part?: number } };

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
