import type { PieceName } from "./catalog";

/** off, on, or decided by the seed */
export type Tri = "off" | "on" | "random";
export type Range = [min: number, max: number];
export type Shape = "rect" | "L" | "T" | "random";
export type RoofProfile = "Straight" | "Convex" | "Concave" | "random";
export type WindowFamily = "Single" | "Double" | "Rounded" | "random";

export type Settings = {
    /** footprint in metres (rounded to even) */
    width: Range;
    depth: Range;
    floors: Range;
    shape: Shape;
    roof: RoofProfile;
    windows: WindowFamily;
    tunnel: Tri;
    windmill: Tri;
    waterwheel: Tri;
    balcony: Tri;
    chimney: Tri;
    bay: Tri;
    timber: Tri;
    awning: Tri;
    props: Tri;
    ground: Tri;
    /** stone base storey */
    stone: Tri;
    /** upper storeys of the front stand out */
    jetty: Tri;
    /** what each side of the main box is (`SIDES` order: +X, +Z front, -X, -Z back); default all "front"-like (windows everywhere) */
    sides?: [SideRole, SideRole, SideRole, SideRole];
    /** "along": ridge along the street (eaves to it), "gable": gable end to the street (narrow town houses) */
    ridge?: "along" | "gable";
    /** width / depth used as given (the street lot decides), no width >= depth rule */
    exact?: boolean;
};

/** front: door + windows; back: few windows + back door; blank: wall, no windows; party: shared with a neighbour, nothing built */
export type SideRole = "front" | "back" | "blank" | "party";

/** one kit piece: column-major 4x4 matrix */
export type Placement = { piece: PieceName; matrix: number[] };
/** local bounds in metres (cells are centred on whole metres), eaves and jetties included */
export type Footprint = { x0: number; z0: number; x1: number; z1: number; height: number };

export type Building = {
    seed: number;
    pieces: Placement[];
    /** what the seed decided, for labels */
    features: Record<string, string | number | boolean>;
    /** what it really covers (local) */
    footprint: Footprint;
    /** far stand-in: one stretched block + roof per box (`standin/Block`, `standin/Roof`) */
    standin: { piece: string; matrix: number[] }[];
};
