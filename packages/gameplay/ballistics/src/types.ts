export type Point3 = [number, number, number];

/** Where a segment met something. `t` 0..1 along the segment. */
export type Hit = {
    t: number;
    point: Point3;
    normal: Point3;
    /** what it is made of, for the host's particles / decals / sounds ("ground", "wood", "metal", "flesh", ...) */
    surface?: string;
    /** whatever the host hangs on it (a target, a player id) */
    target?: unknown;
    /** a moving thing that was hit (a car): its model matrix, so marks can ride on it */
    carrier?: { matrix(out: Float32Array): ArrayLike<number> };
    /** the host's name for the solid that was hit (which prop / wall) */
    solid?: string;
};

/** finds the first hit on the segment from -> to, or null */
export type Cast = (from: Point3, to: Point3) => Hit | null;

export type Shot = {
    from: Point3;
    /** unit direction */
    direction: Point3;
    /** m/s */
    speed: number;
    /** quadratic drag per metre */
    drag?: number;
    /** seconds before it's gone */
    life?: number;
    /** show a tracer for this one */
    tracer?: boolean;
    /** anything (shooter, gun, damage) the host reads back on a hit */
    data?: unknown;
};

export type Bullet = Shot & {
    position: Point3;
    velocity: Point3;
    /** where it was a step ago (a tracer's tail) */
    previous: Point3;
    /** metres flown */
    travelled: number;
    age: number;
    gone: boolean;
};
