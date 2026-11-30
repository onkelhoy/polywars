import type { AudioMixer } from "@papit/audio";

export type Point3 = [number, number, number];

/** Something that sounds all the time: crickets in the grass, frogs at a pond. */
export type Emitter = {
    name: "crickets" | "frogs";
    at: Point3;
    /** 0..1+, default 1 */
    volume?: number;
    /** metres it can be heard to, default 30 (crickets) / 45 (frogs) */
    reach?: number;
};

export type AmbienceAudioOptions = {
    mixer: AudioMixer;
    /** folder with `crickets-1.m4a`, `frogs-1.m4a`; default `/assets/audio/ambience/` */
    base?: string;
    /** default `"ambience"` */
    bus?: string;
};

export type AmbienceAudioState = {
    /** hour of day 0..24 (crickets at night / dusk, frogs louder at night) */
    hour: number;
    /** 0..1: crickets hide, frogs love it */
    rain: number;
    /** 0..1 muffles everything (inside a car) */
    inside: number;
};
