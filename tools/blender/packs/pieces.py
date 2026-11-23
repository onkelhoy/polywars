"""Breakable pieces of a prop glb -> <name>.pieces.json + <name>.pieces.glb next to it (for @polywar/destruction).

  blender -b -P tools/blender/packs/pieces.py -- assets/models/props/camp/watchtower-01.glb [more.glb ...]

The model is welded (faces sharing corners join) and cut into its loose parts: a post, a plank, a rung each.
Per piece a fitted box (an 8 corner part: its own edges; else the bounding box), the material (wood / concrete / metal
from the material name) and a role guess (rung: small cross bars stacked one over the other; post: tall).
pieces.json (game space: y up, metres, the prop's origin):
  { pieces: [{ node, at, size, rotation: [x, y, z, w], material, role, hull? }] }
`hull` (non box parts, e.g. a pyramid roof): the part's points from `at`.
pieces.glb: one node per piece, its mesh centred on `at`, unturned (draw it with the piece's at + rotation).
"""
import bpy, json, os, sys
from mathutils import Matrix, Vector

files = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
G = lambda v: [round(v.x, 4), round(v.z, 4), round(-v.y, 4)]          # blender z up -> game y up
TO_GAME = Matrix(((1, 0, 0), (0, 0, 1), (0, -1, 0)))


def material_of(obj):
    me = obj.data
    name = me.materials[me.polygons[0].material_index].name.lower() if me.polygons and me.materials else ""
    for key, m in (("concrete", "concrete"), ("stone", "concrete"), ("brick", "concrete"), ("metal", "metal"), ("steel", "metal"), ("iron", "metal")):
        if key in name:
            return m
    return "wood"


def fit(obj):
    """centre, size, axes (blender space) of the part's box; and whether it really is a box"""
    me, M = obj.data, obj.matrix_world
    pts = [M @ v.co for v in me.vertices]
    if len(pts) == 8:
        # a box: from one corner, three of the other seven at right angles to each other (the diagonals aren't)
        from itertools import combinations
        for v0 in pts[:2]:
            vs = [p - v0 for p in pts if (p - v0).length > 1e-5]
            for e in combinations(vs, 3):
                if min(x.length for x in e) < 1e-4:
                    continue
                ax = [x.normalized() for x in e]
                if all(abs(ax[i].dot(ax[j])) < .02 for i, j in ((0, 1), (0, 2), (1, 2))):
                    order = sorted(range(3), key=lambda i: -e[i].length)
                    ax = [ax[i] for i in order]
                    ax[2] = ax[0].cross(ax[1])
                    size = [max(p.dot(a) for p in pts) - min(p.dot(a) for p in pts) for a in ax]
                    return sum(pts, Vector()) / 8, size, ax, True
    lo = Vector([min(p[i] for p in pts) for i in range(3)]); hi = Vector([max(p[i] for p in pts) for i in range(3)])
    return (lo + hi) / 2, list(hi - lo), [Vector((1, 0, 0)), Vector((0, 1, 0)), Vector((0, 0, 1))], False


def roles(parts):
    """rung: a small bar (thin both ways, under 1.4 m) with another just like it straight above / below; post: tall"""
    out = []
    for p in parts:
        c, s, ax = p["c"], p["size"], p["ax"]
        role = "post" if abs(ax[0].z) > .9 and s[0] > 1.5 else "plank"
        if s[0] < 1.4 and s[1] < .1 and abs(ax[0].z) < .2:
            twins = [q for q in parts if q is not p and abs(q["size"][0] - s[0]) < .02 and (q["c"].xy - c.xy).length < .03 and .15 < abs(q["c"].z - c.z) < .7]
            if twins:
                role = "rung"
        out.append(role)
    return out


for path in files:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=os.path.abspath(path))
    meshes = [o for o in bpy.data.objects if o.type == "MESH"]
    for o in meshes:
        bpy.ops.object.select_all(action="DESELECT")
        bpy.context.view_layer.objects.active = o; o.select_set(True)
        bpy.ops.object.mode_set(mode="EDIT")
        bpy.ops.mesh.select_all(action="SELECT")
        bpy.ops.mesh.remove_doubles(threshold=.002)
        bpy.ops.mesh.separate(type="LOOSE")
        bpy.ops.object.mode_set(mode="OBJECT")
    objs = [o for o in bpy.data.objects if o.type == "MESH" and o.data.polygons]
    parts = []
    for o in objs:
        c, size, ax, box = fit(o)
        parts.append({"o": o, "c": c, "size": size, "ax": ax, "box": box})
    for p, role in zip(parts, roles(parts)):
        p["role"] = role

    pieces = []
    for i, p in enumerate(parts):
        o, c = p["o"], p["c"]
        R = TO_GAME @ Matrix([p["ax"][0], p["ax"][1], p["ax"][2]]).transposed()
        q = R.to_quaternion()
        name = f"piece{i:03d}"
        piece = {"node": name, "at": G(c), "size": [round(s, 4) for s in p["size"]], "rotation": [round(q.x, 5), round(q.y, 5), round(q.z, 5), round(q.w, 5)],
                 "material": material_of(o), "role": p["role"]}
        if not p["box"]:
            piece["hull"] = [G(o.matrix_world @ v.co - c) for v in o.data.vertices]
            piece["rotation"] = [0, 0, 0, 1]
            sx, sy, sz = p["size"]
            piece["size"] = [round(sx, 4), round(sz, 4), round(sy, 4)]
        pieces.append(piece)
        # the node: the mesh about the piece centre in the piece's own frame; the exporter turns blender (x, y, z) into
        # game (x, z, -y), so store TO_GAME^-1 * axes^T * (v - c) (a hull piece is unturned: just v - c)
        turn = (TO_GAME.inverted() @ Matrix([p["ax"][0], p["ax"][1], p["ax"][2]])) if p["box"] else Matrix.Identity(3)
        o.data.transform(turn.to_4x4() @ Matrix.Translation(-c) @ o.matrix_world)
        o.matrix_world = Matrix.Identity(4)
        o.name = name
    base = os.path.splitext(os.path.abspath(path))[0]
    bpy.ops.export_scene.gltf(filepath=base + ".pieces.glb", export_format="GLB", export_apply=True, export_yup=True)
    with open(base + ".pieces.json", "w") as f:
        json.dump({"pieces": pieces}, f, separators=(",", ":"))
    from collections import Counter
    print("wrote", base + ".pieces.json", len(pieces), dict(Counter(p["role"] for p in pieces)), sum(1 for p in pieces if "hull" in p), "hulls")
