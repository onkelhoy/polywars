export type Point3 = [number, number, number];

/** a point light: linear colour, strength, metres until it reaches 0 */
export type PointLight = { position: Point3; color: Point3; strength: number; range: number; on?: boolean };
