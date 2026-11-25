import { loadGLTF, type GLTF } from "@papit/game-mesh";
import { readMaps, type MapUrls } from "@polywar/textured";
import type { PieceName } from "./catalog";

/** where the kit glb files live, `<base>/<Piece>.glb` */
export type PieceSource = (piece: PieceName) => string;
/** flat stone pieces that exist as one quad + maps (`<kit>/baked/<Piece>/model.glb`, see tools/bake-village.mjs) */
export const BAKED: ReadonlySet<string> = new Set(["Cobblestone_Floor_1", "Stone_Floor_1", "Stone_Floor_2", ...[1, 2, 3, 4].map(n => `Cobblestone_Dirt_Transition_${n}`), ...[1, 2, 3, 4, 5].map(n => `Stone_Wall_${n}`)]);
const trim = (s: string) => s.replace(/\/$/, "");
/** kit folder `base` (`<base>/<Piece>.glb`); pieces in `BAKED` come from `<base>/baked/<Piece>/model.glb` unless `baked` is false */
export const kitSource = (base: string, baked = true): PieceSource => piece => baked && BAKED.has(piece) ? `${trim(base)}/baked/${piece}/model.glb` : `${trim(base)}/${piece}.glb`;

type Maps = (MapUrls | undefined)[][];
const cache = new Map<string, Promise<(GLTF & { maps: Maps }) | null>>();
const load = (url: string) => {
    if (!cache.has(url)) cache.set(url, Promise.all([loadGLTF(url), readMaps(url).catch(() => [] as Maps)])
        .then(([gltf, maps]) => Object.assign(gltf, { maps }))
        .catch(() => { cache.delete(url); return null; }));
    return cache.get(url)!;
};

/**
 * One GLTF with every placement as a node, meshes shared per piece.
 * Only real kit files are drawn; pieces whose glb fails to load are skipped and listed in `missing`.
 * `maps` holds the texture urls per mesh/primitive (baked pieces), as `@polywar/3d-asset-preview` reads them.
 */
export async function compose<P extends string = PieceName>(pieces: { piece: P; matrix: number[] }[], source: (piece: P) => string): Promise<GLTF & { missing: P[]; maps: Maps }> {
    const gltf: GLTF & { missing: P[]; maps: Maps } = { meshes: [], nodes: [], skins: [], roots: [], animations: [], missing: [], maps: [] };
    const roots = new Map<P, number[]>();
    const names = [...new Set(pieces.map(p => p.piece))];
    const files = await Promise.all(names.map(n => load(source(n))));
    names.forEach((name, i) => {
        const file = files[i];
        if (!file)
        {
            gltf.missing.push(name);
            roots.set(name, []);
            return;
        }
        const mesh = gltf.meshes.length, node = gltf.nodes.length;
        gltf.meshes.push(...file.meshes);
        gltf.maps.push(...file.meshes.map((_, m) => file.maps[m] ?? []));
        gltf.nodes.push(...file.nodes.map(n => ({ ...n, skin: undefined, mesh: n.mesh === undefined ? undefined : n.mesh + mesh, children: n.children.map(c => c + node) })));
        roots.set(name, file.roots.map(r => r + node));
    });
    for (const p of pieces)
    {
        if (!roots.get(p.piece)!.length) continue;
        gltf.nodes.push({ name: p.piece, children: roots.get(p.piece)!, translation: [0, 0, 0], rotation: [0, 0, 0, 1], scale: [1, 1, 1], matrix: p.matrix });
        gltf.roots.push(gltf.nodes.length - 1);
    }
    return gltf;
}

/** kit piece kinds for drawing: far stand-ins, small bits (near only), walls + roofs (shell) */
const DETAIL = /(Wall_Prop|Prop_|Accent|Support|Wood_|Chimney|Canopy|Kit_Window|Baseboard|Curb|Waterwheel|Sewer|Gravestone|GraveCross|Banner|Torch)/;
export const kitKind = (piece: string) => piece.includes("/standin/") ? "far" : DETAIL.test(piece) ? "detail" : "shell";
/**
 * Where a placed piece's lod lives (`<base><piece>.lodN.glb`, base like `/assets/models/`): stand-ins and baked pieces have none,
 * roofs never thin out (a house is its roof from afar), castle kit pieces go to lod 3, the rest to lod 2.
 */
export const kitLodUrl = (base: string) => (piece: string, lod: number): string | undefined => {
    const full = `${base}${piece}.glb`;
    if (!lod) return full;
    if (piece.includes("/standin/") || piece.includes("/baked/") || /\/Roof_/.test(piece)) return undefined;
    if (lod > (piece.includes("/simplepolygon/") ? 3 : 2)) return undefined;
    return `${base}${piece}.lod${lod}.glb`;
};
