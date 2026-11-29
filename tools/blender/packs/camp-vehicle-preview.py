"""camp.blend: each asset empty (`asset` property, e.g. vehicles/ww2-tank/model) shows its real model.
Imports assets/models/<asset>.glb once into a collection kept out of the scene ("preview <asset>"),
sets it as the empty's collection instance. Saves the .blend (back it up first).
  blender -b --disable-autoexec ~/Developer/3d/shooting-range/camp.blend -P tools/blender/packs/camp-vehicle-preview.py
"""
import bpy, os
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))))
cache = {}

def preview(asset):
    if asset in cache:
        return cache[asset]
    name = "preview " + asset
    col = bpy.data.collections.get(name)
    if col is None:
        path = os.path.join(ROOT, "assets", "models", asset + ".glb")
        if not os.path.exists(path):
            print("missing", path); cache[asset] = None; return None
        before = set(bpy.data.objects)
        bpy.ops.import_scene.gltf(filepath=path)
        new = [o for o in bpy.data.objects if o not in before]
        col = bpy.data.collections.new(name)
        for o in new:
            for c in list(o.users_collection):
                c.objects.unlink(o)
            col.objects.link(o)
    cache[asset] = col
    return col

for o in bpy.context.scene.objects:
    if o.type == "EMPTY" and o.get("asset"):
        col = preview(o["asset"])
        if col:
            o.instance_type = "COLLECTION"
            o.instance_collection = col
            o.empty_display_size = .3
            print("preview", o.name, "->", col.name)
bpy.ops.wm.save_mainfile()
