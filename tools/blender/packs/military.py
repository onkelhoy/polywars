"""Military kit, modelled in code: bunkers (hill, pillbox, coastal casemate), beach obstacles, sandbag nests, AA gun,
Nissen hut, hangar, control tower, runway / apron tiles, runway light, windsock.

  blender -b --factory-startup -P tools/blender/packs/military.py -- [out.blend] [--force]

Saves ~/Developer/3d/military/military.blend (the owner edits it; never overwritten without --force) and exports one
.glb per top level object to assets/models/military/ (`Hill bunker` -> hill-bunker.glb). After editing the .blend by
hand, re-export with camp-props-export.py's way: `blender -b <blend> -P tools/blender/packs/military.py -- --export`.
Low poly, flat shaded, flat colours. Blender z up, the front (slits, doors, the open end) faces +y (game -z).
Origin: the centre of the footprint, on the ground.
"""
import bpy, bmesh, math, os, random, re, sys
from mathutils import Vector, Matrix
sys.path.insert(0, os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "lib"))
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import pw

OUT_BLEND = os.path.expanduser("~/Developer/3d/military/military.blend")
OUT = os.path.join(pw.ROOT, "assets/models/military")
rng = random.Random(11)


def mat(name, rgb, rough=.85, metal=0.0):
    m = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    m.diffuse_color = (*rgb, 1)
    m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (*rgb, 1)
    b.inputs["Roughness"].default_value = rough
    b.inputs["Metallic"].default_value = metal
    return m


def mats():
    return {
        "concrete": mat("Concrete", (.33, .32, .29), .95),
        "concrete_dark": mat("Concrete dark", (.24, .23, .21), .95),
        "inside": mat("Bunker inside", (.08, .08, .07), 1),
        "earth": mat("Earth", (.27, .21, .13), 1),
        "turf": mat("Turf", (.21, .29, .11), 1),
        "sack": mat("Sandbag", (.42, .33, .18)),
        "sack2": mat("Sandbag dark", (.34, .27, .15)),
        "steel": mat("Steel", (.15, .16, .15), .5, .6),
        "rust": mat("Rust", (.30, .17, .10), .8, .3),
        "olive": mat("Olive", (.24, .27, .14), .7, .2),
        "tin": mat("Corrugated", (.36, .38, .33), .6, .4),
        "wood": mat("Wood", (.33, .22, .12), .9),
        "glass": mat("Glass", (.12, .16, .18), .2),
        "white": mat("Paint white", (.85, .85, .8), .8),
        "tarmac": mat("Tarmac", (.17, .17, .17), 1),
        "apron": mat("Apron", (.36, .35, .32), 1),
        "lamp": mat("Lamp", (1, .85, .4), .3),
        "orange": mat("Windsock", (.9, .38, .08), .9),
    }


class Part:
    """one object: boxes / prisms into one bmesh, a material index per face"""

    def __init__(self, name, materials):
        self.name, self.mats, self.bm = name, materials, bmesh.new()

    def m(self, key):
        if key not in self.mats:
            self.mats.append(key)
        return self.mats.index(key)

    def box(self, lo, hi, key, m=None):
        r = bmesh.ops.create_cube(self.bm, size=1)
        for v in r["verts"]:
            v.co = Vector(((lo[i] + hi[i]) / 2 + v.co[i] * (hi[i] - lo[i]) for i in range(3)))
            if m:
                v.co = m @ v.co
        k = self.m(key)
        for f in {f for v in r["verts"] for f in v.link_faces}:
            f.material_index = k
        return r["verts"]

    def poly(self, ring_lo, ring_hi, key, caps=True):
        """a prism / frustum between two rings of points (same count), counter clockwise seen from above"""
        a = [self.bm.verts.new(p) for p in ring_lo]
        b = [self.bm.verts.new(p) for p in ring_hi]
        k, n = self.m(key), len(a)
        for i in range(n):
            j = (i + 1) % n
            self.bm.faces.new((a[i], a[j], b[j], b[i])).material_index = k
        if caps:
            self.bm.faces.new(a[::-1]).material_index = k
            self.bm.faces.new(b).material_index = k

    def quad(self, pts, key):
        self.bm.faces.new([self.bm.verts.new(p) for p in pts]).material_index = self.m(key)

    def cyl(self, at, r, h, key, n=8, axis="z", r2=None):
        c = Vector(at)
        ring = lambda rr, t: [c + self._ax(axis, rr * math.cos(i / n * math.tau), rr * math.sin(i / n * math.tau), t) for i in range(n)]
        self.poly(ring(r, 0), ring(r if r2 is None else r2, h), key)

    @staticmethod
    def _ax(axis, u, v, t):
        return Vector((u, v, t)) if axis == "z" else Vector((t, u, v)) if axis == "x" else Vector((u, t, v))

    def bags(self, length, rows, at, yaw=0.0, double=False):
        """a sandbag wall: rounded boxes in running bond"""
        rot, bag = Matrix.Rotation(yaw, 4, "Z"), .52
        n = max(1, round(length / bag))
        for r in range(rows):
            for depth in ((-.16, .16) if double else (0,)):
                for i in range(n - r % 2):
                    x = -length / 2 + (r % 2) * bag / 2 + bag * (i + .5)
                    m = Matrix.Translation(Vector(at)) @ rot @ Matrix.Translation((x, depth, r * .13)) @ Matrix.Rotation(rng.uniform(-.06, .06), 4, "Z")
                    self.box((-.25, -.15, 0), (.25, .15, .14), "sack" if rng.random() > .2 else "sack2", m)

    def done(self, M, col):
        bmesh.ops.remove_doubles(self.bm, verts=self.bm.verts[:], dist=1e-5)
        bmesh.ops.recalc_face_normals(self.bm, faces=self.bm.faces[:])
        me = bpy.data.meshes.new(self.name)
        self.bm.to_mesh(me)
        self.bm.free()
        for k in self.mats:
            me.materials.append(M[k])
        o = bpy.data.objects.new(self.name, me)
        col.objects.link(o)
        return o


def mound(p, w, d, h, out, key_top="turf", key_side="earth", open_front=True, seed=0):
    """an earth heap over a box w x d (half sizes), up to h, out m past it; the front (+y) left open"""
    r = random.Random(seed)
    xs = [-w - out + i * (2 * w + 2 * out) / 8 for i in range(9)]
    ys = [-d - out + i * (2 * d + out + (0 if open_front else out)) / 6 for i in range(7)]
    grid = []
    for j, y in enumerate(ys):
        row = []
        for i, x in enumerate(xs):
            # height: full over the box, down to 0 at the rim
            fx = max(0, abs(x) - w) / out if out else 0
            fy = max(0, -y - d) / out if y < 0 else (max(0, y - d) / out if not open_front else 0)
            k = max(0, 1 - max(fx, fy)) ** 1.3
            z = h * k + (r.uniform(-.1, .1) if 0 < k < 1 else 0)
            row.append(p.bm.verts.new((x, y, z)))
        grid.append(row)
    kt, ks = p.m(key_top), p.m(key_side)
    for j in range(len(ys) - 1):
        for i in range(len(xs) - 1):
            f = p.bm.faces.new((grid[j][i], grid[j][i + 1], grid[j + 1][i + 1], grid[j + 1][i]))
            f.material_index = kt if f.calc_center_median().z > h * .3 else ks


# ---------------- bunkers

def hill_bunker(M, col):
    """dug into a slope: only the concrete face with a slit and the roof lip show, the rest under an earth mound; the
    door at the back in a sandbagged cut. 6 x 5 m, 2.6 m high"""
    p = Part("Hill bunker", [])
    w, d, h, t = 3, 2.5, 2.6, .6
    p.box((-w, -d, -.1), (w, d, 0), "concrete")
    p.box((-w, d - t, 0), (w, d, 1.3), "concrete")
    p.box((-w, d - t, 1.7), (w, d, h), "concrete")
    for x in (-w + .3, -1, 1, w - .3):
        p.box((x - .3, d - t, 1.3), (x + .3, d, 1.7), "concrete")
    p.box((-w, -d, 0), (-w + t, d - t, h), "concrete")
    p.box((w - t, -d, 0), (w, d - t, h), "concrete")
    p.box((-w + t, -d, 0), (-.6, -d + t, h), "concrete")
    p.box((.6, -d, 0), (w - t, -d + t, h), "concrete")
    p.box((-.6, -d, 2.1), (.6, -d + t, h), "concrete")
    # roof lip over the slit
    p.box((-w - .2, -d, h), (w + .2, d + .6, h + .4), "concrete_dark")
    mound(p, w + .2, d, h + 1.1, 3.5, seed=1)
    p.bags(2.2, 4, (-1.7, -d - 1.6, 0), math.pi / 2, double=True)
    p.bags(2.2, 4, (1.7, -d - 1.6, 0), math.pi / 2, double=True)
    return p.done(M, col)


def pillbox(M, col):
    """hexagonal pillbox: slits on five faces, a low door on the back face, flat roof. 4.6 m across"""
    p = Part("Pillbox", [])
    R, t, h = 2.3, .5, 2.2
    n = 6
    ang = [math.pi / 2 + (i + .5) / n * math.tau for i in range(n)]
    outer = [Vector((math.cos(a) * R, math.sin(a) * R, 0)) for a in ang]
    inner = [Vector((math.cos(a) * (R - t), math.sin(a) * (R - t), 0)) for a in ang]
    p.poly([v + Vector((0, 0, -.1)) for v in outer], outer, "concrete")
    for i in range(n):
        a, b, ai, bi = outer[i], outer[(i + 1) % n], inner[i], inner[(i + 1) % n]
        back = i == 2  # the face toward -y: door
        spans = [(0, 1.0), (1.35, h)] if not back else [(1.7, h)]
        for z0, z1 in spans:
            p.poly([a + Vector((0, 0, z0)), b + Vector((0, 0, z0)), bi + Vector((0, 0, z0)), ai + Vector((0, 0, z0))],
                   [a + Vector((0, 0, z1)), b + Vector((0, 0, z1)), bi + Vector((0, 0, z1)), ai + Vector((0, 0, z1))], "concrete")
        # slit piers / door jambs
        for f0, f1 in ((0, .3), (.7, 1)):
            q = [a.lerp(b, f0), a.lerp(b, f1), ai.lerp(bi, f1), ai.lerp(bi, f0)]
            z0, z1 = (1.0, 1.35) if not back else (0, 1.7)
            p.poly([v + Vector((0, 0, z0)) for v in q], [v + Vector((0, 0, z1)) for v in q], "concrete")
    roof = [v * 1.08 for v in outer]
    p.poly([v + Vector((0, 0, h)) for v in roof], [v + Vector((0, 0, h + .35)) for v in roof], "concrete_dark")
    return p.done(M, col)


def casemate(M, col):
    """coastal gun casemate: thick walls, a wide embrasure facing +y with stepped cheeks, a gun inside, earth over
    the back and sides. 10 x 9 m, 4 m high"""
    p = Part("Casemate", [])
    w, d, h, t = 5, 4.5, 4, 1.2
    p.box((-w, -d, -.1), (w, d, 0), "concrete")
    p.box((-w, -d, 0), (-w + t, d, h), "concrete")
    p.box((w - t, -d, 0), (w, d, h), "concrete")
    p.box((-w + t, -d, 0), (-.8, -d + t, h), "concrete")
    p.box((.8, -d, 0), (w - t, -d + t, h), "concrete")
    p.box((-.8, -d, 2.3), (.8, -d + t, h), "concrete")
    # front: parapet low, the opening 5 m wide; stepped cheeks flaring out
    p.box((-w + t, d - t, 0), (w - t, d, 1.1), "concrete")
    for s in (-1, 1):
        for k in range(3):
            x0 = s * (2.5 + k * .6)
            p.box((min(x0, x0 + s * .6), d - t + k * .4, 1.1), (max(x0, x0 + s * 3), d + k * .4, h), "concrete")
    # thick roof, overhanging the embrasure
    p.box((-w - .3, -d - .3, h), (w + .3, d + 1.6, h + 1.2), "concrete_dark")
    mound(p, w + .3, d + .3, h + 1.6, 5, seed=2)
    # the gun: a pedestal, a shield, a long barrel out through the opening
    p.cyl((0, .5, 0), .7, 1.1, "steel", n=10)
    p.box((-1.2, 1, 1.1), (1.2, 1.3, 2.4), "olive")
    p.box((-.8, -.6, 1.1), (.8, 1.0, 1.9), "olive")
    p.cyl((0, 1.3, 1.65), .14, 4.2, "steel", n=8, axis="y", r2=.11)
    return p.done(M, col)


def mg_nest(M, col):
    """a ring of sandbags (3 m), open at the back, an MG on a tripod"""
    p = Part("MG nest", [])
    n = 9
    for i in range(n):
        a = math.pi * (.15 + .7 * i / (n - 1))
        p.bags(1.1, 4, (math.cos(a) * 1.5, math.sin(a) * 1.5, 0), a + math.pi / 2, double=True)
    p.box((-.05, .5, 0), (.05, .6, .8), "steel")
    p.box((-.08, .4, .8), (.08, 1.4, .95), "steel")
    return p.done(M, col)


def sandbag_wall(M, col):
    p = Part("Sandbag wall", [])
    p.bags(4, 6, (0, 0, 0), 0, double=True)
    return p.done(M, col)


def hedgehog(M, col):
    """Czech hedgehog: three steel angle beams crossed, 1.8 m"""
    p = Part("Hedgehog", [])
    L = 2.2
    # three beams along x, y, z, the whole turned so (1, 1, 1) points up: it stands on three ends
    tip = Vector((1, 1, 1)).normalized().rotation_difference(Vector((0, 0, 1))).to_matrix().to_4x4()
    lift = L / 2 / math.sqrt(3)
    for ax in (Matrix.Rotation(math.pi / 2, 4, "Y"), Matrix.Rotation(math.pi / 2, 4, "X"), Matrix()):
        m = Matrix.Translation((0, 0, lift)) @ tip @ ax
        p.box((-.06, -.01, -L / 2), (.06, .01, L / 2), "rust", m)
        p.box((-.01, -.06, -L / 2), (.01, .06, L / 2), "rust", m)
    return p.done(M, col)


def dragon_tooth(M, col):
    """anti-tank tooth: a concrete frustum, 1.1 m"""
    p = Part("Dragon tooth", [])
    a, b, h = .55, .18, 1.1
    p.poly([Vector((x, y, 0)) for x, y in ((-a, -a), (a, -a), (a, a), (-a, a))],
           [Vector((x, y, h)) for x, y in ((-b, -b), (b, -b), (b, b), (-b, b))], "concrete")
    return p.done(M, col)


def aa_gun(M, col):
    """light flak gun: cross base, pedestal, cradle, twin barrels at 40 degrees up, a sandbag ring"""
    p = Part("AA gun", [])
    p.box((-1.8, -.15, 0), (1.8, .15, .2), "olive")
    p.box((-.15, -1.8, 0), (.15, 1.8, .2), "olive")
    p.cyl((0, 0, .2), .35, .7, "olive", n=8)
    p.box((-.6, -.4, .9), (.6, .5, 1.4), "olive")
    p.box((-.9, .2, .9), (.9, .3, 1.8), "olive")
    up = Matrix.Translation((0, .2, 1.35)) @ Matrix.Rotation(math.radians(-50), 4, "X")
    for x in (-.18, .18):
        p.box((x - .05, -.05, 0), (x + .05, .05, 2.4), "steel", up @ Matrix.Rotation(0, 4, "X"))
    n = 12
    for i in range(n):
        a = i / n * math.tau
        p.bags(1.25, 3, (math.cos(a) * 2.6, math.sin(a) * 2.6, 0), a + math.pi / 2)
    return p.done(M, col)


# ---------------- buildings

def nissen(M, col, name, length, radius, open_front=False, hangar=False):
    """half-round corrugated hut: arch ribs as flat bands, end walls (a door and windows), or an open front"""
    p = Part(name, [])
    n = 10
    arch = [(math.cos(math.pi * i / n) * radius, math.sin(math.pi * i / n) * radius) for i in range(n + 1)]
    th = .08
    ys = [-length / 2, length / 2]
    for i in range(n):
        (x0, z0), (x1, z1) = arch[i], arch[i + 1]
        for (u0, v0), (u1, v1), s in (((x0, z0), (x1, z1), 1),):
            o = [Vector((u0, ys[0], v0)), Vector((u1, ys[0], v1)), Vector((u1, ys[1], v1)), Vector((u0, ys[1], v0))]
            k = 1 - th / radius
            q = [Vector((v.x * k, v.y, v.z * k)) for v in o]
            p.quad(o[::-1], "tin")
            p.quad(q, "tin")
    # ribs every 2 m
    for y in [ys[0] + .1 + 2 * k for k in range(int(length / 2) + 1)]:
        if y > ys[1]:
            break
        for i in range(n):
            (x0, z0), (x1, z1) = arch[i], arch[i + 1]
            p.poly([Vector((x0 * 1.01, y - .06, z0 * 1.01)), Vector((x1 * 1.01, y - .06, z1 * 1.01)), Vector((x1 * 1.01, y + .06, z1 * 1.01)), Vector((x0 * 1.01, y - .06, z0 * 1.01))],
                   [Vector((x0 * 1.04, y - .06, z0 * 1.04)), Vector((x1 * 1.04, y - .06, z1 * 1.04)), Vector((x1 * 1.04, y + .06, z1 * 1.04)), Vector((x0 * 1.04, y - .06, z0 * 1.04))], "steel", caps=False)
    p.box((-radius - .1, -length / 2 - .1, -.1), (radius + .1, length / 2 + .1, .05), "concrete")
    for end, y in ((0, ys[0]), (1, ys[1])):
        if open_front and end == 1:
            continue
        # end wall: the arch filled with planks, a door in the middle (hangar: big doors)
        dw, dh = (radius * 1.4, radius * .8) if hangar else (1.2, 2.1)
        sgn = -1 if end == 0 else 1
        pts = [Vector((x, y, z)) for x, z in arch]
        inner = [Vector((x, y - sgn * .1, z)) for x, z in arch]
        for i in range(n):
            a, b = arch[i], arch[i + 1]
            # strip between the arch and the door / ground, column by column
            xm = (a[0] + b[0]) / 2
            lo = dh if abs(xm) < dw / 2 else 0
            top = min(a[1], b[1])
            if top > lo:
                p.box((min(a[0], b[0]), y - .05, lo), (max(a[0], b[0]), y + .05, top), "wood" if not hangar else "tin")
        if not hangar:
            p.box((-.6, y - .02 * sgn, 0), (.6, y + .02 * sgn, 2.1), "olive")
            for x in (-radius * .6, radius * .6):
                p.box((x - .4, y + .06 * sgn, 1.2), (x + .4, y + .07 * sgn, 1.8), "glass")
        else:
            p.box((-dw / 2, y + .05 * sgn, 0), (dw / 2, y + .15 * sgn, dh), "tin")
    return p.done(M, col)


def control_tower(M, col):
    """two storey concrete box, a glazed cab on top with a railing walk round it, outside stairs. 6 x 6 m, 9 m"""
    p = Part("Control tower", [])
    s = 3
    p.box((-s, -s, 0), (s, s, 3.2), "white")
    p.box((-s - .3, -s - .3, 3.2), (s + .3, s + .3, 3.45), "concrete")
    p.box((-s, -s, 3.45), (s, s, 6.4), "white")
    p.box((-s - 1, -s - 1, 6.4), (s + 1, s + 1, 6.65), "concrete")
    c = 2.2
    p.box((-c, -c, 6.65), (c, c, 7.4), "white")
    p.box((-c, -c, 7.4), (c, c, 8.6), "glass")
    for x in (-c, c):
        for y in (-c, c):
            p.box((x - .08, y - .08, 7.4), (x + .08, y + .08, 8.6), "white")
    p.box((-c - .3, -c - .3, 8.6), (c + .3, c + .3, 8.9), "concrete_dark")
    # railing round the walk
    for x0, y0, x1, y1 in ((-s - 1, -s - 1, s + 1, -s - .95), (-s - 1, s + .95, s + 1, s + 1), (-s - 1, -s - 1, -s - .95, s + 1), (s + .95, -s - 1, s + 1, s + 1)):
        p.box((x0, y0, 7.6), (x1, y1, 7.65), "steel")
    # windows in rows, a door
    for z in (1.2, 4.4):
        for i in range(3):
            x = -2 + i * 2
            p.box((x - .5, s, z), (x + .5, s + .04, z + 1.1), "glass")
            p.box((x - .5, -s - .04, z), (x + .5, -s, z + 1.1), "glass")
    p.box((-.6, s, 0), (.6, s + .05, 2.2), "olive")
    # outside stairs up the side (+x) to the walk
    steps = 16
    for i in range(steps):
        z = 6.4 * (i + 1) / steps
        y = -s + 6 * i / steps
        p.box((s + .1, y, z - .2), (s + 1, y + 6 / steps + .05, z), "concrete")
    return p.done(M, col)


def runway(M, col):
    """runway tile 30 x 50 m: tarmac, a dashed centre line, edge lines (tiles run along y)"""
    p = Part("Runway", [])
    p.box((-15, -25, -.2), (15, 25, .02), "tarmac")
    for y in (-18, 0, 18):
        p.box((-.3, y - 6, .02), (.3, y + 6, .03), "white")
    for x in (-14, 14):
        p.box((x - .3, -25, .02), (x + .3, 25, .03), "white")
    return p.done(M, col)


def runway_end(M, col):
    """runway threshold tile 30 x 50 m: piano keys at +y, a number block"""
    p = Part("Runway end", [])
    p.box((-15, -25, -.2), (15, 25, .02), "tarmac")
    for i in range(8):
        x = -12.25 + i * 3.5
        if abs(x) < 2:
            continue
        p.box((x - .9, 14, .02), (x + .9, 24, .03), "white")
    p.box((-3, 2, .02), (-.5, 10, .03), "white")
    p.box((.5, 2, .02), (3, 10, .03), "white")
    for x in (-14, 14):
        p.box((x - .3, -25, .02), (x + .3, 25, .03), "white")
    return p.done(M, col)


def apron(M, col):
    """apron / taxiway tile 20 x 20 m: concrete slabs with joints"""
    p = Part("Apron", [])
    for i in range(4):
        for j in range(4):
            x, y = -10 + i * 5, -10 + j * 5
            p.box((x + .03, y + .03, -.2), (x + 4.97, y + 4.97, .02), "apron" if (i + j) % 3 else "concrete")
    return p.done(M, col)


def runway_light(M, col):
    p = Part("Runway light", [])
    p.cyl((0, 0, 0), .08, .35, "steel", n=6)
    p.cyl((0, 0, .35), .12, .12, "lamp", n=6)
    return p.done(M, col)


def windsock(M, col):
    p = Part("Windsock", [])
    p.cyl((0, 0, 0), .06, 6, "white", n=6)
    p.cyl((0, 0, 6), .45, 2.4, "orange", n=8, axis="y", r2=.25)
    return p.done(M, col)


BUILD = [hill_bunker, pillbox, casemate, mg_nest, sandbag_wall, hedgehog, dragon_tooth, aa_gun,
         lambda M, c: nissen(M, c, "Nissen hut", 12, 3), lambda M, c: nissen(M, c, "Hangar arch", 30, 11, hangar=True),
         control_tower, runway, runway_end, apron, runway_light, windsock]


def export():
    import export as exporter
    os.makedirs(OUT, exist_ok=True)
    props = {re.sub(r"[^a-z0-9]+", "-", o.name.lower()).strip("-"): o.data
             for o in bpy.data.objects if o.type == "MESH" and not o.parent and not o.name.startswith("_")}
    for o in list(bpy.context.scene.objects):
        bpy.data.objects.remove(o)
    for name, me in props.items():
        o = bpy.data.objects.new(name, me.copy())
        bpy.context.scene.collection.objects.link(o)
        exporter.export(os.path.join(OUT, name + ".glb"))
        bpy.data.objects.remove(o)
        print("exported", name)


if __name__ == "__main__":
    if "--export" in sys.argv:
        export()
        sys.exit(0)
    a = pw.args()
    out = next((x for x in a if not x.startswith("--")), OUT_BLEND)
    if os.path.exists(out) and "--force" not in sys.argv:
        sys.exit(f"{out} exists (the owner edits it): pass --force to overwrite, or open it with --export")
    for o in list(bpy.data.objects):
        bpy.data.objects.remove(o)
    M = mats()
    col = bpy.context.scene.collection
    x = 0
    for f in BUILD:
        o = f(M, col)
        w = o.dimensions.x
        o.location.x = x + w / 2
        x += w + 4
    os.makedirs(os.path.dirname(out), exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=out)
    print("saved", out)
    for o in bpy.data.objects:
        o.location = (0, 0, 0)
    export()
