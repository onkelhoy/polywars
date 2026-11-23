import type { Body, Preset } from "./types";

/** a medium sized land body to start from */
const body = (b: Partial<Body>): Body => ({
    size: 1, mass: 50, walk: 1.2, run: 6, sight: 60, fov: 300, hearing: 80, smell: 40,
    fur: .5, heat: .5, lifespan: 12, adult: 2, reach: 1, damage: .05, ...b,
});

const GRAZE = { grassland: 1, hills: .8, savanna: .6, plateau: .6, forest: .25 };
const WOODS = { forest: 1, hills: .6, grassland: .3, mountain: .3 };

export const PRESETS: Record<string, Preset> = {
    cattle: {
        id: "cattle", name: "cattle", names: { young: "calf", male: "bull", female: "cow" }, tags: ["livestock", "grazer", "large"], color: "#8a5a3c",
        medium: "land", diet: "grass", social: "herd", group: [6, 14], young: .25, males: .08, leaderMale: true, activity: "day", biomes: GRAZE,
        pace: { hunger: 5, thirst: 8, awake: 14, sleep: 4, digest: 3 },
        body: body({ size: [2, 2.6], mass: [450, 750], walk: [.9, 1.2], run: [6, 8], sight: [50, 70], fov: 330, hearing: [80, 120], smell: [40, 70], fur: [.5, .7], heat: [.3, .5], lifespan: [18, 22], adult: 2, reach: 1.6, damage: .12 }),
        traits: { aggression: [.05, .2], flock: [.7, .9], curiosity: [.2, .5], fear: [.3, .5], empathy: [.4, .7], playful: [.1, .3], intelligence: [.3, .4], territorial: [0, .1], berserk: [0, .05], wary: [.2, .4], wild: [.05, .15], pet: [.1, .2], loyal: [.2, .4], focus: [.3, .5], patience: [.7, .9], stealth: 0, risk: [.1, .2] },
        rules: [
            { from: "male", to: "aggression", amount: .45 }, { from: "male", to: "territorial", amount: .5 }, { from: "male", to: "empathy", amount: .3 }, { from: "male", to: "fear", amount: -.3 },
            { from: "young", to: "curiosity", amount: .5 },
        ],
    },
    sheep: {
        id: "sheep", names: { young: "lamb", male: "ram", female: "sheep" }, tags: ["livestock", "grazer", "small"], color: "#e8e4da",
        medium: "land", diet: "grass", social: "herd", group: [8, 24], young: .3, males: .1, leaderMale: true, activity: "day", biomes: { ...GRAZE, mountain: .5 },
        pace: { hunger: 4, thirst: 8, awake: 14, sleep: 4, digest: 2.5 },
        body: body({ size: [1.1, 1.4], mass: [45, 90], walk: [.8, 1.1], run: [6, 8], sight: [60, 80], fov: 320, fur: [.9, 1], heat: [.1, .3], lifespan: 12, adult: 1, reach: .8, damage: .04 }),
        traits: { aggression: [0, .1], flock: [.9, 1], curiosity: [.1, .3], fear: [.6, .8], empathy: [.1, .3], playful: [.1, .3], intelligence: [.2, .3], wary: [.4, .6], wild: [.05, .2], pet: [.1, .2], loyal: [.2, .3], focus: [.3, .5], patience: .8, risk: [0, .1] },
        rules: [{ from: "male", to: "aggression", amount: .3 }],
    },
    goat: {
        id: "goat", names: { young: "kid", male: "billy", female: "nanny" }, tags: ["livestock", "grazer", "small"], color: "#d8cfc0",
        medium: "land", diet: "grass", social: "herd", group: [4, 10], young: .3, males: .2, leaderMale: true, activity: "day", biomes: { hills: 1, mountain: .9, plateau: .7, grassland: .5 },
        pace: { hunger: 4, thirst: 10, awake: 14, sleep: 4, digest: 2 },
        body: body({ size: [1, 1.3], mass: [35, 80], walk: [.9, 1.2], run: [7, 9], sight: [60, 80], fov: 330, fur: [.5, .7], heat: [.4, .6], lifespan: 15, adult: 1, reach: 1, damage: .18 }),
        traits: { aggression: [.25, .45], flock: [.6, .8], curiosity: [.7, .95], fear: [.3, .5], empathy: [.3, .5], playful: [.4, .7], intelligence: [.5, .7], territorial: [.4, .6], berserk: [.1, .3], wary: [.3, .5], wild: [.2, .35], pet: [.2, .4], loyal: [.2, .4], focus: [.3, .5], patience: [.2, .4], risk: [.4, .6] },
        rules: [{ from: "male", to: "aggression", amount: .4 }, { from: "male", to: "territorial", amount: .4 }, { from: "young", to: "playful", amount: .6 }],
    },
    pig: {
        id: "pig", names: { young: "piglet", male: "boar", female: "sow" }, tags: ["livestock", "medium"], color: "#e7a7a0",
        medium: "land", diet: "omni", social: "herd", group: [3, 8], young: .4, males: .2, activity: "day", biomes: { grassland: 1, forest: .8 },
        pace: { hunger: 3, thirst: 4, awake: 12, sleep: 6, digest: 2 },
        body: body({ size: [1.2, 1.8], mass: [100, 250], walk: [.8, 1], run: [4, 5], sight: [30, 40], fur: [.1, .2], heat: [.1, .3], lifespan: 15, adult: 1, reach: 1, damage: .08 }),
        traits: { aggression: [.1, .3], flock: [.5, .7], curiosity: [.5, .8], fear: [.3, .5], empathy: [.3, .5], playful: [.3, .6], intelligence: [.6, .8], wary: [.2, .4], wild: [.1, .2], pet: [.2, .4], loyal: [.3, .5], focus: .5, patience: [.3, .5], risk: [.2, .3] },
    },
    horse: {
        id: "horse", names: { young: "foal", male: "stallion", female: "mare" }, tags: ["livestock", "grazer", "large"], color: "#5c3b26",
        medium: "land", diet: "grass", social: "herd", group: [3, 10], young: .2, males: .15, leaderMale: true, activity: "day", biomes: GRAZE,
        pace: { hunger: 3, thirst: 6, awake: 20, sleep: 3, digest: 2 },
        body: body({ size: [2.2, 2.5], mass: [400, 600], walk: [1.4, 1.8], run: [12, 15], sight: [80, 110], fov: 350, hearing: 120, fur: [.4, .6], lifespan: 28, adult: 4, reach: 1.5, damage: .15 }),
        traits: { aggression: [.05, .2], flock: [.7, .9], curiosity: [.3, .5], fear: [.6, .8], empathy: [.4, .6], playful: [.3, .5], intelligence: [.5, .6], wary: [.5, .7], wild: [.1, .3], pet: [.3, .5], loyal: [.4, .6], focus: .5, patience: [.5, .7], risk: .2 },
    },
    deer: {
        id: "deer", names: { young: "fawn", male: "stag", female: "doe" }, tags: ["grazer", "game", "medium"], color: "#a86a3a",
        medium: "land", diet: "grass", social: "herd", group: [3, 9], young: .25, males: .3, activity: "dusk", biomes: WOODS,
        pace: { hunger: 3, thirst: 8, awake: 16, sleep: 4, digest: 2 },
        body: body({ size: [1.5, 2], mass: [60, 150], walk: [1.1, 1.4], run: [12, 16], sight: [90, 120], fov: 310, hearing: [150, 220], smell: [100, 150], fur: [.5, .7], lifespan: 15, adult: 2, reach: 1.2, damage: .08 }),
        traits: { aggression: [0, .1], flock: [.5, .7], curiosity: [.2, .4], fear: [.7, .9], empathy: [.2, .4], playful: [.1, .3], intelligence: .4, wary: [.8, 1], wild: 1, pet: 0, loyal: .2, focus: .5, patience: .6, stealth: [.4, .6], risk: .1 },
        rules: [{ from: "mating", to: "aggression", amount: .6, sex: "male" }],
    },
    wolf: {
        id: "wolf", names: { young: "pup" }, name: "wolf", tags: ["predator", "canine", "medium"], color: "#6b6b70",
        medium: "land", diet: "meat", eats: ["grazer", "livestock", "small"], social: "pack", group: [3, 7], young: .15, males: .5, activity: "dusk", biomes: { ...WOODS, snow: .6, grassland: .4 },
        pace: { hunger: 10, thirst: 10, awake: 14, sleep: 8, digest: 6 },
        body: body({ size: [1.3, 1.6], mass: [30, 60], walk: [1.3, 1.6], run: [13, 16], sight: [80, 110], fov: 250, hearing: [200, 260], smell: [250, 350], fur: [.8, .9], lifespan: 10, adult: 2, reach: 1.3, damage: .3 }),
        traits: { aggression: [.4, .6], flock: [.6, .8], curiosity: [.3, .5], fear: [.2, .4], empathy: [.5, .8], playful: [.2, .4], intelligence: [.7, .8], territorial: [.5, .7], berserk: [.05, .15], wary: [.5, .7], wild: 1, pet: 0, loyal: [.6, .8], focus: [.5, .7], patience: [.6, .8], stealth: [.6, .8], risk: [.2, .4] },
    },
    fox: {
        id: "fox", tags: ["predator", "small"], color: "#d46a2a",
        medium: "land", diet: "omni", eats: ["tiny"], social: "solo", activity: "night", biomes: { forest: 1, grassland: .6, hills: .6 },
        pace: { hunger: 6, thirst: 10, awake: 14, sleep: 8, digest: 3 },
        body: body({ size: [.9, 1.1], mass: [5, 9], walk: [1, 1.3], run: [10, 13], sight: [50, 70], fov: 260, hearing: [200, 300], smell: [150, 250], fur: .8, lifespan: 5, adult: 1, reach: .6, damage: .06 }),
        traits: { aggression: [.2, .4], flock: 0, curiosity: [.6, .9], fear: [.5, .7], empathy: [.1, .3], playful: [.3, .5], intelligence: [.7, .9], territorial: [.3, .5], wary: [.6, .8], wild: 1, pet: 0, loyal: .1, focus: .6, patience: .7, stealth: [.7, .9], risk: .3 },
    },
    bear: {
        id: "bear", names: { young: "cub" }, name: "bear", tags: ["predator", "large"], color: "#4a3324",
        medium: "land", diet: "omni", eats: ["grazer", "livestock", "game", "fish"], social: "solo", young: .3, activity: "any", biomes: { forest: 1, mountain: .7, hills: .6 },
        pace: { hunger: 6, thirst: 10, awake: 16, sleep: 8, digest: 5 },
        body: body({ size: [1.8, 2.5], mass: [150, 400], walk: [1, 1.3], run: [11, 13], sight: [40, 60], fov: 260, hearing: [150, 200], smell: [400, 600], fur: [.9, 1], heat: [.1, .2], lifespan: 25, adult: 4, reach: 1.6, damage: .6 }),
        traits: { aggression: [.3, .6], flock: 0, curiosity: [.4, .7], fear: [.05, .2], empathy: [.1, .3], playful: [.1, .3], intelligence: [.6, .7], territorial: [.5, .8], berserk: [.4, .9], wary: [.3, .5], wild: 1, pet: 0, loyal: .1, focus: [.5, .7], patience: [.4, .6], stealth: [.2, .4], risk: [.4, .6] },
        rules: [{ from: "parent", to: "aggression", amount: .6 }, { from: "parent", to: "berserk", amount: .4 }],
    },
    dog: {
        id: "dog", names: { young: "puppy" }, tags: ["canine", "pet", "medium"], color: "#c9a26b",
        medium: "land", diet: "omni", eats: ["tiny"], social: "pair", group: [1, 2], activity: "day", biomes: { grassland: 1 },
        pace: { hunger: 6, thirst: 4, awake: 10, sleep: 6, digest: 3 },
        body: body({ size: [.8, 1.1], mass: [15, 35], walk: [1.2, 1.5], run: [9, 12], sight: [50, 70], fov: 250, hearing: 200, smell: 300, fur: [.4, .8], lifespan: 13, adult: 1, reach: .8, damage: .15 }),
        traits: { aggression: [.1, .4], flock: [.3, .5], curiosity: [.6, .9], fear: [.2, .4], empathy: [.6, .9], playful: [.7, 1], intelligence: [.5, .7], territorial: [.4, .6], wary: [.3, .5], wild: [0, .1], pet: 1, loyal: [.8, 1], focus: .4, patience: [.2, .4], risk: .4 },
    },
    cat: {
        id: "cat", names: { young: "kitten" }, tags: ["pet", "predator", "small"], color: "#2b2b2b",
        medium: "land", diet: "meat", eats: ["tiny"], social: "solo", activity: "dusk", biomes: { grassland: 1, forest: .5 },
        pace: { hunger: 6, thirst: 10, awake: 6, sleep: 10, digest: 3 },
        body: body({ size: [.4, .5], mass: [3, 6], walk: [.8, 1], run: [8, 12], sight: [30, 40], fov: 200, hearing: 200, smell: 80, fur: [.5, .7], lifespan: 15, adult: 1, reach: .4, damage: .05 }),
        traits: { aggression: [.2, .4], flock: 0, curiosity: [.7, 1], fear: [.4, .6], empathy: [.1, .3], playful: [.5, .8], intelligence: [.6, .7], territorial: [.5, .7], wary: [.5, .7], wild: [.2, .4], pet: [.6, .8], loyal: [.1, .3], focus: .7, patience: .9, stealth: [.8, 1], risk: .3 },
    },
    fish: {
        id: "fish", tags: ["fish", "tiny"], color: "#7fb3c8",
        medium: "water", swim: { low: .5, high: 4 }, diet: "plankton", social: "school", group: [15, 40], activity: "any", biomes: { ocean: 1, lake: 1, river: .6 },
        pace: { hunger: 2, thirst: 1e9, awake: 12, sleep: 4, digest: 1 },
        body: body({ size: [.2, .35], mass: [.2, .6], walk: [.4, .6], run: [3, 4], sight: [8, 12], fov: 320, hearing: 30, smell: 10, fur: .5, heat: .5, lifespan: 4, adult: 1, reach: .2, damage: 0 }),
        traits: { aggression: 0, flock: [.9, 1], curiosity: [.1, .2], fear: [.7, .9], empathy: 0, playful: 0, intelligence: .1, wary: [.6, .8], wild: 1, focus: .3, patience: .5, risk: 0 },
    },
    dolphin: {
        id: "dolphin", names: { young: "calf" }, tags: ["fish-eater", "large"], color: "#7a8a99",
        medium: "water", swim: { low: .3, high: 6 }, diet: "fish", eats: ["fish"], social: "pack", group: [4, 10], young: .2, activity: "any", biomes: { ocean: 1 },
        pace: { hunger: 4, thirst: 1e9, awake: 20, sleep: 2, digest: 2 },
        body: body({ size: [2, 3], mass: [150, 300], walk: [1.5, 2], run: [9, 11], sight: [30, 40], fov: 300, hearing: 400, smell: 5, fur: .7, lifespan: 40, adult: 8, reach: 1, damage: .1 }),
        traits: { aggression: [.1, .2], flock: [.7, .9], curiosity: [.7, .9], fear: [.1, .3], empathy: [.7, .9], playful: [.8, 1], intelligence: [.9, 1], territorial: .1, wary: .3, wild: 1, loyal: .7, focus: .5, patience: .5, risk: .4 },
        rules: [{ from: "hunger", to: "playful", amount: -.3, at: [.5, 1] }],
    },
    shark: {
        id: "shark", tags: ["predator", "large"], color: "#4f5d6b",
        medium: "water", swim: { low: 1, high: 8 }, diet: "fish", eats: ["fish", "fish-eater"], social: "solo", activity: "any", biomes: { ocean: 1 },
        pace: { hunger: 12, thirst: 1e9, awake: 1e9, sleep: 1, digest: 8 },
        body: body({ size: [2.5, 4], mass: [200, 600], walk: [1, 1.5], run: [8, 11], sight: [20, 30], hearing: 300, smell: 500, fur: .5, lifespan: 30, adult: 10, reach: 1.5, damage: .5 }),
        traits: { aggression: [.6, .8], flock: 0, curiosity: [.4, .6], fear: [0, .1], empathy: 0, playful: 0, intelligence: .3, territorial: .2, berserk: .3, wary: .1, wild: 1, focus: .8, patience: .8, stealth: .6, risk: .6 },
    },
    crow: {
        id: "crow", tags: ["bird", "tiny"], color: "#1c1c22",
        medium: "air", fly: { low: 6, high: 30, perch: .8 }, diet: "omni", social: "herd", group: [4, 12], activity: "day", biomes: { forest: 1, grassland: .8 },
        pace: { hunger: 3, thirst: 6, awake: 14, sleep: 10, digest: 1 },
        body: body({ size: [.4, .5], mass: [.4, .6], walk: [.6, .8], run: [12, 15], sight: [80, 120], fov: 320, hearing: 80, smell: 5, fur: .7, lifespan: 10, adult: 1, reach: .3, damage: 0 }),
        traits: { aggression: [.1, .3], flock: [.6, .8], curiosity: [.6, .9], fear: [.5, .7], empathy: [.3, .5], playful: [.3, .5], intelligence: [.8, .95], territorial: .2, wary: [.7, .9], wild: 1, focus: .4, patience: .5, risk: .2 },
    },
    trex: {
        id: "trex", name: "t-rex", names: { young: "hatchling" }, tags: ["predator", "huge"], color: "#4d6b3a",
        medium: "land", diet: "meat", eats: ["large", "medium", "livestock", "grazer"], social: "solo", activity: "day", biomes: { forest: 1, savanna: .8, grassland: .6 },
        pace: { hunger: 24, thirst: 12, awake: 16, sleep: 8, digest: 12 },
        body: body({ size: [10, 12], mass: [6000, 9000], walk: [1.5, 2], run: [7, 9], sight: [60, 90], fov: 200, hearing: 300, smell: [600, 1000], fur: .2, heat: .7, lifespan: 28, adult: 15, reach: 4, damage: 2 }),
        traits: { aggression: [.7, .9], flock: 0, curiosity: [.3, .5], fear: [0, .05], empathy: 0, playful: 0, intelligence: .4, territorial: [.7, .9], berserk: [.5, .8], wary: .2, wild: 1, focus: [.6, .8], patience: [.3, .5], stealth: .1, risk: [.6, .8] },
    },
};
