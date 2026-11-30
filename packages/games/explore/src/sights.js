// Explore "know what to do" (12.9): a few points of interest (castles, the airfield, a city / town, military sites)
// with on-screen markers; reaching one (< 40 m) ticks it off. Objective line: the nearest one not yet found.
import { introCard, screenMarkers } from '@polywar/session';

const NAME = { castle: 'the castle', hill: 'the hill castle', city: 'the city', town: 'a town', village: 'a village', hamlet: 'a hamlet' };
export function sights(s) {
    const { world, player, hud, ground } = s;
    const list = [];
    const field = world.military.find(m => m.layout.kind === 'airfield')?.layout.area;
    if (field) list.push({ name: 'the airfield', x: field.x, z: field.z });
    for (const k of ['castle', 'hill', 'city', 'town']) for (const t of world.settlements.filter(t => t.layout.kind === k).slice(0, 2)) list.push({ name: NAME[k], x: t.x, z: t.z });
    for (const m of world.military.filter(m => m.layout.kind !== 'airfield').slice(0, 2)) list.push({ name: `a ${m.layout.kind} bunker line`.replace('a camp bunker line', 'an army camp'), x: m.layout.area.x, z: m.layout.area.z });
    const pois = list.slice(0, 6);
    const intro = s.intro = introCard({ title: 'explore', goal: `Roam free: find ${pois.slice(0, 3).map(p => p.name).join(', ') || 'what is out there'}.`, keys: [['WASD', 'move · shift run'], ['E', 'fly a fighter / open doors'], ['M', 'map'], ['?', 'this card']] });
    const found = new Set();
    const marks = s.marks = screenMarkers(() => pois.filter(p => !found.has(p)).map(p => ({ x: p.x, y: ground(p.x, p.z) + 12, z: p.z, label: p.name, color: '#ffd76a' })));
    let shown = false;
    s.tick(() => {
        if (!shown) { shown = true; intro.show(); }
        const f = player.mover.feet;
        for (const p of pois) if (!found.has(p) && Math.hypot(p.x - f[0], p.z - f[2]) < 40) found.add(p);
        marks.el.style.display = s.map?.open ? 'none' : 'block';
        marks.update(s.layer.camera);
        const left = pois.filter(p => !found.has(p)).sort((a, b) => Math.hypot(a.x - f[0], a.z - f[2]) - Math.hypot(b.x - f[0], b.z - f[2]));
        hud.goal.value = left.length ? `Explore: find ${left[0].name} (${found.size} of ${pois.length} found) · M map` : `Explore: all ${pois.length} places found · M map`;
    });
    return { pois, found, marks, intro };
}
