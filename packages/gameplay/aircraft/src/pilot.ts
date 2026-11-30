import type { Aircraft } from "./aircraft";

type V3 = [number, number, number];
export type PilotSetting = {
    /** lowest height over the ground it dives to (m) */
    floor: number;
    /** fires when the target is inside this cone (rad) and nearer than `reach` m */
    cone: number;
    reach: number;
    /** how hard it pulls (0..1 of full stick) */
    pull: number;
};

/**
 * A bot pilot: flies an `Aircraft` at a target (bank to turn, pull the nose on, lead the shot a little), keeps off the
 * ground, full throttle. Read `trigger` (fire the guns). Headless: give it the target and the ground each step.
 */
export class Pilot {
    readonly s: PilotSetting;
    trigger = false;
    /** the angle between the nose and the aim point (rad) */
    off = Math.PI;
    constructor(readonly air: Aircraft, setting: Partial<PilotSetting> = {}) {
        this.s = { floor: 150, cone: .05, reach: 700, pull: .9, ...setting };
    }

    /** one step: `target` world position (+ velocity for the lead), `ground` height under the plane */
    fly(target: V3 | undefined, velocity: V3 = [0, 0, 0], ground = 0) {
        const v = this.air.vehicle, b = v.body, p = b.position, ctl = this.air.controls;
        if (!this.air.running) this.air.engine(true);
        ctl.throttle = 1; ctl.flaps = 0; ctl.yaw = 0;
        const dir = (x: number, y: number, z: number) => { const o = v.toWorld([x, y, z], undefined, 0); return [o[0], o[1], o[2]] as V3; };
        const fwd = dir(0, 0, -1), up = dir(0, 1, 0), right = dir(1, 0, 0);
        const high = p.y - ground;
        let to: V3;
        if (!target) to = [fwd[0], 0, fwd[2]];
        else {
            const d = Math.hypot(target[0] - p.x, target[1] - p.y, target[2] - p.z), t = d / 850;
            to = [target[0] + velocity[0] * t - p.x, target[1] + velocity[1] * t - p.y, target[2] + velocity[2] * t - p.z];
            this.off = Math.acos(Math.max(-1, Math.min(1, (to[0] * fwd[0] + to[1] * fwd[1] + to[2] * fwd[2]) / (Math.hypot(...to) || 1))));
            this.trigger = this.off < this.s.cone && d < this.s.reach && high > 30;
        }
        // too low / diving at the ground: climb out first
        const sink = b.velocity.y < 0 ? b.velocity.y * b.velocity.y * .12 + -b.velocity.y * 2 : 0;
        if (high < this.s.floor + sink) {
            // wings level (right wing's height to 0, upright), then full back stick
            this.trigger = false;
            ctl.roll = Math.max(-1, Math.min(1, (up[1] < 0 ? Math.sign(right[1] || 1) : right[1]) * 4));
            ctl.pitch = up[1] > .5 ? 1 : .2;
            return;
        }
        const n = Math.hypot(...to) || 1, x = (to[0] * right[0] + to[1] * right[1] + to[2] * right[2]) / n;
        const y = (to[0] * up[0] + to[1] * up[1] + to[2] * up[2]) / n, z = (to[0] * fwd[0] + to[1] * fwd[1] + to[2] * fwd[2]) / n;
        // bank so the target sits "up" (lift turns us onto it), then pull; near the nose: small fixes only
        const bank = Math.atan2(x, Math.max(.05, y + (z > .95 ? .5 : 0)));
        const clamp = (a: number) => Math.max(-1, Math.min(1, a));
        ctl.roll = clamp(bank * 2.5);
        ctl.pitch = clamp(Math.atan2(y, Math.max(.05, z)) * 3) * this.s.pull * (Math.abs(bank) < .8 ? 1 : .4);
        // upside down near the ground: roll level, no pull
        if (up[1] < 0 && high < this.s.floor * 2) { ctl.roll = clamp(right[1] * -3); ctl.pitch = 0; }
    }
}
