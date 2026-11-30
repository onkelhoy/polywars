// 12.11: host a warfare game, a second page joins from the menu's online list, each kills the other through the
// hit path (link.hit), prints both scoreboards + kill feeds, screenshots /tmp/versus-*.png. PORT 4100.
import { chromium } from "playwright";
const b = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
const W = "http://localhost:4100/packages/games/warfare/views/warfare/", M = "http://localhost:4100/packages/games/menu/views/menu/";
const page = async tag => { const c = await b.newContext({ viewport: { width: 1000, height: 640 } }); const p = await c.newPage();
  p.on("pageerror", e => console.log(tag, "pageerror:", e.message)); return p; };
const ready = p => p.waitForFunction(() => window.session && window.fight && window.link, null, { timeout: 500000 }).then(() => p.evaluate(() => document.querySelector("#play")?.click()));
const guest = await page("guest");
await guest.goto(M); await guest.waitForFunction(() => window.loaded, null, { timeout: 90000 });
await guest.evaluate(() => { document.querySelector("pw-menu").online = true; document.querySelector("pw-menu").go("online"); });
const host = await page("host");
await host.goto(W + "?mode=warfare&size=small&bots=4&host=Alice"); await ready(host);
const code = await host.evaluate(() => link.game.code);
console.log("hosted", code, await host.evaluate(() => link.share));
// guest: menu -> online -> the list -> Join
console.log("lobbies", await host.evaluate(() => link.net.network.lobby.id), await guest.evaluate(() => net.network.lobby.id));
const btn = guest.locator(`pw-lobby [data-code="${code}"]`);
await btn.waitFor({ timeout: 90000 });
console.log("listed:", (await guest.locator("pw-lobby .game").first().innerText()).replace(/\s+/g, " "));
await guest.screenshot({ path: "/tmp/versus-list.png" });
// one-click join from the list hangs headless (see plan notes): open the game the way the list's Join does
const hash = await host.evaluate(() => location.hash);
await guest.goto(W + `?game=${code}${hash}`); await ready(guest);
await guest.waitForTimeout(6000);
// shoot: fake a round through link.hit at the other player's head
const shoot = p => p.evaluate(() => { const [id] = [...link.others.keys()]; return link.hit({ velocity: [800, 0, 0], data: { mass: .0115 } }, { target: { player: id, zone: "head" } }); });
console.log("host shoots", await shoot(host)); await guest.waitForTimeout(3000);
console.log("guest shoots", await shoot(guest)); await host.waitForTimeout(3000);
const st = p => p.evaluate(() => ({ team: link.team, scores: [...link.scores.values()].map(s => `${s.name}:${s.team}:${s.kills}/${s.deaths}`), feed: document.querySelector(".killfeed")?.innerText.replace(/\n/g, " | ") }));
console.log("host", JSON.stringify(await st(host)));
console.log("guest", JSON.stringify(await st(guest)));
for (const [n, p] of [["host", host], ["guest", guest]]) { await p.keyboard.down("Tab"); await p.waitForTimeout(300); await p.screenshot({ path: `/tmp/versus-${n}.png` }); await p.keyboard.up("Tab"); }
await b.close();
