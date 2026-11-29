// World checker headless (`packages/world/world/views/check`): `node tools/world-check.mjs [code ...]` prints the problem
// counts per world code (default: seeds 1, 2, 3). env LIST=id[,id] prints the worst 8 of those checks, SHOT=prefix saves
// an overview + the worst item of each LIST check, PORT (default 4100).
import { chromium } from "playwright";
const seed = s => "t1." + Buffer.from(JSON.stringify({ seed: s })).toString("base64url");
const codes = process.argv.slice(2).length ? process.argv.slice(2) : ["t1", seed(2), seed(3)];
const list = (process.env.LIST ?? "").split(",").filter(Boolean), shot = process.env.SHOT, port = process.env.PORT ?? 4100;
const browser = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
const all = {};
for (const code of codes)
{
    const page = await browser.newPage({ viewport: { width: 1000, height: 750 } });
    page.on("pageerror", e => console.log("pageerror:", e.message));
    page.on("console", m => { if (m.type() === "error") console.log("console:", m.text()); });
    await page.goto(`http://localhost:${port}/packages/world/world/views/check/#${code}`);
    await page.waitForFunction(() => window.checked, null, { timeout: 400000 });
    const r = await page.evaluate(() => window.check());
    all[r.code] = r.counts;
    console.log(r.code, `(${r.ms} ms)`, JSON.stringify(r.counts));
    for (const id of list)
    {
        const items = await page.evaluate(id => window.items(id).slice(0, 8), id);
        for (const it of items) console.log(`  ${id}: ${it.note} @ ${it.x.toFixed(0)},${it.z.toFixed(0)}`);
    }
    if (shot)
    {
        await page.evaluate(() => document.body.classList.add("folded"));
        await page.waitForTimeout(2500);
        const tag = code.replace(/[^\w]/g, "").slice(-6);
        await page.screenshot({ path: `${shot}-${tag}-overview.png` });
        for (const id of list)
        {
            const has = await page.evaluate(id => { const it = window.items(id)[0]; if (!it) return false; document.querySelector("pw-viewport").look([it.x + 40, it.y + 45, it.z + 40], [it.x, it.y, it.z]); return true; }, id);
            if (!has) continue;
            await page.waitForTimeout(2500);
            await page.screenshot({ path: `${shot}-${tag}-${id}.png` });
        }
    }
    await page.close();
}
if (codes.length > 1)
{
    const ids = Object.keys(Object.values(all)[0] ?? {});
    console.log("total", JSON.stringify(Object.fromEntries(ids.map(id => [id, Object.values(all).reduce((s, c) => s + c[id], 0)]))));
}
await browser.close();
