// The setup a player picks in the menu: world + mode tweaks. Goes to the game page as URL params + world code (hash).
import type { Mode } from "./component";

export type Setup = {
    /** world */
    size: "small" | "medium" | "large";
    preset: "grassland" | "mountains" | "desert" | "islands" | "forest";
    roads: boolean;
    towns: "none" | "few" | "many";
    rail: boolean;
    animals: boolean;
    seed: number;
    /** warfare */
    bots: number;
    skill: number;
    vehicles: boolean;
    planes: boolean;
    /** online warfare: team pick + free-for-all */
    team: "auto" | "allies" | "axis";
    ffa: boolean;
    /** hunt */
    amount: "few" | "normal" | "many";
    predators: boolean;
    /** time + weather (all modes): hour 0..24, -1 = local clock; timeSpeed 0 frozen, 1 real, 60 = day in 24 min */
    hour: number;
    timeSpeed: number;
    weather: "auto" | "clear" | "cloudy" | "rain" | "storm" | "snow";
    /** loadout: gun ids, comma list (session `guns`) */
    guns: string;
    /** graphics (session `quality`) */
    quality: "low" | "medium" | "high";
};

export const SETUP: Setup = {
    size: "medium", preset: "grassland", roads: true, towns: "few", rail: true, animals: true, seed: 1,
    bots: 16, skill: .5, vehicles: true, planes: true, team: "auto", ffa: false, amount: "normal", predators: true, hour: -1, timeSpeed: 60, weather: "auto", guns: "kar98k,m1911,mp40", quality: "medium",
};

export const SIZES: Record<Setup["size"], number> = { small: 1536, medium: 3072, large: 6144 };
export const TOWNS: Record<Setup["towns"], number> = { none: 0, few: 3, many: 10 };
export const AMOUNT: Record<Setup["amount"], number> = { few: .5, normal: 1, many: 2 };

/** which fields each mode shows (world fields are shown for every mode) */
export const FIELDS: Record<Mode, (keyof Setup)[]> = {
    warfare: ["animals", "bots", "skill", "vehicles", "planes", "team", "ffa"],
    hunt: ["amount", "predators"],
    explore: ["animals", "vehicles"],
};
export const WORLD_FIELDS: (keyof Setup)[] = ["size", "preset", "roads", "towns", "rail", "seed"];
/** time + weather, shown for every mode */
export const TIME_FIELDS: (keyof Setup)[] = ["hour", "timeSpeed", "weather"];
/** always sent (loadout + graphics) */
export const PLAYER_FIELDS: (keyof Setup)[] = ["guns", "quality"];

/** Setup -> URL params (only what differs from the defaults, world fields go in the code) */
export function toParams(setup: Partial<Setup>, mode: Mode): URLSearchParams {
    const params = new URLSearchParams({ mode });
    for (const key of [...WORLD_FIELDS, ...TIME_FIELDS, ...PLAYER_FIELDS, ...FIELDS[mode]] as (keyof Setup)[])
    {
        const value = setup[key];
        if (value === undefined || value === SETUP[key]) continue;
        params.set(key, typeof value === "boolean" ? (value ? "1" : "0") : String(value));
    }
    return params;
}

/** URL params -> Setup (defaults for what's missing): for the game pages */
export function readSetup(search: string | URLSearchParams = location.search): Setup & { mode: Mode; world: ReturnType<typeof worldOptions> } {
    const q = typeof search === "string" ? new URLSearchParams(search) : search;
    const out: any = { ...SETUP, mode: q.get("mode") ?? "warfare" };
    for (const key of Object.keys(SETUP) as (keyof Setup)[])
    {
        const raw = q.get(key);
        if (raw === null) continue;
        const base = SETUP[key];
        out[key] = typeof base === "boolean" ? raw !== "0" && raw !== "false" : typeof base === "number" ? Number(raw) : raw;
    }
    out.world = worldOptions(out);
    return out;
}

/** the switches the world code doesn't carry: road classes / rail + towns off (for `World` settings) */
export function worldOptions(setup: Setup) {
    return {
        roads: { build: { highway: setup.roads, road: setup.roads, lane: setup.roads, path: setup.roads, rail: setup.rail } },
        settlements: { off: TOWNS[setup.towns] === 0 },
    };
}

/**
 * Setup -> `World` settings: terrain (preset, size, seed, town count) + roads (classes / rail) + settlements.
 * `maps` = `MAPS` from `@polywar/terrain` (passed in so this file stays light).
 */
export function worldSettings(setup: Setup, maps: Record<string, object>, defaults: { cities: object }) {
    const preset: any = maps[setup.preset] ?? {};
    const towns = TOWNS[setup.towns];
    return {
        terrain: { ...preset, size: SIZES[setup.size], seed: setup.seed, cities: { ...defaults.cities, ...preset.cities, count: towns } },
        ...worldOptions(setup),
    };
}

/** The game page url: `<page>?<params>#<world code>` (code = terrain code + `~e1`). */
export async function playUrl(setup: Setup, mode: Mode, page: string) {
    const { MAPS, DEFAULTS, encode } = await import("@polywar/terrain");
    const world = worldSettings(setup, MAPS as any, DEFAULTS as any);
    const code = `${encode(world.terrain, DEFAULTS)}~e1`;
    return `${page}${page.includes("?") ? "&" : "?"}${toParams(setup, mode)}#${code}`;
}
