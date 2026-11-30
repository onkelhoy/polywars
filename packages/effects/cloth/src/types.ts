export type Point3 = [number, number, number];

export type ClothOptions = {
    /** triangles, world: xyz per corner, 3 corners a triangle (no indices: corners closer than `weld` join) */
    triangles: Float32Array;
    /** corners closer than this join (m, default .01) */
    weld?: number;
    /** split each triangle this many times in 4 (default 2: x16), so a low poly canvas can bend */
    detail?: number;
    /** the ground under x / z (pegs, lying flat) */
    ground?: (x: number, z: number) => number;
    /** points held where they are: pegged edges, the pole's ridge (default: the lowest and the highest band) */
    pinned?: (p: Point3, low: number, high: number) => boolean;
    /** how hard it springs back to its built shape while its frame stands, 0..1 a step (default .04) */
    shape?: number;
    /** asleep after this long this still (s, default 1.5) */
    sleep?: number;
};
