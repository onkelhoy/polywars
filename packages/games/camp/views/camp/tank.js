// The tank's gun in the camp: the turret follows the look (slow), left click fires a ~7 kg AP shell (@polywar/ballistics).
// The shot: barrel runs back, the hull rocks, a muzzle blast (@polywar/explosion: flash, smoke, shock) and dust thrown up
// all round. The crew inside only gets a dulled shock (grenades.js `armour`). A hit doesn't explode, but the force
// shatters what it hits: a small blast of chunks + dust at the impact, cars hit get shoved.
import { MeshBuilder, upload } from '@papit/game-mesh';
import { Matrix4 } from '@papit/matrix';
import { Bullets } from '@polywar/ballistics';
import { Turret } from '@polywar/vehicle';

/** a WW2 75 mm gun: shell kg, m/s, drag per metre, reload s; blast kg TNT at the muzzle / the hit */
export const GUN = { shell: 6.8, speed: 790, drag: .00012, reload: 6, muzzle: 1.2, impact: 2.5, recoil: 3 };
/** shell types (R swaps, the next load): AP solid shot punches armour (`pen` mm at the muzzle, `fall` mm lost per
 * 100 m), HE a thin shell with a charge (`charge` kg TNT goes off at the hit) that barely scratches a tank */
export const SHELLS = {
    AP: { name: 'AP', shell: 6.8, speed: 790, drag: .00012, pen: 95, fall: 2.5, impact: 2.5, charge: 0 },
    HE: { name: 'HE', shell: 6.3, speed: 560, drag: .00016, pen: 15, fall: .5, impact: .3, charge: 1.6 },
};
/** a tank's armour in mm by face (local hit normal): front, sides, rear, top / belly */
export const ARMOUR = { front: 76, side: 38, rear: 38, top: 19 };

/** the armour a shell meets: the face's thickness over the cosine of the hit angle (sloped / glancing = thicker) */
export function armourAt(car, dir, normal) {
    const m = car.matrix(new Float32Array(16)), n = [0, 1, 2].map(k => m[k * 4] * normal[0] + m[k * 4 + 1] * normal[1] + m[k * 4 + 2] * normal[2]);
    const a = Math.abs(n[0]), b = Math.abs(n[1]), c = Math.abs(n[2]);
    const face = b > a && b > c ? 'top' : a > c ? 'side' : n[2] < 0 ? 'front' : 'rear';
    const cos = Math.abs(dir[0] * normal[0] + dir[1] * normal[1] + dir[2] * normal[2]);
    // past ~70 degrees it bounces off
    return { face, mm: ARMOUR[face] / Math.max(.34, cos), ricochet: cos < .34 };
}

export function tankGun({ gl, renderer, nades, shots, dust, dev = false, onarmour }) {
    const turrets = new Map();
    const bullets = new Bullets(shots);
    const tracer = upload(gl, new MeshBuilder().box('#ffd27a', { at: [0, 0, 0], scale: [.12, .12, .12] }).build());
    let loading = 0, loaded = SHELLS.AP, next = SHELLS.AP;

    bullets.onhit = (b, hit) => {
        const sh = b.data?.shell ?? SHELLS.AP, car0 = hit.vehicle;
        // a tank: through the armour or not (AP: by thickness + angle; HE: only thin plates)
        if (car0 && onarmour) {
            const v = b.velocity, sp = Math.hypot(v[0], v[1], v[2]) || 1, dir = [v[0] / sp, v[1] / sp, v[2] / sp];
            const flown = Math.hypot(hit.point[0] - b.data.from[0], hit.point[2] - b.data.from[2]);
            const pen = sh.pen - sh.fall * flown / 100, armour = armourAt(car0, dir, hit.normal);
            onarmour?.(car0, { shell: sh.name, pen, ...armour, through: !armour.ricochet && pen > armour.mm });
        }
        // AP: no charge, but the hit packs ~2 MJ: chunks + dust burst out like a blast; HE: its charge goes off
        nades.explosion.explode(hit.point, { power: sh.impact + sh.charge, tag: 'tank', normal: hit.normal, incoming: b.velocity });
        // dev (no explosion fx): just a small puff where it hit
        if (dev) nades.smoke.burst({ layers: [{ count: 10, shape: 'sphere', radius: .3, direction: hit.normal, spread: .6, speed: [1, 3], life: [1, 2], size: [.4, 1], grow: 1.5, drag: 2, lift: .3, colour: [.45, .43, .4], bright: .85, dim: .5 }] }, [...hit.point]);
        const car = hit.vehicle;
        if (car)
        {
            const v = b.velocity, s = GUN.shell * .9;
            car.body.applyImpulse({ x: v[0] * s, y: v[1] * s, z: v[2] * s });
            const w = car.body.angularVelocity;
            w.x += (Math.random() - .5) * .4; w.y += (Math.random() - .5) * .6; w.z += (Math.random() - .5) * .4;
        }
    };

    const turretOf = c => {
        if (!c.spec.turret) return undefined;
        let t = turrets.get(c);
        if (!t) turrets.set(c, t = new Turret(c.car, { elevate: 9, traverse: 20 }));
        return t;
    };

    return {
        turretOf,
        get loading() { return loading; },
        /** the shell in the gun / the next one loaded */
        get shell() { return loaded; },
        get next() { return next; },
        /** R: the next load is the other kind (a full reload if the gun is empty-ish: loading restarts) */
        swap() { next = next === SHELLS.AP ? SHELLS.HE : SHELLS.AP; if (loading > 0) loaded = next; },
        /** aim the driven tank's turret along `look` (world), age the shots */
        update(dt, driven, look) {
            loading = Math.max(0, loading - dt);
            const t = driven && turretOf(driven);
            if (t && look) t.aim(look, dt);
            for (const t of turrets.values()) t.update(dt);
            bullets.update(dt);
        },
        fire(c) {
            const t = turretOf(c);
            if (!t || loading > 0) return false;
            // dev: fire as fast as you click
            loading = dev ? .15 : GUN.reload;
            const from = t.muzzle(), dir = t.direction(), sh = loaded;
            loaded = next;
            bullets.fire({ from: [from[0], from[1], from[2]], direction: [dir[0], dir[1], dir[2]], speed: sh.speed, drag: sh.drag, life: 8, data: { shell: sh, from: [from[0], from[1], from[2]], mass: sh.shell } });
            t.fire();
            // recoil: the shell's momentum plus the gases (x GUN.recoil), through the trunnion: the hull rocks back
            const k = sh.shell * sh.speed * GUN.recoil, g = c.spec.gun.position;
            c.car.kick(g, [-dir[0] * k, -dir[1] * k, -dir[2] * k], .05);
            // dev: no muzzle blast, smoke, shock or dust
            if (dev) return true;
            // muzzle blast just in front of the barrel (flash, smoke, shock wave, sound)
            const at = [from[0] + dir[0] * .6, from[1] + dir[1] * .6, from[2] + dir[2] * .6];
            nades.explosion.explode(at, { power: GUN.muzzle, mark: false, tag: 'cannon', normal: dir });
            // muzzle brake: smoke jets forward and out both sides (a three lobed cloud), grey-brown, hanging a while
            const side = [-dir[2], 0, dir[0]], sl = Math.hypot(side[0], side[2]) || 1;
            side[0] /= sl; side[2] /= sl;
            const jet = (d, speed, count, size) => ({ count, shape: 'sphere', radius: .15, direction: d, spread: .12, speed, life: [2.5, 4.5], size, grow: 2.5, drag: 2.6, lift: .25, swirl: .35, stretch: .05, colour: [.42, .4, .37], bright: .85, dim: .5 });
            const back = .25;
            nades.smoke.burst({ layers: [
                jet([dir[0], dir[1], dir[2]], [14, 30], 26, [.3, 1.5]),
                jet([side[0] - dir[0] * back, .05, side[2] - dir[2] * back], [9, 20], 18, [.25, 1.2]),
                jet([-side[0] - dir[0] * back, .05, -side[2] - dir[2] * back], [9, 20], 18, [.25, 1.2]),
            ] }, [from[0], from[1], from[2]]);
            // the crew feels every shot: a slight shock (blur + dulled ears)
            nades.daze.hit(.18); nades.audio.stun(.12);
            // the blast hits the ground round the tank: a ring of dust thrown out, heaviest under the muzzle
            const p = c.car.body.position;
            for (let i = 0; i < 14; i++)
            {
                const a = i / 14 * Math.PI * 2, r = 3 + Math.random();
                const x = p.x + Math.cos(a) * r, z = p.z + Math.sin(a) * r;
                const out = 4 + Math.random() * 3;
                dust([x, 0, z], [Math.cos(a) * out, .8 + Math.random(), Math.sin(a) * out]);
            }
            for (let i = 0; i < 8; i++)
            {
                const d = 2 + i * 1.2, x = from[0] + dir[0] * d, z = from[2] + dir[2] * d;
                dust([x, 0, z], [dir[0] * 8 + (Math.random() - .5) * 4, 1 + Math.random(), dir[2] * 8 + (Math.random() - .5) * 4]);
            }
            return true;
        },
        /** turret + barrel node moves onto a tank model */
        pose(c, model) {
            const t = turretOf(c);
            if (!t) return;
            model.move(c.spec.turret.node, t.turretMatrix(Matrix4.create()));
            model.move(c.spec.gun.node, t.gunMatrix(Matrix4.create()));
        },
        draw() {
            for (const b of bullets.list)
            {
                const p = b.position;
                renderer.draw(tracer, Matrix4.create([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, p[0], p[1], p[2], 1]));
            }
        },
    };
}
