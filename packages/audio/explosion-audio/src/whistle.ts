import type { AudioMixer } from "@papit/audio";

export type WhistleState = {
    /** the bomb, world */
    position: ArrayLike<number>;
    /** its speed, m/s */
    speed: number;
    /** metres to the listener */
    distance: number;
    /** metres to the ground under it */
    height: number;
};

/**
 * A falling bomb's whistle: a thin tone that slides down as it comes in (the classic falling scream), louder with
 * speed and the closer it is; air hiss under it. Heard in 3D, fades in as it picks up speed. `stop` on impact.
 */
export class BombWhistle {
    private ctx: BaseAudioContext;
    private nodes: AudioNode[] = [];
    private tone: OscillatorNode;
    private wobble: OscillatorNode;
    private gain: GainNode;
    private hiss: BiquadFilterNode;
    private hissGain: GainNode;
    private panner: PannerNode;

    constructor(mixer: AudioMixer, readonly volume = 1, bus = "sfx") {
        const ctx = this.ctx = mixer.context, keep = <T extends AudioNode>(n: T) => (this.nodes.push(n), n);
        this.panner = keep(new PannerNode(ctx, { panningModel: "equalpower", distanceModel: "inverse", refDistance: 30, maxDistance: 3000, rolloffFactor: .8 }));
        this.panner.connect(mixer.bus(bus).gain);
        this.gain = keep(new GainNode(ctx, { gain: 0 }));
        this.gain.connect(this.panner);
        this.tone = keep(new OscillatorNode(ctx, { type: "sine", frequency: 1800 }));
        // a slight vibrato: the fins buzz in the air
        this.wobble = keep(new OscillatorNode(ctx, { type: "sine", frequency: 7 }));
        const depth = keep(new GainNode(ctx, { gain: 12 }));
        this.wobble.connect(depth).connect(this.tone.frequency);
        const soft = keep(new BiquadFilterNode(ctx, { type: "bandpass", frequency: 1500, Q: 2 }));
        this.tone.connect(soft).connect(this.gain);
        const buf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate), d = buf.getChannelData(0);
        for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
        const noise = keep(new AudioBufferSourceNode(ctx, { buffer: buf, loop: true }));
        this.hiss = keep(new BiquadFilterNode(ctx, { type: "bandpass", frequency: 2500, Q: 1.2 }));
        this.hissGain = keep(new GainNode(ctx, { gain: 0 }));
        noise.connect(this.hiss).connect(this.hissGain).connect(this.gain);
        this.tone.start(); this.wobble.start(); noise.start();
    }

    update(s: WhistleState) {
        const t = this.ctx.currentTime, k = .08, p = this.panner;
        p.positionX.setTargetAtTime(s.position[0], t, .02); p.positionY.setTargetAtTime(s.position[1], t, .02); p.positionZ.setTargetAtTime(s.position[2], t, .02);
        // pitch slides down as it nears the ground (high scream -> low moan), a little Doppler-ish with speed
        const fall = Math.max(0, Math.min(1, s.height / 600));
        this.tone.frequency.setTargetAtTime(380 + 1600 * fall, t, k);
        const loud = Math.min(1, Math.max(0, (s.speed - 25) / 80));
        this.gain.gain.setTargetAtTime(this.volume * loud * .5, t, k);
        this.hissGain.gain.setTargetAtTime(.25 * loud, t, k);
    }

    stop(fade = .05) {
        this.gain.gain.setTargetAtTime(0, this.ctx.currentTime, fade);
        setTimeout(() => { for (const n of this.nodes) { if (n instanceof AudioScheduledSourceNode) try { n.stop(); } catch { /* */ } n.disconnect(); } this.nodes = []; }, fade * 5000 + 50);
    }
}
