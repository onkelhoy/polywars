import type { CastleStyle, WallKit } from "./types";

export const C = "buildings/castle/", V = "props/village/", D = "buildings/dungeon/", F = "buildings/farm/", N = "nature/";

/** castle kit heights (unscaled) */
export const HEIGHT: Record<string, number> = {
    Wall: 1.56, WallBricks: 1.56, TallWall: 2.37, TallWallBricks: 2.35,
    LargeSquareTower: 4.17, LargeSquareTowerBricks: 4.17, SmallSquareTower: 2.02, SmallSquareTowerBricks: 2.03,
    LargeTower: 4.51, PointyTower: 5.39, Tower: 4.21, SimpleTowerBricks: 2.66, Simpletower: 2.66, LargeSimpleTower: 3.7, SmallTower: 1.77,
};
/** castle kit tower radius (unscaled, half the footprint) */
export const RADIUS: Record<string, number> = {
    LargeSquareTower: .67, LargeSquareTowerBricks: .67, SmallSquareTower: .43, SmallSquareTowerBricks: .43,
    LargeTower: .65, PointyTower: .76, Tower: .56, SimpleTowerBricks: .33, Simpletower: .33, LargeSimpleTower: .4, SmallTower: .35,
};

const base = { length: 1.54, face: 0, scale: 2.5, gaps: 0, rubble: [] as string[] };
export const KITS: Record<CastleStyle, { outer: WallKit; inner: WallKit; keep: string }> = {
    stone: {
        outer: { ...base, wall: [C + "WallBricks"], gate: C + "WallEntranceBricks", towers: [C + "LargeSquareTowerBricks", C + "SmallSquareTowerBricks"], flat: [C + "LargeSquareTowerBricks", C + "SmallSquareTowerBricks"] },
        inner: { ...base, wall: [C + "Wall"], gate: C + "WallEntrance", towers: [C + "SmallSquareTower"], flat: [C + "SmallSquareTower"] },
        keep: C + "LargeSquareTower",
    },
    gothic: {
        outer: { ...base, wall: [C + "TallWall"], gate: C + "TallWallEntrance", towers: [C + "LargeTower", C + "Tower"], flat: [] },
        inner: { ...base, wall: [C + "Wall"], gate: C + "WallEntrance", towers: [C + "SmallTower"], flat: [] },
        keep: C + "PointyTower",
    },
    ruin: {
        outer: { ...base, wall: [C + "WallBricks", C + "Wall"], gate: C + "WallEntranceBricks", towers: [C + "SimpleTowerBricks", C + "SmallSquareTowerBricks"], flat: [C + "SmallSquareTowerBricks"], gaps: .2, rubble: [D + "Column_Broken", D + "Rock1", D + "Rock3"] },
        inner: { ...base, wall: [C + "WallBricks"], gate: C + "WallEntranceBricks", towers: [C + "SimpleTowerBricks"], flat: [], gaps: .3, rubble: [D + "Rock2", D + "Rock4"] },
        keep: C + "LargeSimpleTower",
    },
};
export const name = (piece: string) => piece.slice(piece.lastIndexOf("/") + 1);
