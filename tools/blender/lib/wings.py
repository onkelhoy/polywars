"""Split a plane's wings out of its body: `Wing.L` / `Wing.R` objects (Blender space: nose +y, right +x, z up).

Wing faces = faces past `root` (|x|) in the same fore / aft band as the wing tips: the faces past the root are grouped
by their y extents (touching = one group), the group holding the tips is the wing (nacelles too), the one further
aft is the tail plane and stays. Each wing's origin sits on its root (what the game flings off).
"""
import bmesh, bpy
from mathutils import Vector


def split(body, root=1.2, parent=None):
    mw = body.matrix_world
    me = body.data
    cs = [(mw @ f.center, [mw @ me.vertices[v].co for v in f.vertices]) for f in me.polygons]
    half = max(abs(c.x) for c, _ in cs)
    past = [(min(p.y for p in ps), max(p.y for p in ps), c) for c, ps in cs if abs(c.x) > root]
    if not past:
        return []
    # y bands of touching faces
    past.sort(key=lambda t: t[0])
    bands, lo, hi = [], past[0][0], past[0][1]
    for a, b, _ in past[1:]:
        if a > hi + .05:
            bands.append((lo, hi)); lo, hi = a, b
        else:
            hi = max(hi, b)
    bands.append((lo, hi))
    tips = [c.y for _, _, c in past if abs(c.x) > half * .8]
    ty = sum(tips) / len(tips)
    band = min(bands, key=lambda bd: 0 if bd[0] <= ty <= bd[1] else min(abs(ty - bd[0]), abs(ty - bd[1])))
    inband = lambda c: band[0] - 1e-4 <= c.y <= band[1] + 1e-4
    # a face is wing when its middle is past the root, or it reaches well out (long slivers from the fuselage to the tip)
    def wing_face(f):
        c = mw @ f.calc_center_median()
        reach = max((mw @ v.co).x * (1 if c.x > 0 else -1) for v in f.verts)
        return (inband(c) and abs(c.x) > root) or (c.y > band[0] and reach > root + .6), c.x
    # loose parts left on the body beside the root in the wing band (gear legs / doors hung under the wing root): they go
    # with the wing, else they float under the body once the wing is shot away
    bm = bmesh.new(); bm.from_mesh(me); bm.faces.ensure_lookup_table()
    extra, seen = set(), set()
    for f0 in bm.faces:
        if f0.index in seen or wing_face(f0)[0]:
            continue
        island, todo = [], [f0]
        seen.add(f0.index)
        while todo:
            f = todo.pop(); island.append(f)
            for e in f.edges:
                for g in e.link_faces:
                    if g.index not in seen:
                        seen.add(g.index); todo.append(g)
        ps = [mw @ v.co for f in island for v in f.verts]
        xs = [p.x for p in ps]
        c = sum(ps, Vector()) / len(ps)
        if (min(xs) > root * .45 or max(xs) < -root * .45) and inband(c) and len(island) < len(bm.faces) * .05:
            extra.update(f.index for f in island)
    bm.free()
    if extra:
        plain = wing_face
        wing_face = lambda f: (True, (mw @ f.calc_center_median()).x) if f.index in extra else plain(f)
        print("WINGS gear bits", len(extra), "faces")
    out = []
    for side, name in ((-1, "Wing.L"), (1, "Wing.R")):
        o = body.copy(); o.data = body.data.copy(); o.name = name
        for col in body.users_collection:
            col.objects.link(o)
        bm = bmesh.new(); bm.from_mesh(o.data)
        bmesh.ops.delete(bm, geom=[f for f in bm.faces if not (lambda w: w[0] and w[1] * side > 0)(wing_face(f))], context="FACES")
        bm.to_mesh(o.data); bm.free()
        if not o.data.polygons:
            bpy.data.objects.remove(o); continue
        # origin on the root
        ws = [mw @ v.co for v in o.data.vertices]
        at = Vector((root * side, sum(p.y for p in ws) / len(ws), sum(p.z for p in ws) / len(ws)))
        o.data.transform(mw)
        o.matrix_world = __import__("mathutils").Matrix.Identity(4)
        o.data.transform(__import__("mathutils").Matrix.Translation(-at))
        o.location = at
        if parent:
            o.parent = parent
        out.append(o)
    bm = bmesh.new(); bm.from_mesh(me)
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if wing_face(f)[0]], context="FACES")
    bm.to_mesh(me); bm.free()
    print("WINGS", body.name, [o.name for o in out], "band", [round(v, 2) for v in band], "faces left", len(me.polygons))
    return out
