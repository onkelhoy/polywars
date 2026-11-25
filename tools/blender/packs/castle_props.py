"""Castle extras, low poly, flat colours: cannon, stable, hall, market tent.

  blender -b -P tools/blender/packs/castle_props.py

Writes assets/models/buildings/castle/<Name>.blend + .glb. Metres, front faces Blender -Y (glTF +Z), origin on the ground centre.
Rough stand-ins: the owner replaces them by editing the .blend and re-exporting.
"""
import bpy, bmesh, math, os

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "../../../assets/models/buildings/castle"))
MATS = {}


def mat(name, rgb, rough=.9):
    if name not in MATS:
        m = bpy.data.materials.new(name)
        m.use_nodes = True
        b = m.node_tree.nodes["Principled BSDF"]
        b.inputs["Base Color"].default_value = (*rgb, 1)
        b.inputs["Roughness"].default_value = rough
        MATS[name] = m
    return MATS[name]


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    MATS.clear()


def box(name, size, loc, m, rot=(0, 0, 0)):
    bpy.ops.mesh.primitive_cube_add(size=1, location=loc, rotation=rot)
    o = bpy.context.object
    o.name = name
    o.scale = size
    o.data.materials.append(m)
    return o


def cyl(name, r, depth, loc, m, rot=(0, 0, 0), verts=12):
    bpy.ops.mesh.primitive_cylinder_add(vertices=verts, radius=r, depth=depth, location=loc, rotation=rot)
    o = bpy.context.object
    o.name = name
    o.data.materials.append(m)
    return o


def prism(name, w, d, h, z, m):
    """gable roof: ridge along x, w along x, d along y, from z up h"""
    bm = bmesh.new()
    v = [bm.verts.new(p) for p in [(-w / 2, -d / 2, z), (w / 2, -d / 2, z), (w / 2, d / 2, z), (-w / 2, d / 2, z), (-w / 2, 0, z + h), (w / 2, 0, z + h)]]
    for f in [(0, 1, 5, 4), (2, 3, 4, 5), (0, 4, 3), (1, 2, 5), (0, 3, 2, 1)]:
        bm.faces.new([v[i] for i in f])
    me = bpy.data.meshes.new(name)
    bm.normal_update()
    bm.to_mesh(me)
    o = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(o)
    o.data.materials.append(m)
    return o


def arch(name, w, h, loc, m, depth=.15):
    """door: box + half cylinder top, facing -Y"""
    x, y, z = loc
    a = box(name, (w, depth, h - w / 2), (x, y, z + (h - w / 2) / 2), m)
    b = cyl(name + "_top", w / 2, depth, (x, y, z + h - w / 2), m, rot=(math.pi / 2, 0, 0), verts=12)
    return [a, b]


def flat_shade():
    for o in bpy.context.scene.objects:
        if o.type == "MESH":
            for p in o.data.polygons:
                p.use_smooth = False


def save(name):
    flat_shade()
    bpy.ops.object.select_all(action="SELECT")
    bpy.context.view_layer.objects.active = bpy.context.scene.objects[0]
    bpy.ops.object.join()
    bpy.context.object.name = name
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    os.makedirs(ROOT, exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(ROOT, name + ".blend"))
    bpy.ops.export_scene.gltf(filepath=os.path.join(ROOT, name + ".glb"), export_format="GLB", export_yup=True, export_apply=True)


def cannon():
    reset()
    wood, iron = mat("wood", (.36, .22, .12)), mat("iron", (.12, .12, .13), .5)
    # carriage: two cheeks + axle, barrel points -Y (forward)
    for s in (-1, 1):
        box("cheek", (.12, 1.5, .45), (s * .3, .2, .55), wood, rot=(math.radians(-8), 0, 0))
        cyl("wheel", .55, .12, (s * .5, -.1, .55), wood, rot=(0, math.pi / 2, 0), verts=14)
        cyl("hub", .12, .2, (s * .56, -.1, .55), iron, rot=(0, math.pi / 2, 0), verts=8)
    cyl("axle", .07, 1.2, (0, -.1, .55), iron, rot=(0, math.pi / 2, 0), verts=8)
    box("trail", (.4, .5, .1), (0, 1.05, .12), wood)
    # barrel: tapered (cone) + muzzle ring + back knob
    bpy.ops.mesh.primitive_cone_add(vertices=14, radius1=.22, radius2=.16, depth=2.0, location=(0, -.35, .85), rotation=(math.pi / 2, 0, 0))
    o = bpy.context.object
    o.data.materials.append(iron)
    cyl("muzzle", .2, .12, (0, -1.35, .85), iron, rot=(math.pi / 2, 0, 0), verts=14)
    bpy.ops.mesh.primitive_uv_sphere_add(segments=10, ring_count=6, radius=.2, location=(0, .65, .85))
    bpy.context.object.data.materials.append(iron)
    save("Cannon")


def stable():
    reset()
    brick, trim, roof, door = mat("brick", (.62, .27, .2)), mat("trim", (.86, .8, .7)), mat("roof", (.28, .3, .34)), mat("door", (.35, .2, .1))
    W, D, H = 16, 6, 3.6
    box("walls", (W, D, H), (0, 0, H / 2), brick)
    box("plinth", (W + .2, D + .2, .5), (0, 0, .25), trim)
    box("band", (W + .1, D + .1, .2), (0, 0, H - .1), trim)
    prism("roof", W + .6, D + .8, 2.6, H, roof)
    # gable ends in brick
    for s in (-1, 1):
        bm_end = prism("gable", .1, D, 2.4, H, brick)
        bm_end.location.x = s * W / 2
    # arched doors along the front (-Y), round windows above, pilasters between
    for i in range(5):
        x = -W / 2 + (i + .5) * W / 5
        arch("door", 1.6, 2.6, (x, -D / 2 - .02, .5), door)
        arch("frame", 1.9, 2.8, (x, -D / 2 - .01, .4), trim, depth=.1)
        if i < 4:
            box("pilaster", (.35, .15, H), (x + W / 10, -D / 2 - .05, H / 2), brick)
    for i in range(4):
        x = -W / 2 + (i + .5) * W / 4
        arch("window", .8, 1.2, (x, D / 2 + .02, 1.6), door)
    box("chimney", (.6, .6, 2.2), (W / 2 - 2, .8, H + 2.2), brick)
    box("chimney2", (.6, .6, 2.2), (-W / 2 + 2, .8, H + 2.2), brick)
    save("Stable")


def hall():
    reset()
    stone, roof, dark, trim = mat("stone", (.78, .76, .72)), mat("slate", (.22, .27, .38)), mat("dark", (.12, .12, .15)), mat("trim", (.62, .58, .52))
    W, D, H = 14, 9, 9
    box("walls", (W, D, H), (0, 0, H / 2), stone)
    box("plinth", (W + .3, D + .3, .8), (0, 0, .4), trim)
    box("cornice", (W + .3, D + .3, .3), (0, 0, H), trim)
    prism("roof", W + .4, D + .6, 6.5, H + .15, roof)
    # dormers on the front slope
    for x in (-4, 0, 4):
        box("dormer", (1.2, 1.4, 1.6), (x, -D / 4 - .3, H + 1.6), stone)
        prism("dormer_roof", 1.4, 1.6, .9, H + 2.4, roof).location = (x, -D / 4 - .3, 0)
        box("dormer_win", (.6, .05, .9), (x, -D / 4 - 1.02, H + 1.6), dark)
    # windows: two rows all round
    for row, z in enumerate((3.2, 6.6)):
        for i in range(6):
            x = -W / 2 + (i + .5) * W / 6
            if row == 0 and i in (2, 3):
                continue
            for y in (-D / 2 - .02, D / 2 + .02):
                arch("win", .9, 1.8, (x, y, z - .9), dark, depth=.06)
    # main door + steps
    arch("door", 2.2, 3.6, (0, -D / 2 - .03, .8), dark)
    arch("door_frame", 2.8, 4.1, (0, -D / 2 - .02, .8), trim, depth=.08)
    box("steps", (4, 1.4, .8), (0, -D / 2 - .7, .4), trim)
    for x in (-W / 2 + 3, W / 2 - 3):
        box("chimney", (.8, .8, 3), (x, 1.5, H + 4), stone)
    save("Hall")


def tent():
    reset()
    a, b, wood, cloth = mat("stripe_a", (.86, .7, .22)), mat("stripe_b", (.85, .82, .7)), mat("wood", (.42, .28, .15)), mat("table", (.5, .36, .2))
    w, d, h = 3, 2.6, 2.2
    for x in (-w / 2, w / 2):
        for y in (-d / 2, d / 2):
            cyl("pole", .05, h, (x, y, h / 2), wood, verts=6)
    # pyramid canopy: 8 triangles in two colours
    bm = bmesh.new()
    top = (0, 0, h + 1.3)
    ring = [(-w / 2 - .2, -d / 2 - .2), (0, -d / 2 - .2), (w / 2 + .2, -d / 2 - .2), (w / 2 + .2, 0), (w / 2 + .2, d / 2 + .2), (0, d / 2 + .2), (-w / 2 - .2, d / 2 + .2), (-w / 2 - .2, 0)]
    me = bpy.data.meshes.new("canopy")
    t = bm.verts.new(top)
    vs = [bm.verts.new((x, y, h)) for x, y in ring]
    for i in range(8):
        f = bm.faces.new([vs[i], vs[(i + 1) % 8], t])
        f.material_index = i % 2
    bm.normal_update()
    bm.to_mesh(me)
    o = bpy.data.objects.new("canopy", me)
    bpy.context.scene.collection.objects.link(o)
    o.data.materials.append(a)
    o.data.materials.append(b)
    # valance strips
    for i, (x, y) in enumerate(ring):
        pass
    box("counter", (w - .2, .7, .9), (0, -d / 2 + .5, .45), cloth)
    box("flag_pole", (.04, .04, .8), (0, 0, h + 1.7), wood)
    box("flag", (.4, .02, .25), (.22, 0, h + 1.95), a)
    save("MarketTent")


cannon()
stable()
hall()
tent()
