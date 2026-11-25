/** what the castle reads from the world */
export type Ground = { height(x: number, z: number): number };

/** the area the world (or the city) hands over, metres */
export type CastleArea = {
    x: number; z: number; radius: number;
    /** the road comes from here, the gate faces it (default: +Z) */
    entry?: { x: number; z: number };
};

/** one model: asset path under `assets/models` (no `.glb`), column-major 4x4 */
export type Placement = { piece: string; matrix: number[] };

/** closed or open polyline, xz metres */
export type Line = [number, number][];

/** wall kit: one set of pieces for `walls()` (castle or city walls) */
export type WallKit = {
    /** wall pieces, picked at random per segment */
    wall: string[];
    /** gate piece (same length as a wall piece) */
    gate: string;
    towers: string[];
    /** towers with a flat top (a flag pole fits) */
    flat: string[];
    /** unscaled wall piece length */
    length: number;
    /** 180 when the kit's walls face -Z (outside) */
    face: number;
    /** degrees added so the piece's length runs along the wall (90: modelled along z) */
    turn: number;
    /** unscaled length of a gate piece that has its own towers (gatehouse); then the gate gets no extra towers */
    gateLength?: number;
    /** wall corners every this many metres by default */
    step: number;
    /** how far the gate's outer face stands out of the wall line (bridge + moat start there), metres */
    gateDepth: number;
    scale: number;
};

export type CastleStyle = "stone" | "gothic" | "ruin" | "bastion";

/** palace: castle + gardens; fortress: barracks, training, stables; town: market, church, everything */
export type CastleType = "palace" | "fortress" | "town";

export type CastleOptions = {
    seed: number;
    style: CastleStyle | "random";
    type: CastleType | "random";
    /** wall corners every this many metres (towers on the sharp ones + every `towerEvery`), default per kit */
    step?: number;
    towerEvery: number;
    /** how wobbly the outline is, 0..1 */
    wobble: number;
    moat: boolean;
    /** inner wall round the castle */
    inner: boolean;
    /** cannons on show: by the hall steps and outside the gate */
    cannons: boolean;
    banners: boolean;
    /** `fill` areas become an orchard (a small planted wood) */
    orchard?: boolean;
};

/** a named area inside the walls (xz polygon) */
export type AreaName = "castle" | "market" | "church" | "barracks" | "training" | "stables" | "garden" | "orchard" | "fill";
/** a named area inside the walls (xz polygon); `fill` = left for the city (lanes, house rows) */
export type CastleZone = { name: AreaName; poly: Line; /** side facing the street: polygon edge index */ front?: number };

export type Paint = "gravel" | "dirt" | "cobble";
/** ground edits the castle asks for */
export type CastleEdit =
    | { kind: "flatten"; poly: Line; y: number; blend: number }
    | { kind: "paint"; poly: Line; paint: Paint }
    /** a path: polyline (closed: ring) with a width */
    | { kind: "path"; line: Line; width: number; paint: Paint; closed: boolean }
    | { kind: "moat"; line: Line; width: number; depth: number };

/** an instanceable model (the world scatters these with LOD): yaw in degrees, turns local +Z toward (sin, cos) */
export type Prop = { asset: string; x: number; y: number; z: number; yaw: number; scale: number };

export type CastleLayout = {
    seed: number;
    style: CastleStyle;
    outline: Line;
    gates: { x: number; z: number; yaw: number }[];
    zones: CastleZone[];
    /** walls, towers, buildings: may be stretched, drawn as they are */
    pieces: Placement[];
    /** trees, rocks, props, animals: uniform scale, instanced */
    props: Prop[];
    /** fence lines for @polywar/fence */
    fences: { points: Line; closed?: boolean; style: string; gaps?: [number, number][] }[];
    /** the main street (centre line) */
    street: Line;
    type: CastleType;
    edits: CastleEdit[];
};
