import type { Model } from "@polywar/renderer";
import type { GunSpec } from "@polywar/weapons";
import { onGun, scopeOffset, type ScopeData, type WeaponFile } from "@polywar/weapons";
import type { Hold, ScopeMount, Point3 } from "@polywar/viewmodel";

/** a bone's head in model space (rest pose) */
export function bonePoint(model: Model, name: string): Point3 | undefined {
    const bone = model.rig?.armature.find(name);
    if (!bone) return undefined;
    const h = bone.head, m = model.skeletonMatrix;
    return [m[0] * h[0] + m[4] * h[1] + m[8] * h[2] + m[12], m[1] * h[0] + m[5] * h[1] + m[9] * h[2] + m[13], m[2] * h[0] + m[6] * h[1] + m[10] * h[2] + m[14]];
}

/**
 * The top of the gun near a z (model space, the middle few cm in x): the front sight near the muzzle.
 * Skinned guns: the bind pose is the model pose.
 */
export function topNear(model: Model, z: number, reach = .05): number | undefined {
    let top: number | undefined;
    for (const mesh of model.gltf.meshes)
        for (const p of mesh.primitives)
            for (let i = 0; i < p.positions.length; i += 3)
                if (Math.abs(p.positions[i + 2] - z) < reach && Math.abs(p.positions[i]) < .02 && (top === undefined || p.positions[i + 1] > top)) top = p.positions[i + 1];
    return top;
}

/** camera space hip spots and aimed eye distance (to the rear sight) per kind of gun */
const KIND = {
    pistol: { hip: [.17, -.19, -.42] as Point3, eye: .42, weight: .7 },
    smg: { hip: [.15, -.17, -.3] as Point3, eye: .3, weight: 1.1 },
    rifle: { hip: [.14, -.16, -.26] as Point3, eye: .32, weight: 1.4 },
};

/**
 * How a gun from `assets/models/weapons/guns/` is held, from its bones (`trigger`, `muzzle`, `action`):
 * the hand under and behind the trigger, the other on the fore end (long guns) or under the grip (pistols),
 * the sight line along the top of the gun.
 */
export function holdOf(model: Model, spec: GunSpec, weapon?: WeaponFile): Hold {
    if (weapon && spec.kind !== "pistol") { const h = holdFromPoints(weapon, spec); if (h) return h; }
    const trigger = bonePoint(model, "trigger") ?? [0, 0, 0], muzzle = bonePoint(model, "muzzle") ?? [0, 0, -.5];
    const action = bonePoint(model, "action") ?? trigger, top = model.bounds.max[1], k = KIND[spec.kind];
    const grip: Point3 = [trigger[0], trigger[1] - .035, trigger[2] + .03];
    // aimed, the front sight's tip goes on the middle of the view (bullets follow the bore, zeroed)
    const rearZ = spec.kind === "pistol" ? trigger[2] + .02 : action[2];
    const front = topNear(model, muzzle[2] + .03, .04) ?? top;
    return {
        grip, muzzle,
        fore: spec.kind === "pistol" ? [grip[0] - .015, grip[1] - .04, grip[2] + .01] : [muzzle[0], muzzle[1] - .035, trigger[2] + (muzzle[2] - trigger[2]) * .45],
        sight: [0, front, muzzle[2] + .03],
        hip: k.hip, eye: k.eye + rearZ - (muzzle[2] + .03), weight: k.weight,
    };
}

/** the rear sight's aiming point is a little under its top: the notch bottom / the aperture's middle */
const DROP = .004;
/** the eye behind the trigger along the stock (cheek on the comb), m */
const CHEEK = .12;

/**
 * A long gun held by its weapon.json points: the hands on `grip` / `fore`, aimed with the eye on the line from the
 * rear sight (`notch`, else `rear` less a few mm) over the `front` sight tip, `CHEEK` behind the trigger.
 * Undefined when the points are missing (the bones then).
 */
export function holdFromPoints(weapon: WeaponFile, spec: GunSpec): Hold | undefined {
    const p = weapon.points as WeaponFile["points"] & { notch?: Point3; aperture?: Point3 };
    if (!p.rear || !p.front || !p.muzzle) return undefined;
    const k = KIND[spec.kind];
    const trigger = p.trigger ?? p.grip ?? [0, 0, 0];
    // an aperture (peep) sight: the eye looks through the ring's middle (`aperture`), a notch: its bottom
    const sight: Point3 = p.aperture ?? p.notch ?? [p.rear[0], p.rear[1] - DROP, p.rear[2]];
    const eye = Math.max(.07, trigger[2] + CHEEK - sight[2]);
    return {
        grip: p.grip ?? [trigger[0], trigger[1] - .035, trigger[2] + .03],
        fore: p.fore ?? [p.muzzle[0], p.muzzle[1] - .035, trigger[2] + (p.muzzle[2] - trigger[2]) * .45],
        muzzle: p.muzzle, sight, front: p.front,
        hip: k.hip, eye, weight: k.weight,
    };
}

/**
 * A scope from `@polywar/weapons` on a gun: eyepiece / objective in gun space (the rings on the gun's mount),
 * the glass radius a guess from the tube (`lens`).
 */
export function scopeMountFor(weapon: WeaponFile, scope: ScopeData, lens = .018, adjust: Point3 = [0, 0, 0]): ScopeMount & { offset: Point3 } {
    // `adjust`: hand set nudge (weapon.json `mount@<scope>`, m, gun space)
    const o = scopeOffset(weapon, scope), offset: Point3 = [o[0] + adjust[0], o[1] + adjust[1], o[2] + adjust[2]];
    const eyepiece = onGun(scope.points.eyepiece, offset), objective = onGun(scope.points.objective, offset);
    return { eyepiece, objective, length: Math.hypot(objective[0] - eyepiece[0], objective[1] - eyepiece[1], objective[2] - eyepiece[2]), lens, offset };
}

/** where a scope goes on a scoped gun: over the action, a little behind it */
export function scopeMountOf(model: Model): ScopeMount {
    const action = bonePoint(model, "action") ?? [0, 0, 0], top = model.bounds.max[1];
    return { eyepiece: [0, top + .045, action[2] + .13], length: .3, lens: .018 };
}
