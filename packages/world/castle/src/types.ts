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
    /** chance a wall piece is missing (ruins) */
    gaps: number;
    /** rocks heaped in a gap and at tower feet (props, scaled) */
    rubble: string[];
};

export type CastleStyle = "stone" | "gothic" | "ruin";

export type CastleOptions = {
    seed: number;
    style: CastleStyle | "random";
    /** irregular grid cell size inside the walls, metres */
    cell: number;
    /** wall corners every this many metres (towers on the sharp ones + every `towerEvery`) */
    step: number;
    towerEvery: number;
    /** how wobbly the outline is, 0..1 */
    wobble: number;
    /** houses inside, [min, max] */
    houses: [number, number];
    moat: boolean;
    /** inner wall round the keep */
    inner: boolean;
    stables: boolean;
    training: boolean;
    artillery: boolean;
    garden: boolean;
    market: boolean;
    banners: boolean;
};

export type CellUse = "keep" | "road" | "house" | "stables" | "market" | "training" | "artillery" | "garden" | "yard";
export type CastleCell = { id: number; corners: Line; x: number; z: number; y: number; use: CellUse; /** touches the wall */ edge: boolean };

/** ground edits the castle asks for */
export type CastleEdit =
    | { kind: "flatten"; poly: Line; y: number; blend: number }
    | { kind: "paint"; poly: Line; paint: "gravel" | "dirt" | "cobble" }
    | { kind: "moat"; line: Line; width: number; depth: number };

/** an instanceable model (the world scatters these with LOD): yaw in degrees, turns local +Z toward (sin, cos) */
export type Prop = { asset: string; x: number; y: number; z: number; yaw: number; scale: number };

export type CastleLayout = {
    seed: number;
    style: CastleStyle;
    outline: Line;
    gates: { x: number; z: number; yaw: number }[];
    cells: CastleCell[];
    /** walls, towers, buildings: may be stretched, drawn as they are */
    pieces: Placement[];
    /** trees, rocks, props, animals: uniform scale, instanced */
    props: Prop[];
    edits: CastleEdit[];
};
