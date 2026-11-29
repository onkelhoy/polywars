/** a fixed value or a [min, max] range each animal rolls inside */
export type Range = number | [number, number];

/** personality, 0..1. Base rolled from the preset, live value = base + rules */
export const TRAITS = [
    "aggression", "flock", "curiosity", "fear", "empathy", "playful", "intelligence", "territorial",
    "berserk", "wary", "wild", "pet", "loyal", "focus", "patience", "stealth", "risk",
] as const;
export type Trait = typeof TRAITS[number];

/** body multipliers rules can push (effective = base * (1 + sum), sum >= -.9) */
export const ABILITIES = ["speed", "sight", "hearing", "smell", "stamina"] as const;
export type Ability = typeof ABILITIES[number];

/** live state, 0..1 */
export const STATES = [
    "hunger", "thirst", "tired", "full", "cold", "heat", "pain", "fear", "stress", "boredom", "rage", "desperation",
] as const;
export type StateKey = typeof STATES[number];

/** everything a rule can read, 0..1 */
export type Signal = StateKey
    | "hurt"      // 1 - health
    | "young"     // 1 newborn .. 0 adult
    | "old"       // 0 prime .. 1 at the end of the lifespan
    | "male" | "female"
    | "night"     // 0 day .. 1 night
    | "rain"
    | "wet"
    | "mating"    // in its mating season
    | "parent"    // has young close by
    | "alone"     // no group member near
    | "crowd"     // group members near (0 none .. 1 a full group)
    | "threat"    // strongest threat sensed now
    | "used"      // got used to loud things (habituation)
    | "owner";    // owner close by

/** "when `from` goes from at[0] to at[1], push `to` by `amount`" (smooth ramp; amount may be negative) */
export interface Rule {
    from: Signal;
    to: Trait | Ability | StateKey;
    amount: number;
    /** input ramp, default [0, 1] */
    at?: [number, number];
    /** only for this sex */
    sex?: Sex;
}

export type Sex = "male" | "female";
export type Medium = "land" | "water" | "air";
export type Diet = "grass" | "meat" | "omni" | "insect" | "fish" | "plankton" | "nectar";
export type Social = "solo" | "pair" | "herd" | "pack" | "school" | "swarm";
export type Activity = "day" | "night" | "dusk" | "any";

export interface Body {
    /** length, m */
    size: Range;
    /** kg */
    mass: Range;
    /** m/s */
    walk: Range;
    run: Range;
    /** m */
    sight: Range;
    /** view cone, degrees (full width) */
    fov: Range;
    hearing: Range;
    smell: Range;
    /** cold shield 0..1 (fur, fat, feathers) */
    fur: Range;
    /** heat shield 0..1 */
    heat: Range;
    /** years */
    lifespan: Range;
    /** years until grown */
    adult: Range;
    /** bite reach, m */
    reach: Range;
    /** damage per second at reach (before the mass ratio) */
    damage: Range;
}

export interface Preset {
    id: string;
    /** label, `names` by age / sex wins */
    name?: string;
    names?: { young?: string; male?: string; female?: string };
    /** what others match in `eats` / `fears` */
    tags?: string[];
    /** debug / cube colour */
    color?: string;
    medium: Medium;
    /** air: height band above ground while moving; `perch` 0..1 likes a branch over the ground */
    fly?: { low: number; high: number; perch?: number };
    /** water: depth band under the surface */
    swim?: { low: number; high: number };
    diet: Diet;
    /** preset ids / tags it hunts */
    eats?: string[];
    social: Social;
    /** group size */
    group?: [number, number];
    /** share of young in a group */
    young?: number;
    /** share of males; `leaderMale` puts at least one grown male in a group */
    males?: number;
    leaderMale?: boolean;
    activity: Activity;
    /** how it calls (none: silent, e.g. fish) */
    voice?: Voice;
    /** biome name -> how much it likes it (spawn weight, wander bias) */
    biomes?: Record<string, number>;
    /** game time scale for its needs: hours until hungry, thirsty, sleepy; hours a meal takes to digest */
    pace?: { hunger?: number; thirst?: number; awake?: number; sleep?: number; digest?: number };
    body: Body;
    traits: Partial<Record<Trait, Range>>;
    /** added to `DEFAULT_RULES` (same from + to + sex replaces) */
    rules?: Rule[];
    /** action -> clip name, for a model hookup */
    clips?: Partial<Record<Action, string>>;
}

export const ACTIONS = [
    "eat", "hunt", "drink", "sleep", "rest", "shelter", "flee", "defend", "attack", "play",
    "follow", "investigate", "scan", "wander", "wait", "dead",
] as const;
export type Action = typeof ACTIONS[number];

export type Tier = "near" | "mid" | "far";

/** the game's world, all optional except height */
export interface World {
    /** ground height */
    height(x: number, z: number): number;
    /** water surface height, null on land */
    water?(x: number, z: number): number | null;
    biome?(x: number, z: number): string | null;
    /** 0 freezing .. 1 hot */
    temperature?(x: number, z: number): number;
    /** 0..1 */
    rain?(x: number, z: number): number;
    /** 0 day .. 1 night */
    night?(): number;
    /** 0..1 how much this diet finds here */
    food?(x: number, z: number, diet: Diet): number;
    /** closest cover (trees, barn) within radius */
    shelter?(x: number, z: number, radius: number): Point | null;
    /** closest drinking spot that is not open water (trough, puddle) within radius */
    drink?(x: number, z: number, radius: number): Point | null;
    /** closest branch / high spot within radius */
    perch?(x: number, z: number, radius: number): Point | null;
    /** in the play area */
    inside?(x: number, z: number): boolean;
    /** 0..1 time of year (mating seasons) */
    season?(): number;
}

export interface Point { x: number; y: number; z: number }

/** something that is not an animal: a player, a soldier, a car */
export interface Entity extends Point {
    id: string;
    kind: string;
    /** how dangerous wild things find it 0..1 */
    danger: number;
}

/** a sound / smell anyone near can sense */
export interface Event extends Point {
    kind: "gunshot" | "explosion" | "distress" | "death" | "call" | string;
    /** metres it carries */
    loud: number;
    /** animal or entity id that made it */
    source?: string | number;
    /** for distress / death: who it is about (group + species respond) */
    about?: number;
}

/** solid things on the ground: trees / rocks as circles, fences / walls as segments */
export interface Circle { x: number; z: number; r: number }
export interface Segment { ax: number; az: number; bx: number; bz: number }
/** a building / stall footprint: centre, width (x) / depth (z) in m, yaw in radians; `open` leaves sides out ("+z", "-x", ..: a stall door) */
export interface Box { x: number; z: number; w: number; d: number; yaw?: number; open?: string[] }
export interface Obstacles { circles?: Circle[]; segments?: Segment[]; boxes?: Box[] }

/** what a call is about (the audio side picks a file per kind, falls back to `idle`) */
export type CallKind = "idle" | "alarm" | "angry" | "hurt" | "death" | "young";
export interface Voice {
    /** metres it is heard */
    range: number;
    /** seconds between its own idle calls (rolled each time) */
    every: [number, number];
    /** chance each kin in earshot answers an idle call (answers never get answered: no chains) */
    answer?: number;
}
