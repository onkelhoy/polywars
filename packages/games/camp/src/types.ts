export type Point3 = [number, number, number];

/** a solid box: walls, steps, stands, target boards (mover collider + bullet target) */
export type Solid = { kind: "box"; name: string; min: Point3; max: Point3; surface: string };

/** a scored target: its name in the .blend and how far down the range it stands */
export type Target = { name: string; distance: number; min: Point3; max: Point3 };

/** a gun case: a gun floats over `at` (its top middle) */
export type Stand = { name: string; at: Point3; yaw: number };

/** `asset/range.json`, written by `tools/blender/packs/training-camp.py`. Game space: y up, the range runs down -z. */
export type RangeData = {
    ground: [Point3, Point3, Point3][];
    /** instanced props: model (global `assets/models/...` or `props/<model>.glb` next to model.glb) -> copies `[x, y, z, yaw, scale]` */
    props?: Record<string, [number, number, number, number, number][]>;
    /** props with a skin: drawn one by one (rest pose), not instanced */
    rigged?: string[];
    solids: Omit<Solid, "kind">[];
    stands: Stand[];
    targets: Target[];
    /** desk buttons: move lane `lane`'s carrier nearer (-1) / further (+1) */
    buttons?: { name: string; lane: number; dir: -1 | 1; min: Point3; max: Point3 }[];
    /** where the lane carriers stop, m from the firing line (default 10 / 25 / 50 / 75 / 100) */
    stops?: number[];
    /** where the grass grows what: rectangles (x / z), `none` wins over `short` over `tall` */
    grass?: { kind: "tall" | "short" | "none"; min: [number, number]; max: [number, number] }[];
    /** lane carriers (a paper target rides on each) */
    carriers?: { name: string; min: Point3; max: Point3 }[];
    /** spotting scopes (fixed, steady) and binoculars (picked up, shaky) */
    optics?: { name: string; kind: "fixed" | "binoculars"; zoom: number; at: Point3; eye: Point3 | null }[];
    /** parked vehicles: `kind` is the asset folder (assets/models/vehicles/<kind>), yaw 0 = nose -z, + turns left */
    vehicles?: { name: string; kind: string; at: Point3; yaw: number }[];
    spawn: Point3;
};
