"""Store fighters (glTF, one mesh per part, nameless) -> flyable plane assets in assets/models/vehicles/planes/<id>/.

  blender -b -P tools/blender/packs/planes.py -- <id>

Per plane (PLANES below): the source glTF, real span (m), mass. Auto: span = the widest axis, the fin's top marks the
tail (the nose is the far end), scaled to the real span, wheel bottoms on z = 0. The propeller = parts in a thin slab at
the very front (blades + spinner), pivot on their middle. Everything else joined into `Body`. Wheels / guns / seat are
eyeballed from the shape (lowest points, wing roots, behind the wing). Texture baked to vertex colours (export.py).
Rough: gear legs are part of the body (no folding), wheels don't turn.
"""
import bpy, json, math, os, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "lib"))
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from mathutils import Matrix, Vector
import pw

STORE = os.path.expanduser("~/Developer/3d/store/vehicles")
PLANES = {
    "a6m2-zero": {"src": "mitsubishi-a6m2-zero-model-11/source/a6m2_geo.gltf", "span": 12.0, "mass": 2400, "guns": 4},
    "a6m3-zero": {"src": "mitsubishi-a6m3-zero-hamp/source/a6m3_geo.gltf", "span": 11.0, "mass": 2550, "guns": 4},
    "ki-43": {"src": "nakajima-ki-43-iii-64th-flight-regiment/source/ki43iiiko.gltf", "span": 10.8, "mass": 2600, "guns": 2},
}


def main():
    pid = sys.argv[sys.argv.index("--") + 1]
    cfg = PLANES[pid]
    out = os.path.join(pw.ASSETS, "models/vehicles/planes", pid)
    os.makedirs(out, exist_ok=True)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=os.path.join(STORE, cfg["src"]))
    ms = [o for o in bpy.data.objects if o.type == "MESH"]
    # bake every transform into the meshes (shared meshes made single first)
    for o in ms:
        if o.data.users > 1: o.data = o.data.copy()
        w = o.matrix_world.copy()
        o.parent = None
        o.data.transform(w)
        o.matrix_world = Matrix.Identity(4)
    for o in [o for o in bpy.data.objects if o.type != "MESH"]: bpy.data.objects.remove(o)
    vs = [v.co for o in ms for v in o.data.vertices]
    lo = Vector([min(v[i] for v in vs) for i in range(3)]); hi = Vector([max(v[i] for v in vs) for i in range(3)])
    # span along x or y (the wider), up z; the tail is where the fin tops out
    span_axis = 0 if hi.x - lo.x > hi.y - lo.y else 1
    long_axis = 1 - span_axis
    # the main wing sits nearer the nose: the outer wing's middle along the length tells which end is the front
    half = (hi[span_axis] - lo[span_axis]) / 2, (hi[span_axis] + lo[span_axis]) / 2
    outer = [v[long_axis] for v in vs if abs(v[span_axis] - half[1]) > half[0] * .6]
    mid = (lo[long_axis] + hi[long_axis]) / 2
    nose_sign = 1 if sum(outer) / len(outer) > mid else -1
    # turn: span on x, nose on +y
    if long_axis == 1: turn = Matrix.Identity(4) if nose_sign > 0 else Matrix.Rotation(math.pi, 4, "Z")
    else: turn = Matrix.Rotation(math.pi / 2 if nose_sign > 0 else -math.pi / 2, 4, "Z")
    scale = cfg["span"] / (hi[span_axis] - lo[span_axis])
    for o in ms: o.data.transform(Matrix.Scale(scale, 4) @ turn)
    vs = [v.co for o in ms for v in o.data.vertices]
    lo = Vector([min(v[i] for v in vs) for i in range(3)]); hi = Vector([max(v[i] for v in vs) for i in range(3)])
    centre_x = (lo.x + hi.x) / 2
    for o in ms: o.data.transform(Matrix.Translation((-centre_x, 0, -lo.z)))
    lo.z, hi.z = 0, hi.z - lo.z

    def box(o):
        p = [v.co for v in o.data.vertices]
        return Vector([min(v[i] for v in p) for i in range(3)]), Vector([max(v[i] for v in p) for i in range(3)])

    # propeller: parts wholly in the front slab (blades + spinner)
    front = max(v.co.y for o in ms for v in o.data.vertices)
    length = hi.y - lo.y
    prop = [o for o in ms if box(o)[0].y > front - length * .06]
    rest = [o for o in ms if o not in prop]
    plo = Vector([min(box(o)[0][i] for o in prop) for i in range(3)]); phi = Vector([max(box(o)[1][i] for o in prop) for i in range(3)])
    hub = (plo + phi) / 2
    radius = max(phi.x - plo.x, phi.z - plo.z) / 2

    def join(objs, name):
        bpy.ops.object.select_all(action="DESELECT")
        for o in objs: o.select_set(True)
        bpy.context.view_layer.objects.active = objs[0]
        if len(objs) > 1: bpy.ops.object.join()
        j = bpy.context.view_layer.objects.active
        j.name = j.data.name = name
        for p in j.data.polygons: p.use_smooth = False
        return j
    body = join(rest, "Body")
    propeller = join(prop, "Propeller")
    propeller.data.transform(Matrix.Translation(-hub))
    propeller.location = hub

    gl = lambda v: [round(v[0], 4), round(v[2], 4), round(-v[1], 4)]
    bv = [v.co for v in body.data.vertices]
    # main wheels: the lowest points ahead of the middle, each side; tail wheel: the lowest point in the rear third
    fore = [v for v in bv if v.y > lo.y + length * .45 and v.z < hi.z * .12]
    sides = [[v for v in fore if s * v.x > .3] for s in (-1, 1)]
    wheels = []
    for s, pts in zip((-1, 1), sides):
        if not pts: continue
        x = sum(v.x for v in pts) / len(pts); y = sum(v.y for v in pts) / len(pts)
        r = max(.25, max(v.z for v in pts) / 2)
        wheels.append({"position": gl((x, y, r)), "radius": round(r, 3), "width": .2, "side": s})
    aft = [v for v in bv if v.y < lo.y + length * .3]
    tw = min(aft, key=lambda v: v.z)
    tr = .15
    # the wing: parts out past a third of the half span
    wing = [v for v in bv if abs(v.x) > hi.x * .35]
    lead = max(v.y for v in wing); trail = min(v.y for v in wing); wz = sorted(v.z for v in wing)[len(wing) // 2]
    drop = 0
    if len(wheels) < 2:
        # gear up in the model (an in-flight pose): unseen wheels under the wing root, the whole plane raised on them
        wheels = []
        y = lead - (lead - trail) * .25
        belly = min(v.z for v in bv if abs(v.y - y) < .5 and abs(v.x) < 2)
        drop = max(0, 1.1 - belly)
        for s in (-1, 1):
            wheels.append({"position": gl((s * 1.4, y, .35)), "radius": .35, "width": .2, "side": s})
        tw = Vector((0, tw.y, -drop + .25))
        print("PLANE no gear in the model: unseen wheels, raised", round(drop, 2))
    wheels.append({"position": gl((0, tw.y, tw.z + drop + tr)), "radius": tr, "width": .1, "steer": True})
    if drop:
        for o in (body,): o.data.transform(Matrix.Translation((0, 0, drop)))
        propeller.location.z += drop
        hub = hub + Vector((0, 0, drop)); wz += drop; hi.z += drop
        bv = [v.co for v in body.data.vertices]
        aft = [v for v in bv if v.y < lo.y + length * .3]
    cy = lead - (lead - trail) * .9
    near = [v.z for v in bv if abs(v.x) < .4 and abs(v.y - cy) < .6]
    seat = Vector((0, cy, max(near) - .55))
    n = cfg["guns"]
    guns = [gl((s * hi.x * (.22 + .05 * k), lead + .05, wz)) for s in (-1, 1) for k in range(n // 2)]
    points = [gl((s * x, y, wz)) for s in (-1, 1) for x in (hi.x - .05, hi.x * .55) for y in (lead - .1, trail + .1)]
    tx = max(abs(v.x) for v in aft)
    tail = [v for v in aft if abs(v.x) > tx * .8]
    tz = sum(v.z for v in tail) / len(tail)
    points += [gl((s * tx, y, tz)) for s in (-1, 1) for y in (max(v.y for v in tail), min(v.y for v in tail))] + [gl(max(aft, key=lambda v: v.z))]
    main_y = sum(-w["position"][2] for w in wheels[:-1]) / max(1, len(wheels) - 1)
    data = {
        "model": "model.glb",
        "frame": "glTF: y up, nose -z, right +x, metres",
        "kind": "plane",
        "size": [round(hi.x - lo.x, 3), round(hi.z, 3), round(length, 3)],
        "mass": cfg["mass"],
        "topSpeed": 150,
        "wheels": wheels,
        "centre": [0, round(wz + .1, 4), round(-main_y + .5, 4)],
        "body": {"min": [-.6, .6, round(-hi.y, 4)], "max": [.6, round(hi.z * .8, 4), round(-lo.y, 4)]},
        "points": points,
        "wing": {"span": round(hi.x - lo.x, 3), "area": round((hi.x - lo.x) * (lead - trail) * .6, 2), "height": round(wz, 3),
                 "tips": [gl((-hi.x + .1, (lead + trail) / 2, wz)), gl((hi.x - .1, (lead + trail) / 2, wz))]},
        "propeller": {"node": "Propeller", "position": gl(hub), "axis": [0, 0, -1], "radius": round(radius, 3)},
        "guns": guns,
        # lighter than the P-51: ~700 kW, nimble
        "air": {"power": 750000, "staticThrust": 15000},
        "handling": {"rates": [1.6, 3.4, .55], "stick": 4, "spool": .7},
        "seat": gl(seat),
        "eye": gl(seat + Vector((0, 0, .6))),
        "exit": gl((lo.x * .3 - 1, cy, 0)),
        "exhaust": gl((.5, hub.y - 1, hub.z + .2)),
    }
    with open(os.path.join(out, "vehicle.json"), "w") as f:
        json.dump(data, f, indent=1)
    print("PLANE", pid, "scale", round(scale, 3), "nose", nose_sign, "prop parts", len(prop), "r", round(radius, 2), "wheels", len(wheels))
    root = bpy.data.objects.new(pid, None)
    bpy.context.scene.collection.objects.link(root)
    import wings
    for o in (body, propeller, *wings.split(body)): o.parent = root  # Wing.L / Wing.R fly off when shot away
    import export
    export.export(os.path.join(out, "model.glb"))


main()
