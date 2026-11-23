export type Vec3 = [number, number, number];
/** quaternion x, y, z, w */
export type Quat = [number, number, number, number];

export type Material = "wood" | "concrete" | "metal" | "cloth" | "rope" | "glass";

export type MaterialSpec = {
    /** kg / m³ */
    density: number;
    /** hp per m² of the piece's cross section (across its longest side): a thick post holds more than a thin rail */
    strength: number;
};

/** A box piece of a structure: a plank, a post, a wall slab. World space. */
export type PieceSpec = {
    /** centre */
    at: Vec3;
    /** full size along its own x / y / z */
    size: Vec3;
    rotation?: Quat;
    material?: Material;
    /** held by the ground (default: its lowest corner within `link` of the ground) */
    anchored?: boolean;
    /** host data (colour, which mesh) */
    data?: unknown;
    /** kg, default density x box volume (a hull piece's box is too big: give its real mass) */
    mass?: number;
    /** breaks off whole (its own mesh), never split: a welded frame mostly air in its box, a bent sheet */
    whole?: boolean;
};

export type Piece = {
    id: number;
    /** comes off whole when broken (no halves / shards) */
    whole?: boolean;
    at: Vec3;
    size: Vec3;
    rotation: Quat;
    material: Material;
    hp: number;
    maxHp: number;
    mass: number;
    anchored: boolean;
    links: Set<Piece>;
    data?: unknown;
    /** upright and load bearing: the weight it carried when built (kg), 0 for the rest */
    design: number;
    /** a fractured shard: its faces round `at` in its own frame (`rotation`), `size` its bounding box; none = a box */
    shape?: { points: Vec3[]; cut: boolean }[];
};

/** a piece riding a loose chunk: offset and turn from the chunk's origin (the chunk starts unturned) */
export type Part = { piece: Piece; at: Vec3; rotation: Quat };

/** Pieces that came off together: the host makes one rigid body of it (a `Hull` of `corners`, `mass`) at `at`. */
export type Chunk = {
    parts: Part[];
    /** the body's origin (centre of mass), world */
    at: Vec3;
    /** every part's corners from `at`: a convex hull for the body */
    corners: Vec3[];
    mass: number;
    velocity: Vec3;
    angularVelocity: Vec3;
    /** splinters / chips (flew off a break) or a whole block that lost its support */
    kind: "splinter" | "fall";
};

export type StructureOptions = {
    /** ground height (anchoring) */
    ground?: (x: number, z: number) => number;
    /** gap that still counts as touching, m (default .03) */
    link?: number;
    materials?: Partial<Record<Material, Partial<MaterialSpec>>>;
    /** an upright piece gives way under the weight above it: hp share left below this x (its load / the load it was
     * built for). Default .35: an intact post holds; shot to a third, it buckles, and the rest take more */
    buckle?: number;
    /** held by something outside (a `Wall` under it): counts like anchored; asked on every check */
    holds?: (piece: Piece) => boolean;
    /** a piece broke (before its halves / splinters are made) */
    onbreak?: (piece: Piece, at: Vec3) => void;
    /** something came off: make a body of it */
    onloose?: (chunk: Chunk) => void;
};

export type StructureHit = { piece: Piece; t: number; point: Vec3; normal: Vec3 };
