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
    scale: number;
};

export type CastleStyle = "stone" | "gothic" | "ruin";

export type CastleOptions = {
    seed: number;
    style: CastleStyle | "random";
    /** wall corners every this many metres (towers on the sharp ones + every `towerEvery`) */
    step: number;
    towerEvery: number;
    /** how wobbly the outline is, 0..1 */
    wobble: number;
    /** houses inside (street + plaza), max */
    houses: number;
    moat: boolean;
    /** inner wall round the castle */
    inner: boolean;
    stables: boolean;
    training: boolean;
    garden: boolean;
    orchard: boolean;
    market: boolean;
    artillery: boolean;
    banners: boolean;
};

/** a named area inside the walls (xz polygon) */
export type CastleZone = { name: "plaza" | "stables" | "training" | "garden" | "orchard" | "castle"; poly: Line };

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
    edits: CastleEdit[];
};
