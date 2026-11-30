import type { AudioMixer } from "@papit/audio";

export type Point3 = [number, number, number];

/** what a call is about; a missing kind falls back to `idle` */
export type CallKind = "idle" | "alarm" | "angry" | "hurt" | "death" | "young" | string;

/** the bits of a sim animal it reads (`@polywar/animal`'s `Animal` fits) */
export interface Caller {
    id: number;
    x: number; y: number; z: number;
    young?: boolean;
    preset: { id: string };
    body: { size: number };
    rnd?: () => number;
}

export type AnimalAudioOptions = {
    mixer: AudioMixer;
    /** folder with one sub folder per species: `<id>/sounds.json` = { sounds: { idle: [files], alarm: [..] } }. Default `/assets/audio/animals/` */
    base?: string;
    /** species -> folder to use instead (goat -> sheep, dinos -> mixes) */
    alias?: Record<string, string>;
    /** bus. Default `"sfx"` */
    bus?: string;
    /** at most this many calls at once (nearest win). Default 6 */
    voices?: number;
};
