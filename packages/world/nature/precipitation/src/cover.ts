/**
 * Where rain lands: the top surface (roof, vehicle, tree, ground) round the eye, in two world anchored grids, fine
 * near (`near` cells of `nearCell` m) and coarse far. Cells wrap (toroidal), so moving only re-casts the new edge.
 * A fixed number of casts a frame (`budget`): new cells nearest first, then old ones refreshed round robin
 * (things move). `NONE` = not known yet / nothing.
 */
export const NONE = -1e9;

export class CoverGrid {
    readonly heights: Float32Array;
    private keys: Float64Array;
    private order: [number, number][];
    private cursor = 0;
    constructor(readonly n: number, readonly cell: number) {
        this.heights = new Float32Array(n * n).fill(NONE);
        this.keys = new Float64Array(n * n).fill(NaN);
        const h = n >> 1, list: [number, number][] = [];
        for (let z = -h; z < n - h; z++) for (let x = -h; x < n - h; x++) list.push([x, z]);
        this.order = list.sort((a, b) => a[0] * a[0] + a[1] * a[1] - b[0] * b[0] - b[1] * b[1]);
    }
    /** m the grid reaches out from the eye */
    get reach() { return (this.n >> 1) * this.cell; }
    private slot(cx: number, cz: number) {
        const n = this.n;
        return ((cz % n) + n) % n * n + ((cx % n) + n) % n;
    }
    at(x: number, z: number) {
        const cx = Math.floor(x / this.cell), cz = Math.floor(z / this.cell), i = this.slot(cx, cz);
        return this.keys[i] === cx * 1e6 + cz ? this.heights[i] : NONE;
    }
    /** casts up to `budget` cells round `eye`; returns how many were cast */
    update(eye: [number, number, number], cast: (x: number, z: number) => number | null, budget: number) {
        const c = this.cell, ex = Math.floor(eye[0] / c), ez = Math.floor(eye[2] / c);
        let used = 0;
        const fill = (cx: number, cz: number) => {
            const i = this.slot(cx, cz), h = cast((cx + .5) * c, (cz + .5) * c);
            this.heights[i] = h ?? NONE; this.keys[i] = cx * 1e6 + cz; used++;
        };
        // new cells (just come into reach), nearest first
        for (const [x, z] of this.order)
        {
            if (used >= budget) return used;
            const cx = ex + x, cz = ez + z;
            if (this.keys[this.slot(cx, cz)] !== cx * 1e6 + cz) fill(cx, cz);
        }
        // the rest of the budget: refresh round robin
        for (let k = 0; k < this.order.length && used < budget; k++)
        {
            const [x, z] = this.order[this.cursor = (this.cursor + 1) % this.order.length];
            fill(ex + x, ez + z);
        }
        return used;
    }
}
