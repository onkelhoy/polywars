export type Point3 = [number, number, number];
export type Tri = [Point3, Point3, Point3];

/** one dent: centre on the ground, bowl radius and depth (m) */
export type Crater = { at: Point3; radius: number; depth: number };

export type CratersOptions = {
    /** tile size for re-meshing (m, default 24) */
    tile?: number;
    /** finest edge round a crater (m, default .3) */
    detail?: number;
    /** biggest crater (m radius, default 6) */
    maxRadius?: number;
};

/** a tile's mesh: flat shaded triangles; `scorch` the ones inside a bowl (drawn as bare earth) */
export type TileMesh = { key: number; grass: { positions: Float32Array; normals: Float32Array }; scorch: { positions: Float32Array; normals: Float32Array } };
