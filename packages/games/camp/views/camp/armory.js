// ---- armory: a gun picked for each case, every other gun leant in racks along the armory walls ----

/** case (stand name) -> gun id: left row hand guns + smgs, right row rifles */
export const CASE_GUNS = {
    'Stand.1': 'm1911', 'Stand.2': 'tt-pistol', 'Stand.3': 'mauser-c96', 'Stand.4': 'thompson-m1',
    'Stand.5': 'ppsh-41', 'Stand.6': 'mp40', 'Stand.7': 'sterling',
    'Stand.8': 'm1-garand', 'Stand.9': 'kar98k', 'Stand.10': 'smle-mk3', 'Stand.11': 'stg-44',
    'Stand.12': 'svt-40', 'Stand.13': 'm1-garand-scoped', 'Stand.14': 'ithaca-m37',
};

/** racks: wall faces inside the armory (x from..to at z, normal), a gun every `gap` m */
const RACKS = [
    { z: 23.585, from: -25.4, to: -14.8, n: [0, 0, -1] }, // back wall
    { z: 12.415, from: -25.4, to: -21.6, n: [0, 0, 1] },  // front wall, left of the door
    { z: 12.415, from: -18.6, to: -14.8, n: [0, 0, 1] },  // front wall, right of the door
];

/** `ids` the player's gun ids (index = carried index); sets `stands[i].gun`, leans the rest. Returns the rack slots used. */
export function armory(player, stands, ids, gap = .26) {
    const used = new Set([player.current]);
    for (const s of stands)
    {
        const g = ids.indexOf(CASE_GUNS[s.name]);
        if (g >= 0 && !used.has(g)) { s.gun = g; used.add(g); }
    }
    const slots = [];
    for (const r of RACKS) for (let x = r.from; x <= r.to; x += gap) slots.push({ at: [x, 0, r.z], n: r.n });
    let k = 0;
    ids.forEach((_, g) => { if (!used.has(g) && k < slots.length) { player.leanOn(g, slots[k].at, slots[k].n); k++; } });
    return k;
}
