"""WW2 bomber (owner's model.blend) -> flyable plane asset.

  blender -b --disable-autoexec assets/models/vehicles/ww2-bomber/model.blend -P tools/blender/packs/bomber.py

Same as fighter.py: the .blend is never saved; in memory the nose turns from -x to +y, scaled to a ~31 m span (B-17
size), wheel bottoms on z = 0, wheels / rotors get their pivot. The model has the two left rotors only: mirrored to
the right. Writes model.glb + vehicle.json (glTF space). Seat / eye / bomb bay eyeballed.
"""
import bpy, json, math, os, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "lib"))
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from mathutils import Matrix, Vector
import pw

OUT = os.path.join(pw.ASSETS, "models/vehicles/ww2-bomber")
SPAN = 31.6


def box(o):
    vs = [o.matrix_world @ v.co for v in o.data.vertices]
    return Vector([min(v[i] for v in vs) for i in range(3)]), Vector([max(v[i] for v in vs) for i in range(3)])


def pivot(o, at):
    o.data.transform(Matrix.Translation(-at))
    o.location = at


def main():
    objs = [o for o in bpy.data.objects if o.type == "MESH"]
    by = {o.name: o for o in objs}
    lo, hi = box(by["WW2BomberBody"])
    scale = SPAN / (hi.y - lo.y)
    floor = min(box(o)[0].z for o in objs)
    fix = Matrix.Scale(scale, 4) @ Matrix.Rotation(-math.pi / 2, 4, "Z") @ Matrix.Translation((0, 0, -floor))
    for o in objs:
        w = o.matrix_world.copy()
        o.parent = None
        o.data.transform(fix @ w)
        o.matrix_world = Matrix.Identity(4)
        for p in o.data.polygons:
            p.use_smooth = False
    body, tail, wheels = by["WW2BomberBody"], by["WW2BomberBackWheels"], by["WW2BomberFrontWheels"]
    rotors = [by["WW2BomberFarLeftRotor"], by["WW2BomberInnerLeftRotor"]]
    # the right side: mirrored copies (x flips; normals flipped back)
    for o in list(rotors):
        m = o.data.copy()
        m.transform(Matrix.Scale(-1, 4, (1, 0, 0)))
        m.flip_normals()
        c = bpy.data.objects.new(o.name + "R", m)
        bpy.context.scene.collection.objects.link(c)
        rotors.append(c)
    objs = [body, tail, wheels] + rotors
    names = ["Body", "TailWheel", "Wheels", "Rotor1", "Rotor2", "Rotor3", "Rotor4"]
    for o, n in zip(objs, names):
        o.name = o.data.name = n

    gl = lambda v: [round(v.x, 4), round(v.z, 4), round(-v.y, 4)]
    props = []
    for o in rotors:
        rlo, rhi = box(o)
        hub = (rlo + rhi) / 2
        pivot(o, hub)
        props.append({"node": o.name, "position": gl(hub), "axis": [0, 0, -1], "radius": round(max(rhi.x - rlo.x, rhi.z - rlo.z) / 2, 3)})

    wlo, whi = box(wheels)
    wc = (wlo + whi) / 2
    pivot(wheels, wc)
    tlo, thi = box(tail)
    tc = (tlo + thi) / 2
    pivot(tail, tc)

    blo, bhi = box(body)
    wing = [v.co for v in body.data.vertices if abs(v.co.x) > bhi.x * .35]
    lead = max(v.y for v in wing)
    trail = min(v.y for v in wing)
    wz = sum(v.z for v in wing) / len(wing)

    wheel_specs = []
    for side in (-1, 1):
        x = side * (whi.x - wlo.x) / 2 * .9
        wheel_specs.append({"node": "Wheels", "position": [round(x, 4), round(wc.z, 4), round(-wc.y, 4)], "radius": round((whi.z - wlo.z) / 2, 4),
                            "width": .5, "side": side, "pivot": gl(wc)})
    wheel_specs.append({"node": "TailWheel", "position": gl(tc), "radius": round((thi.z - tlo.z) / 2, 4), "width": .25, "steer": True, "pivot": gl(tc)})

    # cockpit: near the nose, on the top of the fuselage
    cy = bhi.y - (bhi.y - blo.y) * .2
    top = max(v.co.z for v in body.data.vertices if abs(v.co.x) < .8 and abs(v.co.y - cy) < 1)
    seat = Vector((0, cy, top - .7))
    bottom = min(v.co.z for v in body.data.vertices if abs(v.co.x) < .5 and abs(v.co.y - (lead + trail) / 2) < 1.5)
    bay = Vector((0, (lead + trail) / 2 - .5, bottom + .4))
    aft = [v.co for v in body.data.vertices if v.co.y < blo.y + 3]
    tx = max(abs(v.x) for v in aft)
    tail_y = [v.y for v in aft if abs(v.x) > tx * .8]
    tz = sum(v.z for v in aft if abs(v.x) > tx * .8) / len(tail_y)
    fin = max(aft, key=lambda v: v.z)
    points = [gl(Vector((s * x, y, wz))) for s in (-1, 1) for x in (bhi.x - .1, bhi.x * .6, bhi.x * .3) for y in (lead - .2, trail + .2)]
    points += [gl(Vector((s * tx, y, tz))) for s in (-1, 1) for y in (max(tail_y), min(tail_y))] + [gl(fin)]
    data = {
        "model": "model.glb",
        "frame": "glTF: y up, nose -z, right +x, metres",
        "kind": "plane",
        "size": [round(bhi.x - blo.x, 3), round(bhi.z, 3), round(bhi.y - blo.y, 3)],
        "mass": 25000,
        "topSpeed": 130,
        "wheels": wheel_specs,
        "centre": [0, round(wz + .2, 4), round(-wc.y + 1.2, 4)],
        "body": {"min": [-1.4, round(wc.z + .4, 4), round(-bhi.y, 4)], "max": [1.4, round(bhi.z, 4), round(-blo.y, 4)]},
        "points": points,
        "wing": {"span": round(bhi.x - blo.x, 3), "area": 141,  # B-17 (the body box test takes engines / fuselage too) "height": round(wz, 3),
                 "tips": [gl(Vector((-bhi.x + .2, (lead + trail) / 2, wz))), gl(Vector((bhi.x - .2, (lead + trail) / 2, wz)))]},
        "propellers": props,
        "propeller": props[0],
        "guns": [],
        # four ~900 kW engines, heavy controls (rad/s² at 100 m/s)
        "air": {"power": 3600000, "staticThrust": 75000, "elevator": 1.1, "aileron": 1.6, "rudder": .6},
        "bombs": {"bay": gl(bay), "count": 6, "mass": 900, "power": 250, "gap": .6},
        "handling": {"rates": [.45, .7, .22], "stick": 1.2, "spool": .25},
        "chase": [55, 11],
        "seat": gl(seat),
        "eye": gl(seat + Vector((0, 0, .7))),
        "exit": gl(Vector((blo.x * .2 - 1.5, cy, 0))),
    }
    with open(os.path.join(OUT, "vehicle.json"), "w") as f:
        json.dump(data, f, indent=1)
    print("wrote vehicle.json", data["wing"], data["bombs"], "span scale", scale)

    import wings
    objs = list(objs) + wings.split(body)  # Wing.L / Wing.R fly off when shot away (camp wrecks.js)
    root = bpy.data.objects.new("Bomber", None)
    bpy.context.scene.collection.objects.link(root)
    for o in objs:
        o.parent = root

    import export
    export.export(os.path.join(OUT, "model.glb"))


main()
