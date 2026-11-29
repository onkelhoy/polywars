import type { Collider, Ladder, MoveInput, MoverSetting } from "./types";

/** fixed sub steps so a slow frame moves the same as many fast ones */
const STEP = 1 / 120;
/** how far below the feet the ground still holds them (walking down a slope / off a kerb) */
const SNAP = .6;

/**
 * An upright capsule on a ground height + colliders. No camera, no keys: `update(dt, input)` with the wanted
 * velocity. Walks walkable ground, slides down steeper ground (and can't walk up it), steps up low ledges,
 * stands on box tops, is pushed out of boxes and cylinders.
 */
export class Mover {
    /** where the feet are */
    readonly feet: [number, number, number];
    readonly velocity: [number, number, number] = [0, 0, 0];
    grounded = true;
    /** on ground steeper than `slope`: sliding down */
    sliding = false;
    /** ground normal under the feet */
    readonly normal: [number, number, number] = [0, 1, 0];
    /** seconds in the air (0 on the ground), for landing sounds / camera dips */
    airTime = 0;
    /** set on the step it landed: the downwards speed it hit with, m/s */
    landed = 0;

    readonly radius: number;
    /** capsule height, m (a stance changes it) */
    height: number;
    private setting: Required<Omit<MoverSetting, "colliders">> & Pick<MoverSetting, "colliders">;
    private maxSlope: number;
    private left = 0;

    constructor(setting: MoverSetting, at: [number, number, number] = [0, 0, 0]) {
        this.setting = {
            radius: .3, height: 1.8, gravity: 18, jump: 5, slope: 40, step: .45, grip: 14, air: 3, friction: .15,
            ...setting,
        };
        this.radius = this.setting.radius;
        this.height = this.setting.height;
        this.maxSlope = Math.tan(this.setting.slope * Math.PI / 180);
        this.feet = [at[0], setting.ground(at[0], at[2]), at[2]];
    }

    /** horizontal speed, m/s */
    get speed() {
        return Math.hypot(this.velocity[0], this.velocity[2]);
    }

    /** jump to a place (respawn, editor) */
    place(x: number, z: number, y = this.floor(x, z, Infinity)) {
        this.feet[0] = x; this.feet[1] = y; this.feet[2] = z;
        this.velocity.fill(0);
        this.grounded = true;
    }

    /** a push from outside (an explosion, a hit), m/s */
    push(x: number, y: number, z: number) {
        this.velocity[0] += x; this.velocity[1] += y; this.velocity[2] += z;
        // a hard push takes the feet away for a moment: little grip, it slides / flies
        this.staggered = Math.max(this.staggered, Math.min(1.5, Math.hypot(x, y, z) * .12));
        if (y > 0) this.grounded = false;
    }

    /** on a ladder (climb mode): `climb` -1..1 (down / up) moves along it, x / z input is ignored */
    ladder?: Ladder;
    climb = 0;
    /** how far up the ladder the feet are, m (from `ladder.at[1]`) */
    climbed = 0;
    /** ended the last climb: "top" | "bottom" | "broken" | "let go" */
    climbEnd = "";

    /** grab a ladder (climb mode); feet onto the nearest rung */
    grab(ladder: Ladder) {
        this.ladder = ladder;
        this.climbed = Math.max(0, Math.min(ladder.top - ladder.at[1], this.feet[1] - ladder.at[1]));
        this.velocity.fill(0);
        this.climbEnd = "";
    }

    /** off the ladder: `why` ("let go": drop where you are) */
    release(why = "let go") {
        const l = this.ladder;
        if (!l) return;
        this.ladder = undefined;
        this.climbEnd = why;
        if (why === "top") {
            // step over the top, onto what's there
            const x = this.feet[0] - Math.sin(l.yaw) * .6, z = this.feet[2] - Math.cos(l.yaw) * .6;
            this.place(x, z, this.floor(x, z, l.top + this.setting.step));
        }
        else { this.grounded = false; if (why === "broken") this.velocity[1] = -1; }
    }

    /** rung heights (world) of the hands and feet now: feet on the rung under them, hands ~1.5 m up (for IK) */
    rungs() {
        const l = this.ladder;
        if (!l) return undefined;
        const sp = l.spacing ?? .3, i = Math.floor(this.climbed / sp), odd = i % 2;
        const y = (k: number) => l.at[1] + k * sp;
        // left / right alternate: one foot on the rung, the other one up
        return { feet: odd ? [y(i + 1), y(i)] : [y(i), y(i + 1)], hands: odd ? [y(i + 6), y(i + 5)] : [y(i + 5), y(i + 6)] };
    }

    private climbStep(dt: number) {
        const l = this.ladder!, sp = l.spacing ?? .3, h = l.top - l.at[1];
        const was = Math.floor(this.climbed / sp);
        this.climbed += Math.max(-1, Math.min(1, this.climb)) * 1.1 * dt;
        const now = Math.floor(this.climbed / sp);
        this.feet[0] = l.at[0]; this.feet[2] = l.at[2]; this.feet[1] = l.at[1] + Math.max(0, this.climbed);
        this.velocity.fill(0);
        this.velocity[1] = this.climb * 1.1;
        this.grounded = false; this.airTime = 0;
        if (now !== was && l.broken?.includes(Math.max(now, was))) { this.release("broken"); return; }
        if (this.climbed >= h) { this.release("top"); return; }
        if (this.climbed <= 0 && this.climb < 0) { this.climbed = 0; this.ladder = undefined; this.climbEnd = "bottom"; this.grounded = true; this.feet[1] = this.floor(this.feet[0], this.feet[2]); }
    }

    update(dt: number, input: MoveInput) {
        this.landed = 0;
        if (this.ladder) {
            this.left += Math.min(dt, .25);
            while (this.left >= STEP && this.ladder) { this.left -= STEP; this.climbStep(STEP); }
            if (this.ladder) return;
        }
        let jump = !!input.jump;
        this.left += Math.min(dt, .25);
        while (this.left >= STEP)
        {
            this.left -= STEP;
            this.step(STEP, input, jump);
            jump = false;
        }
    }

    /** ground height at x / z: the `ground` or a collider top the feet are over (up to `below` under `from`) */
    floor(x: number, z: number, from = this.feet[1] + this.setting.step) {
        let y = this.setting.ground(x, z, from);
        if (this.setting.colliders) for (const c of this.setting.colliders(x, z))
        {
            const top = c.kind === "box" ? c.max[1] : c.top;
            if (top > y && top <= from && this.over(c, x, z)) y = top;
        }
        return y;
    }

    private over(c: Collider, x: number, z: number) {
        if (c.kind === "box") { if (c.yaw) [x, z] = unturn(c, x, z); return x > c.min[0] && x < c.max[0] && z > c.min[2] && z < c.max[2]; }
        return Math.hypot(x - c.x, z - c.z) < c.radius;
    }

    /** ground slope (rise per metre, downhill direction) from the `ground` around x / z */
    private gradient(x: number, z: number) {
        const e = .25, h = this.feet[1] + this.setting.step, g = (x: number, z: number) => this.setting.ground(x, z, h);
        const a = g(x + e, z), b = g(x - e, z), c = g(x, z + e), d = g(x, z - e);
        const gx = (a - b) / (2 * e), gz = (c - d) / (2 * e);
        return { gx, gz, steep: Math.hypot(gx, gz), top: Math.max(a, b, c, d) };
    }

    /** s left with no grip after a push */
    staggered = 0;

    private step(dt: number, input: MoveInput, jump: boolean) {
        this.staggered = Math.max(0, this.staggered - dt);
        const s = this.setting, v = this.velocity, f = this.feet;
        const { gx, gz, steep, top } = this.gradient(f[0], f[2]);
        const n = Math.hypot(gx, 1, gz);
        this.normal[0] = -gx / n; this.normal[1] = 1 / n; this.normal[2] = -gz / n;
        // on a box top, or above the ground (at a box's edge over a pit): not on the slope
        const onFloor = this.grounded && (this.floor(f[0], f[2]) > s.ground(f[0], f[2]) + 1e-3 || f[1] > s.ground(f[0], f[2]) + .1);
        // at the top edge of a drop (nothing round higher than the feet) it's not a slope to slide down
        this.sliding = this.grounded && !onFloor && steep > this.maxSlope && top > f[1] + .05;

        let wx = input.x, wz = input.z;
        if (this.sliding)
        {
            // no walking up it: drop the uphill part of what's wanted, gravity pulls along the slope
            const dx = -gx / steep, dz = -gz / steep, up = -(wx * dx + wz * dz);
            if (up > 0) { wx += up * dx; wz += up * dz; }
            const pull = s.gravity * steep / Math.hypot(1, steep) * (1 - s.friction);
            // steer a little (sideways / down), the friction keeps it from running away
            const damp = Math.exp(-dt * s.friction * 4);
            v[0] = (v[0] + (dx * pull + wx) * dt) * damp; v[2] = (v[2] + (dz * pull + wz) * dt) * damp;
        }
        else
        {
            const ease = 1 - Math.exp(-dt * (this.grounded ? s.grip : s.air) * (this.staggered > 0 ? .12 : 1));
            v[0] += (wx - v[0]) * ease; v[2] += (wz - v[2]) * ease;
        }

        if (jump && this.grounded && !this.sliding) { v[1] = s.jump; this.grounded = false; }
        if (!this.grounded || this.sliding) v[1] -= s.gravity * dt;
        else v[1] = 0;

        let x = f[0] + v[0] * dt, z = f[2] + v[2] * dt, y = f[1] + v[1] * dt;

        // walking onto ground that's too steep going up: stop at its foot (a wall of hill)
        if (this.grounded && !this.sliding)
        {
            const ahead = this.gradient(x, z), rise = s.ground(x, z) - f[1];
            if (ahead.steep > this.maxSlope && rise > .02 && this.floor(x, z) <= s.ground(x, z) + 1e-3)
            {
                const dx = -ahead.gx / ahead.steep, dz = -ahead.gz / ahead.steep, into = v[0] * dx + v[2] * dz;
                if (into < 0) { v[0] -= into * dx; v[2] -= into * dz; }
                x = f[0] + v[0] * dt; z = f[2] + v[2] * dt;
            }
        }

        [x, z] = this.collide(x, y, z);

        const g = this.floor(x, z, y + s.step);
        const wasGrounded = this.grounded;
        if (y <= g || (wasGrounded && v[1] <= 0 && y - g < SNAP))
        {
            if (!wasGrounded) this.landed = Math.max(this.landed, -v[1]);
            y = g;
            if (v[1] < 0) v[1] = 0;
            this.grounded = true;
            this.airTime = 0;
        }
        else
        {
            this.grounded = false;
            this.airTime += dt;
        }
        f[0] = x; f[1] = y; f[2] = z;
    }

    /** push the capsule out of colliders it overlaps (sideways only; tops it can step on are floors) */
    private collide(x: number, y: number, z: number): [number, number] {
        const s = this.setting;
        if (!s.colliders) return [x, z];
        const r = this.radius, v = this.velocity;
        for (let pass = 0; pass < 2; pass++)
            for (const c of s.colliders(x, z))
            {
                const bottom = c.kind === "box" ? c.min[1] : c.bottom, top = c.kind === "box" ? c.max[1] : c.top;
                // above it (or able to step onto it), or under it
                if (y >= top - s.step || y + this.height <= bottom) continue;
                let nx = 0, nz = 0, depth = 0;
                if (c.kind === "cylinder")
                {
                    const dx = x - c.x, dz = z - c.z, d = Math.hypot(dx, dz), reach = c.radius + r;
                    if (d >= reach) continue;
                    nx = d > 1e-6 ? dx / d : 1; nz = d > 1e-6 ? dz / d : 0; depth = reach - d;
                }
                else
                {
                    // a turned box: work in its own frame, turn the push back
                    const turned = !!c.yaw, [lx, lz] = turned ? unturn(c, x, z) : [x, z];
                    const cx = Math.max(c.min[0], Math.min(lx, c.max[0])), cz = Math.max(c.min[2], Math.min(lz, c.max[2]));
                    const dx = lx - cx, dz = lz - cz, d = Math.hypot(dx, dz);
                    if (d >= r) continue;
                    if (d > 1e-6) { nx = dx / d; nz = dz / d; depth = r - d; }
                    else
                    {
                        // centre inside: out the nearest side
                        const sides = [lx - c.min[0], c.max[0] - lx, lz - c.min[2], c.max[2] - lz], i = sides.indexOf(Math.min(...sides));
                        nx = i === 0 ? -1 : i === 1 ? 1 : 0; nz = i === 2 ? -1 : i === 3 ? 1 : 0; depth = sides[i] + r;
                    }
                    if (turned) { const co = Math.cos(c.yaw!), si = Math.sin(c.yaw!), wx = nx * co + nz * si; nz = -nx * si + nz * co; nx = wx; }
                }
                x += nx * depth; z += nz * depth;
                const into = v[0] * nx + v[2] * nz;
                if (into < 0) { v[0] -= into * nx; v[2] -= into * nz; }
            }
        return [x, z];
    }
}

/** x / z into a turned box's own (unturned) frame, round its centre; yaw turns +X toward -Z (as a Y rotation) */
function unturn(c: { min: number[]; max: number[]; yaw?: number }, x: number, z: number): [number, number] {
    const mx = (c.min[0] + c.max[0]) / 2, mz = (c.min[2] + c.max[2]) / 2, co = Math.cos(c.yaw!), si = Math.sin(c.yaw!), dx = x - mx, dz = z - mz;
    return [mx + dx * co - dz * si, mz + dx * si + dz * co];
}
