import type { WaterLook } from "@polywar/water";
export type Point3 = [number, number, number];

/** Biomes in palette order; the mesh `data.x` attribute is the index. */
export const BIOMES = ["ocean", "lake", "beach", "grassland", "savanna", "desert", "forest", "hills", "plateau", "mountain", "snow", "river"] as const;
export type Biome = typeof BIOMES[number];

export type Debug = "" | "biome" | "height" | "slope" | "moisture" | "temperature" | "flow" | "cover" | "albedo";

export type TerrainLook = {
    /** sRGB hex per biome */
    colors: Record<Biome, string>;
    /** steep faces turn to rock: slope (0 flat, 1 vertical) where it starts, and how soft */
    rock: { color: string; slope: number; softness: number };
    /** snow cap above this height in metres, softened over `softness` metres; snow avoids steep faces */
    snow: { color: string; height: number; softness: number; slope: number };
    /**
     * Painted ground in flat patches. `washes` 0..1: layered billowy blotches (about `size` metres), each overlap one flat colour,
     * `rim` 0..1 darker line along patch edges, `warmth` 0..1 warm light / cool deep, `grain` 0..1 fine speckle,
     * `pixel` metres per paint cell (0 smooth edges): everything steps like pixel art.
     * Biome borders (needs `material.biomes(map)`) bleed `edge` metres as the same billowy shapes (0: the mesh's borders).
     */
    paint: { edge: number; size: number; washes: number; rim: number; warmth: number; grain: number; pixel: number };
    /**
     * The grass ground, where the cover map (`material.cover(map)`) has grass (R): the terrain colour goes `blend` (0..1)
     * of the way to `color`, the patches the same way to theirs, dry (G) towards `dry`, all times `darken`.
     * `edge` 0..1: how much cover a cell needs to turn grassy. Tufts take this colour from the baked albedo (`bakeAlbedo`).
     */
    grass: { color: string; dry: string; blend: number; darken: number; edge: number; patches: { color: string; scale: number; threshold: number; softness: number }[] };
    /** colours of ways painted on the ground (`material.paths(map)`) */
    paths: { dirt: string; gravel: string };
    /** random brightness per face 0..1: the low poly look */
    variation: number;
    /** true: one normal per face (faceted); false: smooth normals */
    flat: boolean;
    /** toon bands, 0 smooth */
    bands: number;
    lighting: { wrap: number; steepness: number };
    /** contour line every n metres, 0 off */
    contours: number;
    /** height range for the height debug, metres */
    range: [number, number];
    debug: Debug;
};

/** Biome (and water distance) per grid node (row major, z rows, node 0 at -size/2), what the painted borders read. `@polywar/terrain`'s data fits. */
export type BiomeMap = { n: number; size: number; biome: Uint8Array };

/**
 * Control map over the ground: `n`² RGBA8 texels over `size` metres, centred on the origin, row 0 at -size/2 (z).
 * R grass density, G dry, B grass height (0..255 = 0..2 times), A flowers. Same grid for the ground and the tufts.
 */
export type CoverMap = { data: Uint8Array; n: number; size: number };

/** Grass at a spot read from a cover map; `@polywar/grass` `GrassAt` fits. */
export type CoverAt = { density: number; height: number; dry: number; flowers: number };

/** The ground colour seen from above (`bakeAlbedo`): sRGB RGBA8 texture over `size` metres, v = .5 - z / size. */
export type Albedo = { texture: WebGLTexture; size: number };

/** What the ground needs from the water: its underwater look (bed tint, fog) and the surface over the eye (null: eye above water). */
export type Underwater = { time: number; under: WaterLook["under"]; eyeSurface: number | null };

/** Same shape as the polywar `Renderer.light`, so that one can be passed in. Colours linear. */
export type Light = {
    sunDirection: Point3;
    sunColor: Point3;
    sunStrength: number;
    sky: Point3;
    ground: Point3;
    ambient: number;
    fogColor: Point3;
    fogDensity: number;
    /** height fog (`@polywar/fog`), optional */
    fogFalloff?: number;
    fogBase?: number;
    /** sun shadows (`@polywar/shadows`), optional */
    shadow?: import("@polywar/shadows").ShadowSource | null;
};

/** What the material needs from a camera; `@papit/game-engine`'s `Camera` fits. */
export type View = {
    viewMatrix: ArrayLike<number>;
    projectionMatrix: ArrayLike<number>;
    worldPosition?: { x: number; y: number; z: number };
};
