"""
Gun parts (rough first pass): for workshop guns WITHOUT a rig, cut the bolt (and the mag, when weapon.json has a `mag`
point) out of the one mesh into bones of a new `<id>.rig` (bones `body`, `bolt`, `mag`), and key rough clips:
  bolt / straight-pull: `<id>.cycle` (bolt turns up, back, forward, down; straight-pull: back / forward only)
  lever / pump / semi / auto / pistol: `<id>.cycle` (bolt back, held, home) + semi / auto / pistol `<id>.shoot` (jolt back)
  mag: `<id>.eject-mag` (drops out) + `<id>.insert-mag` (frame 0 out, 4 in, bolt racked 4..9)
Bolt verts: loose parts near the `bolt` point (the handle) + the bolt body behind it along the bore; else a sphere.
Guns with a rig are left alone. Writes a backup `guns.workshop.before-parts.blend` first, then saves the workshop.
Then export: `gun-export.py [-- <id> ...]`. Owner refines bones / weights / clips in the workshop.

  Blender -b assets/models/weapons/guns/guns.workshop.blend -P tools/blender/packs/gun-parts.py [-- <id> ...]
"""
import bpy, bmesh, os, sys, json, shutil, math
from mathutils import Vector, Quaternion

W = bpy.data.filepath
GUNS = os.path.dirname(W)
args = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
shutil.copy2(W, os.path.join(GUNS, "guns.workshop.before-parts.blend"))
g2b = lambda p: Vector((p[0], -p[2], p[1]))
scene = bpy.context.scene
FPS = scene.render.fps or 24
report = []


def islands(bm):
    """loose parts: lists of vert indices"""
    seen, out = set(), []
    for v in bm.verts:
        if v.index in seen: continue
        stack, part = [v], []
        seen.add(v.index)
        while stack:
            a = stack.pop(); part.append(a.index)
            for e in a.link_edges:
                b = e.other_vert(a)
                if b.index not in seen: seen.add(b.index); stack.append(b)
        out.append(part)
    return out


def pick(co, parts, at, radius, total):
    """loose parts whose centre is within radius of `at` (small ones only), else verts in a sphere"""
    got = []
    for part in parts:
        if len(part) > total * .06: continue
        c = sum((co[i] for i in part), Vector()) / len(part)
        if (c - at).length < radius: got += part
    return got or [i for i, p in enumerate(co) if (p - at).length < radius * .6]


def key(rig, act, bone, frames):
    """frames: [(frame, (dx, dy, dz) in bone-free world axes, roll deg about the bore)]"""
    ad = rig.animation_data or rig.animation_data_create()
    ad.action = act
    pb = rig.pose.bones[bone]; pb.rotation_mode = "QUATERNION"
    for f, d, roll in frames:
        pb.location = Vector(d)
        pb.rotation_quaternion = Quaternion((0, 1, 0), math.radians(roll))
        pb.keyframe_insert("location", frame=f); pb.keyframe_insert("rotation_quaternion", frame=f)
    act.use_fake_user = True
    ad.action = None


for col in list(scene.collection.children):
    gid = col.name
    if args and gid not in args: continue
    objs = list(col.all_objects)
    if any(o.type == "ARMATURE" and ".hands" not in o.name for o in objs): continue
    meshes = [o for o in objs if o.type == "MESH" and ".hands" not in o.name]
    wf = os.path.join(GUNS, gid, "weapon.json")
    if not meshes or not os.path.exists(wf): continue
    spec = json.load(open(wf)); pts = spec.get("points") or {}; action = spec.get("action", "semi")
    if "bolt" not in pts or action in ("break",): report.append(f"{gid}: skipped ({action})"); continue
    off = Vector((col.get("x", 0), 0, 0))
    bolt = g2b(pts["bolt"]) + off
    bore = g2b(pts.get("muzzle", pts["bolt"])) + off
    head = Vector((off.x, bolt.y, bore.z))  # bolt bone on the bore, at the handle
    mag = g2b(pts["mag"]) + off if "mag" in pts and action not in ("bolt", "straight-pull", "lever", "pump") else None
    # one mesh to weight
    ob = meshes[0]
    if len(meshes) > 1:
        bpy.ops.object.select_all(action="DESELECT")
        for m in meshes: m.select_set(True)
        bpy.context.view_layer.objects.active = ob
        bpy.ops.object.join()
    mw = ob.matrix_world
    bm = bmesh.new(); bm.from_mesh(ob.data); bm.verts.ensure_lookup_table()
    co = [mw @ v.co for v in bm.verts]
    parts = islands(bm); n = len(co)
    bv = set(pick(co, parts, bolt, .04, n))
    # bolt body: thin parts on the bore just behind / under the handle
    for part in parts:
        if len(part) > n * .06: continue
        c = sum((co[i] for i in part), Vector()) / len(part)
        if abs(c.x - off.x) < .02 and abs(c.z - bore.z) < .025 and bolt.y - .12 < c.y < bolt.y + .06: bv.update(part)
    mv = set(pick(co, parts, mag, .06, n)) - bv if mag else set()
    bm.free()
    # rig
    arm = bpy.data.armatures.new(gid + ".rig"); rig = bpy.data.objects.new(gid + ".rig", arm)
    col.objects.link(rig)
    bpy.context.view_layer.objects.active = rig
    bpy.ops.object.mode_set(mode="EDIT")
    body = arm.edit_bones.new("body"); body.head = off; body.tail = off + Vector((0, 0, .05))
    b = arm.edit_bones.new("bolt"); b.head = head; b.tail = head + Vector((0, .05, 0)); b.parent = body
    if mv:
        m = arm.edit_bones.new("mag"); m.head = mag; m.tail = mag + Vector((0, .05, 0)); m.parent = body
    bpy.ops.object.mode_set(mode="OBJECT")
    # weights
    groups = {nm: ob.vertex_groups.get(nm) or ob.vertex_groups.new(name=nm) for nm in ("body", "bolt", "mag")}
    for i in range(n):
        g = "bolt" if i in bv else "mag" if i in mv else "body"
        groups[g].add([i], 1.0, "REPLACE")
    mod = ob.modifiers.new("rig", "ARMATURE"); mod.object = rig
    mw0 = ob.matrix_world.copy(); ob.parent = rig; ob.matrix_world = mw0
    # clips (bone local axes: bolt Y = forward along the bore, so back = -y; roll about Y lifts the handle)
    back = .08 if action in ("bolt", "straight-pull") else .05
    up = 0 if action != "bolt" else (60 if bolt.x >= off.x else -60)
    cyc = bpy.data.actions.new(gid + ".cycle")
    if action == "bolt":
        key(rig, cyc, "bolt", [(0, (0, 0, 0), 0), (3, (0, 0, 0), up), (7, (0, -back, 0), up), (11, (0, -back, 0), up), (15, (0, 0, 0), up), (18, (0, 0, 0), 0)])
    else:
        key(rig, cyc, "bolt", [(0, (0, 0, 0), 0), (4, (0, -back, 0), 0), (10, (0, -back, 0), 0), (13, (0, 0, 0), 0)])
    clips = ["cycle"]
    if action in ("semi", "auto", "pistol"):
        key(rig, bpy.data.actions.new(gid + ".shoot"), "bolt", [(0, (0, 0, 0), 0), (1, (0, -back, 0), 0), (3, (0, 0, 0), 0)])
        clips.append("shoot")
    if mv:
        drop = (0, 0, -.25)
        key(rig, bpy.data.actions.new(gid + ".eject-mag"), "mag", [(0, (0, 0, 0), 0), (4, drop, 0)])
        ins = bpy.data.actions.new(gid + ".insert-mag")
        key(rig, ins, "mag", [(0, drop, 0), (4, (0, 0, 0), 0), (9, (0, 0, 0), 0)])
        key(rig, ins, "bolt", [(0, (0, 0, 0), 0), (4, (0, 0, 0), 0), (6, (0, -back, 0), 0), (9, (0, 0, 0), 0)])
        clips += ["eject-mag", "insert-mag"]
    report.append(f"{gid}: {action} bolt={len(bv)}v mag={len(mv)}v / {n} clips={clips}")

bpy.ops.wm.save_as_mainfile(filepath=W)
print("\n".join("PARTS " + r for r in report))
