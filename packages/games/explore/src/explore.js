// Explore: free walk / drive / fly over the world, no enemies, animals if on. M opens the map (the world from above).
import { session, worldMap } from '@polywar/session';
import { sights } from './sights.js';

/** setup: the menu's (readSetup): animals, vehicles */
export async function explore(setup = {}) {
    const s = await session({ title: 'explore', mode: 'explore', animals: setup.animals !== false, planes: setup.vehicles !== false, help: '<b>M</b> map', world: setup.world, hour: setup.hour });
    const map = s.map = worldMap(s, { marks: () => [...s.cars.map(c => ({ x: c.car.body.position.x, z: c.car.body.position.z, color: '#9cf', r: 3 })), ...(s.sights?.pois ?? []).map(p => ({ x: p.x, z: p.z, r: 6, color: s.sights.found.has(p) ? '#999' : '#ffd76a', label: p.name }))] });
    s.key('m', () => map.toggle());
    // points of interest: intro card, markers, objective line
    s.sights = sights(s);
    s.hud.line = () => map.open ? '' : (s.fauna ? `${s.fauna.sim.animals.filter(a => a.alive).length} animals about` : '');
    return s;
}
