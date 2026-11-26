import type { AudioMixer } from "@papit/audio";

export type FootstepAudioOptions = {
    mixer: AudioMixer;
    /** folder with `step-1..6.m4a`, `wetstep-1..6.m4a`; default `/assets/audio/steps/` */
    base?: string;
    /** default `"sfx"` */
    bus?: string;
    /** 0..1+, default .35 (your own feet: quiet) */
    volume?: number;
};

/** what the feet do this frame */
export type Walk = {
    /** horizontal m/s */
    speed: number;
    /** on the ground (no steps in the air) */
    grounded: boolean;
    /** 0..1: wet ground (rain, near water) picks the wet set */
    wet?: number;
};
