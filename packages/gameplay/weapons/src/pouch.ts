import { GRENADES } from "./grenade";

/** one grenade slot: a kind (`GRENADES` key) and how many */
export type GrenadeSlot = { kind: string; count: number };

/**
 * The grenades a soldier carries: slots per kind (default the max per kind `limit`), one selected.
 * Headless: the game binds keys (e.g. 4 / wheel on the grenade) and draws `label`.
 */
export class GrenadePouch {
    slots: GrenadeSlot[] = [];
    selected = 0;
    onchange?: (pouch: GrenadePouch) => void;

    constructor(readonly limit = 4, start: GrenadeSlot[] = []) {
        for (const s of start) this.add(s.kind, s.count);
    }

    /** the selected kind with any left, undefined when out */
    get current(): GrenadeSlot | undefined { const s = this.slots[this.selected]; return s && s.count > 0 ? s : this.slots.find(s => s.count > 0); }
    get total() { return this.slots.reduce((n, s) => n + s.count, 0); }

    /** puts `count` of `kind` in (up to `limit` of it); how many went in */
    add(kind: string, count = 1): number {
        if (!GRENADES[kind]) return 0;
        let s = this.slots.find(s => s.kind === kind);
        if (!s) { s = { kind, count: 0 }; this.slots.push(s); }
        const n = Math.max(0, Math.min(count, this.limit - s.count));
        s.count += n;
        if (n) this.onchange?.(this);
        return n;
    }

    /** the next / previous kind that has some (`step` 1 / -1) */
    cycle(step = 1) {
        const n = this.slots.length;
        for (let i = 1; i <= n; i++)
        {
            const k = ((this.selected + step * i) % n + n) % n;
            if (this.slots[k].count > 0) { this.selected = k; this.onchange?.(this); return this.slots[k]; }
        }
        return this.current;
    }

    /** takes one of the selected kind into the hand: its kind, undefined when out */
    take(): string | undefined {
        const s = this.current;
        if (!s) return undefined;
        s.count--;
        this.selected = this.slots.indexOf(s);
        this.onchange?.(this);
        return s.kind;
    }

    /** a hud line: `F1 ×2 · [Mk 2 ×3] · M24 ×1` */
    get label() {
        return this.slots.filter(s => s.count > 0).map(s => {
            const t = `${GRENADES[s.kind].name} ×${s.count}`;
            return s === this.current ? `[${t}]` : t;
        }).join(" · ");
    }
}
