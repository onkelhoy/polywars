import type { Mesh } from "@papit/game-mesh";
import type { Profile } from "@polywar/sweep";
export type Point3 = [number, number, number];

/** what ways read of a road network (`@polywar/ways` `Network` fits) */
export type Way = { id: number; class: string; points: [number, number, number][]; width: number; spans: { kind: string; from: number; to: number }[]; /** roads of one chain join into one sweep */ chain?: number };
export type WayJunction = { id: number; x: number; z: number; y: number; roads: { road: number; angle: number; class: string }[] };

export type WaysInput = {
    roads: Way[];
    junctions?: WayJunction[];
    /** drawn ground height */
    ground: (x: number, z: number) => number;
    /** lake / swamp / river water under (x, z): trails get boardwalks there */
    wet?: (x: number, z: number) => boolean;
    /** water surface height at a wet spot */
    surface?: (x: number, z: number) => number;
    /** street width cap (m) at (x, z), e.g. inside a town ring (none: the road's own width) */
    street?: (x: number, z: number) => number | undefined;
    /** debug (the world checker): every piece built is also pushed here: `kind` surface / pad / bridge / portal / track / steps / boardwalk, `id` its road (pad: junction) */
    parts?: { kind: string; id: number; mesh: Mesh }[];
};

/** a bridge, boardwalk or tunnel mouth that was built (`kind`: `bridge-<type>`, `boardwalk`, `portal`) */
export type Structure = { kind: string; road: number; x: number; y: number; z: number; to: Point3 };

export type ClassStyle = {
    profile: Profile | null; step: number; lift: number; bands?: { every: number; shade: number };
    /** painted onto the ground instead of a mesh (`groundPaint`): 0 dirt .. 1 gravel */
    paint?: number;
};

export type WaysResult = {
    mesh?: Mesh;
    /** tunnel tubes and what runs in them (draw only near / inside) */
    inside?: Mesh;
    sleepers: { data: Float32Array; count: number }; structures: Structure[];
};
export type { Mesh };
