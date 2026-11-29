# Blender -b -P tools/blender/packs/case-gen.py
# Makes simple fired case models for calibers without one: assets/models/weapons/ammo/<id>/case.glb
# (base at z 0, mouth toward -z, like the other cases). Shot shell: brass head + red hull; 20 mm: brass bottleneck.
import bpy, os, math
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "../../.."))
AMMO = os.path.join(ROOT, "assets/models/weapons/ammo")

def mat(name, rgb, metal):
    m = bpy.data.materials.new(name); m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]; b.inputs["Base Color"].default_value = (*rgb, 1); b.inputs["Metallic"].default_value = metal; b.inputs["Roughness"].default_value = .45
    return m

def ring(r, z0, z1, m, n=16):
    bpy.ops.mesh.primitive_cylinder_add(vertices=n, radius=r, depth=abs(z1 - z0), location=(0, 0, (z0 + z1) / 2))
    o = bpy.context.object; o.data.materials.append(m); return o

def build(id, parts):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    brass, hull = mat("brass", (.78, .58, .25), 1), mat("hull", (.55, .08, .06), 0)
    objs = [ring(r, z0, z1, brass if k == "b" else hull) for k, r, z0, z1 in parts]
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs: o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]; bpy.ops.object.join()
    bpy.context.object.name = "case"
    d = os.path.join(AMMO, id); os.makedirs(d, exist_ok=True)
    # Blender z up -> glTF y up: the case's length goes along Blender -y = glTF +z? rotate so the mouth points to glTF -z
    o = bpy.context.object; o.rotation_euler = (math.radians(90), 0, 0); bpy.ops.object.transform_apply(rotation=True)
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(d, "case.blend"))
    bpy.ops.export_scene.gltf(filepath=os.path.join(d, "case.glb"), export_format="GLB")
    print("exported", id)

# metres; z down from the base (Blender z = -glTF z after the turn)
build("12-gauge", [("b", .0112, 0, -.0015), ("b", .0104, -.0015, -.012), ("h", .0102, -.012, -.065)])
build("20x138b", [("b", .0145, 0, -.003), ("b", .014, -.003, -.1), ("b", .0115, -.1, -.11), ("b", .0105, -.11, -.138)])
