/** xz metres */
export type Point = [number, number];

/**
 * Piece kinds of a fence style (assets/models/buildings/farm/fences/fence.<style>.<kind>.glb), modelled along x from x0 (-3) to x1 (0):
 * `close` posts at both ends, `close.L` only the post at x1, `close.R` only the post at x0, `open` rails only.
 */
export type FenceKind = "close" | "close.L" | "close.R" | "open";

/** one fence line: open polyline or closed loop, gaps as [from, to] metres along the line */
export type FenceLine = { points: Point[]; closed?: boolean; style: string; gaps?: [number, number][] };

/** one piece between a and b on the ground */
export type FencePiece = { style: string; kind: FenceKind; a: Point; b: Point };

/** a piece model: primitives in model space + its x extent */
export type FenceModel = {
    prims: { positions: ArrayLike<number>; normals?: ArrayLike<number>; colors?: ArrayLike<number>; uvs?: ArrayLike<number>; indices?: ArrayLike<number> }[];
    x0: number; x1: number;
};

export type FenceGeometry = { positions: Float32Array; normals: Float32Array; colors: Float32Array; uvs: Float32Array | null; indices: Uint32Array };
