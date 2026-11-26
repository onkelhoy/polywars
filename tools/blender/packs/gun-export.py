"""Gun export: workshop -> per gun `<id>/model.glb` (gun objects + rig + its clips, no hands) and `<id>/model.hands.json`
(the hand clips: per frame, per hand R then L: [at, thumb axis, palm] in gun model space (glTF axes), close, holds).
Clip names lose the `<id>.` prefix. One gun per open of the workshop (keeps other guns' clips out).

  Blender -b assets/models/weapons/guns/guns.workshop.blend -P tools/blender/packs/gun-export.py [-- <id> ...]
"""
import bpy, os, sys, json, subprocess, re
from mathutils import Vector, Matrix

W = bpy.data.filepath
GUNS = os.path.dirname(W)
args = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
HANDS = [b + s for s in (".L", ".R") for b in ("hand", "thumb.1", "thumb.2", "thumb.3", "index.1", "index.2", "index.3", "fingers.1", "fingers.2", "fingers.3")]

if "--one" not in args:
    ids = args or [c.name for c in bpy.context.scene.collection.children]
    for gid in ids:
        r = subprocess.run([bpy.app.binary_path, "-b", W, "-P", __file__, "--", "--one", gid], capture_output=True, text=True)
        line = [l for l in r.stdout.splitlines() if l.startswith("GUN ")]
        print(line[0] if line else f"FAIL {gid}\n{r.stdout[-1500:]}\n{r.stderr[-1500:]}")
    sys.exit(0)

gid = args[args.index("--one") + 1]
scene = bpy.context.scene
col = bpy.data.collections[gid]
x = col.get("x", 0)
for c in list(scene.collection.children):
    if c != col: scene.collection.children.unlink(c)
objs = list(col.all_objects)
gun = [o for o in objs if ".hands" not in o.name]
hands = next((o for o in objs if o.name == gid + ".hands"), None)
rig = next((o for o in gun if o.type == "ARMATURE"), None)
for o in bpy.data.objects:
    if o not in objs: o.name = "~" + o.name
for o in gun:
    if not o.parent: o.location.x -= x
    base = re.sub(r"\.\d{3}$", "", o.name)
    if base != o.name and not bpy.data.objects.get(base): o.name = base
if hands: hands.location.x -= x
mine = [a for a in bpy.data.actions if a.name.startswith(gid + ".")]
for a in list(bpy.data.actions):
    if a not in mine: bpy.data.actions.remove(a)
for a in mine: a.name = a.name[len(gid) + 1:]

# hand clips: actions on the hands rig are named `<id>.hands.<clip>` -> `hands.<clip>` now
hand_acts = [a for a in mine if a.name.startswith("hands.")]
gun_acts = [a for a in mine if a not in hand_acts]
bpy.context.view_layer.update()

out = {"fps": scene.render.fps, "clips": {}}
if hands and hand_acts:
    hd = hands.animation_data or hands.animation_data_create()
    body = rig.pose.bones.get("body") or rig.pose.bones.get("main") or rig.pose.bones.get("root") if rig else None
    ga = rig.animation_data or rig.animation_data_create() if rig else None
    for a in hand_acts:
        clip = a.name[len("hands."):]
        hd.action = a
        if hd.action_slot is None and a.slots: hd.action_slot = a.slots[0]
        partner = next((g for g in gun_acts if g.name == clip), None)
        if ga and partner:
            ga.action = partner
            if ga.action_slot is None and partner.slots: ga.action_slot = partner.slots[0]
        f0, f1 = int(a.frame_range[0]), int(a.frame_range[1])
        frames = []
        T0, P0 = Vector((0, -1, 0)), Vector((0, 0, -1))
        for f in range(f0, f1 + 1):
            scene.frame_set(f)
            # gun model space = the workshop's world less the gun's row offset (the export moved it back already)
            to_gun = hands.matrix_world
            fr = []
            for side in ("R", "L"):
                pb = hands.pose.bones["hand." + side]
                rest = pb.bone.matrix_local.to_3x3()
                R = pb.matrix.to_3x3() @ rest.inverted()
                t, p = (R @ T0).normalized(), (R @ P0).normalized()
                fdir = (pb.matrix.to_3x3().col[1]).normalized()
                radius = .016
                at = pb.matrix.translation + p * (radius + .012) + fdir * .075
                g = lambda v: [round(v.x, 4), round(v.z, 4), round(-v.y, 4)]
                at_g = to_gun @ at; t_g = to_gun.to_3x3() @ t; p_g = to_gun.to_3x3() @ p
                fr += [g(at_g), g(t_g.normalized()), g(p_g.normalized()), round(float(pb.get("close", 1)), 3), int(pb.get("holds", 0))]
            frames.append(fr)
        out["clips"][clip] = frames
    json.dump(out, open(os.path.join(GUNS, gid, "model.hands.json"), "w"), separators=(",", ":"))

for a in hand_acts: bpy.data.actions.remove(a)
if hands:
    for o in [o for o in objs if ".hands" in o.name]: bpy.data.objects.remove(o)
for a in gun_acts: a.use_fake_user = True
if rig and rig.animation_data:
    rig.animation_data.action = None
    for t in list(rig.animation_data.nla_tracks): rig.animation_data.nla_tracks.remove(t)

bpy.ops.object.select_all(action="DESELECT")
for o in gun: o.select_set(True)
glb = os.path.join(GUNS, gid, "model.glb")
bpy.ops.export_scene.gltf(filepath=glb, export_format="GLB", use_selection=True, export_apply=False,
                          export_animations=True, export_animation_mode="ACTIONS", export_vertex_color="ACTIVE",
                          export_skins=True, export_yup=True)
print(f"GUN {gid}: clips={[a.name for a in gun_acts]} hands={list(out['clips'])}")
