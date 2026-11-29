import type { Rule } from "./types";

/**
 * Rules every animal has: how its state bends its personality and body.
 * A preset adds its own; same from + to (+ sex) replaces the default.
 */
export const DEFAULT_RULES: Rule[] = [
    // hunger: focus, less play / wonder, more risk
    { from: "hunger", to: "focus", amount: .5, at: [.4, 1] },
    { from: "hunger", to: "curiosity", amount: -.4, at: [.4, .9] },
    { from: "hunger", to: "playful", amount: -.6, at: [.3, .8] },
    { from: "hunger", to: "patience", amount: -.4, at: [.5, 1] },
    { from: "thirst", to: "focus", amount: .4, at: [.5, 1] },
    { from: "thirst", to: "playful", amount: -.5, at: [.4, .8] },
    // desperation: takes risks, more aggressive, less afraid
    { from: "desperation", to: "risk", amount: .7 },
    { from: "desperation", to: "aggression", amount: .3, at: [.3, 1] },
    { from: "desperation", to: "fear", amount: -.4, at: [.3, 1] },
    { from: "desperation", to: "wary", amount: -.4 },
    // body
    { from: "full", to: "tired", amount: .35, at: [.5, 1] },
    { from: "full", to: "speed", amount: -.25, at: [.6, 1] },
    { from: "full", to: "playful", amount: -.3, at: [.6, 1] },
    { from: "tired", to: "speed", amount: -.3, at: [.6, 1] },
    { from: "tired", to: "sight", amount: -.3, at: [.6, 1] },
    { from: "tired", to: "patience", amount: -.3, at: [.6, 1] },
    { from: "cold", to: "playful", amount: -.5 },
    { from: "cold", to: "flock", amount: .3 },
    { from: "heat", to: "speed", amount: -.3 },
    { from: "heat", to: "playful", amount: -.5 },
    // pain / injury
    { from: "pain", to: "fear", amount: .4 },
    { from: "pain", to: "aggression", amount: .2 },
    { from: "pain", to: "playful", amount: -.8, at: [0, .4] },
    { from: "hurt", to: "speed", amount: -.6, at: [.3, 1] },
    { from: "hurt", to: "stamina", amount: -.6 },
    // age: young play, wonder, stay close; old slow, wary, sleep
    { from: "young", to: "playful", amount: .5 },
    { from: "young", to: "curiosity", amount: .4 },
    { from: "young", to: "wary", amount: -.4 },
    { from: "young", to: "aggression", amount: -.4 },
    { from: "young", to: "loyal", amount: .4 },
    { from: "young", to: "speed", amount: -.4, at: [.3, 1] },
    { from: "old", to: "speed", amount: -.4, at: [.5, 1] },
    { from: "old", to: "sight", amount: -.4, at: [.4, 1] },
    { from: "old", to: "hearing", amount: -.4, at: [.4, 1] },
    { from: "old", to: "wary", amount: .3 },
    { from: "old", to: "playful", amount: -.5 },
    { from: "old", to: "intelligence", amount: .2 },
    { from: "old", to: "tired", amount: .2 },
    // sex
    { from: "male", to: "aggression", amount: .15 },
    { from: "male", to: "territorial", amount: .15 },
    // seasons / family
    { from: "mating", to: "aggression", amount: .35, sex: "male" },
    { from: "mating", to: "territorial", amount: .4, sex: "male" },
    { from: "mating", to: "risk", amount: .2, sex: "male" },
    { from: "parent", to: "aggression", amount: .3 },
    { from: "parent", to: "empathy", amount: .4 },
    { from: "parent", to: "wary", amount: .3 },
    // social
    { from: "alone", to: "fear", amount: .25 },
    { from: "alone", to: "flock", amount: .3 },
    { from: "alone", to: "aggression", amount: -.2 },
    { from: "crowd", to: "fear", amount: -.2 },
    { from: "crowd", to: "aggression", amount: .1 },
    { from: "owner", to: "fear", amount: -.3 },
    // fear / threat: bunch up, stop playing, watch
    { from: "threat", to: "flock", amount: .4 },
    { from: "threat", to: "playful", amount: -1 },
    { from: "threat", to: "curiosity", amount: -.5 },
    { from: "threat", to: "wary", amount: .4 },
    { from: "fear", to: "speed", amount: .25, at: [.3, 1] },
    { from: "stress", to: "wary", amount: .3 },
    { from: "stress", to: "patience", amount: -.3 },
    { from: "stress", to: "playful", amount: -.4 },
    { from: "rage", to: "fear", amount: -.8 },
    { from: "rage", to: "aggression", amount: .6 },
    { from: "rage", to: "speed", amount: .2 },
    { from: "used", to: "fear", amount: -.3 },
    // boredom: look around, play
    { from: "boredom", to: "curiosity", amount: .3 },
    { from: "boredom", to: "playful", amount: .3 },
    // weather / time
    { from: "night", to: "wary", amount: .2 },
    { from: "rain", to: "playful", amount: -.3 },
];

/** smooth 0..1 ramp of v over [a, b] */
export const ramp = (v: number, a = 0, b = 1) => {
    const t = Math.min(1, Math.max(0, (v - a) / (b - a || 1e-6)));
    return t * t * (3 - 2 * t);
};

/** defaults + preset rules, preset replaces on same from + to + sex */
export function mergeRules(base: Rule[], extra: Rule[] = []) {
    const key = (r: Rule) => `${r.from}>${r.to}>${r.sex ?? ""}`;
    const out = new Map(base.map(r => [key(r), r]));
    for (const r of extra) out.set(key(r), r);
    return [...out.values()];
}
