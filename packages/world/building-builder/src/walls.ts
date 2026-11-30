import type { PieceName } from "./catalog";
import { STOREY, faceOf, hidden, key, type Ctx, type Face } from "./core";

/** faces of every box with their window bays, and the front door */
export function plan(ctx: Ctx) {
    const rng = ctx.rng.fork("bays");
    for (const box of ctx.boxes) for (let side = 0; side < 4; side++)
    {
        const face = faceOf(box, side);
        face.bays = new Array(face.length).fill(0);
        for (let i = 1; i < face.length - 1;)
        {
            const wide = i + 1 < face.length - 1 && rng.chance(.35);
            face.bays[i] = wide ? 2 : 1;
            i += wide ? 3 : 2;
        }
        ctx.faces.push(face);
        if (box !== ctx.boxes[0] || !ctx.settings.sides) continue;
        face.role = ctx.settings.sides[side];
        if (face.role === "party" || face.role === "blank") { face.bays.fill(0); face.taken = face.role; }
        // backs: every other bay
        if (face.role === "back") { let n = 0; face.bays = face.bays.map((b, i) => b && face.bays[i - 1] !== 2 ? (n++ % 2 ? 0 : b) : b); }
    }
    const front = ctx.faces[1];
    ctx.door = { face: front, i: Math.max(1, Math.min(front.length - 3, rng.int(1, front.length - 2))) };
}

/** timber variant: _1 is plain, _2/_3 (nail notches) now and then */
export const timber = (rng: { chance(p: number): boolean; int(a: number, b: number): number }) => rng.chance(.12) ? rng.int(2, 4) : 1;

/** a window bay piece name */
export const windowPiece = (ctx: Ctx, bay: number, tall: boolean) => `Stucco_Window_${ctx.family}_${bay === 2 ? "Wide" : "Narrow"}${tall ? "_Tall" : ""}` as PieceName;

/** clear a bay so a feature can use the cells */
export function unbay(face: Face, i: number) {
    if (face.bays[i - 1] === 2) i--;
    const wide = face.bays[i] === 2;
    face.bays[i] = 0;
    return wide ? [i, i + 1] : [i];
}

/** stone base + stucco walls with windows and the timber frame */
export function walls(ctx: Ctx) {
    const rng = ctx.rng.fork("walls"), { put, filled, bare } = ctx;
    const take = (x: number, y: number, z: number) => filled.has(key(x, y, z)) ? false : (filled.add(key(x, y, z)), true);

    // front door: wide doorway, stone below, the door leaf in the middle of the two cells
    const { face: df, i: di } = ctx.door;
    for (const i of [di, di + 1]) { const [x, z] = df.at(i); for (const y of [0, 1]) { filled.add(key(x, y, z)); bare.add(key(x, y, z)); } }
    {
        const [x, z] = df.at(di);
        put(ctx.stone ? `Stone_to_Stucco_Doorway_Wide_Tall_${rng.int(1, 3)}` as PieceName : "Stucco_Doorway_Wide_Tall", x, 0, z, df.deg);
        put(ctx.features.ornate ? "Wall_Prop_Door_Ornate" : "Wall_Prop_Door_Simple", x + df.run[0] * .5, 0, z + df.run[1] * .5, df.deg);
    }

    // back door: a narrow doorway in the middle of the back
    const back = ctx.faces[3];
    if (back.role === "back" && back.length >= 3)
    {
        let i = back.length >> 1;
        if (back.bays[i - 1] === 2) i++;
        back.bays[i] = 0; if (back.bays[i - 1] === 2) back.bays[i - 1] = 1;
        const [x, z] = back.at(i);
        if (!hidden(ctx, back, i) && !filled.has(key(x, 0, z)))
        {
            for (const y of [0, 1]) { filled.add(key(x, y, z)); bare.add(key(x, y, z)); }
            put("Stucco_Doorway_Narrow_Tall", x, 0, z, back.deg);
        }
    }

    for (const face of ctx.faces)
    {
        if (face.role === "party") continue;
        const box = face.box, isFront = face === df;
        const next = ctx.faces.find(f => f.box === box && f.side === (face.side + 1) % 4)!, prev = ctx.faces.find(f => f.box === box && f.side === (face.side + 3) % 4)!;
        for (let s = 0; s < box.floors; s++)
        {
            const y = s * STOREY, sh = s > 0 ? face.shift : 0;
            for (let i = 0; i < face.length; i++)
            {
                if (s < hidden(ctx, face, i)) continue;
                const [cx, cz] = face.at(i);
                const x = cx + face.n[0] * sh, z = cz + face.n[1] * sh, ox = x + face.n[0], oz = z + face.n[1];
                const covered = face.bays[i - 1] === 2;
                // a wide bay that would run into the door gets narrow
                const bay = s === 0 && isFront && i + 1 === di && face.bays[i] === 2 ? 1 : face.bays[i];
                // a corner cell next to a jetty: one block stretched over the overhang (no gap at the corner)
                const corner = i === 0 ? prev : i === face.length - 1 ? next : null;
                const jet = s === 0 ? null : sh && corner ? face : corner?.shift ? corner : null;
                const wall = (yy: number) => {
                    if (!take(cx, yy, cz)) return;
                    if (!jet) { put("Stucco_Block", x, yy, z); return; }
                    const m = put("Stucco_Block", cx + jet.n[0] * jet.shift / 2, yy, cz + jet.n[1] * jet.shift / 2).matrix;
                    const c = jet.n[0] ? 0 : 8;
                    for (let k = c; k < c + 3; k++) m[k] *= 1 + jet.shift;
                };
                const window = (yy: number, tall: boolean) => {
                    if (!take(cx, yy, cz)) return;
                    if (tall) filled.add(key(cx, yy + 1, cz));
                    put(windowPiece(ctx, bay, tall), x, yy, z, face.deg);
                };
                if (s === 0)
                {
                    wall(0);
                    if (ctx.stone && !bare.has(key(cx, 0, cz))) put(`Stone_Wall_${rng.int(1, 6)}` as PieceName, ox, 0, oz, face.deg);
                    if (covered) filled.add(key(cx, 1, cz));
                    else if (bay) window(1, false);
                    else wall(1);
                }
                else if (covered) { filled.add(key(cx, y, cz)); filled.add(key(cx, y + 1, cz)); }
                else if (bay) window(y, true);
                else { wall(y); wall(y + 1); }

                if (!ctx.timber || bare.has(key(cx, y, cz)) || bare.has(key(cx, y + 1, cz))) continue;
                // beams on the storey lines, posts at the corners and beside the windows
                for (const by of s === 0 ? (ctx.stone ? [1, STOREY] : [STOREY]) : [y + STOREY]) put(`Stucco_Prop_Support_Beam_${timber(rng)}` as PieceName, ox, by, oz, face.deg);
                const post = i === face.length - 1 || !!face.bays[i] !== !!face.bays[i + 1] || (face.bays[i] === 1 && face.bays[i + 1] > 0);
                // a jetty on the next / previous face: posts and beams reach its corner
                const end = s > 0 && i === face.length - 1 ? next.shift : 0, start = s > 0 && i === 0 ? prev.shift : 0;
                if (post && face.bays[i] !== 2) for (let py = s === 0 && ctx.stone ? 1 : y; py < y + STOREY; py++) put(`Stucco_Prop_Support_Pillar_${timber(rng)}` as PieceName, ox + face.run[0] * end, py, oz + face.run[1] * end, face.deg);
                for (const d of [end, -start]) if (d)
                {
                    const m = put(`Stucco_Prop_Support_Beam_${timber(rng)}` as PieceName, ox + face.run[0] * (d / 2 + Math.sign(d) * .5), y + STOREY, oz + face.run[1] * (d / 2 + Math.sign(d) * .5), face.deg).matrix;
                    for (let c = 8; c < 11; c++) m[c] *= Math.abs(d);
                }
            }
        }
    }
}
