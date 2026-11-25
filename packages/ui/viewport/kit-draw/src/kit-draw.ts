import { MATRIX_STRIDE, Model, type Renderer } from "@polywar/renderer";
import { frustum, visible } from "@polywar/scatter";
import type { KitDrawOptions, KitPiece, View } from "./types";

export const KIT_DEFAULTS: KitDrawOptions = {
    distance: { shell: 450, detail: 140, far: 3000, default: 300 },
    from: { far: 430 },
    lods: [.18, .45],
    surface: { bands: 3, soft: .4 },
    cell: 48,
};

type Chunk = { cell: number; first: number; count: number };
type Cell = { x: number; y: number; z: number; reach: number };
type Group = { name: string; kind: string; models: (Model | undefined)[]; data: Float32Array; chunks: Chunk[] };

/**
 * Kit pieces (houses from `@polywar/building-builder`) instanced with full matrices: mirrored / stretched pieces draw as they are.
 * Pieces are sorted per model into square chunks; a frame picks the chunks in view and in range of their kind (shell far, detail near),
 * lod by distance, packs them into one stream buffer (only when the pick changes) and draws each model lod in one call per part.
 */
export class KitDraw {
    private o: KitDrawOptions;
    private groups: Group[] = [];
    private cells: Cell[] = [];
    private models = new Map<string, Promise<Model | undefined>>();
    private stream = new Float32Array(0);
    private buffer: WebGLBuffer;
    private sign = 0;
    private packed = -1;
    private turn = 0;
    drawn = 0;
    calls = 0;

    /** `url(piece, lod)`: the glb of a lod (undefined = none, the next better one draws); `kind(piece)`: its distance class */
    constructor(readonly renderer: Renderer, readonly url: (piece: string, lod: number) => string | undefined, readonly kind: (piece: string) => string = () => "default", options: Partial<KitDrawOptions> = {}) {
        this.o = { ...KIT_DEFAULTS, ...options, distance: { ...KIT_DEFAULTS.distance, ...options.distance } };
        this.buffer = renderer.gl.createBuffer()!;
    }

    get count() { return this.groups.reduce((s, g) => s + g.data.length / MATRIX_STRIDE, 0); }
    set(options: Partial<KitDrawOptions>) { this.o = { ...this.o, ...options, distance: { ...this.o.distance, ...options.distance } }; }

    /** Replace every piece; models load on first use, the old pieces draw until the new ones are in. */
    async place(pieces: KitPiece[]) {
        const turn = ++this.turn, S = MATRIX_STRIDE, size = this.o.cell, levels = this.o.lods.length + 1;
        const byName = new Map<string, KitPiece[]>();
        for (const p of pieces) { let l = byName.get(p.piece); if (!l) byName.set(p.piece, l = []); l.push(p); }
        const names = [...byName.keys()];
        const models = await Promise.all(names.map(n => Promise.all(Array.from({ length: levels }, (_, lod) => this.load(n, lod)))));
        if (turn !== this.turn) return;
        const cellOf = new Map<number, number>(), cells: (Cell & { n: number })[] = [];
        const groups: Group[] = [];
        names.forEach((name, gi) => {
            if (!models[gi][0]) return;
            const list = byName.get(name)!, buckets = new Map<number, KitPiece[]>();
            const reach = Math.max(...models[gi][0]!.bounds.max.map(Math.abs), ...models[gi][0]!.bounds.min.map(Math.abs));
            for (const p of list)
            {
                const x = p.matrix[12], z = p.matrix[14], key = (Math.floor(z / size) + 4096) * 8192 + Math.floor(x / size) + 4096;
                let b = buckets.get(key); if (!b) buckets.set(key, b = []); b.push(p);
                let c = cellOf.get(key);
                if (c === undefined) { cellOf.set(key, c = cells.length); cells.push({ x: (Math.floor(x / size) + .5) * size, y: 0, z: (Math.floor(z / size) + .5) * size, reach: 0, n: 0 }); }
                const cell = cells[c]; cell.y += p.matrix[13]; cell.n++; cell.reach = Math.max(cell.reach, reach * 3);
            }
            const data = new Float32Array(list.length * S), chunks: Chunk[] = [];
            let at = 0;
            for (const [key, b] of buckets)
            {
                chunks.push({ cell: cellOf.get(key)!, first: at, count: b.length });
                for (const p of b) { data.set(p.matrix, at * S); data[at * S + 16] = p.tint ?? 1; data[at * S + 17] = p.paint === undefined ? 0 : p.paint + 1; at++; }
            }
            groups.push({ name, kind: this.kind(name), models: models[gi], data, chunks });
        });
        for (const c of cells) c.y /= c.n || 1;
        this.cells = cells;
        this.groups = groups;
        this.packed = -1;
    }

    draw(view: View) {
        const r = this.renderer, gl = r.gl, S = MATRIX_STRIDE, eye = view.worldPosition ?? { x: 0, y: 0, z: 0 };
        const planes = frustum(view.projectionMatrix, view.viewMatrix), half = this.o.cell * Math.SQRT1_2;
        const near = this.cells.map(c => visible(planes, c.x, c.y, c.z, half + c.reach + 20) ? Math.max(0, Math.hypot(c.x - eye.x, c.y - eye.y, c.z - eye.z) - half) : -1);
        const picks: { g: Group; lod: number; chunks: Chunk[]; count: number }[] = [];
        let total = 0, sign = 0;
        this.drawn = this.calls = 0;
        for (let gi = 0; gi < this.groups.length; gi++)
        {
            const g = this.groups[gi], from = this.o.from[g.kind] ?? 0, far = this.o.distance[g.kind] ?? this.o.distance.default ?? 400, steps = this.o.lods.map(f => f * far);
            const lists: Chunk[][] = steps.map(() => []).concat([[]]), counts = lists.map(() => 0);
            for (let ci = 0; ci < g.chunks.length; ci++)
            {
                const c = g.chunks[ci], d = near[c.cell];
                if (d < 0 || d > far || d < from) continue;
                let lod = 0;
                while (lod < steps.length && d > steps[lod]) lod++;
                while (lod > 0 && !g.models[lod]) lod--;
                lists[lod].push(c); counts[lod] += c.count;
                sign = (sign * 31 + gi * 7919 + ci * 4 + lod) | 0;
            }
            lists.forEach((chunks, lod) => { if (counts[lod]) { picks.push({ g, lod, chunks, count: counts[lod] }); total += counts[lod]; } });
        }
        if (sign !== this.sign || total !== this.packed)
        {
            if (this.stream.length < total * S) this.stream = new Float32Array(Math.ceil(total * 1.25) * S);
            let at = 0;
            for (const p of picks) for (const c of p.chunks) { this.stream.set(p.g.data.subarray(c.first * S, (c.first + c.count) * S), at * S); at += c.count; }
            gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
            gl.bufferData(gl.ARRAY_BUFFER, this.stream.subarray(0, at * S), gl.STREAM_DRAW);
            this.sign = sign; this.packed = total;
        }
        let first = 0;
        for (const { g, lod, count } of picks)
        {
            for (const p of g.models[lod]!.parts) { r.drawMatrices(p.mesh, p.matrix, this.buffer, first, count, { maps: p.maps, surface: this.o.surface }); this.calls++; }
            this.drawn += count;
            first += count;
        }
    }

    destroy() {
        this.renderer.gl.deleteBuffer(this.buffer);
        this.groups = [];
        this.models.forEach(m => m.then(model => model?.destroy()));
        this.models.clear();
    }

    private load(name: string, lod: number) {
        const url = this.url(name, lod);
        if (!url) return Promise.resolve(undefined);
        let m = this.models.get(url);
        if (!m) this.models.set(url, m = Model.load(this.renderer.gl, url).catch(e => { if (lod === 0) console.warn(`kit-draw: ${name}`, e); return undefined; }));
        return m;
    }
}
