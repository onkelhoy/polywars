/** column-major 4x4; piece = asset path under `assets/models` (no `.glb`) */
export type Placement = { piece: string; matrix: number[]; /** wall paint (renderer PAINTS index) */ paint?: number };
/** an instanceable model: yaw in degrees (local +Z toward (sin, cos)) */
export type Prop = { asset: string; x: number; y: number; z: number; yaw: number; scale: number };
export type Line = [number, number][];
export type Ground = { height(x: number, z: number): number; /** optional: nothing is built where true */ water?(x: number, z: number): boolean };

/** hamlet (a few houses) .. city (rings, university, cathedral) */
export type CitySize = "hamlet" | "village" | "town" | "city";
/** whole: dense centre, sparse edge. centre / oldtown: dense all over (fills a castle). village: sparse all over */
export type CityKind = "whole" | "centre" | "oldtown" | "village";

export type CityArea = {
    x: number; z: number; radius: number;
    /** build only inside this polygon (e.g. a castle `fill` zone) */
    poly?: Line;
    /** streets that must connect (gates, a castle's main street end), xz */
    entries?: [number, number][];
};

export type CityOptions = {
    seed: number;
    size: CitySize;
    kind: CityKind;
    /** farm sites round the edge along the roads out (the caller builds them) */
    farms: boolean;
    /** landmarks to leave out (the castle has its own church / market) */
    skip: Landmark[];
    /** city wall rings ("auto": by size; none with an `area.poly`) */
    walls: "auto" | "none" | "one" | "two";
    /** wall corner spacing and gate length (the wall kit's), metres */
    wallStep: number;
    wallGate: number;
    /** keep-out circles (a castle on the hill top) */
    avoid: { x: number; z: number; r: number }[];
    /** streets already there: houses line them, the city paints nothing on them */
    streets: Street[];
    /** steepest ground a house goes on (rise / run over its lot) */
    maxSlope: number;
    /** most ground a house lot cuts / fills, m (steeper lots stay green) */
    maxCut: number;
};

export type Landmark = "square" | "church" | "hall" | "market" | "library" | "university" | "monument" | "stage" | "park";

export type StreetKind = "main" | "ring" | "lane" | "alley";
export type Street = { line: Line; width: number; kind: StreetKind };

/** a lot: centre, yaw (local +Z faces the street), w along the street, d deep */
export type Lot = { x: number; z: number; y: number; yaw: number; w: number; d: number; floors: number; wealth: number; density: number; use: "house" | "shop" | "inn" | "villa" | Landmark };

export type Paint = "gravel" | "dirt" | "cobble";
export type CityEdit =
    | { kind: "flatten"; poly: Line; y: number; blend: number }
    | { kind: "paint"; poly: Line; paint: Paint }
    | { kind: "path"; line: Line; width: number; paint: Paint; closed: boolean };

export type CityLayout = {
    seed: number; size: CitySize; kind: CityKind;
    x: number; z: number; radius: number;
    /** wall rings for a wall kit (castle `walls()`): closed line, gate segment indices (i -> i + 1 is one gate piece) */
    walls: { line: Line; gates: number[]; radius: number }[];
    streets: Street[];
    lots: Lot[];
    /** `poly` its footprint, `y` its floor (flattened pad) height */
    landmarks: { kind: Landmark; x: number; z: number; poly: Line; y: number }[];
    /** buildings (kit pieces): drawn as they are */
    pieces: Placement[];
    /** far stand-ins (one stretched block + roof per house), drawn where the pieces end */
    standins: Placement[];
    /** backyards dressed */
    yards: number;
    /** trees, stalls, lamps, ...: instanced */
    props: Prop[];
    edits: CityEdit[];
    /** farm sites for @polywar/farm: entry faces the town */
    farms: { x: number; z: number; radius: number; entry: { x: number; z: number } }[];
    /** 0..1 fields used for the layout (debug overlays) */
    wealth(x: number, z: number): number;
    density(x: number, z: number): number;
};
