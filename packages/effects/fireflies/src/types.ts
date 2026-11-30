export type Point3 = [number, number, number];

export type FirefliesOptions = {
    /** how many live round the eye, default 120 */
    count?: number;
    /** metres round the eye they live in, default 30 */
    radius?: number;
    /** ground height */
    ground: (x: number, z: number) => number;
    /** may a fly live here (grass, not a road / roof); default everywhere */
    allowed?: (x: number, z: number) => boolean;
    /** rgb 0..1, default warm yellow green */
    color?: Point3;
};

/** one glow: `strength` 0..1 (blinks), shaped like `@polywar/light`'s PointLight so its `Glow` draws them */
export type Fly = { position: Point3; color: Point3; strength: number; on?: boolean };
