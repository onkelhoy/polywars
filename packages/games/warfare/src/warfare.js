// Warfare: the session + the war (war.js) on top. Goal line, area owners, tickets in the HUD; M map with the areas.
// The round ends when a side has no tickets or no areas. Online (?host / ?game): the same with session sync.
import { session, worldMap } from '@polywar/session';
import { CHARACTERS } from '@polywar/characters';
import { war } from './war.js';
import { brief, letter } from './brief.js';
import { versus } from './versus.js';

/** setup: the menu's (readSetup): bots, skill, vehicles, planes, animals */
export async function warfare(setup = {}) {
    const s = await session({ title: 'warfare', mode: 'warfare', animals: setup.animals !== false, planes: setup.planes !== false, help: '<b>M</b> map', world: setup.world });
    const { player, hud } = s;
    const fight = s.fight = window.fight = await war({ gl: s.gl, renderer: s.renderer, ground: s.ground, world: s.world, player, hurt: s.hurt, shots: s.groundShots, colliders: s.colliders, fleet: s.fleet, spawn: s.spawn, characters: [CHARACTERS['ww2-soldier-german'].url, CHARACTERS['ww2-soldier-allied'].url], link: s.link, setup });
    // intro card, kill feed (s.feed), area markers, banner, objective line
    brief(s, fight);
    s.add({
        cast: fight.cast, hit: (b, h) => { if (!h.target?.bot) return false; fight.hit(b, h); return true; },
        draw: () => fight.draw(), update: dt => fight.update(dt), control: (dt, inputs) => fight.control(dt, inputs),
        others: () => fight.bots.list.filter(b => b.state !== 'dead').map(b => ({ id: b.id, kind: 'human', x: b.mover.feet[0], y: b.mover.feet[1], z: b.mover.feet[2], danger: .7 })),
        feet: () => fight.bots.list.filter(b => b.state !== 'dead' && !b.ride).map(b => b.mover.feet),
    });
    // online: scoreboard (Tab), player kill feed, name tags, share code / link
    if (s.link) { const vs = s.versus = versus(s, s.feed); s.add({ draw: view => vs.draw(view) }); }
    const COLOR = { axis: '#d33', allies: '#39f' };
    const map = s.map = worldMap(s, { marks: () => fight.areas.map((a, i) => ({ x: a.x, z: a.z, r: 7, color: COLOR[a.owner], label: `${letter(i)} ${a.name}` })) });
    s.key('m', () => map.toggle());
    // the end of the round
    const end = document.createElement('div');
    end.style.cssText = 'position:fixed;inset:0;display:none;place-items:center;background:#0008;color:#fff;font:600 32px system-ui;z-index:4;text-align:center';
    document.body.append(end);
    let over = false;
    s.tick(() => {
        const t = fight.tickets, own = side => fight.areas.filter(a => a.owner === side).length;
        if (fight.result && !over) {
            over = true;
            end.innerHTML = `${fight.result === 'allies' ? 'victory' : 'defeat'}<br><small style="font-size:16px">the ${fight.result} win · allies ${t.allies} · axis ${t.axis}</small><br><button style="font-size:16px;margin-top:16px" onclick="location.reload()">again</button>`;
            end.style.display = 'grid';
            document.exitPointerLock?.();
        }
    });
    hud.line = () => {
        const n = fight.count, a = fight.areas.reduce((b, x) => Math.hypot(x.x - player.mover.feet[0], x.z - player.mover.feet[2]) < Math.hypot(b.x - player.mover.feet[0], b.z - player.mover.feet[2]) ? x : b);
        return `${a.name} ${Math.round(Math.hypot(a.x - player.mover.feet[0], a.z - player.mover.feet[2]))} m (${a.owner}) · axis ${n.axis} · allies ${n.allies}${fight.news ? '\n' + fight.news : ''}`;
    };
    return s;
}
