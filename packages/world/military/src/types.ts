/** what the builder reads from the world, metres */
export type MilitaryGround = {
    height(x: number, z: number): number;
    /** true on water (sea, lake, river) */
    water?(x: number, z: number): boolean;
};

export type MilitaryKind = "camp" | "airfield" | "hill" | "coast";

/** the area the world hands over */
export type MilitaryArea = {
    x: number; z: number; radius: number;
    /** where the road touches it: the gate goes this side */
    entry?: { x: number; z: number };
};

export type MilitaryOptions = {
    seed: number;
    kind: MilitaryKind;
    /** asset names (the world maps them to models): change to reskin */
    assets: MilitaryAssets;
};

export type MilitaryAssets = {
    hut: string; hangar: string; tower: string; watchtower: string; tent: string; bigtent: string; fence: string;
    flag: string; siren: string; crate: string; barrel: string; sandbags: string; nest: string; aa: string;
    hillBunker: string; pillbox: string; casemate: string; hedgehog: string; tooth: string;
    runway: string; runwayEnd: string; apron: string; light: string; windsock: string;
};

/**
 * one model placed. `yaw` radians, farm convention: local (a, b) -> world (x + a cos - b sin, z + a sin + b cos);
 * the models' front is local -z, so it faces (sin yaw, -cos yaw). `y`: set when it isn't simply on the ground
 */
export type MilitaryPiece = { asset: string; x: number; z: number; y?: number; yaw: number; scale: number; kind: "building" | "prop" | "pad"; /** what it breaks as (`@polywar/destruction` material), for the game to wire: none = not breakable */ breakable?: "concrete" | "sandbag" | "steel" | "wood" };

/** ground made flat: an oriented rectangle at height `y`, blended out over `blend` m; painted, no grass */
export type MilitaryPad = { x: number; z: number; w: number; d: number; yaw: number; y: number; blend: number; paint: "gravel" | "dirt" | null };

export type MilitaryLayout = {
    kind: MilitaryKind;
    area: MilitaryArea;
    /** the way the base looks / shoots (the sea, the valley, the road): radians, same convention as a piece's yaw */
    facing: number;
    pieces: MilitaryPiece[];
    pads: MilitaryPad[];
    /** fence lines (the `fence` asset along them, a post every segment), xz */
    fences: [number, number][][];
    /** keep nature off: circles */
    clear: { x: number; z: number; r: number }[];
    /** where a player starts (airfield: by the tower) */
    spawn?: { x: number; z: number };
    /** plane spots (airfield apron): nose direction dx / dz (world, unit) */
    parking?: { x: number; z: number; dx: number; dz: number }[];
};
