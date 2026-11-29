"""Move the camp's local Alt+D meshes (training-camp.py exports them as props/<mesh>.glb) into camp-props.blend,
so the range links them like every other camp prop (assets/models/props/camp/<name>.glb). Saves both .blends (back up first).
  blender -b --disable-autoexec ~/Developer/3d/shooting-range/camp.blend -P tools/blender/packs/camp-props-move.py
"""
import bpy, os, re, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "lib"))
import pw
LOCAL = os.path.join(pw.ROOT, "packages/games/camp/asset/training-camp/props")
PROPS = os.path.join(os.path.dirname(bpy.data.filepath), "camp-props.blend")
slug = lambda n: re.sub(r"[^a-z0-9]+", "-", n.lower()).strip("-")
keys = {f[:-4] for f in os.listdir(LOCAL) if f.endswith(".glb")}
meshes = {slug(m.name): m.name for m in bpy.data.meshes if not m.library and slug(m.name) in keys}
print("moving", sorted(meshes))
camp = bpy.data.filepath
# 1. camp-props.blend: append the meshes, one top level object each (named after the key = its asset file)
bpy.ops.wm.open_mainfile(filepath=PROPS)
with bpy.data.libraries.load(camp, link=False) as (src, dst):
    dst.meshes = list(meshes.values())
x = max([o.location.x + o.dimensions.x for o in bpy.context.scene.objects if not o.parent] + [0]) + 5
for key, me in zip(meshes, dst.meshes):
    if key in bpy.data.objects:
        continue
    o = bpy.data.objects.new(key, me)
    o.location.x = x; x += max(o.dimensions.x, 2) + 2
    bpy.context.scene.collection.objects.link(o)
bpy.ops.wm.save_mainfile()
# 2. camp.blend: link those objects' meshes, swap every user over, drop the local mesh
bpy.ops.wm.open_mainfile(filepath=camp)
with bpy.data.libraries.load(PROPS, link=True) as (src, dst):
    dst.objects = list(meshes)
for key, o in zip(meshes, dst.objects):
    old = bpy.data.meshes[meshes[key]]
    n = 0
    for u in bpy.data.objects:
        if u.type == "MESH" and u.data == old:
            u.data = o.data; n += 1
    bpy.data.meshes.remove(old)
    print("linked", key, n)
bpy.ops.wm.save_mainfile()
