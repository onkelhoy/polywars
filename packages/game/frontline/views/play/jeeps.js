// Jeep chases (rough first pass): an axis jeep with a driver + a gunner (bots riding, `bot.ride`) drives a loop round
// the outpost. When the crew spot you it drives at you (the gunner fires from the back), slows near, and the crew
// bail out to fight on foot when close, stuck, or the driver is down.
import { Model } from '@polywar/renderer';
import { Matrix4 } from '@papit/matrix';

const speed0 = car => Math.abs(car.speed);
const JEEP = '/assets/models/vehicles/willys-jeep/';
const SEATS = { driver: [-.34, .78, .49], gunner: [0, 1.05, 1.25] };

export async function jeeps({ gl, renderer, fleet, bots, ground, post, target, roads = [], count = 1 }) {
    const spec = await (await fetch(JEEP + 'vehicle.json')).json();
    const model = await Model.load(gl, JEEP + spec.model);
    const r = Math.max(70, post.radius * 1.4);
    const list = [];
    for (let n = 0; n < count; n++) {
        // the route: the road nearest the outpost (graded, drivable), up and down a stretch of it; else a loop round it
        let loop = Array.from({ length: 10 }, (_, i) => { const a = i / 10 * Math.PI * 2 + n * 2; return [post.x + Math.cos(a) * r, post.z + Math.sin(a) * r]; });
        let best, bd = 500;
        for (const w of roads) {
            if (w.class === 'rail' || /trail|path/.test(w.class)) continue;
            w.points.forEach((q, i) => { const d = Math.hypot(q[0] - post.x, q[2] - post.z); if (d < bd) { bd = d; best = { w, i }; } });
        }
        if (best) {
            const P = best.w.points, step = Math.max(1, Math.round(15 / (Math.hypot(P[1][0] - P[0][0], P[1][2] - P[0][2]) || 15)));
            const run = [];
            for (let i = Math.max(0, best.i - 40 * step); i <= Math.min(P.length - 1, best.i + 40 * step); i += step) run.push([P[i][0], P[i][2]]);
            if (run.length > 3) loop = [...run, ...run.slice(1, -1).reverse()];
        }
        const [x, z] = loop[0], [nx, nz] = loop[1];
        // steadier than the player's (bots drive rough ground): stiffer anti roll, less body roll
        const car = fleet.add({ spec, antiRoll: 4, roll: .12 }, [x, ground(x, z) + .6, z], Math.atan2(-(nx - x), -(nz - z)));
        const j = { car, loop, leg: 1, mode: 'patrol', stuck: 0, back: 0, crew: [] };
        for (const [seat, local] of Object.entries(SEATS)) {
            const b = bots.add({ team: 'axis', role: 'patrol', at: [x, ground(x, z), z], sight: 200, reaction: seat === 'driver' ? 1e9 : 1.2, spread: .035, burst: 5 });
            b.state = 'patrol';
            // sits: feet a little under the seat
            b.ride = () => { const p = car.toWorld([local[0], local[1] - (seat === 'gunner' ? .2 : .55), local[2]]); return [p[0], p[1], p[2]]; };
            b.seat = seat;
            j.crew.push(b);
        }
        list.push(j);
    }
    const bail = j => { j.mode = 'out'; for (const b of j.crew) if (b.ride) { const p = j.car.toWorld(b.seat === 'driver' ? spec.exit : [-spec.exit[0], 0, spec.exit[2]]); b.ride = undefined; b.mover.place(p[0], p[2]); b.yaw = Math.random() * 6.28; } };
    return {
        list,
        /** drive inputs for the fleet step */
        control(dt, inputs) {
            for (const j of list) {
                const [driver] = j.crew, car = j.car;
                if (j.mode === 'out') continue;
                if (!driver.ride || driver.state === 'dead') { bail(j); continue; }
                const p = car.body.position, f = car.toWorld([0, 0, -1], undefined, 0);
                // on its side / roof: everyone out
                j.flipped = car.toWorld([0, 1, 0], undefined, 0)[1] < .3 ? (j.flipped ?? 0) + dt : 0;
                if (j.flipped > 1.5) { bail(j); continue; }
                // chase when anyone of the crew fights; else the loop
                const fighting = j.crew.find(b => b.state === 'fight' || b.state === 'alert');
                const t = target(), dist = Math.hypot(t[0] - p.x, t[2] - p.z);
                let goal;
                if (fighting && dist < 400) { j.mode = 'chase'; goal = [t[0], t[2]]; }
                else { j.mode = 'patrol'; goal = j.loop[j.leg % j.loop.length]; if (Math.hypot(goal[0] - p.x, goal[1] - p.z) < 8) j.leg++; }
                if (j.mode === 'chase' && dist < 18) { bail(j); inputs.set(car, { throttle: speed0(car) > 1 ? -.6 : 0, steer: 0 }); continue; }
                // steer at the goal: angle between forward and the way there
                const want = Math.atan2(goal[0] - p.x, goal[1] - p.z), have = Math.atan2(f[0], f[2]);
                let d = want - have; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI;
                const speed = Math.abs(car.speed), top = j.mode === 'chase' ? (dist < 45 ? 4 : dist < 80 ? 8 : 13) : 10;
                let throttle = speed < top ? 1 : .1, steer = Math.max(-1, Math.min(1, -d * 1.6)) * Math.min(1, 7 / Math.max(1, speed));
                // sharp turn ahead: slow to ~4 m/s first (a jeep rolls easily)
                if (Math.abs(d) > .45) throttle = speed > 4.5 ? -.5 : .45;
                // leaning (side slope / a turn): ease off, steer down the slope; steep ground ahead: crawl
                const right = car.toWorld([1, 0, 0], undefined, 0), lean = right[1];
                if (Math.abs(lean) > .22) { throttle = Math.min(throttle, speed > 3 ? -.3 : .3); steer = Math.sign(lean) * .6; }
                const ax = p.x + f[0] * 8, az = p.z + f[2] * 8, rise = Math.abs(ground(ax, az) - ground(p.x, p.z)) / 8;
                if (rise > .35 && speed > 3.5) throttle = Math.min(throttle, -.2);
                // stuck: back up a moment, turned the other way
                j.stuck = throttle > .4 && speed < 1 ? j.stuck + dt : 0;
                if (j.stuck > 2.5) { j.back = 1.6; j.stuck = 0; }
                if (j.back > 0) { j.back -= dt; throttle = -.8; steer = -steer; }
                // stuck a lot in a chase: get out and walk
                j.tries = (j.tries ?? 0) + (j.back > 1.55 ? 1 : 0);
                if (j.tries > 4 && j.mode === 'chase') { bail(j); continue; }
                inputs.set(car, { throttle, steer });
            }
        },
        draw() { for (const j of list) model.draw(renderer, j.car.matrix(Matrix4.create())); },
    };
}
