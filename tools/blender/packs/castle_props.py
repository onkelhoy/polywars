"""Castle extras, low poly, flat colours: cannon, stable, hall, market tent, church, barracks, guillotine, gravestones.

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
    # origin on the world origin (ground centre)
    bpy.context.scene.cursor.location = (0, 0, 0)
    bpy.ops.object.origin_set(type="ORIGIN_CURSOR")
    os.makedirs(ROOT, exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(ROOT, name + ".blend"))
    bpy.ops.export_scene.gltf(filepath=os.path.join(ROOT, name + ".glb"), export_format="GLB", export_yup=True, export_apply=True)


def cannon():
    """low poly field cannon, barrel points -Y (forward), no shot"""
    reset()
    wood, iron = mat("wood", (.4, .25, .13)), mat("iron", (.16, .16, .18), .5)
    for side in (-1, 1):
        box("cheek", (.1, 1.4, .35), (side * .26, .25, .5), wood, rot=(math.radians(-10), 0, 0))
        cyl("wheel", .5, .1, (side * .45, -.05, .5), wood, rot=(0, math.pi / 2, 0), verts=8)
    cyl("axle", .06, .9, (0, -.05, .5), iron, rot=(0, math.pi / 2, 0), verts=6)
    box("trail", (.3, .5, .08), (0, 1.0, .1), wood)
    bpy.ops.mesh.primitive_cone_add(vertices=8, radius1=.2, radius2=.14, depth=1.8, location=(0, -.3, .8), rotation=(math.pi / 2, 0, 0))
    bpy.context.object.data.materials.append(iron)
    cyl("muzzle", .17, .1, (0, -1.2, .8), iron, rot=(math.pi / 2, 0, 0), verts=8)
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


def church():
    """nave + tower with a spire on the front (-Y), arched windows, rose window"""
    reset()
    stone, roof, dark, trim = mat("stone", (.8, .77, .7)), mat("roof", (.25, .3, .4)), mat("dark", (.12, .12, .16)), mat("trim", (.6, .56, .5))
    W, D, H = 8, 16, 7  # nave: x width, y length
    box("nave", (W, D, H), (0, 1, H / 2), stone)
    prism("nave_roof", D + .4, W + .6, 4.5, H, roof).rotation_euler = (0, 0, math.pi / 2)
    bpy.context.view_layer.update()
    box("plinth", (W + .3, D + .3, .6), (0, 1, .3), trim)
    for y in (-4, 0, 4):
        for side in (-1, 1):
            arch("win", 1, 3, (side * (W / 2 + .02), y + 1, 2.5), dark, depth=.06).__class__
    for o in [o for o in bpy.context.scene.objects if o.name.startswith("win")]:
        o.rotation_euler = (0, 0, math.pi / 2)
    # apse at the back
    cyl("apse", W / 2, H - 1, (0, D / 2 + 1, (H - 1) / 2), stone, verts=10)
    bpy.ops.mesh.primitive_cone_add(vertices=10, radius1=W / 2 + .3, depth=3, location=(0, D / 2 + 1, H - 1 + 1.5))
    bpy.context.object.data.materials.append(roof)
    # tower + spire at the front
    T = 4.4
    box("tower", (T, T, 15), (0, -D / 2 - 1 + 1, 7.5), stone)
    box("belfry", (T + .3, T + .3, .4), (0, -D / 2, 15), trim)
    bpy.ops.mesh.primitive_cone_add(vertices=4, radius1=T * .75, depth=8, location=(0, -D / 2, 19), rotation=(0, 0, math.pi / 4))
    bpy.context.object.data.materials.append(roof)
    arch("door", 2, 3.6, (0, -D / 2 - T / 2 - .02, 0), dark)
    arch("door_frame", 2.6, 4.1, (0, -D / 2 - T / 2 - .01, 0), trim, depth=.08)
    cyl("rose", 1, .1, (0, -D / 2 - T / 2 - .02, 6.5), dark, rot=(math.pi / 2, 0, 0), verts=12)
    for z in (10, 13):
        arch("bell_win", .8, 1.8, (0, -D / 2 - T / 2 - .02, z), dark, depth=.06)
    box("cross_v", (.15, .15, 1.4), (0, -D / 2, 23.6), trim)
    box("cross_h", (.8, .15, .15), (0, -D / 2, 23.9), trim)
    save("Church")


def barracks():
    """long two storey block: stone ground floor, timber upper, small windows, two doors, a flag"""
    reset()
    stone, wood, plaster, roof, dark = mat("stone", (.6, .58, .55)), mat("wood", (.35, .22, .12)), mat("plaster", (.85, .8, .68)), mat("roof", (.45, .25, .18)), mat("dark", (.1, .1, .12))
    W, D = 18, 7
    box("ground", (W, D, 3.2), (0, 0, 1.6), stone)
    box("upper", (W + .4, D + .4, 2.8), (0, 0, 3.2 + 1.4), plaster)
    for i in range(10):
        x = -W / 2 + i * W / 9
        for y in (-D / 2 - .22, D / 2 + .22):
            box("beam", (.25, .1, 2.8), (x, y, 4.6), wood)
    box("beam_h", (W + .5, D + .5, .25), (0, 0, 3.25), wood)
    prism("roof", W + 1, D + 1.4, 3.2, 6, roof)
    for i in range(8):
        x = -W / 2 + (i + .5) * W / 8
        box("win", (.6, .06, .8), (x, -D / 2 - .25, 4.7), dark)
        if i not in (2, 5):
            box("win_low", (.5, .06, .6), (x, -D / 2 - .02, 2), dark)
    for x in (-W / 2 + (2.5) * W / 8, -W / 2 + (5.5) * W / 8):
        arch("door", 1.4, 2.5, (x, -D / 2 - .02, 0), wood)
    box("flag_pole", (.1, .1, 4), (W / 2 - 1, 0, 9 + .5), wood)
    box("flag", (1.2, .04, .7), (W / 2 - 1.6, 0, 11), mat("flag", (.6, .12, .12)))
    save("Barracks")


def guillotine():
    """platform with steps, two posts, blade, crossbar"""
    reset()
    wood, iron, dark = mat("wood", (.4, .26, .14)), mat("iron", (.55, .56, .6), .4), mat("dark", (.25, .16, .1))
    box("platform", (4, 4, 1.2), (0, 0, .6), wood)
    for i in range(3):
        box("step", (1.4, .4, .4 * (i + 1)), (0, -2.2 - (2 - i) * .4, .2 * (i + 1)), dark)
    for x in (-.45, .45):
        box("post", (.18, .18, 4), (x, .5, 3.2), wood)
    box("top", (1.3, .25, .25), (0, .5, 5.2), wood)
    bm = bmesh.new()
    v = [bm.verts.new(p) for p in [(-.4, .5, 3.6), (.4, .5, 3.9), (.4, .5, 4.3), (-.4, .5, 4.3)]]
    bm.faces.new(v)
    me = bpy.data.meshes.new("blade")
    bm.to_mesh(me)
    o = bpy.data.objects.new("blade", me)
    bpy.context.scene.collection.objects.link(o)
    o.data.materials.append(iron)
    o.modifiers.new("thick", "SOLIDIFY").thickness = .05
    bpy.context.view_layer.objects.active = o
    bpy.ops.object.modifier_apply(modifier="thick")
    box("lunette", (.9, .2, .35), (0, .5, 1.6), dark)
    box("bench", (.4, 1.8, .3), (0, -.5, 1.4), wood)
    save("Guillotine")


def gravestones():
    reset()
    stone = mat("stone", (.62, .62, .6))
    box("slab", (.6, .15, .8), (0, 0, .4), stone)
    cyl("top", .3, .15, (0, 0, .8), stone, rot=(math.pi / 2, 0, 0), verts=10)
    box("base", (.8, .3, .1), (0, 0, .05), stone)
    save("Gravestone")
    reset()
    stone = mat("stone", (.6, .6, .58))
    box("v", (.15, .15, 1.1), (0, 0, .55), stone)
    box("h", (.6, .15, .15), (0, 0, .8), stone)
    box("base", (.5, .4, .15), (0, 0, .07), stone)
    save("GraveCross")


def plank_bridge():
    """deck 4 m wide, 1 m long from the origin toward glTF +Z (Blender -Y): stretched along its length to span a moat"""
    reset()
    wood, dark = mat("wood", (.45, .3, .16)), mat("beam", (.3, .19, .1))
    box("deck", (4, 1, .2), (0, -.5, .1), wood)
    for x in (-1.9, 1.9):
        box("beam", (.3, 1, .45), (x, -.5, -.1), dark)
        box("side", (.12, 1, .7), (x, -.5, .55), dark)  # a plank parapet (stretches cleanly, no posts)
        box("rail", (.2, 1, .1), (x, -.5, .95), wood)
    save("PlankBridge")


cannon()
plank_bridge()
stable()
hall()
tent()
church()
barracks()
guillotine()
gravestones()
