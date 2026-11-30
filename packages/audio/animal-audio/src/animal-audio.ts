import type { AudioMixer, Voice } from "@papit/audio";
import type { AnimalAudioOptions, Caller, CallKind, Point3 } from "./types";

type Playing = { voice: Voice; a: Caller; d: number };

/**
 * Animal calls in 3D through `@papit/audio`. Feed it the sim's `oncall` (`play(a, kind, range)`), `update()` each frame
 * (the sound rides on the animal). Files per species from `<base><id>/sounds.json`; a species without files stays quiet
 * (one console note). Pitch by body size (young higher), a little per animal; never further than `range`.
 */
export class AnimalAudio {
    readonly mixer: AudioMixer;
    private sets = new Map<string, Promise<Record<string, string[]> | null> | Record<string, string[]> | null>();
    private playing: Playing[] = [];
    private listener: Point3 = [0, 0, 0];
    private last = new Map<string, number>();

    constructor(readonly options: AnimalAudioOptions) { this.mixer = options.mixer; }

    private get base() { return this.options.base ?? "/assets/audio/animals/"; }

    /** the species' set: loads once, null when there are no files */
    private set(id: string) {
        const dir = this.options.alias?.[id] ?? id;
        const s = this.sets.get(dir);
        if (s !== undefined) return s instanceof Promise ? undefined : s;
        this.sets.set(dir, fetch(`${this.base}${dir}/sounds.json`).then(r => r.ok ? r.json() : null).then(async json => {
            const sounds = json?.sounds as Record<string, string[]> | undefined;
            if (!sounds) { console.info(`[animal-audio] no sounds for ${dir} (${this.base}${dir}/sounds.json)`); this.sets.set(dir, null); return null; }
            await Promise.all(Object.values(sounds).flat().map(f => this.mixer.has(`animals/${dir}/${f}`) ? undefined : this.mixer.load(`animals/${dir}/${f}`, `${this.base}${dir}/${f}`).catch(() => undefined)));
            this.sets.set(dir, sounds);
            return sounds;
        }).catch(() => { this.sets.set(dir, null); return null; }));
        return undefined;
    }

    /** load these species up front (else the first call of each only starts the load) */
    preload(ids: string[]) { for (const id of ids) this.set(id); }

    /** where the ear is: every frame */
    setListener(position: Point3, forward: Point3) {
        this.listener = position;
        this.mixer.setListener({ x: position[0], y: position[1], z: position[2] }, { x: forward[0], y: forward[1], z: forward[2] });
    }

    /** an animal calls (the sim's `oncall`) */
    play(a: Caller, kind: CallKind, range: number) {
        const l = this.listener, d = Math.hypot(a.x - l[0], a.y - l[1], a.z - l[2]);
        if (d > range) return;
        const sounds = this.set(a.preset.id);
        if (!sounds) return;
        const dir = this.options.alias?.[a.preset.id] ?? a.preset.id;
        const list = sounds[kind]?.length ? sounds[kind] : kind === "death" && sounds.hurt?.length ? sounds.hurt : sounds.idle;
        if (!list?.length) return;
        // too many going: drop this one if it's the furthest, else cut the furthest
        this.playing = this.playing.filter(p => !p.voice.done);
        const max = this.options.voices ?? 6;
        if (this.playing.length >= max) {
            const far = this.playing.reduce((m, p) => p.d > m.d ? p : m);
            if (far.d < d) return;
            far.voice.stop({ seconds: .15 });
            this.playing.splice(this.playing.indexOf(far), 1);
        }
        const key = `${dir}/${kind}`, r = a.rnd ?? Math.random;
        let pick = Math.floor(Math.random() * list.length);
        if (pick === this.last.get(key) && list.length > 1) pick = (pick + 1) % list.length;
        this.last.set(key, pick);
        // its own voice: a seed per animal, young higher
        const own = 1 + (((a.id * 2654435761) >>> 0) / 2 ** 32 - .5) * .12;
        const rate = own * (a.young ? 1.3 : 1) * (1 + (r() - .5) * .04);
        const loud = kind === "alarm" || kind === "angry" || kind === "hurt" ? 1.2 : 1;
        const voice = this.mixer.play(`animals/${dir}/${list[pick]}`, {
            bus: this.options.bus ?? "sfx", volume: loud * (a.young ? .7 : 1), rate,
            spatial: { position: { x: a.x, y: a.y + a.body.size * .4, z: a.z }, refDistance: Math.max(2, range * .06), rolloff: 1, maxDistance: range },
        });
        this.playing.push({ voice, a, d });
        return voice;
    }

    /** calls follow their animal */
    update() {
        const l = this.listener;
        for (const p of this.playing) {
            if (p.voice.done) continue;
            p.d = Math.hypot(p.a.x - l[0], p.a.y - l[1], p.a.z - l[2]);
            p.voice.setPosition({ x: p.a.x, y: p.a.y + p.a.body.size * .4, z: p.a.z });
        }
    }
}
