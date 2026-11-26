// node tools/animal-sounds.mjs: fetch CC0 animal calls (bigsoundbank.com, Joseph Sardin = 4 digit id; freesound.org CC0
// uploads = "fs:id_user", HQ previews), cut each recording into its separate calls (loudness above a floor, .25-3.5 s),
// trim + fade + peak normalise, optional pitch (resample), encode mono AAC (macOS afconvert) into
// assets/audio/animals/<species>/ + sounds.json (the set @polywar/animal-audio reads). Rough first pass: owner swaps ids.
import fs from "node:fs";
import { execFileSync } from "node:child_process";

const OUT = "assets/audio/animals", TMP = "/tmp/pw-animal-sounds", SR = 44100;
// species: { kind: [[id, take (calls cut from it), pitch?], ...] }
const SET = {
    cattle: { idle: [["2382", 1], ["2383", 1], ["2384", 1], ["2385", 1], ["0546", 2]], alarm: [["2386", 1]], young: [["fs:860984_15895934", 1]] },
    sheep: { idle: [["2343", 1], ["2344", 1], ["2345", 1], ["2346", 1], ["2347", 1]], young: [["fs:692899_14166079", 2], ["fs:692898_14166079", 1]] },
    goat: { idle: [["1380", 2], ["1381", 2], ["0279", 1], ["0280", 1]], young: [["1378", 2], ["1379", 1]] },
    chicken: { idle: [["0975", 2], ["0976", 2]], alarm: [["1040", 2]], angry: [["0453", 2]], young: [["0672", 2]] },
    goose: { idle: [["fs:805297_17326459", 1], ["fs:740196_9129912", 2]], angry: [["fs:740195_9129912", 1], ["fs:844558_15895934", 1]] },
    pig: { idle: [["1658", 2], ["1659", 2], ["1691", 1], ["1692", 1]], alarm: [["fs:344972_1255966", 2]], angry: [["fs:352698_6512973", 2]] },
    horse: { idle: [["0863", 1], ["1541", 1], ["1542", 1], ["0859", 1]], alarm: [["fs:538697_11519060", 2], ["fs:475483_7009965", 1]], young: [["1212", 1], ["1213", 1], ["1214", 1]] },
    deer: { idle: [["3617", 2], ["3618", 2]], alarm: [["fs:569926_12833977", 2], ["fs:696776_9391615", 1]] },
    wolf: { idle: [["fs:472402_9934646", 1]], angry: [["fs:829986_16968183", 1], ["fs:401820_1643758", 2]], hurt: [["fs:827539_71257", 1]] },
    fox: { idle: [["fs:173208_3230528", 2]] },
    bear: { idle: [["fs:771873_11502930", 1]], angry: [["fs:763026_1764719", 2], ["fs:439441_7346113", 1]] },
    dog: { idle: [["2954", 2], ["2955", 2], ["0916", 2]], angry: [["fs:625501_13366994", 1], ["fs:829986_16968183", 1]], hurt: [["fs:827539_71257", 1], ["fs:452180_612689", 1]], young: [["3537", 2]] },
    cat: { idle: [["1472", 1], ["1473", 1], ["1474", 1], ["1475", 1]], angry: [["fs:485952_7932944", 1], ["fs:146963_2580450", 1], ["1885", 1]], young: [["1476", 1], ["1477", 1]] },
    crow: { idle: [["3461", 2], ["3462", 2], ["3463", 2], ["2764", 2]], alarm: [["3464", 2], ["3465", 2]] },
    // dinos: monster / creature calls, pitched per species (< 1 = deeper)
    trex: { idle: [["fs:810951_3797507", 1, .8]], angry: [["fs:825469_17675403", 1, .75]] },
    velociraptor: { idle: [["fs:320345_5286377", 2, 1.4]], angry: [["fs:320345_5286377", 1, 1.25]] },
    parasaurolophus: { idle: [["fs:708641_13644178", 2]] },
    apatosaurus: { idle: [["fs:708641_13644178", 2, .6]] },
    triceratops: { idle: [["fs:771873_11502930", 1, .7]], angry: [["fs:763026_1764719", 1, .7]] },
    stegosaurus: { idle: [["fs:728102_15231398", 1, .8]] },
};

fs.mkdirSync(TMP, { recursive: true });

const readWav = f => {
    const b = fs.readFileSync(f);
    let o = 12;
    while (b.toString("ascii", o, o + 4) !== "data") o += 8 + b.readUInt32LE(o + 4);
    const n = b.readUInt32LE(o + 4) / 2, x = new Float32Array(n);
    for (let i = 0; i < n; i++) x[i] = b.readInt16LE(o + 8 + i * 2) / 32768;
    return x;
};
const writeWav = (f, x) => {
    const b = Buffer.alloc(44 + x.length * 2);
    b.write("RIFF", 0); b.writeUInt32LE(36 + x.length * 2, 4); b.write("WAVEfmt ", 8);
    b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(SR, 24); b.writeUInt32LE(SR * 2, 28);
    b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write("data", 36); b.writeUInt32LE(x.length * 2, 40);
    for (let i = 0; i < x.length; i++) b.writeInt16LE(Math.max(-32767, Math.min(32767, Math.round(x[i] * 32767))), 44 + i * 2);
    fs.writeFileSync(f, b);
};

/** the `take` loudest calls: 20 ms loudness frames above a floor (noise + 25% of the way to the peak), short gaps bridged */
function calls(x, take) {
    const F = Math.floor(SR * .02), n = Math.floor(x.length / F), e = new Float32Array(n);
    for (let k = 0; k < n; k++) { let a = 0; for (let i = k * F; i < (k + 1) * F; i++) a += x[i] * x[i]; e[k] = Math.sqrt(a / F); }
    const sorted = [...e].sort((a, b) => a - b), noise = sorted[Math.floor(n * .2)], peak = sorted[n - 1];
    const floor = noise + (peak - noise) * .12, gap = 12, min = 12, max = 175;
    const segs = [];
    for (let k = 0; k < n;)
    {
        if (e[k] < floor) { k++; continue; }
        let end = k, quiet = 0, j = k;
        while (j < n && quiet <= gap) { if (e[j] >= floor) { end = j; quiet = 0; } else quiet++; j++; }
        let loud = 0; for (let i = k; i <= end; i++) loud = Math.max(loud, e[i]);
        segs.push({ a: k, b: Math.min(end + 1, k + max), loud });
        k = j;
    }
    const good = segs.filter(s => s.b - s.a >= min).sort((p, q) => q.loud - p.loud);
    const pick = (good.length ? good : segs.sort((p, q) => q.loud - p.loud)).slice(0, take);
    // pad: a bit before the onset, a tail after for the decay
    return pick.map(s => x.slice(Math.max(0, (s.a - 3) * F), Math.min(x.length, (s.b + 8) * F)));
}
const finish = (x, pitch) => {
    if (pitch && pitch !== 1) { const m = Math.floor(x.length / pitch), y = new Float32Array(m); for (let i = 0; i < m; i++) { const t = i * pitch, k = Math.floor(t), f = t - k; y[i] = x[k] * (1 - f) + (x[k + 1] ?? 0) * f; } x = y; }
    const fi = Math.floor(SR * .01), fo = Math.floor(SR * .12);
    for (let i = 0; i < fi && i < x.length; i++) x[i] *= i / fi;
    for (let i = 0; i < fo && i < x.length; i++) x[x.length - 1 - i] *= i / fo;
    let p = 0; for (const v of x) p = Math.max(p, Math.abs(v)); for (let i = 0; i < x.length; i++) x[i] *= .9 / (p || 1);
    return x;
};

for (const [species, kinds] of Object.entries(SET))
{
    const dir = `${OUT}/${species}`;
    fs.rmSync(dir, { recursive: true, force: true });
    fs.mkdirSync(dir, { recursive: true });
    const sounds = {}, sources = {};
    for (const [kind, list] of Object.entries(kinds))
    {
        sounds[kind] = [];
        let n = 0;
        for (const [id, take, pitch] of list)
        {
            const free = id.startsWith("fs:"), key = free ? id.slice(3) : id, num = key.split("_")[0];
            const mp3 = `${TMP}/${key}.mp3`, wav = `${TMP}/${key}.wav`;
            const url = free ? `https://cdn.freesound.org/previews/${Math.floor(+num / 1000)}/${key}-hq.mp3` : `https://bigsoundbank.com/UPLOAD/mp3/${id}.mp3`;
            try { if (!fs.existsSync(mp3)) execFileSync("curl", ["-sfL", "-o", mp3, url]); }
            catch { console.warn("missing", species, kind, id); continue; }
            execFileSync("afconvert", ["-f", "WAVE", "-d", `LEI16@${SR}`, "-c", "1", mp3, wav]);
            for (const c of calls(readWav(wav), take))
            {
                const name = `${kind}-${++n}`, cut = `${TMP}/${species}-${name}.wav`;
                writeWav(cut, finish(c, pitch));
                execFileSync("afconvert", ["-f", "m4af", "-d", "aac", "-b", "96000", cut, `${dir}/${name}.m4a`]);
                sounds[kind].push(`${name}.m4a`);
                sources[`${name}.m4a`] = free ? `https://freesound.org/s/${num}/` : `https://bigsoundbank.com/sound-${id}.html`;
            }
        }
    }
    fs.writeFileSync(`${dir}/sounds.json`, JSON.stringify({ license: "CC0 (bigsoundbank.com, Joseph Sardin; freesound.org CC0 uploads)", sounds, sources }, null, 2) + "\n");
    console.log(species, Object.entries(sounds).map(([k, v]) => `${k} ${v.length}`).join(", "));
}
