"""Gun palette: every gun mesh in the workshop gets ONE material `gun` (4x4 colour texture + 4x4 metal/rough texture).
Each face is UV'd onto the slot nearest its old material colour (wood leans wood), and gets that colour as vertex colour
(`Col`, for the game: game-mesh draws base colour x COLOR_0, no textures yet). Re-run safe (faces already on `gun` keep their slot).
Edit the slots below (or the PNGs) and re-run to recolour all guns.

  Blender -b assets/models/weapons/guns/guns.workshop.blend -P tools/blender/packs/gun-palette.py
"""
import bpy, os, colorsys
import bmesh

HERE = os.path.dirname(os.path.abspath(__file__))
TEX = os.path.abspath(os.path.join(HERE, "..", "..", "..", "assets", "textures", "palette"))
os.makedirs(TEX, exist_ok=True)

# (name, linear rgb, metallic, roughness), row major from the top left
SLOTS = [
    ("wood.dark", (.10, .055, .03), 0, .7), ("wood.light", (.30, .16, .07), 0, .65), ("wood.red", (.20, .08, .04), 0, .65), ("bakelite", (.03, .022, .018), 0, .5),
    ("black", (.022, .022, .022), .8, .55), ("blued", (.035, .04, .05), .9, .4), ("parkerized", (.055, .055, .05), .7, .75), ("steel.dark", (.09, .09, .095), .9, .5),
    ("steel", (.16, .16, .165), 1, .45), ("grey", (.26, .26, .26), .8, .55), ("steel.bright", (.45, .45, .46), 1, .3), ("brass", (.55, .38, .13), 1, .35),
    ("copper", (.5, .24, .11), 1, .4), ("leather", (.17, .09, .045), 0, .8), ("wood.grey", (.14, .11, .08), 0, .75), ("red", (.4, .05, .04), 0, .6),
]
WOOD = {0, 1, 2, 13, 14}
N = 4


def image(name, pixels):
    path = os.path.join(TEX, name + ".png")
    img = bpy.data.images.get(name) or bpy.data.images.new(name, N, N, alpha=False)
    img.colorspace_settings.name = "sRGB" if name == "guns" else "Non-Color"
    flat = []
    for y in range(N):  # blender images start bottom left
        for x in range(N):
            flat += list(pixels[(N - 1 - y) * N + x]) + [1]
    img.pixels = flat
    img.filepath_raw = path; img.file_format = "PNG"; img.save()
    img.filepath = path
    return img


def srgb(c): return tuple((x * 12.92 if x <= .0031308 else 1.055 * x ** (1 / 2.4) - .055) for x in c)


col_img = image("guns", [srgb(s[1]) for s in SLOTS])
pbr_img = image("guns.pbr", [(0, s[3], s[2]) for s in SLOTS])  # glTF: G roughness, B metallic

mat = bpy.data.materials.get("gun") or bpy.data.materials.new("gun")
mat.use_nodes = True
nt = mat.node_tree; nt.nodes.clear()
out = nt.nodes.new("ShaderNodeOutputMaterial")
bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
tc = nt.nodes.new("ShaderNodeTexImage"); tc.image = col_img; tc.interpolation = "Closest"
tp = nt.nodes.new("ShaderNodeTexImage"); tp.image = pbr_img; tp.interpolation = "Closest"
sep = nt.nodes.new("ShaderNodeSeparateColor")
nt.links.new(tc.outputs["Color"], bsdf.inputs["Base Color"])
nt.links.new(tp.outputs["Color"], sep.inputs[0])
nt.links.new(sep.outputs[1], bsdf.inputs["Roughness"])
nt.links.new(sep.outputs[2], bsdf.inputs["Metallic"])
nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])


def colour_of(m):
    if not m: return (.1, .1, .1)
    if m.name == "gun": return None
    if m.use_nodes and m.node_tree:
        for n in m.node_tree.nodes:
            if n.type in ("BSDF_PRINCIPLED", "BSDF_DIFFUSE"):
                return tuple(n.inputs[0].default_value[:3])
    return tuple(m.diffuse_color[:3])


def nearest(c, name):
    """Group by hue first (wood / brass / copper / red / metal), then the slot nearest in lightness."""
    r, g, b = srgb(c)
    h, l, sat = colorsys.rgb_to_hls(r, g, b)
    chroma = max(r, g, b) - min(r, g, b)
    if "wood" in name.lower() or (chroma > .06 and .0 <= h < .11 and l < .5): group = [0, 1, 2, 14, 13, 3]
    elif chroma > .1 and .11 <= h < .2: group = [11]
    elif chroma > .15 and (h > .95 or h < .02): group = [15]
    else: group = [4, 5, 6, 7, 8, 9, 10]
    def d(i):
        sr = srgb(SLOTS[i][1])
        return sum((x - y) ** 2 for x, y in zip((r, g, b), sr))
    return min(group, key=d)


def uv_of(i): return ((i % N + .5) / N, 1 - (i // N + .5) / N)


done = 0
for o in bpy.data.objects:
    if o.type != "MESH" or o.library or o.name.endswith(".hands.body"): continue
    me = o.data
    if me.library: me = me.make_local(); o.data = me
    slots = [nearest(colour_of(m), m.name if m else "") if colour_of(m) is not None else None for m in me.materials]
    uvl = me.uv_layers.get("palette") or me.uv_layers.new(name="palette")
    old = {}
    if "palette" in me.uv_layers and me.materials and me.materials[0] and me.materials[0].name == "gun":
        for p in me.polygons:
            u, v = uvl.data[p.loop_start].uv
            old[p.index] = int((1 - v) * N) * N + int(u * N)
    ca = me.color_attributes.get("Col") or me.color_attributes.new("Col", "FLOAT_COLOR", "CORNER")
    for p in me.polygons:
        i = old.get(p.index)
        if i is None:
            i = slots[p.material_index] if p.material_index < len(slots) and slots[p.material_index] is not None else 7
        u, v = uv_of(i)
        for li in p.loop_indices:
            uvl.data[li].uv = (u, v)
            ca.data[li].color = SLOTS[i][1] + (1,)
        p.material_index = 0
    me.uv_layers.active = uvl; uvl.active_render = True
    me.materials.clear(); me.materials.append(mat)
    done += 1

for m in list(bpy.data.materials):
    if m.users == 0: bpy.data.materials.remove(m)
bpy.ops.wm.save_mainfile()
print("PALETTE meshes", done, "materials left", [m.name for m in bpy.data.materials])
