// A soldier drawn (bots, remote players): a skinned character (one model per look, posed per body before drawing),
// its rifle carried at the ready in the body frame, the hands on it by the player's arm IK (@polywar/player
// body-arms): right on the stock's wrist, left on the fore end. Dead: on its back, the rifle on the ground beside.
import { Character } from '@polywar/characters';
import { Model } from '@polywar/renderer';
import { Matrix4 } from '@papit/matrix';
import { Quaternion } from '@papit/quaternion';
import { HumanRagdoll } from '@polywar/ragdoll';
import { bodyArm, holdRotation, reach, grip, release, WRIST_GRIP, FORE_HAND } from '@polywar/player';

// soldier-clips.py names first, the store packs' after
const CLIPS = {
    idle: ['Idle', 'idle'], walk: ['rifle-walk', 'Walking', 'walk'], run: ['rifle-run', 'Run', 'run'],
    crouchIdle: ['crouch-idle'], crouchWalk: ['crouch-walk'], limp: ['limp-walk'], hit: ['hit-react'],
    deathBack: ['death-back'], deathFront: ['death-front'], aim: ['aim-stand'], aimLow: ['aim-crouch'],
};
const CARRY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, .2, 1.28, -.32, 1];
// crouch (no clip in the pack): the legs bent on top of the pose, hip / knee / ankle (radians, round the body's side axis)
const CROUCH = { thigh: -1.45, shin: 2.1, foot: -.75 };
const DROPPED = [0, 1, 0, 0, -1, 0, 0, 0, 0, 0, 1, 0, .6, .04, 0, 1];

export async function soldier(gl, characterUrl, gunId) {
    const look = await Character.load(characterUrl);
    const m = await Model.load(gl, look.model, { skin: look.skin });
    const gun = await Model.load(gl, `/assets/models/weapons/guns/${gunId}/model.glb`).catch(() => undefined);
    const P = (await (await fetch(`/assets/models/weapons/guns/${gunId}/weapon.json`)).json().catch(() => ({}))).points ?? {};
    const carry = Matrix4.create(CARRY);
    // hands: the gun sits fixed in the body frame, so its points in skin space are fixed
    let hands;
    const skin = m.skin;
    if (skin) {
        for (const c of look.base?.controls ?? []) skin.addIK?.(c.bone, c);
        const chain = side => { const n = (look.parts[`arm.${side}`] ?? []).slice(-3); return n.length === 3 && n.every(b => skin.armature.find(b)) ? n : undefined; };
        const r = chain('R'), l = chain('L'), ar = r && bodyArm(skin, r, 'R'), al = l && bodyArm(skin, l, 'L');
        if (ar && al) {
            // body (drawn at the origin facing -z, the model's +z turned round) -> skin space
            const toSkin = Matrix4.rotationY(Math.PI).multiply(m.skeletonMatrix).clone.inverse();
            const at = q => { const v = toSkin.clone.multiply(carry).multiply([q[0], q[1], q[2], 1]); return [v[0], v[1], v[2]]; };
            const gunDir = d => { const a = at([0, 0, 0]), b = at(d); return [b[0] - a[0], b[1] - a[1], b[2] - a[2]]; };
            const bodyDir = d => { const v = toSkin.clone.multiply([d[0], d[1], d[2], 0]); return [v[0], v[1], v[2]]; };
            hands = [
                { arm: ar, at: at(P.grip ?? [0, 0, .28]), rot: holdRotation(ar, gunDir(WRIST_GRIP.axis), gunDir(WRIST_GRIP.palm)), pole: bodyDir([1, -.4, .2]), radius: WRIST_GRIP.radius, trigger: P.trigger && at(P.trigger) },
                { arm: al, at: at(P.fore ?? [0, .02, -.1]), rot: holdRotation(al, gunDir(FORE_HAND.axis), gunDir(FORE_HAND.palm)), pole: bodyDir([-.3, -1, -.2]), radius: FORE_HAND.radius },
            ];
        }
    }
    /** bend the legs (skin space side axis), hips kept: returns how far the feet came up (the body is drawn that much lower) */
    const side = skin && (() => { const l = skin.armature.find('thigh.L'), r = skin.armature.find('thigh.R'); if (!l || !r) return; const d = [l.head[0] - r.head[0], l.head[1] - r.head[1], l.head[2] - r.head[2]], n = Math.hypot(...d); return d.map(x => x / n); })();
    const crouch = () => {
        if (!side) return 0;
        const lowest = () => Math.min(...['foot.L', 'foot.R'].map(n => skin.armature.find(n)?.head[1] ?? Infinity));
        const was = lowest();
        for (const s2 of ['L', 'R']) for (const [part, angle] of Object.entries(CROUCH)) {
            const bone = skin.armature.find(`${part}.${s2}`);
            if (!bone) continue;
            const world = Quaternion.multiplyInto(Quaternion.identity, Quaternion.fromAxisAngle(side, angle), bone.worldRotation);
            Quaternion.multiplyInto(bone.rotation, bone.parent?.worldRotation.clone.conjugate() ?? Quaternion.identity, world);
            bone.update();
        }
        return Math.max(0, lowest() - was);
    };
    /**
     * foot planting: each foot moved by the ground under it (world y - feet y), the body dropped by the lowest; CCD on
     * thigh + shin, the foot keeps its world rotation. Returns the drop (m, world).
     */
    const legs = skin && ['L', 'R'].map(s2 => ['thigh', 'shin', 'foot'].map(n => skin.armature.find(`${n}.${s2}`))).filter(l => l.every(Boolean));
    const turnWorld = (bone, q) => {
        const world = Quaternion.multiplyInto(Quaternion.identity, q, bone.worldRotation);
        Quaternion.multiplyInto(bone.rotation, bone.parent?.worldRotation.clone.conjugate() ?? Quaternion.identity, world);
        bone.update();
    };
    const plant = (toWorld, ground, f) => {
        if (!legs?.length) return 0;
        const scale = m.skeletonMatrix?.[5] ?? 1;
        const dys = legs.map(([, , foot]) => {
            const w = toWorld(foot.head), g = ground(w[0], w[2]);
            return Number.isFinite(g) ? Math.max(-.45, Math.min(.45, g - f[1])) : 0;
        });
        const drop = Math.min(0, ...dys);
        legs.forEach(([thigh, shin, foot], i) => {
            const lift = (dys[i] - drop) / scale;
            if (lift < 1e-3) return;
            const keep = foot.worldRotation.clone;
            const target = [foot.head[0], foot.head[1] + lift, foot.head[2]];
            for (let k = 0; k < 4; k++) for (const b of [shin, thigh]) {
                const a = [foot.head[0] - b.head[0], foot.head[1] - b.head[1], foot.head[2] - b.head[2]];
                const t = [target[0] - b.head[0], target[1] - b.head[1], target[2] - b.head[2]];
                if (Math.hypot(...a) < 1e-4 || Math.hypot(...t) < 1e-4) continue;
                const na = Math.hypot(...a), nt = Math.hypot(...t);
                turnWorld(b, Quaternion.fromTo(a.map(x => x / na), t.map(x => x / nt)));
            }
            Quaternion.multiplyInto(foot.rotation, foot.parent.worldRotation.clone.conjugate(), keep);
            foot.update();
        });
        return -drop;
    };
    const clip = k => CLIPS[k].find(n => m.animation(n));
    const anim = k => { const n = clip(k); return n && m.animation(n); };
    const A = Object.fromEntries(Object.keys(CLIPS).map(k => [k, anim(k)]));
    // stride: metres the body covers in one loop of a clip = 2 x the foot's fore / aft swing (skin space z, scaled)
    const scale = Math.abs(m.skeletonMatrix?.[5] ?? 1) || 1;
    const stride = k => {
        const a = A[k];
        if (!a || !skin) return k === 'run' ? 2.6 : 1.4;
        let lo = Infinity, hi = -Infinity;
        for (let i = 0; i < 32; i++) {
            skin.pose(a, i / 32 * a.duration, true);
            const z = skin.armature.find('foot.L')?.head[2] ?? 0;
            lo = Math.min(lo, z); hi = Math.max(hi, z);
        }
        return Math.max(.6, 2 * (hi - lo) * scale);
    };
    // severed parts: the bones from the cut down drawn at size 0 (lost zone -> first bone hidden)
    const CUT = { armL: 'forearm.L', armR: 'forearm.R', legL: 'shin.L', legR: 'shin.R', footL: 'foot.L', footR: 'foot.R' };
    const under = b => b ? [b, ...b.children.flatMap(under)] : [];
    const cutBones = skin ? Object.fromEntries(Object.entries(CUT).map(([z, n]) => [z, under(skin.armature.find(n)).map(b => skin.bones.indexOf(b)).filter(i => i >= 0)])) : {};
    const hide = lost => {
        if (!skin || !lost) return;
        for (const [z, ids] of Object.entries(cutBones)) if (lost[z]) for (const i of ids) {
            const h = skin.bones[i].head;
            skin.matrices.fill(0, i * 16, i * 16 + 16);
            skin.matrices[i * 16 + 12] = h[0]; skin.matrices[i * 16 + 13] = h[1]; skin.matrices[i * 16 + 14] = h[2]; skin.matrices[i * 16 + 15] = 1;
        }
    };
    // a cut arm hangs: the upper arm swings down from the shoulder (skin space, y up), its IK let go
    const dangle = (side, t) => {
        const b = skin?.armature.find(`upper_arm.${side}`);
        if (!b) return;
        const h = b.head, sw = Math.sin(t * 2.3) * .12;
        b.pointAt([h[0] + sw * .3, h[1] - 1, h[2] + sw]);
    };
    const STRIDE = { walk: stride('walk'), run: stride('run') };
    // gait weights by speed: idle -> walk (0 .. .8 m/s), walk -> run (2 .. 3.8 m/s)
    const weights = speed => { const w = Math.min(1, speed / .8), r = Math.max(0, Math.min(1, (speed - 2) / 1.8)); return { walk: w * (1 - r), run: w * r, idle: 1 - w }; };
    return {
        stride: STRIDE,
        /** advance one body's gait (`g` = { phase, yaw }) by distance moved, not time: phase += speed dt / stride; turning in place takes small steps */
        step(g, speed, yaw, dt) {
            const turnRate = g.yaw === undefined ? 0 : Math.abs(Math.atan2(Math.sin(yaw - g.yaw), Math.cos(yaw - g.yaw))) / Math.max(dt, 1e-3);
            g.yaw = yaw;
            const w = weights(speed), L = STRIDE.walk * (1 - w.run) + STRIDE.run * w.run;
            // in place: a step per ~1.2 rad of turning
            const pace = speed > .15 ? speed / L : turnRate > .8 ? turnRate * .3 / STRIDE.walk : 0;
            g.turning = speed < .3 && turnRate > .8 ? Math.min(1, (g.turning ?? 0) + dt * 4) : Math.max(0, (g.turning ?? 0) - dt * 3);
            g.phase = ((g.phase ?? Math.random()) + pace * dt) % 1;
            g.idle = (g.idle ?? Math.random() * 3) + dt;
            return g;
        },
        /**
         * the body goes limp: a HumanRagdoll from the pose it has now (`o` = the body's draw options; its gait), stored on `o.doll`.
         * push: m/s the whole body gets (the hit's direction / a blast), `at`: 'chest' | 'pelvis' | 'head' | ... gets it double
         */
        /**
         * a limp body that came to rest kneeling / sitting / leaning (head > .5 m up) gets toppled: woken and pushed
         * over (the way the head leans), a few tries. Call every frame after `o.doll.update`; returns true while it works on it
         */
        settle(o, ground, dt) {
            const d = o.doll;
            if (!d || (o.toppled ?? 0) >= 6) return false;
            const h = d.head, up = h[1] - ground(h[0], h[2]);
            if (up < .5) return false;
            o.settleWait = (o.settleWait ?? 0) + dt;
            if (!d.resting && o.settleWait < 2.5) return true;
            o.settleWait = 0; o.toppled = (o.toppled ?? 0) + 1;
            const p = d.doll.at('pelvis');
            let dx = h[0] - p[0], dz = h[2] - p[2], l = Math.hypot(dx, dz);
            if (l < .05) { const a = Math.random() * Math.PI * 2; dx = Math.cos(a); dz = Math.sin(a); l = 1; }
            const k = 1.6 + o.toppled * .5;
            d.doll.wake();
            d.doll.push('head', [dx / l * k, -.5, dz / l * k]);
            if (d.doll.points.chest) d.doll.push('chest', [dx / l * k * .7, -.3, dz / l * k * .7]);
            o.dollAge = Math.min(o.dollAge ?? 0, 15);
            return true;
        },
        fall(o, f, yaw, { push = [0, 0, 0], at = 'chest', ground, cast } = {}) {
            if (!skin) return;
            const g = o.gait ?? {};
            skin.reset();
            const still = o.ducked && A.crouchIdle || A.idle, lying = o.slump === 2 && A.deathBack;
            if (lying) skin.sample(lying, lying.duration - .01, false);
            else if (still) skin.sample(still, g.idle ?? 0, true);
            if (!lying && A.walk && (o.speed ?? 0) > .3) skin.mix(A.walk, (g.phase ?? 0) * A.walk.duration, Math.min(1, o.speed / .8), true);
            if (hands) for (const h of hands) release(skin, h.arm);
            skin.update();
            const c = Math.cos(yaw), s = Math.sin(yaw);
            const body = [-c, 0, s, 0, 0, 1, 0, 0, -s, 0, -c, 0, f[0], f[1], f[2], 1];
            const doll = HumanRagdoll.from(skin, body, m.skeletonMatrix, ground, cast ? { cast } : {});
            doll.doll.moving(push);
            if (doll.doll.points[at]) doll.doll.push(at, push);
            o.doll = doll; o.dollAge = 0;
            return doll;
        },
        /**
         * the rifle as it is carried now (for a loose debris piece when the body dies): world `position` of its centre,
         * `rotation` quaternion, `local` model -> body, `size` (box)
         */
        gunPiece(f, yaw) {
            if (!gun) return;
            const c = Math.cos(yaw), s = Math.sin(yaw);
            const w = Matrix4.create([c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, f[0], f[1], f[2], 1]).multiply(carry);
            const ctr = gun.center, sz = gun.size, v = w.clone.multiply([ctr[0], ctr[1], ctr[2], 1]);
            const ax = k => { const l = Math.hypot(w[k], w[k + 1], w[k + 2]) || 1; return [w[k] / l, w[k + 1] / l, w[k + 2] / l]; };
            return { position: [v[0], v[1], v[2]], rotation: quat(ax(0), ax(4), ax(8)), size: sz,
                local: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -ctr[0], -ctr[1], -ctr[2], 1] };
        },
        /** the rifle by its own world matrix (a loose piece) */
        drawGun(renderer, matrix) { gun?.draw(renderer, Matrix4.create(Array.from(matrix))); },
        /** has the clip (soldier-clips.py) */
        has: k => !!A[k],
        /**
         * feet, yaw (facing -z at 0, the bots' / player's), speed m/s, gait (step), dead / ducked;
         * hurt: s since the last hit (flinch), limp 0..1, died: s since death (fall clip), front: falls forward, aim: 0..1 steady,
         * lost: { armL, legR, footL, ... } severed (hidden from the cut, a cut arm dangles), disarmed: no rifle in the hands (it lies at the feet)
         */
        draw(renderer, f, yaw, { speed = 0, gait, time = 0, dead = false, ducked = false, hurt, limp = 0, died, front = false, aim = 0, lost, disarmed = false, gunOff = false } = {}) {
            const c0 = Math.cos(yaw), s0 = Math.sin(yaw);
            if (skin && arguments[3]?.doll) {
                // limp: the bones follow the ragdoll's points, drawn by its torso; the rifle lies by the right hand
                const doll = arguments[3].doll;
                skin.reset();
                if (A.idle) skin.sample(A.idle, 0, true);
                if (hands) for (const h of hands) release(skin, h.arm);
                skin.update();
                doll.pose(skin);
                hide(lost);
                m.draw(renderer, Matrix4.create(Array.from(doll.body)));
                const h = doll.doll.at('rHand'), gy = arguments[3].ground?.(h[0], h[2]) ?? h[1];
                if (!gunOff) gun?.draw(renderer, Matrix4.create([c0, 0, -s0, 0, 0, 1, 0, 0, s0, 0, c0, 0, h[0], gy, h[2], 1]).multiply(Matrix4.create(DROPPED)));
                return;
            }
            const fall = dead && (front ? A.deathFront : A.deathBack);
            const low = ducked && !dead && A.crouchIdle;
            if (skin && fall) {
                skin.pose(fall, Math.min(died ?? 1e3, fall.duration - .01), false);
            } else if (skin && gait && !dead) {
                // blended: idle by its own clock, walk / run on the shared phase (feet planted)
                const w = weights(speed), turn = (gait.turning ?? 0) * .5;
                w.walk = Math.max(w.walk, turn); w.idle *= 1 - turn;
                const still = low ? (aim > .5 && A.aimLow || A.crouchIdle) : aim > .5 && A.aim || A.idle, step = low ? A.crouchWalk ?? A.walk : A.walk;
                skin.reset();
                if (still) skin.sample(still, gait.idle, true);
                if (step && w.walk > .01) skin.mix(step, gait.phase * step.duration, w.walk / Math.max(1e-3, w.walk + w.idle), true);
                if (A.limp && limp > .01 && w.walk > .01) skin.mix(A.limp, gait.phase * A.limp.duration, Math.min(1, limp) * w.walk / Math.max(1e-3, w.walk + w.idle), true);
                if (A.run && w.run > .01) skin.mix(A.run, gait.phase * A.run.duration, w.run / Math.max(1e-3, w.run + w.walk + w.idle), true);
                if (A.hit && hurt !== undefined && hurt < A.hit.duration) skin.mix(A.hit, hurt, .85 * (1 - hurt / A.hit.duration), false);
                skin.update();
            } else {
                const k = speed < .3 ? 'idle' : speed < 3 ? 'walk' : 'run';
                m.pose(clip(dead ? 'idle' : k), dead ? 0 : time, true);
                skin?.update?.();
            }
            const drop = ducked && !dead && !low ? crouch() * (m.skeletonMatrix?.[5] ?? 1) : 0;
            const free = dead || disarmed;
            if (hands) {
                // hands[0] right, [1] left; a lost arm lets go
                hands.forEach((h, i) => {
                    const side = i ? 'L' : 'R';
                    if (free || lost?.[`arm${side}`]) release(skin, h.arm);
                    else { const wrist = reach(skin, h.arm, h.at, h.rot, h.pole); grip(skin, h.arm, h.radius, h.trigger && { at: h.trigger, wrist, rotation: h.rot }); }
                });
                skin.update();
            }
            if (!dead && lost) { for (const side of ['L', 'R']) if (lost[`arm${side}`]) dangle(side, (gait?.idle ?? 0) + (side === 'L' ? 1 : 0)); skin?.update(); }
            hide(lost);
            const c = Math.cos(yaw), s = Math.sin(yaw), sq = 1;
            // feet on uneven ground (alive, standing, near the eye if given)
            const ground = arguments[3]?.ground, eye = arguments[3]?.eye;
            let sink = 0;
            if (skin && ground && !dead && !ducked && (!eye || Math.hypot(eye[0] - f[0], eye[2] - f[2]) < 40)) {
                const k = m.skeletonMatrix?.[5] ?? 1;
                // skin space -> world: model turned by pi round y, then yaw (as drawn below)
                const toWorld = p => [f[0] + (-c * p[0] - s * p[2]) * k, f[1] + p[1] * k, f[2] + (s * p[0] - c * p[2]) * k];
                sink = plant(toWorld, ground, f);
                skin.update();
            }
            const fy = f[1] - drop - sink;
            // the model faces +z: turned by pi (dead: on its back)
            m.draw(renderer, Matrix4.create(dead && !fall ? [-c, 0, s, 0, s, 0, c, 0, 0, -1, 0, 0, f[0], f[1] + .15, f[2], 1] : [-c, 0, s, 0, 0, sq, 0, 0, -s, 0, -c, 0, f[0], fy, f[2], 1]));
            if (!gunOff) gun?.draw(renderer, Matrix4.create([c, 0, -s, 0, 0, sq, 0, 0, s, 0, c, 0, f[0], free ? f[1] : fy, f[2], 1]).multiply(free ? Matrix4.create(DROPPED) : carry));
        },
    };
}

/** rotation matrix columns (unit x, y, z axes) -> quaternion [x, y, z, w] */
function quat(x, y, z) {
    const t = x[0] + y[1] + z[2];
    if (t > 0) { const s = Math.sqrt(t + 1) * 2; return [(y[2] - z[1]) / s, (z[0] - x[2]) / s, (x[1] - y[0]) / s, s / 4]; }
    if (x[0] > y[1] && x[0] > z[2]) { const s = Math.sqrt(1 + x[0] - y[1] - z[2]) * 2; return [s / 4, (y[0] + x[1]) / s, (z[0] + x[2]) / s, (y[2] - z[1]) / s]; }
    if (y[1] > z[2]) { const s = Math.sqrt(1 + y[1] - x[0] - z[2]) * 2; return [(y[0] + x[1]) / s, s / 4, (z[1] + y[2]) / s, (z[0] - x[2]) / s]; }
    const s = Math.sqrt(1 + z[2] - x[0] - y[1]) * 2; return [(z[0] + x[2]) / s, (z[1] + y[2]) / s, s / 4, (x[1] - y[0]) / s];
}
