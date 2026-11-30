import type { Voice } from "@papit/audio";
import type { AmbienceAudioOptions, AmbienceAudioState, Emitter, Point3 } from "./types";

/** Seconds the crickets sing, and are quiet between (they come in bursts). */
const CHIRPING: [number, number] = [5, 14];
const QUIET: [number, number] = [4, 20];
/** How many emitters sound at once (the nearest), crickets counted on their own. */
const NEAREST = 4;
const CRICKETS = 3;
/** Seconds between picking the nearest. */
const PICK = .4;
const SOUNDS = ["crickets-1", "frogs-1"];

type Playing = { voice: Voice; emitter: Emitter; level: number };

/** 0 at day, 1 at night, smooth through dusk (18-21) and dawn (4-7). */
export function nightness(hour: number) {
    const h = ((hour % 24) + 24) % 24;
    const s = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
    return h < 12 ? 1 - s(4, 7, h) : s(18, 21, h);
}

/**
 * Crickets and frogs (port of arrow-warfare's `Ambience`): the nearest few emitters loop in 3D on the ambience bus,
 * loudness by time of day (`state.hour`) and rain; crickets sing in bursts. `emitters(list)`, `update(dt, ears)` each frame.
 */
export class AmbienceAudio {
    readonly state: AmbienceAudioState = { hour: 12, rain: 0, inside: 0 };
    readonly ready: Promise<void>;
    private list: Emitter[] = [];
    private playing = new Map<Emitter, Playing>();
    private chirping = true;
    private nextChirp = 8;
    private nextPick = 0;
    private loaded = false;

    constructor(readonly options: AmbienceAudioOptions) {
        const base = options.base ?? "/assets/audio/ambience/";
        this.ready = Promise.all(SOUNDS.map(n => options.mixer.has(n) ? null : options.mixer.load(n, `${base}${n}.m4a`)))
            .then(() => { this.loaded = true; });
    }

    /** The things that sound in this world. */
    emitters(list: Emitter[]) { this.list = list; }

    /** How loud crickets / frogs are now (0..1), before distance. */
    mix() {
        const n = nightness(this.state.hour), r = Math.min(1, Math.max(0, this.state.rain)), dry = 1 - this.state.inside * .7;
        return {
            crickets: n * .7 * (1 - r * .7) * dry,
            frogs: Math.min(1, (.3 + n * .7) * (1 + r * .4)) * dry,
        };
    }

    update(dt: number, ears: Point3) {
        if (!this.loaded) return;
        this.nextChirp -= dt;
        if (this.nextChirp <= 0)
        {
            this.chirping = !this.chirping;
            const [a, b] = this.chirping ? CHIRPING : QUIET;
            this.nextChirp = a + Math.random() * (b - a);
        }
        this.nextPick -= dt;
        if (this.nextPick <= 0) { this.nextPick = PICK; this.pick(ears); }
        // levels follow the mix / bursts (fades are cheap no-ops when nothing changed)
        for (const p of this.playing.values())
        {
            const l = this.level(p.emitter);
            if (Math.abs(l - p.level) > .02) { p.voice.fadeTo(l, { seconds: p.emitter.name === "crickets" ? 2 : 4 }); p.level = l; }
        }
    }

    stop(seconds = 1.5) {
        for (const p of this.playing.values()) p.voice.stop({ seconds });
        this.playing.clear();
        this.list = [];
    }

    private level(e: Emitter) {
        const m = this.mix();
        return (e.volume ?? 1) * (e.name === "frogs" ? m.frogs : m.crickets * (this.chirping ? 1 : 0));
    }

    private pick(ears: Point3) {
        const m = this.mix();
        let near = this.list
            .map(emitter => ({ emitter, d: Math.hypot(emitter.at[0] - ears[0], emitter.at[1] - ears[1], emitter.at[2] - ears[2]) }))
            .filter(({ emitter, d }) => d < (emitter.reach ?? (emitter.name === "frogs" ? 45 : 30)) && (emitter.name !== "crickets" || m.crickets > .01))
            .sort((a, b) => a.d - b.d);
        const crickets = near.filter(n => n.emitter.name === "crickets").slice(0, CRICKETS);
        near = near.filter(n => n.emitter.name !== "crickets").slice(0, NEAREST).concat(crickets);
        const wanted = new Set(near.map(n => n.emitter));
        for (const [e, p] of this.playing) if (!wanted.has(e)) { p.voice.stop({ seconds: 1.5 }); this.playing.delete(e); }
        for (const { emitter } of near)
        {
            if (this.playing.has(emitter)) continue;
            const name = emitter.name === "frogs" ? "frogs-1" : "crickets-1";
            const voice = this.options.mixer.play(name, {
                bus: this.options.bus ?? "ambience", loop: true, volume: 0, offset: Math.random() * 6, rate: .94 + Math.random() * .12,
                spatial: { position: { x: emitter.at[0], y: emitter.at[1], z: emitter.at[2] }, refDistance: 4, rolloff: 1.2, maxDistance: 200 },
            });
            const level = this.level(emitter);
            voice.fadeTo(level, { seconds: 2 });
            this.playing.set(emitter, { voice, emitter, level });
        }
    }
}
