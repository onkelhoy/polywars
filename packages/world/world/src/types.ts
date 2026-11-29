import type { WireMode } from "@polywar/renderer";
import type { EcosystemSettings } from "@polywar/ecosystem";
import type { TerrainSettings } from "@polywar/terrain";
import type { RoadsOptions } from "@polywar/ways";
import type { SitesOptions } from "@polywar/sites";
import type { HydrologyOptions } from "@polywar/hydrology";

export type Quality = "low" | "medium" | "high";

/** What makes a world: the same settings give the same world (terrain + water + nature). Plain JSON. */
export type WorldSettings = { terrain: Partial<TerrainSettings>; ecosystem: Partial<EcosystemSettings>; sites?: Partial<SitesOptions>; roads?: Partial<RoadsOptions>; hydrology?: Partial<HydrologyOptions>;
    /** extra farm areas (metres), beside the ones on farm sites */
    farms?: { x: number; z: number; radius: number }[];
    /**
     * towns on the town sites (`@polywar/settlement`): village sites become hamlets / villages, city sites towns, cities,
     * castle towns (`castle` chance) or hill towns (`hill` chance, when a hill is near); `off` = none
     */
    settlements?: { castle?: number; hill?: number; off?: boolean };
    /** military sites (`@polywar/military`): chance per town (camp), per peak / pass (hill bunkers), per beach (coast battery), of an airfield */
    military?: { off?: boolean; camp?: number; hill?: number; coast?: number; airfield?: number } };

/** Per player, not part of the world: how much is drawn. */
export type WorldView = {
    /** grass and props quality presets */
    quality: Quality;
    grass: boolean;
    props: boolean;
    /** road surface strips */
    roads: boolean;
    /** debug river / stream lines */
    rivers: boolean;
    /** debug: a wire sphere per site (city, village, farm, landmark), sized by its radius */
    sites: boolean;
    /** grass look style */
    style: "pixel" | "smooth";
    /** debug: triangle edges and vertices of terrain and props, over the fill or alone (grass and far cards left out) */
    wire: WireMode;
    /** settlement doors left to the game (drawn swinging, `World.doorPieces`) */
    swingDoors?: boolean;
    /** keep the ground before roads / towns were pressed in (`World.natural`, `World.unpressed`): for the checker view */
    check?: boolean;
};
