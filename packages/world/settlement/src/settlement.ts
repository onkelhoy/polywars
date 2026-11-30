import { Random } from "@papit/random";
import { KITS, castle as layCastle, castleGround, gateSpan, walls, type CastleLayout, type CastleStyle } from "@polywar/castle";
import { city, cityGround, type CityLayout, type CitySize } from "@polywar/city";
import type { Ground, SettlementArea, SettlementKind, SettlementLayout, SettlementOptions } from "./types";

export const SETTLEMENT_DEFAULTS: SettlementOptions = { seed: 1, kind: "town", farms: true };
const SIZE: Record<"hamlet" | "village" | "town" | "city", CitySize> = { hamlet: "hamlet", village: "village", town: "town", city: "city" };
const RADIUS: Record<SettlementKind, number> = { hamlet: 38, village: 70, town: 125, city: 200, castle: 55, hill: 120 };

/**
 * One place on the map, composed from the city, castle and wall packages (they don't know each other):
 * - hamlet / village / town / city: a grown town, wall rings by size (`walls`), built with a castle wall kit
 * - castle: a walled castle whose spare zones are an old town (city in each zone), a village at the gate outside
 * - hill: a fortress on the hill top (the area centre), the town on the slopes below, streets winding up to its gate
 */
export function settlement(area: SettlementArea, ground: Ground, options: Partial<SettlementOptions> = {}): SettlementLayout {
    const o = { ...SETTLEMENT_DEFAULTS, ...options }, rng = new Random(o.seed);
    const style: CastleStyle = rng.fork("style").pick(["stone", "stone", "bastion", "ruin", "gothic"] as const)!;
    const kit = KITS[style];
    const out: SettlementLayout = { kind: o.kind, seed: o.seed, x: area.x, z: area.z, radius: Math.min(area.radius, RADIUS[o.kind]), pieces: [], standins: [], props: [], fences: [], cities: [], farms: [], clear: [] };
    const add = (c: CityLayout) => {
        out.cities.push(c); out.pieces.push(...c.pieces); out.standins.push(...c.standins); out.props.push(...c.props); out.farms.push(...c.farms);
        out.clear.push({ x: c.x, z: c.z, r: c.radius * 1.05 });
        // city walls with the kit: towers every 3rd corner (+ gate ends unless it is a gatehouse)
        const wr = rng.fork(`walls:${out.cities.length}`);
        for (const w of c.walls)
        {
            const towers = new Set<number>(), n = w.line.length;
            for (let i = 0; i < n; i += 3) towers.add(i);
            for (const g of w.gates) { towers.delete(g); towers.delete((g + 1) % n); if (!kit.outer.gateLength) { towers.add(g); towers.add((g + 1) % n); } }
            const built = walls(w.line, ground, kit.outer, { towers, gates: new Set(w.gates), closed: true }, wr);
            out.pieces.push(...built.pieces); out.props.push(...built.props);
        }
    };
    const given = (o.streets ?? []).map(s => ({ line: s.line, width: s.width, kind: "main" as const }));
    const cityWalls = { wallStep: kit.outer.step * kit.outer.scale, wallGate: gateSpan(kit.outer) };

    if (o.kind === "castle" || o.kind === "hill")
    {
        const hill = o.kind === "hill", R = hill ? 34 : out.radius;
        const entry = area.entry ?? { x: area.x, z: area.z + 100 };
        // the castle's spare zones: an old town each (no own church / market: the castle has them)
        const fill = (zone: { poly: [number, number][]; street: { line: [number, number][]; width: number }; seed: number }) => {
            let x = 0, z = 0, r = 0;
            for (const [px, pz] of zone.poly) { x += px / zone.poly.length; z += pz / zone.poly.length; }
            for (const [px, pz] of zone.poly) r = Math.max(r, Math.hypot(px - x, pz - z));
            const c = city({ x, z, radius: r, poly: zone.poly }, ground, { seed: zone.seed, size: "village", kind: "oldtown", farms: false, walls: "none", skip: ["square", "church", "hall", "market", "library", "university", "monument", "stage", "park"], streets: [{ line: zone.street.line, width: zone.street.width, kind: "main" }] });
            return { pieces: c.pieces, standins: c.standins, props: c.props, edits: c.edits };
        };
        const cs: CastleLayout = layCastle({ x: area.x, z: area.z, radius: R, entry, roads: given.map(s => s.line) }, ground, { seed: o.seed, style, type: hill ? "fortress" : "town", inner: !hill, moat: !hill && rng.chance(.6), fill: hill ? undefined : fill });
        out.castle = cs;
        out.pieces.push(...cs.pieces); out.standins.push(...cs.standins); out.props.push(...cs.props); out.fences.push(...cs.fences);
        out.clear.push({ x: area.x, z: area.z, r: R + 30 });
        const g = cs.gates[0], gl = Math.hypot(g.x - area.x, g.z - area.z) || 1, gx = (g.x - area.x) / gl, gz = (g.z - area.z) / gl;
        if (hill)
        {
            // the town below: centre down the slope toward the road, a main road climbs to the gate, nothing inside the castle
            const Rt = Math.min(area.radius, RADIUS.hill), d = R + 30;
            const t = city({ x: area.x + gx * d, z: area.z + gz * d, radius: Rt, entries: [[g.x + gx * 6, g.z + gz * 6]] }, ground,
                { seed: o.seed + 1, size: "town", kind: "whole", farms: o.farms, walls: o.walls ?? "none", avoid: [{ x: area.x, z: area.z, r: R + 12 }], skip: ["hall"], ...cityWalls, maxSlope: .34, streets: given });
            add(t);
            out.radius = Rt + d;
        }
        else
        {
            // a village at the gate, outside the moat; farms beyond
            const d = R + 55, v = city({ x: area.x + gx * d, z: area.z + gz * d, radius: 55, entries: [[g.x + gx * 14, g.z + gz * 14]] }, ground,
                { seed: o.seed + 2, size: "village", kind: "village", farms: o.farms, walls: "none", avoid: [{ x: area.x, z: area.z, r: R + 16 }], skip: ["church"], streets: given });
            add(v);
            out.radius = R + 110;
        }
        return out;
    }

    const c = city({ x: area.x, z: area.z, radius: out.radius }, ground, { seed: o.seed, size: SIZE[o.kind], kind: "whole", farms: o.farms, walls: o.walls ?? "auto", ...cityWalls, streets: given });
    add(c);
    return out;
}

/** the ground under a settlement: castle edits (moat, yards), then the cities' (lots, streets); paint per point */
export function settlementGround(ground: Ground, layout: SettlementLayout) {
    let g = { height: (x: number, z: number) => ground.height(x, z), paint: (_x: number, _z: number): string | null => null };
    if (layout.castle) { const c = castleGround(g, layout.castle.edits); g = { height: c.height, paint: c.paint }; }
    for (const city of layout.cities)
    {
        const below = g, c = cityGround(below, city.edits);
        g = { height: c.height, paint: (x, z) => c.paint(x, z) ?? below.paint(x, z) };
    }
    return g;
}
