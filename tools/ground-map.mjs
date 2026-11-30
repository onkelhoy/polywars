// Camp ground map from range.json grass zones (one time; then paint the PNG): `node tools/ground-map.mjs [texels/m]`
// -> assets/maps/camp-ground.png + .json (bounds). RGB: R grass density, G grass height, B fog (0 now). Rule as before:
// none wins over short over tall; tall everywhere else.
import { readFileSync, writeFileSync } from "node:fs";
import { deflateSync } from "node:zlib";
const per = +(process.argv[2] ?? 1);
const range = JSON.parse(readFileSync("packages/games/camp/asset/training-camp/range.json", "utf8"));
const zones = range.grass ?? [], g = range.ground.flat(), xs = g.map(p => p[0]), zs = g.map(p => p[2]);
const lo = [Math.floor(Math.min(...xs)), Math.floor(Math.min(...zs))], hi = [Math.ceil(Math.max(...xs)), Math.ceil(Math.max(...zs))];
const w = Math.ceil((hi[0] - lo[0]) * per), h = Math.ceil((hi[1] - lo[1]) * per);
const GROW = { tall: [255, 255, 0], short: [178, 102, 0], none: [0, 0, 0] };
const inZone = (k, x, z) => zones.some(q => q.kind === k && x >= q.min[0] && x <= q.max[0] && z >= q.min[1] && z <= q.max[1]);
const raw = Buffer.alloc((w * 3 + 1) * h);
for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const x = lo[0] + (i + .5) / per, z = lo[1] + (j + .5) / per;
    const c = GROW[inZone("none", x, z) ? "none" : inZone("short", x, z) ? "short" : "tall"];
    c.forEach((v, k) => raw[j * (w * 3 + 1) + 1 + i * 3 + k] = v);
}
const crc = b => { let c = ~0; for (const x of b) { c ^= x; for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1; } return ~c >>> 0; };
const chunk = (t, d) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); };
const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
writeFileSync("assets/maps/camp-ground.png", Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]));
writeFileSync("assets/maps/camp-ground.json", JSON.stringify({ min: lo, max: hi, channels: { r: "grass density", g: "grass height", b: "fog" } }, null, 2) + "\n");
console.log("camp-ground.png", w, "x", h, "zones", zones.length);
