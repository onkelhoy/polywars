// Songbird calls (no recordings): `node tools/audio/birds.mjs` -> assets/audio/animals/songbird/*.wav + sounds.json.
// Call shapes: chirp, trill, whistle, warble, cascade, chips (alarm); random pitch per file.
import { writeFileSync, mkdirSync } from "node:fs";
const SR = 44100, OUT = "assets/audio/animals/songbird/";
mkdirSync(OUT, { recursive: true });
let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const env = (t, d) => Math.sin(Math.PI * Math.min(1, t / d)) ** .6;
// one note: freq(t) curve, d seconds, fm wobble
function note(buf, at, d, f, { vib = 0, vibHz = 30, amp = .7 } = {}) {
    let ph = 0;
    for (let i = 0; i < d * SR; i++) {
        const t = i / SR, k = at * SR + i | 0; if (k >= buf.length) break;
        ph += 2 * Math.PI * (f(t / d) + vib * Math.sin(2 * Math.PI * vibHz * t)) / SR;
        buf[k] += Math.sin(ph) * env(t, d) * amp + Math.sin(2 * ph) * env(t, d) * amp * .12;
    }
}
const shapes = {
    chirp: (b, p) => { const n = 1 + rnd() * 3 | 0; for (let i = 0; i < n; i++) note(b, .02 + i * .13, .07, x => p * (1 + x * .6)); },
    trill: (b, p) => { const n = 8 + rnd() * 10 | 0, g = .045 + rnd() * .02; for (let i = 0; i < n; i++) note(b, .02 + i * g, g * .7, x => p * (1.1 - x * .3) * (1 - i / n * .15), { amp: .5 }); },
    whistle: (b, p) => { note(b, .02, .28, () => p * .8, { vib: p * .01, vibHz: 7 }); note(b, .36, .32, x => p * (1.05 - x * .1), { vib: p * .01, vibHz: 7 }); },
    warble: (b, p) => note(b, .02, .7 + rnd() * .5, x => p * (1 + .15 * Math.sin(x * 18)), { vib: p * .08, vibHz: 22 + rnd() * 15, amp: .5 }),
    cascade: (b, p) => { for (let i = 0; i < 6; i++) note(b, .02 + i * .09, .07, x => p * (1.4 - i * .09) * (1 - x * .2), { amp: .55 }); },
    chips: (b, p) => { for (let i = 0; i < 5; i++) note(b, .02 + i * .1, .03, x => p * 1.3 * (1 - x * .4), { amp: .8 }); },
};
function wav(path, data) {
    const n = data.length, b = Buffer.alloc(44 + n * 2);
    b.write("RIFF", 0); b.writeUInt32LE(36 + n * 2, 4); b.write("WAVEfmt ", 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
    b.writeUInt32LE(SR, 24); b.writeUInt32LE(SR * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write("data", 36); b.writeUInt32LE(n * 2, 40);
    const peak = Math.max(...data.map(Math.abs)) || 1;
    for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(data[i] / peak * .8 * 32767), 44 + i * 2);
    writeFileSync(path, b);
}
const sounds = { idle: [], alarm: [] };
for (const [name, fn] of Object.entries(shapes)) for (let v = 0; v < (name === "chips" ? 3 : 3); v++) {
    const data = new Float32Array(SR * 1.4), file = `${name}-${v + 1}.wav`;
    fn(data, 2600 + rnd() * 2400);
    // trim tail
    let end = data.length; while (end > 1000 && Math.abs(data[end - 1]) < 1e-4) end--;
    wav(OUT + file, Array.from(data.slice(0, end + 2000)));
    (name === "chips" ? sounds.alarm : sounds.idle).push(file);
}
writeFileSync(OUT + "sounds.json", JSON.stringify({ sounds }, null, 2));
console.log(sounds);
