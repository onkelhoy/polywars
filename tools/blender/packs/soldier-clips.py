"""Soldier clips on the base rig, made from its own idle / walk / run (rough first pass, the owner refines):
rifle-walk, rifle-run, crouch-idle, crouch-walk, aim-stand, aim-crouch, turn-left, turn-right, hit-react,
death-back, death-front, limp-walk.

  blender -b assets/models/characters/<slug>/model.blend -P tools/blender/packs/soldier-clips.py -- [--export] [--save <out.blend>]

Runs on any blend with the base rig (`rig`: hips, head, hand.*, foot.ik.*, knee.pole.* under root). Never saves the
blend it opened: `--export` writes <slug>/model.glb (+ rig.json) through tools/blender/export.py with --bake,
`--save` writes a copy (e.g. to look at the clips in Blender). Armature space: +Z up, -Y forward, +X left.
"""
import bpy, math, os, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "lib"))
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from mathutils import Matrix, Vector
import pw

arm = bpy.data.objects["rig"]
ad = arm.animation_data_create()
scene = bpy.context.scene
# bones placed in armature space (children of root, no constraints); the rest copy their local keys
UPPER = ["hips", "head", "hand.L", "hand.R"]
FREE = UPPER + ["foot.ik.L", "foot.ik.R", "knee.pole.L", "knee.pole.R"]
FREE = [n for n in FREE if n in arm.pose.bones]


def sample(action):
    """per frame: local basis of every bone + armature space matrix of the free bones"""
    for t in ad.nla_tracks:
        t.mute = True
    ad.action = action
    if action.slots:
        ad.action_slot = action.slots[0]
    a, b = (int(round(f)) for f in action.frame_range)
    out = []
    for f in range(a, b + 1):
        scene.frame_set(f)
        out.append(({pb.name: pb.matrix_basis.copy() for pb in arm.pose.bones}, {n: arm.pose.bones[n].matrix.copy() for n in FREE}))
    return out


def ease(t):
    t = max(0.0, min(1.0, t))
    return t * t * (3 - 2 * t)


def about(pivot, axis, angle):
    p = Vector(pivot)
    return Matrix.Translation(p) @ Matrix.Rotation(angle, 4, axis) @ Matrix.Translation(-p)


def make(name, frames, edit):
    """a new action `name` from sampled `frames`, `edit(i, n, mats)` changes the free bones' armature matrices"""
    old = bpy.data.actions.get(name)
    if old:
        bpy.data.actions.remove(old)
    act = bpy.data.actions.new(name)
    ad.action = act
    n = len(frames)
    for i, (basis, mats) in enumerate(frames):
        mats = {k: v.copy() for k, v in mats.items()}
        edit(i, n, mats)
        for pb in arm.pose.bones:
            pb.rotation_mode = "QUATERNION"
            pb.matrix_basis = basis[pb.name]
        bpy.context.view_layer.update()
        for k in FREE:
            arm.pose.bones[k].matrix = mats[k]
        bpy.context.view_layer.update()
        for pb in arm.pose.bones:
            for path in ("location", "rotation_quaternion", "scale"):
                pb.keyframe_insert(path, frame=i, group=pb.name)
    track = ad.nla_tracks.new()
    track.name = name
    track.strips.new(name, 0, act)
    ad.action = None
    print("clip", name, n, "frames")
    return act


def hold(frames, i, count):
    """the first frame repeated `count` times (a still start for one-shot clips)"""
    return [frames[i]] * count


def body(mats, m, names=UPPER):
    for k in names:
        if k in mats:
            mats[k] = m @ mats[k]


def hip(mats):
    return mats["hips"].translation.copy()


X, Z = Vector((1, 0, 0)), Vector((0, 0, 1))
idle, walk, run = (bpy.data.actions[n] for n in ("idle", "walk", "run"))
I, W, R = sample(idle), sample(walk), sample(run)


def lean(angle, drop=0.0, back=0.0):
    def edit(i, n, mats):
        body(mats, Matrix.Translation((0, back, -drop)))
        body(mats, about(hip(mats), X, math.radians(angle)))
    return edit


def crouch(lift=1.0, angle=18):
    def edit(i, n, mats):
        body(mats, Matrix.Translation((0, 0.12, -0.42)))
        body(mats, about(hip(mats), X, math.radians(angle)))
        body(mats, Matrix.Translation((0, 0, -0.02)), ["knee.pole.L", "knee.pole.R"])
        for s in ("L", "R"):
            k = f"foot.ik.{s}"
            if k in mats:
                t = mats[k].translation
                rest = arm.data.bones[k].head_local
                mats[k].translation = Vector((t.x, rest.y + (t.y - rest.y) * 0.75, rest.z + (t.z - rest.z) * lift))
    return edit


def lerp_m(a, b, t):
    la, ra, sa = a.decompose()
    lb, rb, sb = b.decompose()
    return Matrix.LocRotScale(la.lerp(lb, t), ra.slerp(rb, t), sa.lerp(sb, t))


def damp(src, keep):
    first = src[0][1]
    return [(basis, {k: lerp_m(first[k], m, keep) for k, m in mats.items()}) for basis, mats in src]


def turn(sign):
    """small steps in place (the code turns the body): each foot lifts and swings ~20 degrees, then back"""
    def edit(i, n, mats):
        t = i / (n - 1)
        for s, start in (("L" if sign > 0 else "R", 0.0), ("R" if sign > 0 else "L", 0.5)):
            k = f"foot.ik.{s}"
            if k not in mats:
                continue
            u = max(0.0, min(1.0, (t - start) * 2))
            up = math.sin(u * math.pi)
            p = mats[k].translation.copy()
            mats[k] = Matrix.Translation((0, 0, 0.09 * up)) @ about(p, Z, sign * math.radians(20) * up) @ mats[k]
        body(mats, about(hip(mats), Z, sign * math.radians(8) * math.sin(t * math.pi)))
    return edit


def hit(i, n, mats):
    t = i / (n - 1)
    k = math.sin(min(1.0, t * 3) * math.pi / 2) * (1 - ease((t - 0.25) / 0.75))
    body(mats, about(hip(mats), X, -math.radians(18) * k))
    body(mats, about(hip(mats), Z, math.radians(12) * k))
    body(mats, Matrix.Translation((0, 0.05 * k, -0.04 * k)))


def death(front):
    def edit(i, n, mats):
        t = i / (n - 1)
        knees = ease(t / 0.4)
        fall = ease((t - 0.3) / 0.6)
        drop = 0.55 * knees + (0.25 if front else 0.62) * fall
        body(mats, Matrix.Translation((0, (-0.1 if front else 0.15) * knees, -drop)))
        body(mats, about(hip(mats), X, math.radians(85 if front else -85) * fall))
        if not front:
            # legs fold forward under the falling body
            for s in ("L", "R"):
                k = f"foot.ik.{s}"
                if k in mats:
                    mats[k] = Matrix.Translation((0, -0.35 * fall, 0)) @ mats[k]
        body(mats, Matrix.Translation((0, -0.4 * knees, -0.3 * knees)), ["knee.pole.L", "knee.pole.R"])
    return edit


def limp(i, n, mats):
    """the right leg short: its step half as long, the hips dip when it takes the weight"""
    t = i / (n - 1)
    k = "foot.ik.R"
    if k in mats:
        rest = arm.data.bones[k].head_local
        p = mats[k].translation
        mats[k].translation = Vector((p.x, rest.y + (p.y - rest.y) * 0.5, rest.z + (p.z - rest.z) * 0.6))
    body(mats, Matrix.Translation((0, 0, -0.05 * max(0.0, math.sin(t * math.pi * 2)))))
    body(mats, about(hip(mats), X, math.radians(6)))


make("rifle-walk", W, lean(8, 0.03))
make("rifle-run", R, lean(15, 0.06))
make("crouch-idle", I, crouch())
make("crouch-walk", W, crouch(0.6, 22))
make("aim-stand", damp(I, 0.3), lean(4))
make("aim-crouch", damp(I, 0.3), crouch())
make("turn-left", hold(I, 0, 18), turn(1))
make("turn-right", hold(I, 0, 18), turn(-1))
make("hit-react", hold(I, 0, 14), hit)
make("death-back", hold(I, 0, 40), death(False))
make("death-front", hold(I, 0, 40), death(True))
make("limp-walk", W, limp)
scene.frame_set(0)

args = pw.args()
if "--save" in args:
    out = args[args.index("--save") + 1]
    bpy.ops.wm.save_as_mainfile(filepath=os.path.abspath(out), copy=True)
    print("saved copy", out)
if "--export" in args:
    import export
    export.export(os.path.splitext(bpy.data.filepath)[0] + ".glb", True)
