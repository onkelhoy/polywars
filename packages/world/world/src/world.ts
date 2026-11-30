import type { Layer3D } from "@papit/game-engine";
import { Ecosystem, DEFAULTS as ECOSYSTEM, decode as decodeEco, isCode as isEcoCode, type EcosystemSettings } from "@polywar/ecosystem";
import { DEFAULTS as GRASS_DEFAULTS, Grass, type GrassOptions } from "@polywar/grass";
import { modelUrl, type NatureList } from "@polywar/nature-assets";
import { Wire, type Instances, type Light, type Renderer, type View, type WireMesh } from "@polywar/renderer";
import { Scatter, frustum, visible } from "@polywar/scatter";
import { DEFAULTS as TERRAIN, Terrain, decode, isCode, type TerrainData, type TerrainSettings } from "@polywar/terrain";
import { BIOMES, coverMap } from "@polywar/terrain-material";
import { upload, loadGLTF } from "@papit/game-mesh";
import { fencePieces, fenceGeometry, fenceModel, fenceUrl, type FenceModel } from "@polywar/fence";
import { bounds } from "@polywar/sweep";
import { roadEdge, roadHooks, type RoadHooks } from "@polywar/ways";
import { generateSites } from "@polywar/sites";
import { castleGround, pressCastle } from "@polywar/castle";
import { military, militaryGround, pressMilitary, type MilitaryKind, type MilitaryLayout } from "@polywar/military";
import { kitKind, kitLodUrl, worldSolids, type PlacedBox } from "@polywar/building-builder";
import { KitDraw } from "@polywar/kit-draw";
import { settlement, settlementGround, type SettlementKind, type SettlementLayout } from "@polywar/settlement";
import { Random } from "@papit/random";
import { cropRows, generateFarm, groundEdits, zoneAt, type FarmLayout } from "@polywar/farm";
import { hydrologyHooks, type HydrologyHooks } from "@polywar/hydrology";
import type { TerrainHooks } from "@polywar/terrain";

import { SLEEPER_MODEL, stations, stationMesh } from "@polywar/rail";
import { buildWays, groundPaint, tiles } from "@polywar/ways";
import { fence } from "@polywar/bridges";
import { Placements } from "@polywar/placements";
import { furnish } from "@polywar/ways";
import type { ScatterBatch } from "@polywar/scatter";
import { merge, type Point3 } from "@polywar/sweep";
import type { Mesh } from "@papit/game-mesh";

/** road width inside a town ring (m): a highway narrows to a street */
const STREET = 5.5;
/** ways / fences cut into tiles of this many metres (culled, lod picked per tile) */
const TILE = 192;
/** tiles further than this (metres, eye to tile edge) draw their far lod; fences none past `FENCE_FAR` */
const WAYS_FAR = { low: 220, medium: 320, high: 480 }, FENCE_FAR = 300, TUNNEL_FAR = 140;
/** one tile: centre, radius, a mesh per lod (missing: nothing at that lod) */
type Tile = { c: [number, number, number]; r: number; lods: (Uploaded | undefined)[] };
/** a GPU mesh + its CPU indices (wireframe needs them) */
type Uploaded = ReturnType<typeof upload> & { indices?: ArrayLike<number> };
const put = (gl: WebGL2RenderingContext, m: Mesh): Uploaded => Object.assign(upload(gl, m), { indices: m.indices });

/**
 * Placement rules in one place (owner tunes these). Metres unless said.
 * - farm: area radius at most / at least (the farm site is only its yard)
 * - town: per kind, `rough` = max rise over the site, `span` = width measured, `smallest` = room at least (`fitSite`)
 * - military: airfield / camp / hill radius, `rough` = max rise over the area, `townGap` = camps at least this far off a town's edge
 * (slopes: `@polywar/city` `maxSlope` .28 rise / run for lots, `@polywar/sites` presets for village / farm sites)
 */
export const PLACEMENT = {
    farm: { radius: 220, min: 70 },
    town: {
        rough: { hamlet: 15, village: 18, town: 40, city: 40, castle: 40, hill: 60 },
        span: { hamlet: 38, village: 70, town: 125, city: 200, castle: 110, hill: 120 },
        smallest: { hamlet: 25, village: 35, town: 60, city: 90, castle: 170, hill: 170 },
    },
    military: {
        airfield: { radius: 220, rough: 40 },
        camp: { radius: 60, rough: 18, townGap: 300 },
        hill: { radius: 70 },
    },
};
const FARM_RADIUS = PLACEMENT.farm.radius, FARM_MIN = PLACEMENT.farm.min;
/** crop rows: [between rows, along a row] metres, and the nature models drawn */
const CROP_SPACING: Record<string, [number, number]> = { wheat: [.9, .6], corn: [1.1, .8] };
const CROPS: Record<string, { models: string[]; scale: number; sway: number }> = { wheat: { models: ["Wheat"], scale: 1.4, sway: .7 }, corn: { models: ["Corn_1", "Corn_2"], scale: 1, sway: .5 } };
/** nature models for farm tree spots */
const FARM_TREES = { hedge: ["CommonTree_1", "CommonTree_2", "CommonTree_3", "BirchTree_1", "Bush_1", "Bush_2"], bank: ["Willow_1", "Willow_2", "Willow_3", "Bush_1", "BushBerries_1"] };
const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
import type { WorldSettings, WorldView } from "./types";
/** debug site sphere colour per kind */
const SITE_COLOUR: Record<string, [number, number, number]> = { city: [1, .2, .2], village: [1, .6, .2], farm: [1, 1, .3], peak: [.9, .9, .9], beach: [1, .9, .6], lake: [.3, .6, 1], pass: [.7, .5, 1], viewpoint: [.3, 1, .5] };

/** ground paint grid per quality (lanes / paths), texels per side */
const PAINT = { low: 1024, medium: 2048, high: 3072 };
/** cover map (grass control) texels per side per quality, and the baked ground albedo the tufts read */
const COVER = { low: 512, medium: 1024, high: 2048 };
const ALBEDO = { low: 1024, medium: 2048, high: 4096 };
/** grass draw distance per quality, metres: full density close, eased out with `falloff` (the camp's way), so far reach is cheap */
const DISTANCE = { low: 120, medium: 200, high: 260 };
/** grass planting window per quality, metres (a bit past the draw distance) */
const WINDOW = { low: 130, medium: 215, high: 275 };
/** tuft cap per quality: the window is big, so more than the grass presets */
const MAX_TUFTS = { low: 250_000, medium: 700_000, high: 1_200_000 };

/** the world's grass look (owner's code `g2.eyJ…`): bigger, fuller; density still follows the cover maps */
export const GRASS: Partial<GrassOptions> = {
    settings: { density: 32, sizeScale: 2.6, softBands: .25, lod: 0, falloff: 2 },
    look: { bands: 3 },
    bladeShare: .25,
    variation: .16,
    patches: GRASS_DEFAULTS.patches.map((p, i) => i === 0 ? { ...p, scale: .023 } : p),
};

/**
 * A whole world: terrain (with water), ecosystem (props + grass cover), drawn with `@polywar/scatter` and `@polywar/grass`.
 * One share code: `<terrain code>~<ecosystem code>`, e.g. `t1~e1` for the defaults.
 * Terrain changes regrow the nature; nature changes keep the terrain.
 */
export class World {
    readonly terrain: Terrain;
    readonly ecosystem: Ecosystem;
    readonly grass: Grass;
    readonly scatter: Scatter;
    /** built things (sleepers, bridges, trail props, ...): asset models by path under `assets/models/` */
    readonly built: Scatter;
    /** farm buildings + fences (asset lods: `assets/models/buildings/farm/lod.json`) */
    readonly farmBuilt: Scatter;
    /** military pieces: full models only (no far cards: they have no lod files) */
    readonly militaryBuilt: Scatter;
    /** batches for `built`, gathered while the world grows */
    private builtBatches: ScatterBatch[] = [];
    /** everything placed on the world (bridges, portals, trail props, ...): one record, saved / sent per player changes */
    readonly placements = new Placements();
    /** bridges and tunnel mouths built on the roads (where nature and trail props react) */
    structures: { kind: string; road: number; x: number; y: number; z: number; to: Point3 }[] = [];
    private v: WorldView;
    private data?: TerrainData;
    /** sites + roads, built inside the terrain pipeline (before erosion) */
    readonly roads: RoadHooks;
    /** lakes, streams and rivers, carved inside the terrain pipeline (before roads) */
    readonly hydrology: HydrologyHooks;
    private wayTiles: Tile[] = [];
    private fenceTiles: Tile[] = [];
    private tunnelTiles: Tile[] = [];
    private siteMesh?: ReturnType<typeof upload>;
    private extraFarms: { x: number; z: number; radius: number }[] = [];
    /** farms on the farm sites (laid out in the terrain pipeline, after roads) */
    farms: { layout: FarmLayout; edits: ReturnType<typeof groundEdits>; zone: ReturnType<typeof zoneAt> }[] = [];
    /** towns, castles, hill towns on the town sites (laid out in the terrain pipeline, before the farms) */
    settlements: { layout: SettlementLayout; ground: { height(x: number, z: number): number; paint(x: number, z: number): string | null }; x: number; z: number; radius: number }[] = [];
    /** their houses, walls, castles: kit pieces instanced */
    private kit: KitDraw;
    private settlementOptions: { castle: number; hill: number; off: boolean };
    /** military sites: camps beside towns, bunker lines on hills, coast batteries, an airfield (laid out before the farms) */
    military: { layout: MilitaryLayout; ground: ReturnType<typeof militaryGround> }[] = [];
    private militaryOptions: { off: boolean; camp: number; hill: number; coast: number; airfield: number };
    /** `check` view only: the height grid before the roads were carved / before towns, camps and farms were pressed in */
    natural?: Float32Array;
    unpressed?: Float32Array;
    /** `check` view only: right after the towns were pressed (before camps / farms / seal) */
    pressed?: Float32Array;
    /** `check` view only: after the camps were pressed (before farms) */
    armed?: Float32Array;
    /** `check` view only: before the hydrology seal (after camps / farms) */
    unsealed?: Float32Array;
    /** made on first use of `view.wire` */
    private wire?: Wire;
    /** after the nature is grown (terrain or ecosystem change) */
    onchange?: (world: World) => void;

    constructor(readonly layer: Layer3D, readonly renderer: Renderer, readonly nature: NatureList, settings: Partial<WorldSettings> | string = {}, view: Partial<WorldView> = {}) {
        this.v = { quality: "medium", grass: true, props: true, roads: true, rivers: true, sites: false, style: "pixel", wire: "off", ...view };
        const s = typeof settings === "string" ? World.parse(settings) : settings;
        this.extraFarms = s.farms ?? [];
        this.settlementOptions = { castle: .3, hill: .35, off: false, ...(s.settlements ?? {}) };
        this.militaryOptions = { off: false, camp: .5, hill: .5, coast: .7, airfield: 1, ...(s.military ?? {}) };
        this.ecosystem = new Ecosystem(nature, s.ecosystem ?? {});
        this.scatter = new Scatter(renderer, (name, lod) => lod > 4 ? undefined : modelUrl(nature, name, lod), { quality: this.v.quality });
        const models = nature.base.replace(/[^/]+\/$/, "");
        this.modelsBase = models;
        this.kit = new KitDraw(renderer, kitLodUrl(models), kitKind);
        this.built = new Scatter(renderer, (name, lod) => lod ? undefined : `${models}${name}.glb`, { quality: this.v.quality, lods: [], distance: { sleeper: 120, trail: 180, rock: 400, default: 400 } });
        this.farmBuilt = new Scatter(renderer, (name, lod) => lod && !name.startsWith("buildings/farm/") && !name.startsWith("props/village/") ? undefined : `${models}${name}${lod ? `.lod${lod}` : ""}.glb`, { quality: this.v.quality, distance: { farm: 1500, farmprop: 220, default: 400 } });
        this.militaryBuilt = new Scatter(renderer, (name, lod) => lod ? undefined : `${models}${name}.glb`, { quality: this.v.quality, lods: [], distance: { building: 1500, pad: 1500, prop: 250, default: 400 } });
        this.grass = new Grass(layer, this.grassOptions());
        this.ecosystem.onchange = () => this.planted();
        this.roads = roadHooks(raw => generateSites(raw, raw.cities, s.sites ?? {}), s.roads ?? {}, JSON.stringify(s.sites ?? {}));
        // small ways to sites left empty (no farm / town laid there) are pruned after the presses (`roads.follow`)
        this.roads.built = site => site.kind === "farm" ? this.farms.some(f => Math.hypot(f.layout.area.x - site.x, f.layout.area.z - site.z) < f.layout.area.radius + 40)
            : site.kind === "city" || site.kind === "village" ? this.settlements.some(c => Math.hypot(c.x - site.x, c.z - site.z) < c.radius * 1.3 + 60) : true;
        this.hydrology = hydrologyHooks(s.hydrology ?? {});
        // `check` view: the ground before the roads are carved and before the towns / farms / camps are pressed in (the checker compares)
        const keep = (k: "natural" | "unpressed" | "unsealed") => ({ key: "", fix: (d: { height: Float32Array }) => { if (this.v.check) this[k] = d.height.slice(); } });
        this.terrain = new Terrain(layer, s.terrain ?? {}, combine(this.hydrology, keep("natural"), this.roads, keep("unpressed"), { key: "farms", fix: d => this.layFarms(d) }, keep("unsealed"), { key: "seal", fix: d => this.hydrology.seal(d as any) }, this.roads.follow));
        this.terrain.onchange = data => this.grow(data);
    }

    /** `t1~e1` style code (or JSON text) to settings */
    static parse(text: string): Partial<WorldSettings> {
        const t = text.trim();
        if (t.startsWith("{")) return JSON.parse(t);
        const [terrain, ecosystem] = t.split("~");
        if (terrain && !isCode(terrain)) throw new Error(`not a world code: "${t}"`);
        if (ecosystem && !isEcoCode(ecosystem)) throw new Error(`not an ecosystem code: "${ecosystem}"`);
        return {
            terrain: terrain ? decode<TerrainSettings>(terrain, TERRAIN) : {},
            ecosystem: ecosystem ? decodeEco<EcosystemSettings>(ecosystem, ECOSYSTEM) : {},
        };
    }

    get view(): Readonly<WorldView> { return this.v; }
    /** what gets drawn (per player) */
    setView(view: Partial<WorldView>) {
        const before = this.v;
        this.v = { ...this.v, ...view };
        if (this.v.quality !== before.quality || this.v.style !== before.style)
        {
            this.scatter.set({ quality: this.v.quality });
            this.built.set({ quality: this.v.quality });
            this.farmBuilt.set({ quality: this.v.quality });
            this.militaryBuilt.set({ quality: this.v.quality });
            this.grass.set(this.grassOptions());
            this.plantGrass();
        }
    }

    get code(): string { return `${this.terrain.code}~${this.ecosystem.code}`; }
    toJSON(): WorldSettings { return { terrain: this.terrain.toJSON(), ecosystem: this.ecosystem.toJSON() }; }

    /** Settings, JSON text or a world code. A missing part goes back to its defaults. */
    load(settings: Partial<WorldSettings> | string) {
        const s = typeof settings === "string" ? World.parse(settings) : settings;
        // nature regrows on the current ground now, and again if the terrain changes
        this.ecosystem.load(s.ecosystem ?? {});
        return this.terrain.load(s.terrain ?? {});
    }

    /** biome under a spot, ground height, ... are the terrain's; `heightAt` is the ground as drawn */
    heightAt(x: number, z: number) { return this.terrain.groundAt(x, z); }

    draw(view: View, light: Light, time: number) {
        const p = this.profiler, wire = this.v.wire !== "off" ? this.wire ??= new Wire(this.layer) : undefined, fill = this.v.wire !== "only";
        // wire: collect what gets drawn, lines after each system (they use their own programs)
        const ground: [WireMesh, number][] = [], parts: [WireMesh, ArrayLike<number>, Instances][] = [];
        p?.begin("terrain");
        this.terrain.showRivers = this.v.rivers;
        // tufts take the ground's colour: bake it once the cover map is in (and after look changes: `world.rebake()`)
        if (this.bake && this.data) { const a = this.terrain.bakeAlbedo(ALBEDO[this.v.quality], light); if (a) { this.grass.ground(a); this.bake = false; } }
        this.terrain.draw(view, light, time, wire ? { fill, mesh: (m, drop) => ground.push([m, drop]) } : {});
        p?.end();
        if (wire) { for (const [m, wallDrop] of ground) wire.draw(view, m, { wallDrop }); this.renderer.reset(); }
        if (!this.data) return;
        const solid: Uploaded[] = [];
        if (this.v.roads)
        {
            // tiles in view, far ones at their low lod; fences only near
            const planes = frustum(view.projectionMatrix, view.viewMatrix), e = view.worldPosition ?? { x: 0, y: 0, z: 0 }, far = WAYS_FAR[this.v.quality];
            const pick = (list: Tile[], cut: number, max = Infinity) => {
                for (const t of list)
                {
                    if (!visible(planes, t.c[0], t.c[1], t.c[2], t.r)) continue;
                    const d = Math.hypot(t.c[0] - e.x, t.c[1] - e.y, t.c[2] - e.z) - t.r;
                    if (d > max) continue;
                    const m = t.lods[d > cut ? Math.min(1, t.lods.length - 1) : 0];
                    if (m) solid.push(m);
                }
            };
            pick(this.wayTiles, far);
            pick(this.fenceTiles, Infinity, FENCE_FAR);
            // inside a tunnel (under the ground) the tube is all there is to see: no limit then
            pick(this.tunnelTiles, Infinity, e.y < this.terrain.groundAt(e.x, e.z) ? Infinity : TUNNEL_FAR);
        }
        if (fill) for (const m of solid) this.renderer.draw(m, IDENTITY);
        if (wire) { for (const m of solid) wire.draw(view, m); this.renderer.reset(); }
        if (this.v.sites && this.siteMesh) this.renderer.draw(this.siteMesh, [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], { unlit: true }, this.renderer.gl.LINES);
        p?.begin("props");
        if (this.v.roads) this.built.draw(view, time, wire ? { fill, part: (m, model, instances) => parts.push([m, model, { ...instances }]) } : {});
        if (this.v.props && fill) this.kit.draw(view);
        if (this.v.props) this.farmBuilt.draw(view, time, wire ? { fill, part: (m, model, instances) => parts.push([m, model, { ...instances }]) } : {});
        if (this.v.props) this.militaryBuilt.draw(view, time, wire ? { fill, part: (m, model, instances) => parts.push([m, model, { ...instances }]) } : {});
        if (this.v.props) this.scatter.draw(view, time, wire ? { fill, part: (m, model, instances) => parts.push([m, model, { ...instances }]) } : {});
        p?.end();
        if (wire) { for (const [m, model, instances] of parts) wire.draw(view, m, { model, instances }); this.renderer.reset(); }
        p?.begin("grass");
        if (this.v.grass && fill)
        {
            const e = view.worldPosition;
            // high up nothing is in grass range: don't plant under the camera
            if (e && e.y - this.terrain.groundAt(e.x, e.z) < DISTANCE[this.v.quality]) this.grass.follow(e.x, e.z);
            this.grass.draw(view, light, time);
        }
        p?.end();
    }

    /** Count draw calls / triangles and CPU ms per system (dev): `world.profile(true)`, read `world.stats`. */
    profile(on: boolean) { this.profiler = on ? new Profiler(this.renderer.gl) : undefined; }
    get stats() { return this.profiler?.stats ?? {}; }
    private profiler?: Profiler;

    destroy() {
        this.terrain.destroy();
        this.scatter.destroy();
        this.built.destroy();
        this.farmBuilt.destroy();
        this.militaryBuilt.destroy();
        this.grass.destroy();
        this.wire?.destroy();
        this.dropTiles(this.wayTiles); this.dropTiles(this.fenceTiles); this.dropTiles(this.tunnelTiles);
    }

    // ---- internals ----

    private grassOptions(): Partial<GrassOptions> {
        return { ...GRASS, settings: { ...GRASS.settings, maxTufts: MAX_TUFTS[this.v.quality], distance: DISTANCE[this.v.quality] }, quality: this.v.quality, style: this.v.style };
    }

    private grow(data: TerrainData) {
        this.data = data;
        const look = this.terrain.material.look;
        this.builtBatches = [];
        this.buildRoads();
        this.buildSites();
        this.furnish();
        this.placeFarms();
        this.built.place(this.builtBatches);
        const edge = this.roads.roads ? roadEdge(this.roads.roads) : undefined, keep = this.placements.all().filter(p => p.source === "trails" || p.kind === "portal");
        // no trees on roads, at tunnel mouths or right on trail props (ecosystem: <= 0 means on the road)
        // 16 m buckets of the kept spots (each also in its neighbours' reach through the 3x3 lookup)
        const C = 16, cells = new Map<number, typeof keep>(), key = (i: number, j: number) => (i + 4096) * 8192 + j + 4096;
        for (const p of keep) { const k = key(Math.floor(p.x / C), Math.floor(p.z / C)); (cells.get(k) ?? cells.set(k, []).get(k)!).push(p); }
        const farm = this.farmAt.bind(this);
        const road = (edge || this.farms.length) ? ((x: number, z: number) => {
            if (farm(x, z)) return 0;
            if (!edge) return 99;
            let d = edge(x, z);
            const i = Math.floor(x / C), j = Math.floor(z / C);
            for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const p of cells.get(key(i + a, j + b)) ?? [])
            { const r = p.kind === "portal" ? 14 : 2.5, q = Math.hypot(p.x - x, p.z - z) - r; if (q < d) d = q; }
            return d;
        }) : undefined;
        this.ecosystem.grow({ ...data, biomes: BIOMES, rockSlope: look.rock.slope, snowHeight: look.snow.height, groundAt: (x, z) => this.terrain.groundAt(x, z), road });
    }

    /** road surfaces: one sweep per ground span (bridges / tunnels are drawn by their own builders), a bit over the drawn ground */
    private buildRoads() {
        this.dropTiles(this.wayTiles); this.dropTiles(this.tunnelTiles);
        this.wayTiles = []; this.tunnelTiles = [];
        this.structures = [];
        this.terrain.material.paths(null);
        const r = this.roads.roads;
        if (!r) return;
        const w = buildWays({ roads: r.network.roads, junctions: r.network.junctions, ground: (x, z) => this.terrain.groundAt(x, z), wet: (x, z) => this.wetAt(x, z), surface: (x, z) => this.surfaceAt(x, z), street: (x, z) => this.settlements.some(t => Math.hypot(t.x - x, t.z - z) < t.radius) ? STREET : undefined });
        // lanes / paths are painted onto the ground (no mesh)
        const d = this.terrain.data;
        if (d) this.terrain.material.paths(this.farmPaint(groundPaint(r.network.roads, d.size, PAINT[this.v.quality])));
        this.structures = w.structures;
        const far = buildWays({ roads: r.network.roads, junctions: r.network.junctions, ground: (x, z) => this.terrain.groundAt(x, z), wet: (x, z) => this.wetAt(x, z), surface: (x, z) => this.surfaceAt(x, z), street: (x, z) => this.settlements.some(t => Math.hypot(t.x - x, t.z - z) < t.radius) ? STREET : undefined }, undefined, 1);
        this.wayTiles = this.tile([w.mesh, far.mesh]);
        this.tunnelTiles = w.inside ? this.tile([w.inside]) : [];
        if (w.sleepers.count) this.builtBatches.push({ model: SLEEPER_MODEL, kind: "sleeper", ...w.sleepers });
    }

    /** meshes (one per lod) cut into tiles and uploaded */
    private tile(lods: (Mesh | undefined)[]): Tile[] {
        const cut = lods.map(m => m ? tiles(m, TILE) : new Map<string, Mesh>()), keys = new Set(cut.flatMap(c => [...c.keys()]));
        return [...keys].map(k => {
            const meshes = cut.map(c => c.get(k)), b = meshes.find(m => m)!.bounds;
            const c: [number, number, number] = [(b.min.x + b.max.x) / 2, (b.min.y + b.max.y) / 2, (b.min.z + b.max.z) / 2];
            const r = Math.max(...meshes.filter(m => m).map(m => Math.hypot(Math.max(Math.abs(m!.bounds.min.x - c[0]), Math.abs(m!.bounds.max.x - c[0])), Math.max(Math.abs(m!.bounds.min.y - c[1]), Math.abs(m!.bounds.max.y - c[1])), Math.max(Math.abs(m!.bounds.min.z - c[2]), Math.abs(m!.bounds.max.z - c[2])))));
            return { c, r, lods: meshes.map(m => m ? put(this.layer.gl, m) : undefined) };
        });
    }
    private dropTiles(list: Tile[]) { for (const t of list) for (const m of t.lods) m?.destroy(); }

    /** grid node under (x, z) of the current terrain, -1 outside */
    private node(x: number, z: number) {
        const d = this.terrain.data;
        if (!d) return -1;
        const i = Math.round((x + d.size / 2) / d.cell), j = Math.round((z + d.size / 2) / d.cell);
        return i < 0 || j < 0 || i >= d.n || j >= d.n ? -1 : j * d.n + i;
    }
    /** lake / swamp water, or ground less than .4 m over a water surface next to it */
    private wetAt(x: number, z: number) {
        const d = this.terrain.data, k = this.node(x, z);
        if (!d || k < 0) return false;
        if (d.water[k] === 2 || d.water[k] === 3) return true;
        for (const o of [1, -1, d.n, -d.n]) { const m = k + o; if (m >= 0 && m < d.water.length && d.water[m] >= 2 && this.terrain.groundAt(x, z) - d.surface[m] < .4) return true; }
        return false;
    }
    private surfaceAt(x: number, z: number) {
        const d = this.terrain.data!, k = this.node(x, z);
        let s = -Infinity;
        for (const o of [0, 1, -1, d.n, -d.n]) { const m = k + o; if (m >= 0 && m < d.water.length && d.water[m] >= 2) s = Math.max(s, d.surface[m]); }
        return Number.isFinite(s) ? s : this.terrain.groundAt(x, z);
    }

    /** structures + trail furniture into the placement record, then their instances into the built scatter */
    private furnish() {
        const P = this.placements, r = this.roads.roads;
        P.clear("structures"); P.clear("trails");
        for (const st of this.structures) P.add("structures", st.kind.startsWith("bridge-") ? `bridge:${st.kind.slice(7)}` : st.kind, st.x, st.y, st.z, Math.atan2(st.to[0] - st.x, st.to[2] - st.z), 1, { road: st.road, to: st.to });
        if (r)
        {
            // rail stations where a line ends at a town (`@polywar/rail`)
            const rails = r.network.roads.filter(w => w.class === "rail");
            const ends = r.network.junctions.filter(j => j.site !== undefined && rails.some(w => w.from === j.id || w.to === j.id));
            for (const st of stations(rails.map(w => w.points as Point3[]), ends, (x, z) => this.terrain.groundAt(x, z))) P.add("structures", "station:small", st.x, st.y, st.z, st.yaw, 1, { side: st.side, length: st.length });
            const { items, fences } = furnish({
                ways: r.network.roads, spots: this.roads.sites, ground: (x, z) => this.terrain.groundAt(x, z), clear: roadEdge(r, 10),
                mouths: this.structures.filter(s => s.kind === "portal").map(s => ({ x: s.x, y: s.y, z: s.z, dx: s.to[0] - s.x, dz: s.to[2] - s.z })),
            }, { seed: this.ecosystem.seed });
            for (const it of items) P.add("trails", it.kind, it.x, it.y, it.z, it.yaw, it.scale ?? 1);
            for (const run of fences) P.add("trails", "fence:run", run[0][0], run[0][1], run[0][2], 0, 1, { points: run });
        }
        P.applyChanges();
        // generated fences (posts on the ground, rails follow the slope)
        const runs = P.all().filter(p => p.kind === "fence:run").map(p => fence(p.params!.points as Point3[]));
        this.dropTiles(this.fenceTiles);
        for (const p of P.all()) if (p.kind === "station:small") runs.push(stationMesh({ x: p.x, y: p.y, z: p.z, yaw: p.yaw, side: p.params!.side as number, length: p.params!.length as number }));
        this.fenceTiles = runs.length ? this.tile([merge(runs)]) : [];
        void this.farmFences();
        this.builtBatches.push(...P.batches(k => k.includes(":") || k === "portal" || k === "boardwalk" || k === "steps" ? undefined : k, k => k.startsWith("nature/") ? "rock" : "trail"));
    }

    private modelsBase = "/assets/models/";
    private fenceModels = new Map<string, Promise<FenceModel | null>>();
    private fenceTicket = 0;
    /** farm fences from the fence kit (`@polywar/fence`): pieces sheared to the ground, posts never doubled; added to the fence tiles when loaded */
    private async farmFences() {
        const mine = ++this.fenceTicket;
        const lines = [...this.farms.flatMap(({ layout }) => layout.fences.map((points, i) => ({ points, style: layout.fenceStyles[i] ?? "1" }))), ...this.settlements.flatMap(c => c.layout.fences)];
        if (!lines.length) return;
        const pieces = fencePieces(lines), loaded = new Map<string, FenceModel | null>();
        const base = `${this.modelsBase}buildings/farm/fences`;
        for (const p of pieces) for (const kind of [p.kind, "close"] as const)
        {
            const k = p.style + kind;
            if (!this.fenceModels.has(k)) this.fenceModels.set(k, loadGLTF(fenceUrl(base, p.style, kind)).then(g => fenceModel(g.meshes.flatMap(m => m.primitives) as any)).catch(() => null));
            loaded.set(k, await this.fenceModels.get(k)!);
        }
        if (mine !== this.fenceTicket) return;
        const g = fenceGeometry(pieces, (st, k) => loaded.get(st + k) ?? null, (x, z) => this.terrain.groundAt(x, z));
        // triangle soup like the swept meshes
        const n = g.indices.length, pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), col = new Float32Array(n * 4);
        for (let i = 0; i < n; i++) { const v = g.indices[i]; pos.set(g.positions.subarray(v * 3, v * 3 + 3), i * 3); nor.set(g.normals.subarray(v * 3, v * 3 + 3), i * 3); col.set(g.colors.subarray(v * 4, v * 4 + 4), i * 4); }
        if (n) this.fenceTiles.push(...this.tile([{ positions: pos, normals: nor, colors: col, bounds: bounds(pos) } as Mesh]));
    }

    /** farm sites: lay out a farm each and press its flatten pads into the height grid */
    private layFarms(d: { n: number; cell: number; size: number; height: Float32Array; water: Uint8Array; surface: Float32Array; rivers?: { points: [number, number, number, number][] }[] }) {
        this.farms = [];
        this.laySettlements(d);
        this.layMilitary(d);
        if (this.v.check) this.armed = d.height.slice();
        const base = d.height.slice(), h0 = d.size / 2;
        const at = (a: Float32Array | Uint8Array, x: number, z: number) => {
            const fx = Math.max(0, Math.min(d.n - 1.001, (x + h0) / d.cell)), fz = Math.max(0, Math.min(d.n - 1.001, (z + h0) / d.cell));
            const i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j, k = j * d.n + i;
            return (a[k] * (1 - u) + a[k + 1] * u) * (1 - v) + (a[k + d.n] * (1 - u) + a[k + d.n + 1] * u) * v;
        };
        const ground = { height: (x: number, z: number) => at(base, x, z), water: (x: number, z: number) => d.water[Math.round((z + h0) / d.cell) * d.n + Math.round((x + h0) / d.cell)] > 0 };
        const ways = this.roads.roads?.network.roads ?? [];
        const edge = this.roads.roads ? roadEdge(this.roads.roads) : undefined;
        const lay = (x: number, z: number, room: number, seed: number) => {
            // entry: the nearest road point, pulled onto the farm's edge
            let entry: { x: number; z: number } | undefined, best = room * 1.5;
            for (const w of ways) for (const p of w.points) { const dd = Math.hypot(p[0] - x, p[2] - z); if (dd < best) { best = dd; entry = { x: p[0], z: p[2] }; } }
            if (entry) { const l = Math.hypot(entry.x - x, entry.z - z) || 1; entry = { x: x + (entry.x - x) / l * Math.min(l, room), z: z + (entry.z - z) / l * Math.min(l, room) }; }
            else entry = { x: x - room, z };
            const layout = generateFarm({ x, z, radius: room, entry }, { ...ground, blocked: edge && ((x, z) => edge(x, z) < 4) }, { seed });
            const edits = groundEdits(ground, layout.edits);
            // flatten pads only: the rest of the farm keeps the ground
            for (const e of layout.edits) {
                if (e.kind !== "flatten") continue;
                const r = Math.hypot(e.w, e.d) / 2 + e.blend;
                for (let j = Math.max(0, Math.floor((e.z - r + h0) / d.cell)); j <= Math.min(d.n - 1, Math.ceil((e.z + r + h0) / d.cell)); j++)
                    for (let i = Math.max(0, Math.floor((e.x - r + h0) / d.cell)); i <= Math.min(d.n - 1, Math.ceil((e.x + r + h0) / d.cell)); i++)
                        d.height[j * d.n + i] = edits.height(i * d.cell - h0, j * d.cell - h0);
            }
            this.farms.push({ layout, edits, zone: zoneAt(layout) });
            placed.push({ x, z, r: room });
        };
        const placed: { x: number; z: number; r: number }[] = this.settlements.flatMap(c => c.layout.clear.map(k => ({ x: k.x, z: k.z, r: k.r + 10 })));
        for (const m of this.military) placed.push({ x: m.layout.area.x, z: m.layout.area.z, r: m.ground.reach + 10 });
        for (const f of this.extraFarms) lay(f.x, f.z, f.radius, 1);
        // the settlements' own farm sites (round their edges, along the roads out)
        for (const c of this.settlements) c.layout.farms.forEach((f, i) => {
            if (Math.abs(f.x) > h0 - f.radius || Math.abs(f.z) > h0 - f.radius || ground.water(f.x, f.z)) return;
            if (placed.some(o => Math.hypot(o.x - f.x, o.z - f.z) < o.r + f.radius * .8)) return;
            lay(f.x, f.z, f.radius, c.layout.seed * 7 + i);
        });
        const towns = [...this.roads.sites.filter(s => s.kind === "city" || s.kind === "village"), ...this.settlements.map(c => ({ x: c.x, z: c.z, radius: c.radius }))];
        // heaviest farm sites first; a farm too close to a placed one is dropped (its land is that farm's)
        for (const s of this.roads.sites.filter(s => s.kind === "farm").sort((a, b) => b.weight - a.weight)) {
            let room = FARM_RADIUS;
            for (const o of towns) room = Math.min(room, Math.hypot(o.x - s.x, o.z - s.z) - o.radius);
            for (const o of placed) room = Math.min(room, Math.hypot(o.x - s.x, o.z - s.z) - o.r);
            if (room < FARM_MIN) continue;
            lay(s.x, s.z, room, s.id + 1);
        }
        // houses stand on their pads: `pressTowns` pins each building's pad a cell wider (the old per-piece floor press is gone)
    }

    /**
     * A settlement on each town site: village sites -> hamlet / village, city sites -> town / city / castle town,
     * or a hill town when a hill rises near (castle on its top). Roads through it become its streets. Pressed into the height grid.
     */
    private laySettlements(d: { n: number; cell: number; size: number; height: Float32Array; water: Uint8Array; surface: Float32Array; rivers?: { points: [number, number, number, number][] }[] }) {
        this.settlements = [];
        this.solidGrid = undefined;
        this.extraSolids = [];
        const o = this.settlementOptions;
        if (o.off) return;
        const base = d.height.slice(), h0 = d.size / 2;
        const height = (x: number, z: number) => {
            const fx = Math.max(0, Math.min(d.n - 1.001, (x + h0) / d.cell)), fz = Math.max(0, Math.min(d.n - 1.001, (z + h0) / d.cell));
            const i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j, k = j * d.n + i;
            return (base[k] * (1 - u) + base[k + 1] * u) * (1 - v) + (base[k + d.n] * (1 - u) + base[k + d.n + 1] * u) * v;
        };
        const wet = (x: number, z: number) => d.water[Math.round((z + h0) / d.cell) * d.n + Math.round((x + h0) / d.cell)] > 0;
        /** highest - lowest dry ground within r of (x, z) (rings every 8 m); Infinity with a natural cliff in the inner 80% */
        const range = (x: number, z: number, r: number) => {
            let lo = Infinity, hi = -Infinity;
            for (let rr = 0; rr <= r; rr += 8)
            {
                const m = Math.max(1, Math.round(rr * Math.PI / 4));
                for (let k = 0; k < m; k++) { const px = x + Math.cos(k / m * Math.PI * 2) * rr, pz = z + Math.sin(k / m * Math.PI * 2) * rr; if (wet(px, pz)) continue; const y = height(px, pz); lo = Math.min(lo, y); hi = Math.max(hi, y); }
            }
            // a natural cliff inside (a step > CLIFF m over 6 m) counts as too rough
            const k2 = Math.max(1, Math.round(6 / d.cell)), R2 = r * .8, CLIFF = 10;
            for (let j = Math.max(0, Math.floor((z - R2 + h0) / d.cell)); j <= Math.min(d.n - 1 - k2, Math.ceil((z + R2 + h0) / d.cell)); j += k2)
                for (let i = Math.max(0, Math.floor((x - R2 + h0) / d.cell)); i <= Math.min(d.n - 1 - k2, Math.ceil((x + R2 + h0) / d.cell)); i += k2)
                {
                    const k = j * d.n + i;
                    if (d.water[k] || Math.hypot(i * d.cell - h0 - x, j * d.cell - h0 - z) > R2) continue;
                    if ((!d.water[k + k2] && Math.abs(base[k] - base[k + k2]) > CLIFF) || (!d.water[k + k2 * d.n] && Math.abs(base[k] - base[k + k2 * d.n]) > CLIFF)) return Infinity;
                }
            return hi > lo ? hi - lo : 0;
        };
        const ways = this.roads.roads?.network.roads ?? [];
        const sites = this.roads.sites.filter(s => s.kind === "city" || s.kind === "village").sort((a, b) => b.weight - a.weight);
        /** a hill near (x, z): high over the land round it, flat enough on top, dry */
        const hillNear = (x0: number, z0: number) => {
            let best: { x: number; z: number; score: number } | null = null;
            for (let ring = 0; ring <= 260; ring += 40) for (let k = 0; k < (ring ? 24 : 1); k++)
            {
                const a = k / 24 * Math.PI * 2, x = x0 + Math.cos(a) * ring, z = z0 + Math.sin(a) * ring;
                if (Math.abs(x) > h0 - 200 || Math.abs(z) > h0 - 200 || wet(x, z)) continue;
                const top = height(x, z);
                let lo = top, hi = top, around = 0;
                for (let q = 0; q < 12; q++) { const b = q / 12 * Math.PI * 2; const y = height(x + Math.cos(b) * 30, z + Math.sin(b) * 30); lo = Math.min(lo, y); hi = Math.max(hi, y); around += height(x + Math.cos(b) * 110, z + Math.sin(b) * 110) / 12; }
                if (hi - lo > 14) continue;
                const score = top - around - (hi - lo) * .5 - ring * .01;
                if (score > 10 && (!best || score > best.score)) best = { x, z, score };
            }
            return best;
        };
        for (const site of sites)
        {
            const rng = new Random(site.id * 977 + 13), r = rng.next();
            let kind: SettlementKind, x = site.x, z = site.z;
            if (site.kind === "village") kind = r < .5 ? "hamlet" : "village";
            else
            {
                const hill = r < o.hill ? hillNear(site.x, site.z) : null;
                if (hill) { kind = "hill"; x = hill.x; z = hill.z; }
                else if (r < o.hill + o.castle) kind = "castle";
                else kind = site.radius >= 110 && rng.chance(.5) ? "city" : "town";
            }
            // room: off the map edge and the settlements already there
            const roomAt = (k: SettlementKind, x: number, z: number) => {
                let r = { hamlet: 45, village: 75, town: 130, city: 200, castle: 170, hill: 170 }[k];
                r = Math.min(r, h0 - Math.max(Math.abs(x), Math.abs(z)) - 30);
                for (const c of this.settlements) r = Math.min(r, Math.hypot(c.x - x, c.z - z) - c.radius - 30);
                return r;
            };
            let room = roomAt(kind, x, z);
            if (room < 30) continue;
            // rough ground: the flattest spot near, else smaller; castle / hill towns that don't fit become towns; none when too rough
            {
                let fit = this.fitSite(kind, x, z, room, range, wet);
                if (!fit && (kind === "castle" || kind === "hill")) { kind = "town"; x = site.x; z = site.z; room = roomAt(kind, x, z); fit = room >= 30 ? this.fitSite(kind, x, z, room, range, wet) : null; }
                if (!fit) continue;
                ({ x, z, room } = fit);
                room = Math.min(room, roomAt(kind, x, z));
                if (room < 30) continue;
            }
            let entry: { x: number; z: number } | undefined, near = Infinity;
            for (const w of ways) for (const p of w.points) { const dd = Math.hypot(p[0] - x, p[2] - z); if (dd > 25 && dd < near) { near = dd; entry = { x: p[0], z: p[2] }; } }
            const streets = ways.map(w => ({ line: w.points.filter(p => Math.hypot(p[0] - x, p[2] - z) < room * 1.3).map(p => [p[0], p[2]] as [number, number]), width: w.width })).filter(w => w.line.length > 1);
            const layout = settlement({ x, z, radius: room, entry }, { height, water: wet }, { seed: site.id * 31 + 7, kind, farms: true, streets });
            const ground = settlementGround({ height }, layout);
            this.settlements.push({ layout, ground, x, z, radius: layout.radius });
        }
        this.pressTowns(d, base);
        if (this.v.check) this.pressed = d.height.slice();
        // the castles' moats as one lake each (their yards are pressed with the towns)
        for (const s of this.settlements) if (s.layout.castle) pressCastle(d, s.layout.castle, height, 30, false);
    }

    /** metres between the lowest and highest dry ground within each kind's span: above the limit the town doesn't sit on the land */
    private static readonly ROUGH = PLACEMENT.town.rough;
    private static readonly SPAN = PLACEMENT.town.span;
    private static readonly SMALLEST = PLACEMENT.town.smallest;

    /**
     * A settlement spot on gentle land: the site or the flattest spot within a third of its room (hill towns stay on
     * their hill), then the room shrunk (10 m steps) till the ground's rise fits `ROUGH`. Null when it doesn't fit.
     */
    private fitSite(kind: SettlementKind, x: number, z: number, room: number, range: (x: number, z: number, r: number) => number, wet: (x: number, z: number) => boolean) {
        const span = (r: number) => kind === "castle" || kind === "hill" ? World.SPAN[kind] : Math.min(r, World.SPAN[kind]);
        const limit = World.ROUGH[kind];
        let best = range(x, z, span(room)), bx = x, bz = z;
        if (best > limit && kind !== "hill") for (const f of [.15, .3]) for (let a = 0; a < 8; a++)
        {
            const px = x + Math.cos(a * Math.PI / 4) * room * f, pz = z + Math.sin(a * Math.PI / 4) * room * f;
            if (wet(px, pz)) continue;
            const r = range(px, pz, span(room));
            if (r < best) { best = r; bx = px; bz = pz; }
        }
        let r = room;
        while (r >= World.SMALLEST[kind] && range(bx, bz, span(r)) > limit) r -= 10;
        return r >= World.SMALLEST[kind] ? { x: bx, z: bz, room: r } : null;
    }

    /**
     * Presses all settlements into the height grid at once: flattened pads (lots, squares, yards) keep their height,
     * building pads one cell wider (their walls stand on it), other edits (moats) are added; round the pads the ground
     * slopes at most `BANK` (cones from every pad: no cliffs, no plateaus); past each settlement the change fades
     * `FADE` m per m back to the land (so deep cuts on steep land fade slowly too). Overlapping settlements keep each other's pads.
     */
    private pressTowns(d: { n: number; cell: number; size: number; height: Float32Array; water: Uint8Array; surface: Float32Array }, base: Float32Array) {
        const { n, cell } = d, h0 = d.size / 2, N = n * n, BANK = .38, FADE = .1, REACH = 200;
        const pin = new Float32Array(N).fill(NaN), low = new Float32Array(N).fill(Infinity), add = new Float32Array(N), beyond = new Float32Array(N).fill(Infinity);
        const box = (x0: number, z0: number, x1: number, z1: number, f: (k: number, x: number, z: number) => void) => {
            for (let j = Math.max(0, Math.floor((z0 + h0) / cell)); j <= Math.min(n - 1, Math.ceil((z1 + h0) / cell)); j++)
                for (let i = Math.max(0, Math.floor((x0 + h0) / cell)); i <= Math.min(n - 1, Math.ceil((x1 + h0) / cell)); i++) f(j * n + i, i * cell - h0, j * cell - h0);
        };
        const bounds = (poly: [number, number][], g = 0) => { let a = Infinity, b = Infinity, c = -Infinity, e = -Infinity; for (const [x, z] of poly) { a = Math.min(a, x); b = Math.min(b, z); c = Math.max(c, x); e = Math.max(e, z); } return [a - g, b - g, c + g, e + g] as const; };
        const inside = (poly: [number, number][], x: number, z: number) => { let hit = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const [xi, zi] = poly[i], [xj, zj] = poly[j]; if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) hit = !hit; } return hit; };
        const edgeDist = (poly: [number, number][], x: number, z: number) => {
            let best = Infinity;
            for (let i = 0; i < poly.length; i++)
            {
                const [ax, az] = poly[i], [bx, bz] = poly[(i + 1) % poly.length], dx = bx - ax, dz = bz - az;
                const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
                best = Math.min(best, Math.hypot(x - ax - dx * t, z - az - dz * t));
            }
            return best;
        };
        const rect = (l: { x: number; z: number; yaw: number; w: number; d: number }): [number, number][] => {
            const r = l.yaw * Math.PI / 180, c = Math.cos(r), s = Math.sin(r);
            return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => [l.x + c * a * l.w / 2 + s * b * l.d / 2, l.z - s * a * l.w / 2 + c * b * l.d / 2]);
        };
        const BUILT = new Set(["church", "hall", "library", "university"]);
        const sample = (x: number, z: number) => {
            const fx = Math.max(0, Math.min(n - 1.001, (x + h0) / cell)), fz = Math.max(0, Math.min(n - 1.001, (z + h0) / cell));
            const i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j, k = j * n + i;
            return (base[k] * (1 - u) + base[k + 1] * u) * (1 - v) + (base[k + n] * (1 - u) + base[k + n + 1] * u) * v;
        };
        for (const s of this.settlements)
        {
            const R = s.layout.radius * 1.3 + 10, F = R + REACH, castle = s.layout.castle ? castleGround({ height: sample }, s.layout.castle.edits) : undefined;
            box(s.x - F, s.z - F, s.x + F, s.z + F, (k, x, z) => {
                const r = Math.hypot(x - s.x, z - s.z);
                if (r > F) return;
                beyond[k] = Math.min(beyond[k], Math.max(0, r - R));
                // owner rule: only the castle's own ground (yards, moat) moves the land; towns keep its shape between houses
                if (r <= R && castle) add[k] += castle.height(x, z) - base[k];
            });
            // pads: the castle's yards (town squares / yards keep the natural ground)
            const flats = (s.layout.castle?.edits ?? []).filter(e => e.kind === "flatten") as { poly: [number, number][]; y: number }[];
            for (const e of flats) { const [a, b, c, f] = bounds(e.poly); box(a, b, c, f, (k, x, z) => { if (Number.isNaN(pin[k]) && inside(e.poly, x, z)) pin[k] = e.y; }); }
            // building pads a cell wider (the lowest floor where two meet)
            const solid = s.layout.cities.flatMap(c => [...c.lots.map(l => ({ poly: rect(l), y: l.y })), ...c.landmarks.filter(m => BUILT.has(m.kind)).map(m => ({ poly: m.poly as [number, number][], y: m.y }))]);
            for (const b of solid) { const [a, bb, c, f] = bounds(b.poly, cell); box(a, bb, c, f, (k, x, z) => { if (edgeDist(b.poly, x, z) <= cell || inside(b.poly, x, z)) low[k] = Math.min(low[k], b.y); }); }
        }
        for (let k = 0; k < N; k++) if (low[k] < Infinity) pin[k] = low[k]; // building floors win over other flats (a square under a church)
        if (this.v.check) (this as { pins?: Float32Array }).pins = pin;
        // cones round the pads: the ground stays within BANK per metre of every pad (two chamfer passes each way)
        const a = BANK * cell, b = a * Math.SQRT2;
        /** chamfer distance spread: each node at least its neighbours' value less BANK per metre (`top`: at most, plus) */
        const spread = (f: Float32Array, top = false) => {
            const s = top ? -1 : 1;
            for (const pass of [1, -1]) for (let j = pass > 0 ? 0 : n - 1; j >= 0 && j < n; j += pass) for (let i = pass > 0 ? 0 : n - 1; i >= 0 && i < n; i += pass)
            {
                const k = j * n + i, pi = i - pass, ni = i + pass, pj = j - pass;
                let v = f[k] * s;
                if (pi >= 0 && pi < n) v = Math.max(v, f[k - pass] * s - a);
                if (pj >= 0 && pj < n)
                {
                    v = Math.max(v, f[k - pass * n] * s - a);
                    if (pi >= 0 && pi < n) v = Math.max(v, f[k - pass * n - pass] * s - b);
                    if (ni >= 0 && ni < n) v = Math.max(v, f[k - pass * n + pass] * s - b);
                }
                f[k] = v * s;
            }
        };
        const up = new Float32Array(N), dn = new Float32Array(N);
        const cones = (hardOnly: boolean) => {
            for (let k = 0; k < N; k++)
            {
                const p = pin[k], none = Number.isNaN(p) || (hardOnly && low[k] === Infinity);
                up[k] = none ? Infinity : p; dn[k] = none ? -Infinity : p;
            }
            spread(up, true); spread(dn);
        };
        // soft pins (squares, yards: no building on them) give way to the building pads' cones first (else a square
        // pinned far off its houses' height leaves a shelf with a cliff between them)
        cones(true);
        for (let k = 0; k < N; k++) if (!Number.isNaN(pin[k]) && low[k] === Infinity && dn[k] <= up[k]) pin[k] = Math.min(up[k], Math.max(dn[k], pin[k]));
        cones(false);
        if (this.v.check) Object.assign(this, { cones: { up, dn, add, beyond } });
        // no cut below a lake / the sea beside it (the seal would lift that shore back up as a wall): a floor at the level, easing out at BANK
        const shore = new Float32Array(N).fill(-Infinity);
        for (let k = 0; k < N; k++)
        {
            if (d.water[k] || beyond[k] === Infinity) continue;
            const i = k % n, j = (k / n) | 0;
            for (let q = Math.max(0, j - 1); q <= Math.min(n - 1, j + 1); q++) for (let p = Math.max(0, i - 1); p <= Math.min(n - 1, i + 1); p++)
            { const m = q * n + p, w = d.water[m]; if (w === 1 || w === 2) shore[k] = Math.max(shore[k], d.surface[m] + .2); }
        }
        spread(shore);
        // the near mesh keeps the pads and a cell round them (else its triangles cut across them: houses float / sink)
        const sharp = (d as { sharp?: Uint8Array }).sharp;
        if (sharp) for (let k = 0; k < N; k++) if (!Number.isNaN(pin[k])) { const i = k % n, j = (k / n) | 0; for (let b = Math.max(0, j - 1); b <= Math.min(n - 1, j + 1); b++) for (let a = Math.max(0, i - 1); a <= Math.min(n - 1, i + 1); a++) sharp[b * n + a] = 1; }
        // metres to the nearest pad (chamfer, two passes)
        const REACH_PAD = 16, dist = new Float32Array(N);
        for (let k = 0; k < N; k++) dist[k] = Number.isNaN(pin[k]) ? 1e9 : 0;
        for (const pass of [1, -1]) for (let j = pass > 0 ? 0 : n - 1; j >= 0 && j < n; j += pass) for (let i = pass > 0 ? 0 : n - 1; i >= 0 && i < n; i += pass)
        {
            const k = j * n + i, pi = i - pass, pj = j - pass;
            let v = dist[k];
            if (pi >= 0 && pi < n) v = Math.min(v, dist[k - pass] + cell);
            if (pj >= 0 && pj < n) v = Math.min(v, dist[k - pass * n] + cell);
            dist[k] = v;
        }
        for (let k = 0; k < N; k++)
        {
            const out = beyond[k];
            if (out === Infinity) continue;
            const v0 = d.height[k] + add[k];
            if (!Number.isNaN(pin[k])) { d.height[k] = pin[k]; continue; }
            // owner rule: the banks round a pad reach ~REACH_PAD m, past that the land keeps its shape
            const near = Math.max(0, 1 - Math.max(0, dist[k] - 2) / (REACH_PAD - 2));
            const v = dn[k] > up[k] ? (dn[k] + up[k]) / 2 : Math.min(up[k], Math.max(dn[k], v0)), c = (v - v0) * (beyond[k] > 0 ? 1 : near);
            d.height[k] = Math.max(v0 + Math.sign(c) * Math.max(0, Math.abs(c) - FADE * out), Math.min(v0, shore[k]));
        }
    }

    /**
     * Military sites (`@polywar/military`), pressed into the height grid: a camp beside some towns (on the road out),
     * hill bunker lines on peak / pass sites, coast batteries on beach sites, one airfield on the flattest open land.
     */
    private layMilitary(d: { n: number; cell: number; size: number; height: Float32Array; water: Uint8Array }) {
        this.military = [];
        const o = this.militaryOptions;
        if (o.off) return;
        const base = d.height.slice(), h0 = d.size / 2;
        const height = (x: number, z: number) => {
            const fx = Math.max(0, Math.min(d.n - 1.001, (x + h0) / d.cell)), fz = Math.max(0, Math.min(d.n - 1.001, (z + h0) / d.cell));
            const i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j, k = j * d.n + i;
            return (base[k] * (1 - u) + base[k + 1] * u) * (1 - v) + (base[k + d.n] * (1 - u) + base[k + d.n + 1] * u) * v;
        };
        const wet = (x: number, z: number) => Math.abs(x) < h0 && Math.abs(z) < h0 && d.water[Math.round((z + h0) / d.cell) * d.n + Math.round((x + h0) / d.cell)] > 0;
        const ground = { height, water: wet };
        const ways = this.roads.roads?.network.roads ?? [];
        const taken = this.settlements.map(c => ({ x: c.x, z: c.z, r: c.radius * 1.3 + 20 }));
        const free = (x: number, z: number, r: number) => Math.abs(x) < h0 - r - 40 && Math.abs(z) < h0 - r - 40 && !wet(x, z) && !taken.some(t => Math.hypot(t.x - x, t.z - z) < t.r + r);
        const roadNear = (x: number, z: number, within: number) => {
            let entry: { x: number; z: number } | undefined, near = within;
            for (const w of ways) for (const p of w.points) { const dd = Math.hypot(p[0] - x, p[2] - z); if (dd < near) { near = dd; entry = { x: p[0], z: p[2] }; } }
            return entry;
        };
        /** height range over a circle: low = flat */
        const rough = (x: number, z: number, r: number) => {
            let lo = Infinity, hi = -Infinity;
            for (let k = 0; k < 12; k++) for (const f of [.5, 1]) { const y = height(x + Math.cos(k / 12 * 6.283) * r * f, z + Math.sin(k / 12 * 6.283) * r * f); lo = Math.min(lo, y); hi = Math.max(hi, y); }
            return hi - lo;
        };
        const add = (kind: MilitaryKind, x: number, z: number, radius: number, seed: number) => {
            if (!free(x, z, kind === "airfield" ? radius * .7 : radius)) return false;
            if (kind === "camp" && this.settlements.some(c => Math.hypot(c.x - x, c.z - z) - c.radius * 1.3 < PLACEMENT.military.camp.townGap)) return false;
            const layout = military({ x, z, radius, entry: roadNear(x, z, radius * 3) }, ground, { seed, kind });
            const g = militaryGround(ground, layout);
            // its banks (wider where it cuts / fills deep) stay off the towns
            if (taken.some(t => Math.hypot(t.x - x, t.z - z) < t.r + g.reach - 10)) return false;
            // no building or paved tile in water (a fence over a stream is fine)
            if (layout.pieces.some(p => p.kind !== "prop" && wet(p.x, p.z))) return false;
            pressMilitary(d, layout, g);
            this.military.push({ layout, ground: g });
            taken.push({ x, z, r: g.reach + 15 });
            return true;
        };
        let seed = 1;
        const chance = (p: number) => ((seed = (seed * 16807) % 2147483647) / 2147483647) < p;
        // one airfield first (it needs the most room): the flattest open spot, away from towns
        if (chance(o.airfield)) {
            // a 400 m strip: the round area may brush a town's edge, the strip itself picks the flattest bearing; the
            // flattest spots first, until one fits (no building on water); up to 70 m of rise is pressed flat (cut / bank)
            const R = PLACEMENT.military.airfield.radius, spots: { x: number; z: number; s: number }[] = [];
            for (let z = -h0 + R + 60; z < h0 - R - 60; z += 100) for (let x = -h0 + R + 60; x < h0 - R - 60; x += 100)
                if (free(x, z, R * .7)) spots.push({ x, z, s: rough(x, z, R) });
            spots.sort((a, b) => a.s - b.s);
            const s0 = seed++;
            // (a few seeds each: the apron goes on either side)
            find: for (const p of spots.slice(0, 12)) for (let k = 0; k < 4; k++) if (p.s < PLACEMENT.military.airfield.rough && add("airfield", p.x, p.z, R, s0 + k * 101)) break find;
        }
        // a camp out from a town (`townGap` past its edge): the flattest of 8 spots round it
        const CAMP = PLACEMENT.military.camp;
        for (const c of this.settlements) {
            if (!chance(o.camp)) continue;
            const R = CAMP.radius, ring = c.radius * 1.3 + CAMP.townGap + R + 10;
            const spots = Array.from({ length: 8 }, (_, k) => ({ x: c.x + Math.cos(k / 8 * 6.283) * ring, z: c.z + Math.sin(k / 8 * 6.283) * ring })).filter(p => free(p.x, p.z, R));
            spots.sort((a, b) => rough(a.x, a.z, R) - rough(b.x, b.z, R));
            // only on gentle land (the whole camp is one flat pad: no 20 m cliffs)
            if (spots[0] && rough(spots[0].x, spots[0].z, R) < CAMP.rough) add("camp", spots[0].x, spots[0].z, R, seed++);
        }
        // remote camps: up to two on the flattest free land anywhere
        {
            const R = CAMP.radius, spots: { x: number; z: number; s: number }[] = [];
            for (let z = -h0 + 200; z < h0 - 200; z += 120) for (let x = -h0 + 200; x < h0 - 200; x += 120)
                if (free(x, z, R)) { const s = rough(x, z, R); if (s < CAMP.rough) spots.push({ x, z, s }); }
            spots.sort((a, b) => a.s - b.s);
            let n = 0;
            for (const p of spots) { if (n >= 2) break; if (chance(o.camp) && add("camp", p.x, p.z, R, seed++)) n++; }
        }
        // hill bunker lines on peaks / passes, a bit down the slope
        for (const s of this.roads.sites.filter(s => s.kind === "peak" || s.kind === "pass")) {
            if (!chance(o.hill)) continue;
            const e = 25, gx = height(s.x + e, s.z) - height(s.x - e, s.z), gz = height(s.x, s.z + e) - height(s.x, s.z - e), l = Math.hypot(gx, gz) || 1;
            add("hill", s.x - gx / l * 40, s.z - gz / l * 40, PLACEMENT.military.hill.radius, seed++);
        }
        // coast batteries on beach sites, set back from the water
        for (const s of this.roads.sites.filter(s => s.kind === "beach")) {
            if (!chance(o.coast)) continue;
            let bx = 0, bz = 0;
            for (let k = 0; k < 16; k++) { const a = k / 16 * 6.283; if (wet(s.x + Math.cos(a) * 80, s.z + Math.sin(a) * 80)) { bx -= Math.cos(a); bz -= Math.sin(a); } }
            const l = Math.hypot(bx, bz) || 1;
            add("coast", s.x + bx / l * 70, s.z + bz / l * 70, 90, seed++);
        }
    }

    /** the settlements' door pieces (with `swingDoors` the game draws them) */
    get doorPieces() { return this.settlements.flatMap(c => c.layout.pieces.filter(p => p.piece.includes("Wall_Prop_Door"))); }
    private solidGrid?: Map<string, PlacedBox[]>;
    private extraSolids: PlacedBox[] = [];
    /**
     * Walkable ground at x / z: the terrain, or a bridge deck / tunnel floor (road spans off the ground) when that is the
     * highest at or under `below` (feet + step). For movers and vehicles.
     */
    groundAt(x: number, z: number, below = Infinity): number {
        const t = this.terrain.groundAt(x, z), C = 16, r = this.roads.roads;
        if (!r) return t;
        if (this.deckFor !== r) {
            this.deckFor = r; this.deckGrid = new Map();
            for (const w of r.network.roads) for (const sp of w.spans) {
                if (sp.kind === "ground") continue;
                for (let i = Math.max(0, sp.from - 1); i < Math.min(w.points.length - 1, sp.to + 1); i++) {
                    const a = w.points[i], b = w.points[i + 1], h = w.width / 2 + .5, seg = { a, b, h };
                    for (let gx = Math.floor((Math.min(a[0], b[0]) - h) / C); gx <= Math.floor((Math.max(a[0], b[0]) + h) / C); gx++)
                        for (let gz = Math.floor((Math.min(a[2], b[2]) - h) / C); gz <= Math.floor((Math.max(a[2], b[2]) + h) / C); gz++) {
                            const k = gx + "," + gz;
                            (this.deckGrid.get(k) ?? this.deckGrid.set(k, []).get(k)!).push(seg);
                        }
                }
            }
        }
        const segs = this.deckGrid!.get(Math.floor(x / C) + "," + Math.floor(z / C));
        if (!segs) return t;
        let best = t <= below ? t : -Infinity;
        for (const { a, b, h } of segs) {
            const dx = b[0] - a[0], dz = b[2] - a[2], L = dx * dx + dz * dz || 1, f = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[2]) * dz) / L));
            if (Math.hypot(a[0] + dx * f - x, a[2] + dz * f - z) > h) continue;
            const y = a[1] + (b[1] - a[1]) * f;
            if (y <= below && y > best) best = y;
        }
        return best === -Infinity ? t : best;
    }
    private deckFor?: unknown;
    private deckGrid?: Map<string, { a: Point3; b: Point3; h: number }[]>;

    /** more solid boxes (turned, `yaw`) for `colliders` / `cast`: what the game knows the size of (military buildings) */
    addSolids(boxes: PlacedBox[]) { this.extraSolids.push(...boxes); this.solidGrid = undefined; }
    /**
     * Solid boxes of the settlements' houses / walls / castles near x / z (`@polywar/mover` turned boxes: `yaw`), for
     * walking and rounds. Built on the first call (an 8 m grid). Rough: doorways open, no doors, roofs not solid.
     */
    colliders(x: number, z: number): PlacedBox[] {
        const C = 8;
        if (!this.solidGrid) {
            this.solidGrid = new Map();
            // the mover / casts read `kind: "box"` (heights); what it is stays in `part`
            for (const w of [...worldSolids(this.settlements.flatMap(c => c.layout.pieces)), ...this.extraSolids]) {
                const b = { ...w, kind: "box", part: w.kind } as unknown as PlacedBox;
                const cx = (b.min[0] + b.max[0]) / 2, cz = (b.min[2] + b.max[2]) / 2, r = Math.hypot(b.max[0] - b.min[0], b.max[2] - b.min[2]) / 2 + 1;
                for (let i = Math.floor((cx - r) / C); i <= Math.floor((cx + r) / C); i++)
                    for (let j = Math.floor((cz - r) / C); j <= Math.floor((cz + r) / C); j++) {
                        const k = i + "," + j;
                        (this.solidGrid.get(k) ?? this.solidGrid.set(k, []).get(k)!).push(b);
                    }
            }
        }
        return this.solidGrid.get(Math.floor(x / C) + "," + Math.floor(z / C)) ?? [];
    }

    /**
     * A segment (a round, a sight line) against the settlements' solid boxes: the first hit (`t` 0..1 along it, the
     * point, the face normal, `surface` plaster / stone / wood), or null.
     */
    cast(from: Point3, to: Point3): { t: number; point: Point3; normal: Point3; surface: string } | null {
        const C = 8, L = Math.hypot(to[0] - from[0], to[2] - from[2]), steps = Math.max(1, Math.ceil(L / (C / 2)));
        if (steps > 400) return null;
        this.colliders(from[0], from[2]);
        let best: { t: number; point: Point3; normal: Point3; surface: string } | null = null;
        const seen = new Set<PlacedBox>();
        for (let k = 0; k <= steps; k++) {
            const x = from[0] + (to[0] - from[0]) * k / steps, z = from[2] + (to[2] - from[2]) * k / steps;
            for (const b of this.colliders(x, z)) {
                if (seen.has(b)) continue;
                seen.add(b);
                // into the box's own frame (turned round its centre by -yaw)
                const cx = (b.min[0] + b.max[0]) / 2, cz = (b.min[2] + b.max[2]) / 2, c = Math.cos(b.yaw), sn = Math.sin(b.yaw);
                const un = (p: Point3): Point3 => { const dx = p[0] - cx, dz = p[2] - cz; return [cx + dx * c - dz * sn, p[1], cz + dx * sn + dz * c]; };
                const a = un(from), e = un(to), d = [e[0] - a[0], e[1] - a[1], e[2] - a[2]];
                let t0 = 0, t1 = 1, axis = -1, sign = 1;
                let miss = false;
                for (let i = 0; i < 3 && !miss; i++) {
                    if (Math.abs(d[i]) < 1e-12) { if (a[i] < b.min[i] || a[i] > b.max[i]) miss = true; continue; }
                    let u = (b.min[i] - a[i]) / d[i], v = (b.max[i] - a[i]) / d[i], sg = -1;
                    if (u > v) { [u, v] = [v, u]; sg = 1; }
                    if (u > t0) { t0 = u; axis = i; sign = sg; }
                    t1 = Math.min(t1, v);
                    if (t0 > t1) miss = true;
                }
                if (miss || axis < 0 || (best && t0 >= best.t)) continue;
                const n: Point3 = [0, 0, 0]; n[axis] = sign;
                // the normal back into the world
                const normal: Point3 = [n[0] * c + n[2] * sn, n[1], -n[0] * sn + n[2] * c];
                best = { t: t0, point: [from[0] + (to[0] - from[0]) * t0, from[1] + (to[1] - from[1]) * t0, from[2] + (to[2] - from[2]) * t0], normal, surface: (b as any).part === "wall" ? "plaster" : "wood" };
            }
        }
        return best;
    }

    /** every settlement's pieces (houses, walls, castles) + far stand-ins into the kit drawer */
    private buildSettlements() {
        // `swingDoors`: door leaves left out (the game draws them, swinging: `doorPieces`)
        const door = (p: { piece: string }) => this.v.swingDoors && p.piece.includes("Wall_Prop_Door");
        void this.kit.place(this.settlements.flatMap(c => [...c.layout.pieces.filter(p => !door(p)), ...c.layout.standins]));
    }

    /** true on farm ground that keeps no trees (yard, fields, pastures, paths) */
    private farmAt(x: number, z: number) {
        for (const f of this.farms) {
            const a = f.layout.area;
            if (Math.abs(x - a.x) > a.radius || Math.abs(z - a.z) > a.radius) continue;
            const zn = f.zone(x, z);
            if (zn === "yard" || zn === "field" || zn === "pasture" || f.edits.grass(x, z) < .5) return true;
        }
        return false;
    }

    /** farm paint (dirt, soil, gravel) stamped into the ways paint grid */
    private farmPaint(p: { data: Uint8Array; n: number; size: number }) {
        const cell = p.size / p.n, h0 = p.size / 2, G: Record<string, number> = { dirt: 0, soil: 40, cobble: 170, gravel: 255 };
        for (const c of this.settlements) {
            const r = c.radius * 1.3 + 10;
            for (let j = Math.max(0, Math.floor((c.z - r + h0) / cell)); j <= Math.min(p.n - 1, Math.ceil((c.z + r + h0) / cell)); j++)
                for (let i = Math.max(0, Math.floor((c.x - r + h0) / cell)); i <= Math.min(p.n - 1, Math.ceil((c.x + r + h0) / cell)); i++) {
                    const paint = c.ground.paint((i + .5) * cell - h0, (j + .5) * cell - h0);
                    if (!paint || paint === "water") continue;
                    const k = (j * p.n + i) * 2;
                    p.data[k] = 255; p.data[k + 1] = G[paint];
                }
        }
        for (const m of this.military) {
            const a = m.layout.area, r = m.ground.reach;
            for (let j = Math.max(0, Math.floor((a.z - r + h0) / cell)); j <= Math.min(p.n - 1, Math.ceil((a.z + r + h0) / cell)); j++)
                for (let i = Math.max(0, Math.floor((a.x - r + h0) / cell)); i <= Math.min(p.n - 1, Math.ceil((a.x + r + h0) / cell)); i++) {
                    const paint = m.ground.paint((i + .5) * cell - h0, (j + .5) * cell - h0);
                    if (!paint) continue;
                    const k = (j * p.n + i) * 2;
                    p.data[k] = 255; p.data[k + 1] = G[paint];
                }
        }
        for (const f of this.farms) {
            const a = f.layout.area, r = a.radius + 5;
            for (let j = Math.max(0, Math.floor((a.z - r + h0) / cell)); j <= Math.min(p.n - 1, Math.ceil((a.z + r + h0) / cell)); j++)
                for (let i = Math.max(0, Math.floor((a.x - r + h0) / cell)); i <= Math.min(p.n - 1, Math.ceil((a.x + r + h0) / cell)); i++) {
                    const paint = f.edits.paint((i + .5) * cell - h0, (j + .5) * cell - h0);
                    if (!paint) continue;
                    const k = (j * p.n + i) * 2;
                    p.data[k] = 255; p.data[k + 1] = G[paint];
                }
        }
        return p;
    }

    /** farm hedge / bank tree spots as nature batches */
    private farmTrees(): ScatterBatch[] {
        const batch = new Map<string, number[]>();
        let seed = 7;
        const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
        for (const { layout } of this.farms) for (const t of layout.trees) {
            const list = FARM_TREES[t.kind], model = list[Math.floor(rand() * list.length)], bush = model.startsWith("Bush");
            (batch.get(model) ?? batch.set(model, []).get(model)!).push(t.x, this.terrain.groundAt(t.x, t.z), t.z, bush ? .8 + rand() * .6 : 2 + rand() * 1.4, rand() * 6.28, .9 + rand() * .2, bush ? .3 : .4, 0);
        }
        const out: ScatterBatch[] = [...batch].map(([model, list]) => ({ model, kind: model.startsWith("Bush") ? "bush" : "tree", data: new Float32Array(list), count: list.length / 8 }));
        // crops in rows: [model(s), kind (draw distance), scale]
        const crops = new Map<string, number[]>();
        for (const { layout } of this.farms) for (const [crop, xz] of cropRows(layout, CROP_SPACING)) {
            const c = CROPS[crop]; if (!c) continue;
            for (let i = 0; i < xz.length; i += 3) {
                const x = xz[i] + (rand() - .5) * .15, z = xz[i + 1] + (rand() - .5) * .15, model = c.models[Math.floor(rand() * c.models.length)];
                (crops.get(model) ?? crops.set(model, []).get(model)!).push(x, this.terrain.groundAt(x, z), z, c.scale * (.9 + rand() * .2), xz[i + 2] + (rand() - .5) * .6, .92 + rand() * .16, c.sway, 0);
            }
        }
        for (const [model, list] of crops) out.push({ model, kind: model.startsWith("Corn") ? "bush" : "plant", data: new Float32Array(list), count: list.length / 8 });
        return out;
    }

    /** farm buildings + fences into the built scatter */
    private placeFarms() {
        const batch = new Map<string, { model: string; kind: string; list: number[] }>();
        const add = (model: string, kind: string, x: number, z: number, scale: number, yaw: number, lift = 0) => {
            let b = batch.get(model);
            if (!b) batch.set(model, b = { model, kind, list: [] });
            // shader yaw turns the other way
            b.list.push(x, this.terrain.groundAt(x, z) + lift, z, scale, -yaw, 1, 0, 0);
        };
        for (const { layout } of this.farms) {
            for (const b of layout.buildings) add(`buildings/farm/${b.asset}`, "farm", b.x, b.z, 1, b.yaw);
            for (const p of layout.props) add(p.asset, "farmprop", p.x, p.z, p.scale, p.yaw, p.lift);
        }
        // settlement props carry their own height (lamps, washing lines up in the air)
        for (const { layout } of this.settlements) for (const p of layout.props) {
            add(p.asset, p.asset.startsWith("nature/") ? "farm" : "farmprop", p.x, p.z, p.scale, p.yaw * Math.PI / 180);
            const b = batch.get(p.asset)!; b.list[b.list.length - 7] = p.y;
        }
        // military pieces into their own scatter (given heights kept: dug in bunkers, runway tiles)
        const mil = new Map<string, { model: string; kind: string; list: number[] }>();
        for (const { layout } of this.military) for (const p of layout.pieces) {
            let b = mil.get(p.asset);
            if (!b) mil.set(p.asset, b = { model: p.asset, kind: p.kind, list: [] });
            b.list.push(p.x, p.y ?? this.terrain.groundAt(p.x, p.z), p.z, p.scale, -p.yaw, 1, 0, 0);
        }
        this.militaryBuilt.place([...mil.values()].map(b => ({ model: b.model, kind: b.kind, data: new Float32Array(b.list), count: b.list.length / 8 })));
        this.buildSettlements();
        this.farmBuilt.place([...batch.values()].map(b => ({ model: b.model, kind: b.kind, data: new Float32Array(b.list), count: b.list.length / 8 })));
    }

    /** debug: wire sphere (3 rings + 2 tilted) per site, coloured by kind */
    private buildSites() {
        this.siteMesh = undefined;
        const pos: number[] = [], col: number[] = [], N = 32;
        for (const s of this.roads.sites)
        {
            const c = SITE_COLOUR[s.kind] ?? [1, 1, 1], r = s.radius, y = this.terrain.groundAt(s.x, s.z);
            const ring = (f: (a: number) => number[]) => { for (let i = 0; i < N; i++) { const a = f(i / N * Math.PI * 2), b = f((i + 1) / N * Math.PI * 2); pos.push(s.x + a[0] * r, y + a[1] * r, s.z + a[2] * r, s.x + b[0] * r, y + b[1] * r, s.z + b[2] * r); col.push(...c, 1, ...c, 1); } };
            ring(a => [Math.cos(a), 0, Math.sin(a)]);
            ring(a => [Math.cos(a), Math.sin(a), 0]);
            ring(a => [0, Math.sin(a), Math.cos(a)]);
            for (const h of [.5, -.5]) ring(a => [Math.cos(a) * .866, h, Math.sin(a) * .866]);
        }
        if (!pos.length) return;
        const positions = new Float32Array(pos), normals = new Float32Array(pos.length);
        for (let i = 1; i < normals.length; i += 3) normals[i] = 1;
        const h = this.terrain.data?.size ?? 1;
        this.siteMesh = upload(this.layer.gl, { positions, normals, colors: new Float32Array(col), bounds: { min: { x: -h, y: -h, z: -h }, max: { x: h, y: h, z: h }, radius: h * 2 } });
    }

    /** ecosystem grown: hand props to the scatter and replant the grass */
    private planted() {
        // nature keeps off the castles (open fields round the walls, the gate road)
        const clear = [...this.settlements.flatMap(c => c.layout.clear), ...this.military.flatMap(m => m.layout.clear)];
        const kept = this.ecosystem.batches.map(b => {
            const out = new Float32Array(b.data.length); let n = 0;
            for (let i = 0; i < b.count; i++) { const x = b.data[i * 8], z = b.data[i * 8 + 2]; if (clear.some(c => Math.hypot(x - c.x, z - c.z) < c.r)) continue; out.set(b.data.subarray(i * 8, i * 8 + 8), n * 8); n++; }
            return { ...b, data: out.subarray(0, n * 8), count: n };
        });
        this.scatter.place([...kept, ...this.farmTrees()]);
        this.plantGrass();
        this.onchange?.(this);
    }

    private bake = false;
    /** redo the tufts' colours from the ground (after a terrain look change) */
    rebake() { this.bake = true; }

    /**
     * The cover map (grass density / dry / height / flowers) from the ecosystem and the farms: the terrain paints its
     * grass ground from it, the tufts plant from it and take the baked ground colour. One source for both.
     */
    private plantGrass() {
        const d = this.data;
        if (!d) return;
        // the castles only say where no grass grows (paths, yards, moat); the ground decides the rest
        const castleNo = this.settlements.map(c => ({ x: c.x, z: c.z, r: c.radius * 1.3 + 10, no: (x: number, z: number) => c.ground.paint(x, z) ? 0 : 1 }));
        const farm = (x: number, z: number) => { let k = 1; for (const f of this.farms) if (Math.abs(x - f.layout.area.x) < f.layout.area.radius + 10 && Math.abs(z - f.layout.area.z) < f.layout.area.radius + 10) k *= f.edits.grass(x, z); return k; };
        this.terrain.cover(coverMap(d.size, COVER[this.v.quality], (x, z, out) => {
            this.ecosystem.grassAt(x, z, out);
            if (out.density > 0) out.density *= farm(x, z);
            if (out.density > 0) for (const m of this.military) if (Math.abs(x - m.layout.area.x) < m.ground.reach && Math.abs(z - m.layout.area.z) < m.ground.reach) out.density *= m.ground.grass(x, z);
            if (out.density > 0) for (const c of castleNo) if (Math.abs(x - c.x) < c.r && Math.abs(z - c.z) < c.r) out.density *= c.no(x, z);
        }));
        this.bake = true;
        const out = { density: 0, height: 1, dry: 0, flowers: 0 };
        this.grass.plant({
            area: { x: -d.size / 2, z: -d.size / 2, width: d.size, depth: d.size },
            seed: this.ecosystem.seed,
            height: (x, z) => this.terrain.groundAt(x, z),
            grow: (x, z) => this.terrain.coverAt(x, z, out),
            window: WINDOW[this.v.quality],
        });
    }
}

/** `gpu`: GPU ms (timer queries, NaN where the browser has none) */
type Stat = { calls: number; triangles: number; ms: number; gpu: number };

/** Wraps the gl draw functions to count calls / triangles per named section (CPU time and GPU time per section too). */
class Profiler {
    stats: Record<string, Stat> = {};
    private now?: Stat;
    private at = 0;
    private timer: any;
    private queries: { q: WebGLQuery; s: Stat }[] = [];

    constructor(private gl: WebGL2RenderingContext) {
        this.timer = gl.getExtension("EXT_disjoint_timer_query_webgl2");
        // wrap once per context; a new profiler takes over the wrappers
        const g = gl as any;
        if (g.__profiler) { g.__profiler.at = this; return; }
        const owner = g.__profiler = { at: this as Profiler };
        const wrap = (name: string, n: (a: any[]) => [number, number]) => {
            const orig = g[name].bind(gl);
            g[name] = (...a: any[]) => { owner.at.count(...n(a)); return orig(...a); };
        };
        wrap("drawArrays", a => [a[2], 1]);
        wrap("drawElements", a => [a[1], 1]);
        wrap("drawArraysInstanced", a => [a[2], a[3]]);
        wrap("drawElementsInstanced", a => [a[1], a[4]]);
    }

    count(n: number, instances = 1) { if (this.now) { this.now.calls++; this.now.triangles += n / 3 * instances; } }

    begin(name: string) {
        const s = this.stats[name] ??= { calls: 0, triangles: 0, ms: 0, gpu: this.timer ? 0 : NaN };
        s.calls = s.triangles = 0;
        this.now = s;
        this.at = performance.now();
        if (this.timer)
        {
            const q = this.gl.createQuery()!;
            this.gl.beginQuery(this.timer.TIME_ELAPSED_EXT, q);
            this.queries.push({ q, s });
        }
    }

    end() {
        if (this.now) this.now.ms = this.now.ms * .9 + (performance.now() - this.at) * .1;
        this.now = undefined;
        if (this.timer) { this.gl.endQuery(this.timer.TIME_ELAPSED_EXT); this.poll(); }
    }

    /** read finished queries (a few frames late), oldest first */
    private poll() {
        const gl = this.gl, disjoint = gl.getParameter(this.timer.GPU_DISJOINT_EXT);
        while (this.queries.length)
        {
            const { q, s } = this.queries[0];
            if (!gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE)) break;
            if (!disjoint) s.gpu = s.gpu * .9 + gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6 * .1;
            gl.deleteQuery(q);
            this.queries.shift();
        }
    }
}

/** several terrain hooks as one, run in order (keys joined) */
function combine(...hooks: TerrainHooks[]): TerrainHooks {
    return {
        get key() { return hooks.map(h => h.key ?? "").join("|"); },
        features: async raw => {
            let hard: Float32Array | undefined;
            for (const h of hooks)
            {
                const f = await h.features?.(raw);
                if (f && f.hard) { if (!hard) hard = f.hard; else for (let i = 0; i < hard.length; i++) hard[i] = Math.max(hard[i], f.hard[i]); }
            }
            return hard ? { hard } : undefined;
        },
        fix: async data => { for (const h of hooks) await h.fix?.(data); },
    };
}
