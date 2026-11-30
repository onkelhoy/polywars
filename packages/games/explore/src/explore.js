// Explore: free walk / drive / fly over the world, no enemies, animals if on. M opens the map (the world from above).
import { session, worldMap } from '@polywar/session';

/** setup: the menu's (readSetup): animals, vehicles */
export async function explore(setup = {}) {
    const s = await session({ title: 'explore', mode: 'explore', animals: setup.animals !== false, planes: setup.vehicles !== false, help: '<b>M</b> map', world: setup.world, hour: setup.hour });
    const map = s.map = worldMap(s, { marks: () => s.cars.map(c => ({ x: c.car.body.position.x, z: c.car.body.position.z, color: '#9cf', r: 3 })) });
    s.key('m', () => map.toggle());
    s.hud.goal.value = 'explore · M map';
    s.hud.line = () => map.open ? '' : (s.fauna ? `${s.fauna.sim.animals.filter(a => a.alive).length} animals about` : '');
    return s;
}
