import type { CastleLayout } from "@polywar/castle";
import type { CityLayout } from "@polywar/city";

export type Line = [number, number][];
export type Ground = { height(x: number, z: number): number; water?(x: number, z: number): boolean };

/** hamlet / village: open; town: one wall; city: two walls; castle: castle with an old town inside + a suburb at the gate; hill: castle on the top, town down the slopes */
export type SettlementKind = "hamlet" | "village" | "town" | "city" | "castle" | "hill";
export const SETTLEMENT_KINDS: SettlementKind[] = ["hamlet", "village", "town", "city", "castle", "hill"];

export type SettlementArea = { x: number; z: number; radius: number; /** the road comes from here */ entry?: { x: number; z: number } };

export type SettlementOptions = {
    seed: number;
    kind: SettlementKind;
    /** override the walls a kind gets */
    walls?: "auto" | "none" | "one" | "two";
    /** farm sites round it */
    farms: boolean;
    /** roads already through it (houses line them, nothing built on them) */
    streets?: { line: Line; width: number }[];
};

export type Placement = { piece: string; matrix: number[]; paint?: number };
export type Prop = { asset: string; x: number; y: number; z: number; yaw: number; scale: number };

export type SettlementLayout = {
    kind: SettlementKind; seed: number;
    x: number; z: number; radius: number;
    /** buildings + walls (kit pieces, drawn instanced: `@polywar/kit-draw`) */
    pieces: Placement[];
    standins: Placement[];
    props: Prop[];
    fences: CastleLayout["fences"];
    /** the parts it was made of */
    castle?: CastleLayout;
    cities: CityLayout[];
    /** farm sites (`@polywar/farm`), entry toward the town */
    farms: { x: number; z: number; radius: number; entry: { x: number; z: number } }[];
    /** circles that keep nature off (built ground) */
    clear: { x: number; z: number; r: number }[];
};
