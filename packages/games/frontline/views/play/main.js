// The generated world, playable: the shared session (@polywar/session) + the mode on top.
// ?mode=war|flight|walk|hunter&guns=a,b,c&quality=.. (the menu writes it). The world code in the hash picks the map.
import { session } from '@polywar/session';
import { CHARACTERS } from '@polywar/characters';
import { war as warSetup } from '@polywar/warfare';

const q = new URLSearchParams(location.search);
const MODE = q.get('mode') ?? 'war';
const s = await session({
    title: 'frontline', mode: MODE, animals: MODE !== 'flight', flight: MODE === 'flight',
    ...(MODE === 'hunter' ? { wild: { deer: 30, wolf: 8, fox: 12, goose: 10, goat: 8 } } : {}),
});
const { player, fauna } = s;
const fight = window.fight = MODE !== 'war' ? undefined : await warSetup({ gl: s.gl, renderer: s.renderer, ground: s.ground, world: s.world, player, hurt: s.hurt, shots: s.groundShots, colliders: s.colliders, fleet: s.fleet, spawn: s.spawn, characters: [CHARACTERS['ww2-soldier-german'].url, CHARACTERS['ww2-soldier-allied'].url], link: s.link });
if (fight) s.add({
    ...fight, cast: fight.cast, hit: fight.hit, draw: () => fight.draw(), update: dt => fight.update(dt), control: (dt, inputs) => fight.control(dt, inputs),
    others: () => fight.bots.list.filter(b => b.state !== 'dead').map(b => ({ id: b.id, kind: 'human', x: b.mover.feet[0], y: b.mover.feet[1], z: b.mover.feet[2], danger: .7 })),
    feet: () => fight.bots.list.filter(b => b.state !== 'dead' && !b.ride).map(b => b.mover.feet),
});
s.hud.line = () => {
    if (fight) { const n = fight.count, d = Math.round(Math.hypot(fight.post.x - player.mover.feet[0], fight.post.z - player.mover.feet[2])); return `outpost ${d} m (${fight.areas[0].owner}) · airfield (${fight.areas[1].owner}) · axis ${n.axis} · allies ${n.allies}${fight.news ? '\n' + fight.news : ''}`; }
    return MODE === 'hunter' && fauna ? `hunt · ${fauna.kills} down · ${fauna.sim.animals.filter(a => a.alive).length} animals` : '';
};
