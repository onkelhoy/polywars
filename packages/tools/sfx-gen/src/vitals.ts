import { biquad, finish } from "./dsp";
import { RATE } from "./recipes";

const seconds = (s: number) => new Float32Array(Math.ceil(s * RATE));
/** a heart monitor tone (sine + a little 3rd harmonic, soft edges) of `length` s */
function tone(length: number, f = 960) {
    const out = seconds(length + .05), edge = .006;
    for (let i = 0; i < out.length; i++) {
        const t = i / RATE, env = Math.min(1, t / edge, Math.max(0, length - t) / edge);
        out[i] = (Math.sin(2 * Math.PI * f * t) + .18 * Math.sin(2 * Math.PI * f * 3 * t)) * env;
    }
    return biquad(out, RATE, "lowpass", 5000);
}
/** one heart monitor beep (.13 s) */
export const monitorBeep = () => finish(tone(.13), RATE, .5, .02);
/** the flat line: a steady tone, `length` s */
export const flatline = (length = 6) => finish(tone(length), RATE, .45, .05);
/** a long ear ringing (knock-out / death): high whine, slow fade over `length` s, a slight wobble */
export function ringing(length = 8, f = 4100) {
    const out = seconds(length);
    for (let i = 0; i < out.length; i++) {
        const t = i / RATE, env = Math.min(1, t / .05) * Math.exp(-t / (length * .35));
        out[i] = Math.sin(2 * Math.PI * f * t + .4 * Math.sin(2 * Math.PI * 4.3 * t)) * env + .25 * Math.sin(2 * Math.PI * f * 1.51 * t) * env * env;
    }
    return finish(out, RATE, .35, .3);
}
