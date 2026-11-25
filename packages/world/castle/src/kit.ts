import type { CastleStyle, WallKit } from "./types";

export const C = "buildings/castle/", V = "props/village/", D = "buildings/dungeon/", F = "buildings/farm/", N = "nature/";

/** castle kit heights (unscaled) */
export const HEIGHT: Record<string, number> = {
    TowerSquare: 12.07, TowerRound: 12,
    Wall: 1.56, WallBricks: 1.56, TallWall: 2.37, TallWallBricks: 2.35,
    LargeSquareTower: 4.17, LargeSquareTowerBricks: 4.17, SmallSquareTower: 2.02, SmallSquareTowerBricks: 2.03,
    LargeTower: 4.51, PointyTower: 5.39, Tower: 4.21, SimpleTowerBricks: 2.66, Simpletower: 2.66, LargeSimpleTower: 3.7, SmallTower: 1.77,
};
/** castle kit tower radius (unscaled, half the footprint) */
export const RADIUS: Record<string, number> = {
    TowerSquare: 3.27, TowerRound: 3.38,
    LargeSquareTower: .67, LargeSquareTowerBricks: .67, SmallSquareTower: .43, SmallSquareTowerBricks: .43,
    LargeTower: .65, PointyTower: .76, Tower: .56, SimpleTowerBricks: .33, Simpletower: .33, LargeSimpleTower: .4, SmallTower: .35,
};

const base = { length: 1.54, face: 0, turn: 0, scale: 2.5, step: 7, gateDepth: 1 };
/** SimplePolygon castle kit (real scale, pieces along z, gatehouses with their own towers) */
const SP = C + "simplepolygon/";
const sp = { length: 12.92, face: 0, turn: 90, scale: 1, step: 13, gateDepth: 3.4 };
export type Kit = { outer: WallKit; inner: WallKit; keep: string; keepScale: number; corner: string; cornerScale: number };
export const KITS: Record<CastleStyle, Kit> = {
    bastion: {
        outer: { ...sp, wall: [SP + "Wall"], gate: SP + "GateRoundPortcullis", gateLength: 24.6, towers: [SP + "TowerRound", SP + "TowerSquare"], flat: [SP + "TowerSquare"] },
        inner: { ...sp, scale: .6, wall: [SP + "Wall"], gate: SP + "GateSquare", gateLength: 23.7, towers: [SP + "TowerSquare"], flat: [SP + "TowerSquare"] },
        keep: SP + "TowerRound", keepScale: 1.5, corner: SP + "TowerRound", cornerScale: .75,
    },
    stone: {
        outer: { ...base, wall: [C + "WallBricks"], gate: C + "WallEntranceBricks", towers: [C + "LargeSquareTowerBricks", C + "SmallSquareTowerBricks"], flat: [C + "LargeSquareTowerBricks", C + "SmallSquareTowerBricks"] },
        inner: { ...base, wall: [C + "Wall"], gate: C + "WallEntrance", towers: [C + "SmallSquareTower"], flat: [C + "SmallSquareTower"] },
        keep: C + "LargeSquareTower", keepScale: 4.25, corner: C + "SmallSquareTower", cornerScale: 4,
    },
    gothic: {
        outer: { ...base, wall: [C + "TallWall"], gate: C + "TallWallEntrance", towers: [C + "LargeTower", C + "Tower"], flat: [] },
        inner: { ...base, wall: [C + "Wall"], gate: C + "WallEntrance", towers: [C + "SmallTower"], flat: [] },
        keep: C + "PointyTower", keepScale: 4.25, corner: C + "SmallTower", cornerScale: 4,
    },
    ruin: {
        outer: { ...base, wall: [C + "WallBricks", C + "Wall"], gate: C + "WallEntranceBricks", towers: [C + "SimpleTowerBricks", C + "SmallSquareTowerBricks"], flat: [C + "SmallSquareTowerBricks"] },
        inner: { ...base, wall: [C + "WallBricks"], gate: C + "WallEntranceBricks", towers: [C + "SimpleTowerBricks"], flat: [] },
        keep: C + "LargeSimpleTower", keepScale: 4.25, corner: C + "SimpleTowerBricks", cornerScale: 4,
    },
};
export const name = (piece: string) => piece.slice(piece.lastIndexOf("/") + 1);
