"""Seeds each gun's `<id>.hands` rig in the workshop with the generated hand paths (`@polywar/gun-hands`), as editable keys:
actions `<id>.hands.reload`, `<id>.hands.reload-empty`, `<id>.hands.cycle` (bolt / lever / pump guns) on the hand IK controls
`hand.L` / `hand.R` (location + rotation) and their custom property `close` (1 grip .. 0 open, -1 flat slap) + `holds`
(0 none, 1 mag, 2 clip, 3 round). The rig is turned to face the muzzle, eye at the hip carry spot.
Existing hand actions are kept (owner edits) unless `--force`. Keys every 3rd frame.

  node tools/weapons/hand-points.mjs --paths /tmp/hand-paths.json
  Blender -b assets/models/weapons/guns/guns.workshop.blend -P tools/blender/packs/gun-hands-seed.py -- /tmp/hand-paths.json [--force] [ids...]
"""
import bpy, sys, json, math
from mathutils import Matrix, Vector

args = sys.argv[sys.argv.index("--") + 1:]
data = json.load(open(args[0]))
force = "--force" in args
only = [a for a in args[1:] if not a.startswith("--")]
STEP = 3
HOLDS = {None: 0, "mag": 1, "clip": 2, "round": 3}
# rest frame of the hand controls in armature space: thumb forward (-Y), palm down (-Z)
T0, P0 = Vector((0, -1, 0)), Vector((0, 0, -1))

def g2b(v): return Vector((v[0], -v[2], v[1]))  # glTF -> blender axes

def frame_matrix(f, t, p):
    m = Matrix.Identity(3)
    for i, c in enumerate((f, t, p)):
        for r in range(3): m[r][i] = c[r]
    return m

done = []
for gid, gun in data.items():
    if only and gid not in only: continue
    col = bpy.data.collections.get(gid)
    rig = bpy.data.objects.get(gid + ".hands")
    if not col or not rig: print("skip", gid); continue
    X = col.get("x", 0)
    gun_world = lambda v: g2b(v) + Vector((X, 0, 0))
    pts = gun["points"]
    # face the muzzle (+Y), the eye where a hip carried gun puts it: grip + (-.15 x, +.2 up, +.3 back) in gun space
    grip = pts.get("grip", [0, 0, 0])
    eye = gun_world([grip[0] - .15, grip[1] + .2, grip[2] + .3])
    rig.rotation_mode = "XYZ"; rig.rotation_euler = (0, 0, math.pi)
    rig.location = eye - Vector((0, 0, 1.7))
    bpy.context.view_layer.update()
    inv = rig.matrix_world.inverted()
    inv3 = inv.to_3x3()
    ad = rig.animation_data or rig.animation_data_create()
    for clip, frames in gun["clips"].items():
        name = f"{gid}.hands.{clip}"
        old = bpy.data.actions.get(name)
        if old and not force: continue
        if old: bpy.data.actions.remove(old)
        act = bpy.data.actions.new(name); act.use_fake_user = True
        ad.action = act
        for i in list(range(0, len(frames), STEP)) + ([len(frames) - 1] if (len(frames) - 1) % STEP else []):
            fr = frames[i]
            for h, side in ((0, "R"), (1, "L")):
                pose = fr["hands"][h]
                pb = rig.pose.bones["hand." + side]
                rest = pb.bone.matrix_local
                f0 = rest.to_3x3().col[1].normalized()
                t = (inv3 @ g2b(pose["frame"]["axis"])).normalized()
                p = (inv3 @ g2b(pose["frame"]["palm"])).normalized()
                t = (t - p * t.dot(p)).normalized()
                f = p.cross(t) if side == "R" else t.cross(p)
                R = frame_matrix(f, t, p) @ frame_matrix(f0, T0, P0).transposed()
                at = inv @ gun_world(pose["at"])
                wrist = at - p * (pose["frame"]["radius"] + .012) - f * .075
                m = (R @ rest.to_3x3()).to_4x4(); m.translation = wrist
                pb.rotation_mode = "QUATERNION"
                pb.matrix = m
                pb.keyframe_insert("location", frame=i); pb.keyframe_insert("rotation_quaternion", frame=i)
                pb["close"] = float(pose["close"]); pb.keyframe_insert('["close"]', frame=i)
                pb["holds"] = HOLDS.get(pose.get("holds"), 0); pb.keyframe_insert('["holds"]', frame=i)
                bpy.context.view_layer.update()
        for pb in rig.pose.bones: pb.matrix_basis = Matrix.Identity(4)
        done.append(f"{gid}.{clip}({len(frames)}f)")
    reload = bpy.data.actions.get(f"{gid}.hands.reload")
    if reload: ad.action = reload
bpy.ops.wm.save_mainfile()
print("SEEDED", len(done), " ".join(done[:12]), "...")
