#!/usr/bin/env node
import { readFileSync, writeFileSync, existsSync, mkdirSync, copyFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { bake } from "./bake";

const HELP = `destructible-bake <file.glb ...> [--grey=metal|concrete|wood] [--only=<node name regex>] [--restore] [--as=<node regex>=<material>]\nA copy of each file goes to assets/.orig/ first (once); --restore copies it back.
Writes <file>.destructible.json + .bin next to each glb: per node its breakable pieces (box, material, role, mesh).
Material from the material name (wood / metal / concrete / canvas / rope / glass words), else the node name, else
colour (brown wood, grey: --grey). Name parts in the model to steer it: "Tent canvas", "Pole", "Rope", "Wheel", ...`;

const args = process.argv.slice(2), files = args.filter(a => !a.startsWith("--"));
const grey = args.find(a => a.startsWith("--grey="))?.slice(7) as "metal" | "concrete" | "wood" | undefined;
const as = args.filter(a => a.startsWith("--as=")).map(a => { const [re, m] = a.slice(5).split("="); return [new RegExp(re), m] as [RegExp, "wood"]; });
const only = args.find(a => a.startsWith("--only="))?.slice(7), re = only ? new RegExp(only) : undefined;
if (!files.length || args.includes("--help")) { console.log(HELP); process.exit(files.length ? 0 : 1); }
// a copy of every asset (glb + what was baked) before it's touched: assets/.orig/<same path>; --restore puts them back
const ORIG = join(process.cwd(), "assets/.orig");
const restore = args.includes("--restore");
for (const file of files)
{
    const base = file.replace(/\.glb$/, "");
    for (const f of [file, `${base}.destructible.json`, `${base}.destructible.bin`])
    {
        const keep = join(ORIG, relative(process.cwd(), f));
        if (restore) { if (existsSync(keep)) copyFileSync(keep, f); continue; }
        if (existsSync(f) && !existsSync(keep)) { mkdirSync(dirname(keep), { recursive: true }); copyFileSync(f, keep); }
    }
    if (restore) { console.log(`restored ${file}`); continue; }
    const { json, bin } = bake(readFileSync(file), { grey, as, nodes: re && (n => re.test(n)) });
    writeFileSync(`${base}.destructible.json`, JSON.stringify(json));
    writeFileSync(`${base}.destructible.bin`, bin);
    const nodes = Object.values(json.nodes), pieces = nodes.flat();
    const count = (k: "material" | "role" | "break") => Object.entries(pieces.reduce((o, p) => { const v = String(p[k]); o[v] = (o[v] ?? 0) + 1; return o; }, {} as Record<string, number>)).map(([a, b]) => `${a} ${b}`).join(", ");
    console.log(`${base}.destructible: ${nodes.length} nodes, ${pieces.length} pieces (${count("material")}) roles (${count("role")}) breaks (${count("break")}), ${(bin.byteLength / 1024).toFixed(0)} KB`);
}
