// node tools/weapons/sound-pack.mjs [--keep 2] [--encode] [--dry] [set ...]
// Per weapon sound set (assets/audio/effects/weapons/<set>/):
// - real recordings win: files in `<set>/recorded/` named `<sound>[-n].{wav,ogg,m4a,mp3}` replace the sfx-gen variants of that sound
// - `--keep n`: at most n variants per sound (Pages size)
// - `--encode`: wav -> compressed next to it (ogg with ffmpeg if installed, else m4a / AAC with macOS afconvert); the wavs stay
// Rewrites sounds.json (the player reads whatever files it lists). `--dry`: only prints.
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join, dirname, extname, basename } from "node:path";
import { spawnSync } from "node:child_process";

const ROOT = join(dirname(new URL(import.meta.url).pathname), "../..");
const DIR = join(ROOT, "assets/audio/effects/weapons");
const args = process.argv.slice(2);
const flag = n => { const i = args.indexOf(n); if (i < 0) return undefined; args.splice(i, 1); return true; };
const value = n => { const i = args.indexOf(n); if (i < 0) return undefined; const v = args[i + 1]; args.splice(i, 2); return v; };
const keep = +(value("--keep") ?? 0), encode = flag("--encode"), dry = flag("--dry");
const has = cmd => spawnSync("which", [cmd]).status === 0;
const ffmpeg = has("ffmpeg"), afconvert = has("afconvert");
const sets = args.length ? args : readdirSync(DIR).filter(d => existsSync(join(DIR, d, "sounds.json")));
let before = 0, after = 0;
const size = f => existsSync(f) ? statSync(f).size : 0;

for (const set of sets)
{
    const dir = join(DIR, set), file = join(dir, "sounds.json"), json = JSON.parse(readFileSync(file, "utf8"));
    const rec = join(dir, "recorded");
    const recorded = existsSync(rec) ? readdirSync(rec).filter(f => [".wav", ".ogg", ".m4a", ".mp3"].includes(extname(f).toLowerCase())) : [];
    for (const [name, list] of Object.entries(json.sounds))
    {
        before += list.reduce((n, f) => n + size(join(dir, f)), 0);
        const own = recorded.filter(f => basename(f, extname(f)).replace(/-\d+$/, "") === name).map(f => `recorded/${f}`);
        let out = own.length ? own : list;
        if (keep) out = out.slice(0, keep);
        if (encode) out = out.map(f => {
            if (extname(f) !== ".wav") return f;
            const ext = ffmpeg ? ".ogg" : ".m4a", to = f.slice(0, -4) + ext;
            if (!dry && !existsSync(join(dir, to)))
            {
                const r = ffmpeg ? spawnSync("ffmpeg", ["-y", "-loglevel", "error", "-i", join(dir, f), "-c:a", "libvorbis", "-q:a", "4", join(dir, to)])
                    : afconvert ? spawnSync("afconvert", ["-f", "m4af", "-d", "aac", "-b", "96000", join(dir, f), join(dir, to)]) : { status: 1 };
                if (r.status !== 0) { console.log("encode failed", set, f); return f; }
            }
            return to;
        });
        json.sounds[name] = out;
        after += out.reduce((n, f) => n + size(join(dir, f)), 0);
        if (own.length) console.log(`${set}: ${name} <- recorded (${own.length})`);
    }
    if (!dry) writeFileSync(file, JSON.stringify(json, null, 4) + "\n");
}
console.log(`${sets.length} sets, ${(before / 1e6).toFixed(1)} MB -> ${(after / 1e6).toFixed(1)} MB${dry ? " (dry, encoded sizes not known)" : ""}`);
