import { Quaternion } from "@papit/quaternion";
import type { BodyArm, SkinLike } from "./body-arms";

/**
 * Hand poses as clips on the body rig (owner poses them in `characters/base/model.blend`): one clip `hand.<pose>`
 * per pose, frame 0 used, both hands posed; a bone mask picks one hand's fingers. Without the clip the caller falls
 * back to the finger IK curl (`grip`).
 */
export type HandPoseName = "grip-pistol" | "grip-wrist" | "grip-fore" | "mag" | "flat" | "open" | "trigger";
export const HAND_POSES: HandPoseName[] = ["grip-pistol", "grip-wrist", "grip-fore", "mag", "flat", "open", "trigger"];

type Channel = { node: number; path: string; values: ArrayLike<number> };
type Clip = { channels: Channel[] };
export type PoseSource = { animation(name: string): Clip | undefined; gltf: { nodes: { name?: string }[] } };

/** per clip, per bone name: its frame 0 rotation */
const cache = new WeakMap<Clip, Map<string, Quaternion>>();

function rotations(src: PoseSource, clip: Clip) {
    let m = cache.get(clip);
    if (m) return m;
    m = new Map();
    for (const c of clip.channels)
    {
        const name = src.gltf.nodes[c.node]?.name;
        if (c.path !== "rotation" || !name) continue;
        const v = c.values;
        m.set(name, new Quaternion(v[0], v[1], v[2], v[3]));
    }
    cache.set(clip, m);
    return m;
}

/** the arm's finger bones (each finger's IK chain of 3) */
function fingerBones(skin: SkinLike, arm: BodyArm) {
    const out: SkinLike["bones"] = [];
    for (const f of arm.fingers)
    {
        let b = skin.armature.find(f.ik) ?? null;
        for (let i = 0; i < 3 && b; i++, b = b.parent) out.push(b);
    }
    return out;
}

/**
 * Puts `pose` on one hand's fingers (`weight` 0..1 blends from what they have), finger IK off.
 * False when the body has no such clip (use `grip` then). Call `skin.update()` after.
 */
export function handPose(src: PoseSource | undefined, skin: SkinLike, arm: BodyArm, pose: HandPoseName, weight = 1): boolean {
    const clip = src?.animation(`hand.${pose}`);
    if (!clip) return false;
    const rot = rotations(src!, clip);
    for (const f of arm.fingers) skin.setIK(f.ik, 0);
    for (const b of fingerBones(skin, arm))
    {
        const q = rot.get(b.name);
        if (!q) continue;
        if (weight >= 1) b.rotation.set(q); else b.rotation.slerp(q, weight);
    }
    return true;
}
