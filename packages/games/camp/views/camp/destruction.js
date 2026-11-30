// Breakable props in the camp: the generic `breakables` (@polywar/destruction) with the camp's table.
import { breakables } from '@polywar/destruction';

// prop -> the range solids (by name prefix) that stand for it now, and what its grey parts are
export const BREAKABLE = {
    'assets/models/props/camp/watchtower-01': { solids: ['Watch tower'], grey: 'concrete' },
    'assets/models/props/camp/watchtower-02': { solids: ['Watch tower'], grey: 'concrete' },
    'assets/models/props/camp/watchtower-03': { solids: ['Watch tower'], grey: 'concrete' },
    'assets/models/props/camp/watchtower-04': { solids: ['Watch tower'], grey: 'concrete' },
    'assets/models/props/camp/fence-metal-barbed-closed': { solids: ['Fence barbed'], grey: 'metal' },
    'assets/models/props/camp/fence-metal-barbed-close-l': { solids: ['Fence barbed'], grey: 'metal' },
    // tents: wood poles + rope + canvas; the canvas turns to cloth only when the tent comes down
    'tent-canvas': { solids: [], tent: true },
    'assets/models/props/camp/bigtent': { solids: [], tent: true },
    'assets/models/props/camp/bunker': { solids: ['Bunker C'], grey: 'concrete', building: true },
};
export const campDestruction = ({ range, ...o }) => breakables({ ...o, site: range, kinds: BREAKABLE, struck: ['Tent ', 'Fence square'] });
