// Camp (or `export const path` / `ready` for another page) headless steps: `node tools/camp-eval.mjs steps.mjs [query]` — steps.mjs exports default [ [js, wait ms, shot path?], ... ];
// each js runs in the page (its result is printed), then waits, then screenshots if a path is given.
import { chromium } from "playwright";
const [stepsFile, query = ""] = process.argv.slice(2);
const mod = await import(new URL(stepsFile, `file://${process.cwd()}/`)), steps = mod.default;
const b = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
const p = await b.newPage({ viewport: { width: 1000, height: 700 } });
p.on("pageerror", e => console.log("pageerror:", e.message));
p.on("console", m => { if (m.type() === "error") console.log("console:", m.text().slice(0, 200)); });
await p.goto(`http://localhost:4100${mod.path ?? "/packages/games/camp/views/camp/"}${query}`);
await p.waitForFunction(mod.ready ?? (() => window.health && window.ambience), null, { timeout: 400000 });
await p.evaluate(() => document.querySelector("#play").click());
await p.waitForTimeout(4000);
for (const [js, wait = 500, shot] of steps)
{
    try { const r = await p.evaluate(js); if (r !== undefined) console.log(JSON.stringify(r)); } catch (e) { console.log("step error:", e.message.slice(0, 300)); }
    await p.waitForTimeout(wait);
    if (shot) await p.screenshot({ path: shot });
}
await b.close();
