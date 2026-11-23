import { split, MATERIAL_WORDS, ROLE_WORDS, wordOf, surfacePoints, fillOf, breakOf } from "@polywar/destruction";
import type { Destructible, BakedPiece, Material } from "@polywar/destruction";
import { readGlb } from "./glb";

export type BakeOptions = {
    /** what a grey part with no telling material name is (default concrete) */
    grey?: Material;
    /** only these nodes (default every unskinned mesh node) */
    nodes?: (name: string) => boolean;
    /** force a material on nodes by name (when the model doesn't say): [regex, material] */
    as?: [RegExp, Material][];
};

/**
 * A glb's breakable pieces, per node: each node's mesh split into its loose parts (`@polywar/destruction` split), the
 * material from the primitive's material name (else the node name, else its colour), the role from the names
 * (pole, rope, canvas, wheel, door, ...). Returns the json and the float data (.bin) it points into.
 */
export function bake(glb: Uint8Array, options: BakeOptions = {}): { json: Destructible; bin: Uint8Array } {
    const parts = readGlb(glb).filter(p => !options.nodes || options.nodes(p.node));
    const byNode = new Map<string, typeof parts>();
    for (const p of parts) { if (!byNode.has(p.node)) byNode.set(p.node, []); byNode.get(p.node)!.push(p); }
    const floats: number[] = [];
    const put = (a?: Float32Array): [number, number] | undefined => { if (!a) return undefined; const at = floats.length; for (const v of a) floats.push(+v.toFixed(5)); return [at, a.length]; };
    const json: Destructible = { version: 1, nodes: {} };
    for (const [node, list] of byNode)
    {
        const pieces = split(list.map((p, i) => ({ ...p, part: i, material: options.as?.find(([re]) => re.test(node))?.[1] ?? wordOf(MATERIAL_WORDS, p.material, node) })), { grey: options.grey });
        json.nodes[node] = pieces.map((piece): BakedPiece => {
            const src = list[piece.mesh.part ?? 0];
            const { mesh, ...rest } = piece;
            const fill = +fillOf(mesh.positions, rest.size).toFixed(2);
            return {
                ...rest,
                at: rest.at.map(v => +v.toFixed(4)) as typeof rest.at, size: rest.size.map(v => +v.toFixed(4)) as typeof rest.size,
                rotation: rest.rotation.map(v => +v.toFixed(5)) as typeof rest.rotation,
                role: wordOf(ROLE_WORDS, src.material) ?? rest.role, source: src.material,
                fill, break: breakOf(rest.material, rest.size, fill),
                shape: surfacePoints(mesh.positions, (mesh as { indices?: ArrayLike<number> }).indices),
                mesh: { positions: put(mesh.positions)!, normals: put(mesh.normals)!, colors: put(mesh.colors), uvs: put(mesh.uvs), part: mesh.part },
            };
        });
    }
    return { json, bin: new Uint8Array(new Float32Array(floats).buffer) };
}
