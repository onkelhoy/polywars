/** a yard as a cell mask: cell (i, j) centre at (x0 + (i + .5) * cell, z0 + (j + .5) * cell), row major, 1 = yard */
export type YardMask = { x0: number; z0: number; cell: number; n: number; m: number; mask: Uint8Array };

/** where a cell next to the yard is a wall (2) or an entrance (3): same grid as the mask */
export type YardInput = YardMask & {
    /** 2 = house wall next to the yard, 3 = way in (street, passage), 0 = other */
    edge: Uint8Array;
    /** 0 poor .. 1 rich */
    wealth: number;
    seed: number;
};

export type YardProp = { asset: string; x: number; z: number; yaw: number; scale: number; /** metres over the ground */ lift?: number };
export type YardPaint = { line: [number, number][]; width: number; paint: "dirt" | "gravel" | "cobble" };

export type Yard = { props: YardProp[]; paths: YardPaint[]; /** cells left as grass (row major, 1 = grass) */ grass: Uint8Array };
