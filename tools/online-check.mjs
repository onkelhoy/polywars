// Two-player warfare headless: one page hosts, the other joins by code; prints both views of players, bots and a wounded bot. PORT 4100.
import { chromium } from "playwright";
const b = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
const W = "http://localhost:4100/packages/games/warfare/views/warfare/";
const open = async (q, tag) => { const c = await b.newContext({ viewport: { width: 800, height: 560 } }); const p = await c.newPage();
  p.on("pageerror", e => console.log(tag, "pageerror:", e.message)); p.on("console", m => { if ((m.type() === "error" || m.type() === "warning") && !/500|ReadPixels|GPU stall|GL Driver/.test(m.text())) console.log(tag, m.text().slice(0, 160)); });
  await p.goto(W + q); await p.waitForFunction(() => window.session && window.fight, null, { timeout: 500000 }); await p.click("#play"); return p; };
const host = await open("?mode=warfare&size=small&bots=6&host=A", "host");
const code = await host.evaluate(() => session.link?.game?.code);
const hash = await host.evaluate(() => location.hash);
console.log("code", code);
const guest = await open(`?mode=warfare&size=small&bots=6&game=${code}${hash}`, "guest");
await guest.waitForTimeout(8000);
// wound a host bot: lose a leg + bleed
await host.evaluate(() => { const bot = fight.bots.list[0]; bot.health.zones.legL.lost = true; bot.health.bleed = 2; bot.limp = .6; return Object.keys(bot.health.zones); }).then(z => console.log("zones", z));
await guest.waitForTimeout(4000);
const st = p => p.evaluate(() => ({ others: session.link?.others?.size, host: session.link?.host, bots: fight.bots.list.length, wounded: fight.bots.list.slice(0, 1).map(b => ({ limp: b.limp, bleed: b.health.bleed, lost: Object.entries(b.health.zones).filter(([, z]) => z.lost).map(([k]) => k) })), goal: document.querySelector('#goal')?.value }));
console.log("host", JSON.stringify(await st(host)));
console.log("guest", JSON.stringify(await st(guest)));
await guest.screenshot({ path: "/tmp/guest.png" });
await b.close();
