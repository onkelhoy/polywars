import { Ragdoll, type RagdollOptions, type Vec } from "./ragdoll";

/** the body's points: a stiff torso (4 hips / shoulders + a spine top), head on the neck, two points per leg */
export const QUAD_STICKS = [
    // torso: a braced block (hips + shoulders + the spine top)
    ["lBack", "rBack"], ["lFront", "rFront"], ["lBack", "lFront"], ["rBack", "rFront"], ["lBack", "rFront"], ["rBack", "lFront"],
    ["spine", "lBack"], ["spine", "rBack"], ["spine", "lFront"], ["spine", "rFront"],
    // head on a stiff neck
    ["head", "lFront"], ["head", "rFront"], ["head", "spine"],
    // legs
    ["lFront", "lfKnee"], ["lfKnee", "lfFoot"], ["rFront", "rfKnee"], ["rfKnee", "rfFoot"],
    ["lBack", "lbKnee"], ["lbKnee", "lbFoot"], ["rBack", "rbKnee"], ["rbKnee", "rbFoot"],
] as const;
export type QuadPoint = typeof QUAD_STICKS[number][number];

type M = ArrayLike<number>;
type BoneLike = { name: string; length?: number; worldMatrix: ArrayLike<number>; turn(a: ArrayLike<number>, b: ArrayLike<number>): void; refresh(): void; parent?: BoneLike | null; head: ArrayLike<number>; tail: ArrayLike<number>; pointAt(p: ArrayLike<number>): void; moveTo?(p: ArrayLike<number>): void; update?(): void };
/** what is needed of an armature (`@papit/armature`: `rig.armature` + `rig.bones`) */
export type QuadSkin = { bones: BoneLike[]; update(): unknown };

/** `hoof`: a foot / IK handle bone outside the leg chain (Quaternius rigs hang the hooves on it): moved with the foot */
type Leg = { top: BoneLike; upper?: BoneLike; lower: BoneLike; hoof?: BoneLike; knee: QuadPoint; foot: QuadPoint; side: QuadPoint; kneeLocal?: Vec; footLocal: Vec; footRest: Vec };
const LEGS: [string, string, QuadPoint, QuadPoint, QuadPoint][] = [
    ["Front", "L", "lFront", "lfKnee", "lfFoot"], ["Front", "R", "rFront", "rfKnee", "rfFoot"],
    ["Back", "L", "lBack", "lbKnee", "lbFoot"], ["Back", "R", "rBack", "rbKnee", "rbFoot"],
];

/** the leg bones of a four legged rig by name (Quaternius packs: FrontUpLeg / FrontUpperLeg / FrontLowLeg / FrontLowerLeg, .L / .R) */
function findLeg(bones: BoneLike[], end: string, side: string) {
    const of = (re: RegExp) => bones.find(b => re.test(b.name));
    const lower = of(new RegExp(`^${end}Low(er)?Leg\\.${side}$`, "i"));
    const upper = of(new RegExp(`^${end}Up(per)?Leg\\.${side}$`, "i"));
    const top = of(new RegExp(`^${end}(Shoulder|Leg)\\.${side}$`, "i")) ?? upper;
    // the hoof: FF / FFB (under an IK handle) or a Foot bone; move its top most ancestor outside the chain
    let hoof = of(new RegExp(`^(${end === "Front" ? "FF" : "FFB"}|${end}Foot)\\.${side}$`, "i"));
    while (hoof?.parent && hoof.parent.parent && !/leg|body|root|torso|back|hips|shoulder/i.test(hoof.parent.name)) hoof = hoof.parent;
    return lower && top ? { lower, upper, top, hoof: hoof && !isIn(hoof, lower) ? hoof : undefined } : null;
}

const isIn = (b: BoneLike, chain: BoneLike) => { for (let p: BoneLike | null | undefined = b; p; p = p.parent) if (p === chain) return true; return false; };

/**
 * A four legged body gone limp (any size: a fox to a t-rex). `QuadrupedRagdoll.from(skin, body, skeleton, ground)` starts
 * the points where the posed bones are (world = `body` x `skeleton` x armature); `update(dt)`, then each frame after posing
 * the rest pose `pose(skin)` turns neck + legs to the points and `body` is the draw matrix (torso as one block).
 * Null when the rig has no four legs it can find.
 */
export class QuadrupedRagdoll {
    readonly doll: Ragdoll<QuadPoint>;
    readonly body = new Float64Array(16);
    private torso0: Float64Array;
    private body0: Float64Array;
    private skeleton: Float64Array;

    private constructor(start: Record<QuadPoint, Vec>, body: M, skeleton: M, ground: (x: number, z: number) => number, private legs: Leg[], private neck: BoneLike | undefined, private headLocal: Vec | undefined, options: RagdollOptions) {
        this.doll = new Ragdoll(start, QUAD_STICKS, ground, options);
        this.body0 = Float64Array.from(body);
        this.skeleton = Float64Array.from(skeleton);
        this.torso0 = this.torso(new Float64Array(16));
        this.body.set(this.body0);
    }

    /** `size` (m, body length) scales the point radii */
    static from(skin: QuadSkin, body: M, skeleton: M, ground: (x: number, z: number) => number, size = 1, options: RagdollOptions = {}) {
        const world = mul(body, skeleton);
        const legs: Leg[] = [];
        const start = {} as Record<QuadPoint, Vec>;
        for (const [end, side, top, knee, footName] of LEGS) {
            const l = findLeg(skin.bones, end, side);
            if (!l) return null;
            // the foot: the hoof bone's head when there is one, else as far again as the knee is from the hip
            const up = l.upper ?? l.top;
            const foot: Vec = l.hoof ? [l.hoof.head[0], l.hoof.head[1], l.hoof.head[2]]
                : [l.lower.head[0] * 1.9 - up.head[0] * .9, l.lower.head[1] * 1.9 - up.head[1] * .9, l.lower.head[2] * 1.9 - up.head[2] * .9];
            const kneeLocal = l.upper ? local(l.upper, sub(l.lower.head, l.upper.head)) : undefined;
            const footLocal = local(l.lower, sub(foot, l.lower.head));
            legs.push({ ...l, knee, foot: footName, side: top, kneeLocal, footLocal, footRest: foot });
            start[top] = apply(world, l.top.head);
            start[knee] = apply(world, l.lower.head);
            start[footName] = apply(world, foot);
        }
        const neck = skin.bones.find(b => /^neck1?$/i.test(b.name));
        const head = skin.bones.find(b => /^head$/i.test(b.name));
        const headLocal = neck && head ? local(neck, sub(head.head, neck.head)) : undefined;
        const mid = (a: Vec, b: Vec, c: Vec, d: Vec): Vec => [(a[0] + b[0] + c[0] + d[0]) / 4, (a[1] + b[1] + c[1] + d[1]) / 4, (a[2] + b[2] + c[2] + d[2]) / 4];
        const centre = mid(start.lBack, start.rBack, start.lFront, start.rFront);
        start.spine = [centre[0], centre[1] + size * .2, centre[2]];
        start.head = head ? apply(world, head.head) : [start.lFront[0], start.lFront[1] + size * .2, start.lFront[2]];
        // torso points sit inside the body: their radius is about half its thickness, so it lies on its side, not in the ground
        const r = Math.max(.02, size * .06), t = size * .15;
        const radius: Record<string, number> = { spine: t * 1.1, lBack: t, rBack: t, lFront: t, rFront: t, head: r * 1.5, lfKnee: r * .6, rfKnee: r * .6, lbKnee: r * .6, rbKnee: r * .6, lfFoot: r * .5, rfFoot: r * .5, lbFoot: r * .5, rbFoot: r * .5 };
        return new QuadrupedRagdoll(start, body, skeleton, ground, legs, neck, headLocal, { radius, ...options });
    }

    update(dt: number) { this.doll.update(dt); }
    get resting() { return this.doll.resting; }

    /** turns neck + legs to the points (the skin holds its rest pose) and updates it; `body` is the draw matrix after */
    pose(skin: QuadSkin) {
        const now = this.torso(new Float64Array(16));
        this.body.set(mul(mul(now, invert(this.torso0)), this.body0));
        const toSkin = invert(mul(this.body, this.skeleton));
        const at = (p: QuadPoint) => apply(toSkin, this.doll.at(p));
        // turn a bone so its stored local vector (to the next joint) points at a target (armature space)
        const aim = (b: BoneLike, v: Vec, target: Vec) => {
            const a = world(b, v), t = sub(target, b.head);
            b.turn(a, t);
            b.refresh();
        };
        if (this.neck && this.headLocal) aim(this.neck, this.headLocal, at("head"));
        for (const l of this.legs) {
            if (l.upper && l.kneeLocal) aim(l.upper, l.kneeLocal, at(l.knee));
            aim(l.lower, l.footLocal, at(l.foot));
            // the hoof goes where the leg's end went
            if (l.hoof?.moveTo) {
                const f = world(l.lower, l.footLocal), h = l.hoof.head;
                const nf = [l.lower.head[0] + f[0], l.lower.head[1] + f[1], l.lower.head[2] + f[2]];
                l.hoof.moveTo([h[0] + nf[0] - l.footRest[0], h[1] + nf[1] - l.footRest[1], h[2] + nf[2] - l.footRest[2]]);
                l.hoof.update?.();
            }
        }
        skin.update();
    }

    /** torso frame from the points: at the hips' middle, y up through the spine top, x to the left */
    private torso(out: Float64Array) {
        const d = this.doll, back = d.centre(["lBack", "rBack"]), front = d.centre(["lFront", "rFront"]), s = d.at("spine");
        const c: Vec = [(back[0] + front[0]) / 2, (back[1] + front[1]) / 2, (back[2] + front[2]) / 2];
        const l = d.centre(["lBack", "lFront"]), r = d.centre(["rBack", "rFront"]);
        return frame(out, c, [l[0] - r[0], l[1] - r[1], l[2] - r[2]], [s[0] - c[0], s[1] - c[1], s[2] - c[2]]);
    }
}

function frame(out: Float64Array, at: Vec, x: Vec, up: Vec) {
    let l = Math.hypot(...up) || 1;
    const yx = up[0] / l, yy = up[1] / l, yz = up[2] / l;
    const d = x[0] * yx + x[1] * yy + x[2] * yz;
    let ax = x[0] - yx * d, ay = x[1] - yy * d, az = x[2] - yz * d;
    l = Math.hypot(ax, ay, az);
    if (l < 1e-6) { ax = 1; ay = 0; az = 0; l = 1; }
    ax /= l; ay /= l; az /= l;
    const zx = ay * yz - az * yy, zy = az * yx - ax * yz, zz = ax * yy - ay * yx;
    out.set([ax, ay, az, 0, yx, yy, yz, 0, zx, zy, zz, 0, at[0], at[1], at[2], 1]);
    return out;
}
function apply(m: M, p: ArrayLike<number>): Vec {
    return [m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12], m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13], m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14]];
}
function mul(a: M, b: M) {
    const o = new Float64Array(16);
    for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++)
        o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
    return o;
}
function invert(m: M) {
    const a = m[0], b = m[4], c = m[8], d = m[1], e = m[5], f = m[9], g = m[2], h = m[6], i = m[10];
    const A = e * i - f * h, B = -(d * i - f * g), C = d * h - e * g;
    const det = a * A + b * B + c * C || 1e-12;
    const o = new Float64Array(16);
    o[0] = A / det; o[4] = -(b * i - c * h) / det; o[8] = (b * f - c * e) / det;
    o[1] = B / det; o[5] = (a * i - c * g) / det; o[9] = -(a * f - c * d) / det;
    o[2] = C / det; o[6] = -(a * h - b * g) / det; o[10] = (a * e - b * d) / det;
    const tx = m[12], ty = m[13], tz = m[14];
    o[12] = -(o[0] * tx + o[4] * ty + o[8] * tz);
    o[13] = -(o[1] * tx + o[5] * ty + o[9] * tz);
    o[14] = -(o[2] * tx + o[6] * ty + o[10] * tz);
    o[15] = 1;
    return o;
}

const sub = (a: ArrayLike<number>, b: ArrayLike<number>): Vec => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
/** armature direction -> the bone's own frame (its world matrix's rotation, transposed) */
function local(b: BoneLike, v: Vec): Vec {
    const m = b.worldMatrix;
    return [m[0] * v[0] + m[1] * v[1] + m[2] * v[2], m[4] * v[0] + m[5] * v[1] + m[6] * v[2], m[8] * v[0] + m[9] * v[1] + m[10] * v[2]];
}
/** the bone's own frame -> armature direction */
function world(b: BoneLike, v: Vec): Vec {
    const m = b.worldMatrix;
    return [m[0] * v[0] + m[4] * v[1] + m[8] * v[2], m[1] * v[0] + m[5] * v[1] + m[9] * v[2], m[2] * v[0] + m[6] * v[1] + m[10] * v[2]];
}
