import { Matrix4 } from "@papit/matrix";
import type { Player } from "./player";

type CameraLike = {
    worldMatrix: ArrayLike<number>;
    position: { 0: number; 1: number; 2: number; set(p: number[]): void };
    rotation: { x: number; y: number; set(r: number[]): void };
};

export type ThirdPersonOptions = {
    /** ground height (keeps the camera above it) */
    ground?: (x: number, z: number) => number;
    /** metres behind the eye (default 3) */
    distance?: number;
    /** over the shoulder: metres right (default .4), up (default .3) */
    side?: number;
    up?: number;
};

/**
 * Third person camera: the body and the gun in its hands seen from behind the shoulder. Call `apply(camera)` after
 * the player moved the camera to its eye (it keeps the eye for the player's drawing, then moves the camera back).
 * `orbit(dx, dy)` turns round the body without turning the player.
 */
export class ThirdPerson {
    on = false;
    private turn: [number, number] = [0, 0];

    constructor(readonly player: Player, readonly options: ThirdPersonOptions = {}) { }

    /** the player's camera controller with this on top: `new Camera({ controllers: [third.controller] })` */
    get controller() {
        const inner = this.player.controller;
        return {
            start: inner.start,
            update: (camera: Parameters<typeof inner.update>[0], dt: number) => {
                // hold N to orbit (the mouse turns the camera, not you)
                const input = this.player.input;
                if (this.on && input?.key("n")) { const { dx, dy } = input.consume(); this.orbit(dx, dy); }
                inner.update(camera, dt);
                this.apply(camera as unknown as CameraLike);
            },
            destroy: inner.destroy,
        };
    }

    toggle(on = !this.on) {
        this.on = on;
        this.turn = [0, 0];
        if (!on) this.player.thirdPerson = undefined;
    }

    orbit(dx: number, dy: number) {
        this.turn[0] -= dx * .004;
        this.turn[1] = Math.max(-1.2, Math.min(1.2, this.turn[1] - dy * .004));
    }

    apply(c: CameraLike) {
        if (!this.on) return;
        const o = this.options, dist = o.distance ?? 3, side = o.side ?? .4, up = o.up ?? .3;
        this.player.thirdPerson = Matrix4.create(Array.from(c.worldMatrix));
        const e = [c.position[0], c.position[1], c.position[2]], yaw = c.rotation.y + this.turn[0];
        const pitch = Math.max(-1.3, Math.min(1.3, c.rotation.x * .5 - .25 + this.turn[1]));
        const cp = Math.cos(pitch), d = [-Math.sin(yaw) * cp, Math.sin(pitch), -Math.cos(yaw) * cp];
        const p = [e[0] - d[0] * dist + Math.cos(yaw) * side, e[1] - d[1] * dist + up, e[2] - d[2] * dist - Math.sin(yaw) * side];
        if (o.ground) p[1] = Math.max(p[1], o.ground(p[0], p[2]) + .3);
        c.position.set(p);
        c.rotation.set([pitch, yaw, 0]);
    }
}
