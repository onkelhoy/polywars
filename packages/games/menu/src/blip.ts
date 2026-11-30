// Tiny menu sounds (hover / click / back), made with WebAudio: no files.
let ctx: AudioContext | null = null;
const TONES = { hover: [1400, .025, .04], click: [520, .08, .12], back: [330, .07, .12] } as const;

export function blip(kind: keyof typeof TONES) {
    try { ctx ??= new AudioContext(); } catch { return; }
    if (ctx.state === "suspended") { if (kind === "hover") return; ctx.resume(); }
    const [freq, len, gain] = TONES[kind], t = ctx.currentTime;
    const osc = ctx.createOscillator(), amp = ctx.createGain();
    osc.type = kind === "hover" ? "sine" : "triangle";
    osc.frequency.setValueAtTime(freq, t);
    osc.frequency.exponentialRampToValueAtTime(freq * .6, t + len);
    amp.gain.setValueAtTime(gain * Number(localStorage.getItem("polywar.volume") ?? 1), t);
    amp.gain.exponentialRampToValueAtTime(.0001, t + len);
    osc.connect(amp).connect(ctx.destination);
    osc.start(t); osc.stop(t + len + .02);
    (globalThis as any).menuBlips = ((globalThis as any).menuBlips ?? 0) + 1;
}
