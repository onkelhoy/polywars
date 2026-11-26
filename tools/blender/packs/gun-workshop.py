"""Gun workshop: every gun in one .blend, to see / tweak all of them in one place.
One collection per gun `<id>`: the gun's own objects from <id>/model.blend (mesh, rig `<id>.rig`, empties, parts),
its actions renamed `<id>.<clip>` (fire -> shoot), and `<id>.hands` = the base character rig (+ mannequin `<id>.hands.body`),
placed so its right hand sits on the gun's `grip` point. Guns in a row along X.
Never touches the per gun blends.

  Blender -b --factory-startup -P tools/blender/packs/gun-workshop.py   -> assets/models/weapons/guns/guns.workshop.blend
"""
import bpy, os, json, glob
from mathutils import Vector

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, "..", "..", ".."))
GUNS = os.path.join(ROOT, "assets", "models", "weapons", "guns")
BASE = os.path.join(ROOT, "assets", "models", "characters", "base", "model.blend")
OUT = os.path.join(GUNS, "guns.workshop.blend")
RENAME = {"fire": "shoot"}
GAP = 2.5

bpy.ops.wm.read_homefile(use_empty=True)
scene = bpy.context.scene
scene.render.fps = 24
bpy.ops.wm.save_as_mainfile(filepath=OUT)


def append(path):
    """All objects + actions of a blend, made local. Returns (objects, actions)."""
    with bpy.data.libraries.load(path, link=False) as (src, dst):
        dst.objects = list(src.objects)
        dst.actions = list(src.actions)
    objs = [o for o in dst.objects if o]
    bpy.ops.object.select_all(action="DESELECT") if bpy.context.view_layer.objects else None
    return objs, [a for a in dst.actions if a]


def gltf_to_blender(p):
    return Vector((p[0], -p[2], p[1]))


x = 0.0
report = []
for folder in sorted(d for d in glob.glob(os.path.join(GUNS, "*")) if os.path.isdir(d)):
    gid = os.path.basename(folder)
    blend = os.path.join(folder, "model.blend")
    if not os.path.exists(blend): continue
    col = bpy.data.collections.new(gid)
    col["x"] = x  # export moves the gun back by this
    scene.collection.children.link(col)
    objs, acts = append(blend)
    for o in objs:
        col.objects.link(o)
        if o.instance_type == "COLLECTION" and o.instance_collection and o.instance_collection.library:
            o.instance_collection.make_local()
    rig = next((o for o in objs if o.type == "ARMATURE"), None)
    if rig:
        rig.name = gid + ".rig"; rig.data.name = gid + ".rig"
    for a in acts:
        clip = a.name.split(".0")[0] if a.name[-4:-3] == "." and a.name[-3:].isdigit() else a.name
        a.name = gid + "." + RENAME.get(clip, clip)
        a.use_fake_user = True
    # move the gun's top level objects into the row
    off = Vector((x, 0, 0))
    for o in objs:
        if not o.parent: o.location += off
    # hands: base rig, right hand on the grip
    hobjs, hacts = append(BASE)
    for a in hacts: bpy.data.actions.remove(a)
    hrig = next(o for o in hobjs if o.type == "ARMATURE")
    for o in hobjs:
        col.objects.link(o)
        if o.type == "ARMATURE":
            o.name = gid + ".hands"; o.data.name = gid + ".hands"
            if o.animation_data: o.animation_data.action = None
        else:
            o.name = gid + ".hands.body"
    grip = Vector((0, 0, 0))
    wf = os.path.join(folder, "weapon.json")
    if os.path.exists(wf):
        pts = json.load(open(wf)).get("points") or {}
        if "grip" in pts: grip = gltf_to_blender(pts["grip"])
    hand = hrig.matrix_world @ hrig.data.bones["hand.R"].head_local
    hrig.location += off + grip - hand
    report.append(f"{gid}: rig={'yes' if rig else 'no'} clips={[a.name.split('.', 1)[1] for a in acts]}")
    x += GAP

# parts the older guns link (gun / mag / round blends): local copies, so the workshop stands alone
for coll in (bpy.data.collections, bpy.data.objects, bpy.data.meshes, bpy.data.materials):
    for idb in list(coll):
        if idb.library: idb.make_local()
for lib in list(bpy.data.libraries): bpy.data.libraries.remove(lib)
# instancing empties (gun / mag / round) -> real objects in the gun's collection, same parent + bone
bpy.context.view_layer.update()
insts = set()
for e in [o for o in bpy.data.objects if o.type == "EMPTY" and o.instance_type == "COLLECTION" and o.instance_collection]:
    col = e.users_collection[0]
    for src in e.instance_collection.objects:
        o = src.copy(); o.data = src.data.copy()
        col.objects.link(o)
        o.parent = e.parent; o.parent_type = e.parent_type; o.parent_bone = e.parent_bone
        o.matrix_world = e.matrix_world @ src.matrix_world
        o.name = e.name
    insts.add(e.instance_collection)
    bpy.data.objects.remove(e)
for inst in insts:
    for o in list(inst.objects): bpy.data.objects.remove(o)
    bpy.data.collections.remove(inst)
for m in list(bpy.data.meshes):
    if m.users == 0: bpy.data.meshes.remove(m)
bpy.ops.wm.save_as_mainfile(filepath=OUT)
print("\n".join(report))
print("WROTE", OUT)
