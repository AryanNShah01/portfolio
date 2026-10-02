# Builds the shipwreck + seabed and exports Draco GLBs to public/models.
# Run inside Blender (or via the BlenderMCP socket): exec(open(path).read())
import bpy, bmesh, math, random
from mathutils import Vector, Matrix, Quaternion, noise

random.seed(11)
scene = bpy.context.scene
coll = scene.collection
for o in list(bpy.data.objects): bpy.data.objects.remove(o, do_unlink=True)
for m in list(bpy.data.meshes): bpy.data.meshes.remove(m)

# colours: rgb + alpha used as material kind (1 wood, .6 metal, .3 brass/emissive, 0 other)
WOOD = (0.30, 0.20, 0.12, 1.0); DWOOD = (0.17, 0.11, 0.07, 1.0); METAL = (0.22, 0.27, 0.28, 0.6)
RUST = (0.42, 0.20, 0.08, 0.6); BRASS = (0.85, 0.58, 0.22, 0.3); PAPER = (0.75, 0.68, 0.5, 0.0)


def finish(name, bm, color, origin=Vector((0, 0, 0)), smooth=False, rel=False):
    # rel=True: geometry was already built around its pivot, so only place the object at `origin`.
    if origin.length and not rel:
        bmesh.ops.translate(bm, vec=-origin, verts=bm.verts)
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    for p in me.polygons: p.use_smooth = smooth
    attr = me.color_attributes.new("Col", 'FLOAT_COLOR', 'CORNER')
    attr.data.foreach_set('color', list(color) * len(attr.data))
    ob = bpy.data.objects.new(name, me); ob.location = origin; coll.objects.link(ob)
    return ob


def Mx(loc=(0, 0, 0), rot=None, scale=(1, 1, 1)):
    m = Matrix.Translation(loc)
    if rot is not None: m = m @ rot.to_matrix().to_4x4()
    return m @ Matrix.Diagonal((*scale, 1))


def box(bm, c, s, rot=None): bmesh.ops.create_cube(bm, size=1.0, matrix=Mx(c, rot, s))


def cyl(bm, c, r, length, axis='Z', seg=16, r2=None):
    rot = {'Z': None, 'X': Quaternion((0, 1, 0), math.pi / 2), 'Y': Quaternion((1, 0, 0), math.pi / 2)}[axis]
    bmesh.ops.create_cone(bm, cap_ends=True, segments=seg, radius1=r, radius2=(r if r2 is None else r2), depth=length, matrix=Mx(c, rot))


def sph(bm, c, r, sc=(1, 1, 1)): bmesh.ops.create_uvsphere(bm, u_segments=14, v_segments=8, radius=r, matrix=Mx(c, None, sc))


def beam(bm, p0, p1, w, h):
    p0, p1 = Vector(p0), Vector(p1); d = p1 - p0
    if d.length < 1e-4: return
    q = d.to_track_quat('X', 'Z'); box(bm, (p0 + p1) / 2, (d.length, w, h), q)


def torus(bm, c, R, r, rot=None, nu=28, nv=8):
    pts = []
    for i in range(nu):
        a = i / nu * math.tau; ring = []
        for j in range(nv):
            b = j / nv * math.tau
            ring.append(bm.verts.new(((R + r * math.cos(b)) * math.cos(a), (R + r * math.cos(b)) * math.sin(a), r * math.sin(b))))
        pts.append(ring)
    for i in range(nu):
        for j in range(nv):
            bm.faces.new((pts[i][j], pts[(i + 1) % nu][j], pts[(i + 1) % nu][(j + 1) % nv], pts[i][(j + 1) % nv]))
    bmesh.ops.transform(bm, matrix=Mx(c, rot), verts=[v for ring in pts for v in ring])


# ---------------- hull parametrics (ship-local: +X bow, +Y starboard, +Z up) ----------------
HALF = 16.0


def prof(x):
    u = x / HALF
    w = 4.4 * max(0.0, 1 - abs(u) ** (2.2 if u > 0 else 3.4)) ** 0.62
    d = 3.9 * (1 - 0.22 * abs(u) ** 2.5)
    zt = 0.55 * u * u + (1.4 * (u - 0.8) if u > 0.8 else 0.0)
    return max(w, 0.12), d, zt


def hull_pt(x, a):
    w, d, zt = prof(x)
    return Vector((x, w * math.sin(a), zt - d * math.cos(a)))


def hull_y(x, z):
    w, d, zt = prof(x); c = (zt - z) / d
    if c >= 1 or c < 0: return 0.0
    return w * math.sqrt(1 - c * c)


def nz(x, a, k=1.0): return noise.noise(Vector((x * 0.37 * k, a * 2.3 * k, 1.7)))


# breaches (x, a, rx, ra): the big starboard one amidships is the way in
BREACH = [(0.8, 1.0, 4.0, 0.62), (9.5, -0.7, 2.4, 0.45), (-9.0, -1.0, 2.8, 0.4), (13.0, 0.9, 1.6, 0.5), (-3.5, -0.5, 1.8, 0.3)]


def broken(x, a, shrink=1.0):
    for bx, ba, rx, ra in BREACH:
        e = ((x - bx) / (rx * shrink)) ** 2 + ((a - ba) / (ra * shrink)) ** 2
        if e < 1.0 + 0.55 * nz(x, a, 2.0): return True
    if abs(a) > 1.38 and nz(x, a, 3.0) > -0.05 - 1.6 * (abs(a) - 1.38): return True
    return False


# ---------------- hull planking ----------------
NS, NC = 72, 32
bm = bmesh.new(); grid = []
for i in range(NS + 1):
    x = -HALF + 2 * HALF * i / NS; row = []
    for j in range(NC + 1):
        a = -math.pi / 2 + math.pi * j / NC
        p = hull_pt(x, a) + Vector((0.03 * nz(x, a, 4), 0.03 * nz(x, a + 9, 4), 0.03 * nz(x, a + 5, 4)))
        row.append(bm.verts.new(p))
    grid.append(row)
for i in range(NS):
    for j in range(NC):
        xc = -HALF + 2 * HALF * (i + 0.5) / NS; ac = -math.pi / 2 + math.pi * (j + 0.5) / NC
        if broken(xc, ac): continue
        bm.faces.new((grid[i][j], grid[i][j + 1], grid[i + 1][j + 1], grid[i + 1][j]))
bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context='VERTS')
me = bpy.data.meshes.new("hull"); bm.to_mesh(me); bm.free()
for p in me.polygons: p.use_smooth = False
hull = bpy.data.objects.new("hull", me); coll.objects.link(hull)
sol = hull.modifiers.new("sol", 'SOLIDIFY'); sol.thickness = 0.2; sol.offset = -1
with bpy.context.temp_override(object=hull, active_object=hull, selected_objects=[hull]):
    bpy.ops.object.modifier_apply(modifier="sol")
attr = hull.data.color_attributes.new("Col", 'FLOAT_COLOR', 'CORNER'); attr.data.foreach_set('color', list(WOOD) * len(attr.data))

# ---------------- structure: ribs, decks, bulkheads, mast ----------------
bm = bmesh.new()
for k in range(19):
    xr = k * 1.6 - HALF + 1.2; prev = None
    for j in range(NC + 1):
        a = -math.pi / 2 + math.pi * j / NC
        p = hull_pt(xr, a) + Vector((0, -math.sin(a), math.cos(a))).normalized() * 0.12
        if prev is not None and not broken(xr, a - math.pi / NC / 2, 0.62) and abs(a) < 1.45:
            beam(bm, prev, p, 0.2, 0.16)
        prev = p
ZF = -2.35
for xs in range(-13, 13):
    x = xs + 0.5; y = hull_y(x, ZF) * 0.97
    if y > 0.4:
        for k in range(3):
            yy = -y + (2 * y) * (k + 0.5) / 3
            box(bm, (x, yy, ZF), (0.98, 2 * y / 3 - 0.04, 0.1))
for xs in range(-16, -5):   # poop deck (cabin ceiling, helm stands on it)
    x = xs + 0.5; y = hull_y(x, 0.15) * 0.98 or 1.2
    if not (xs in (-9, -8)):
        box(bm, (x, 0, 0.15), (0.98, 2 * min(y, 3.2), 0.1))
for xs in range(9, 16):     # forecastle deck
    x = xs + 0.5; y = hull_y(x, 0.0) * 0.98
    if y > 0.3 and nz(x, 2, 2) > -0.35: box(bm, (x, 0, 0.05), (0.98, 2 * y, 0.1))


def bulkhead(x, zlo, zhi, door=(-0.6, 0.6)):
    for ys in range(-30, 30):
        y = ys * 0.1 + 0.05
        if abs(y) > hull_y(x, (zlo + zhi) / 2) * 0.99: continue
        if door[0] < y < door[1]: continue
        if nz(x, y, 3) > 0.45: continue
        box(bm, (x, y, (zlo + zhi) / 2), (0.1, 0.098, zhi - zlo))


bulkhead(-5.6, ZF, 0.1); bulkhead(-14.6, ZF, 0.1, door=(5, 6)); bulkhead(8.6, ZF, 0.0, door=(5, 6))
cyl(bm, (6.0, 0.3, -0.2), 0.34, 6.0, 'Z', 10, 0.2)
beam(bm, (6.0, 0.3, 2.6), (2.0, 4.8, -3.0), 0.28, 0.28)
for xb in (-2, 3): beam(bm, (xb, -3.0, -0.1), (xb, 3.0, -0.1), 0.22, 0.2)
finish("structure", bm, DWOOD)

# ---------------- boiler room (x -2..2) ----------------
bm = bmesh.new()
cyl(bm, (0, 0, -1.25), 1.15, 4.2, 'X', 24); sph(bm, (2.1, 0, -1.25), 1.15, (0.35, 1, 1)); sph(bm, (-2.1, 0, -1.25), 1.15, (0.35, 1, 1))
for bx in (-1.4, -0.4, 0.6, 1.5): cyl(bm, (bx, 0, -1.25), 1.2, 0.12, 'X', 24)
for bx in (-1.2, 1.2): box(bm, (bx, 0, -2.2), (0.5, 2.0, 0.3))
cyl(bm, (2.4, 0.0, -1.2), 0.6, 0.12, 'X', 20)
for k in range(3): cyl(bm, (2.55, 0.25 * (k - 1), -0.5), 0.1, 0.06, 'X', 10)
finish("boiler", bm, RUST, Vector((0, 0, -1.25)))
bm = bmesh.new()
cyl(bm, (-0.2, 0.3, 1.4), 0.95, 3.0, 'Z', 14, 0.75)
for k in range(3): beam(bm, (-0.2, 0.3, 0.2 + k * 0.1), (-2.2 - k, 1.2 + k, -1.8), 0.14, 0.14)
cyl(bm, (1.0, -0.4, -0.2), 0.14, 1.6, 'Z', 10)
finish("funnel", bm, METAL)
bm = bmesh.new()
for gx, gy, gz in ((2.3, 0.7, -0.6), (2.3, -0.7, -0.9)): cyl(bm, (gx, gy, gz), 0.2, 0.08, 'X', 16)
finish("gauges", bm, BRASS)

# ---------------- cabin / library (x -12 .. -8) ----------------
bm = bmesh.new()
for side in (-1, 1):
    y = side * hull_y(-10, -1.2) * 0.9
    for k in range(4): box(bm, (-10, y, -1.9 + k * 0.62), (3.6, 0.3, 0.05))
    for k in range(5): box(bm, (-10 + (k - 2) * 0.9, y, -1.0), (0.05, 0.3, 2.0))
box(bm, (-10.5, 0, -1.7), (1.5, 0.8, 0.12)); box(bm, (-10.5, 0.3, -2.0), (1.4, 0.06, 0.6)); box(bm, (-10.5, -0.3, -2.0), (1.4, 0.06, 0.6))
box(bm, (-9.4, 0, -2.05), (0.5, 0.5, 0.06)); box(bm, (-9.2, 0, -1.75), (0.06, 0.5, 0.6))
finish("cabin", bm, DWOOD)
bm = bmesh.new()
for side in (-1, 1):
    y = side * (hull_y(-10, -1.2) * 0.9 - 0.12)
    for shelf in range(4):
        x = -11.7
        while x < -8.3:
            wb = 0.07 + random.random() * 0.1; hb = 0.3 + random.random() * 0.22
            if random.random() > 0.12:
                ang = (random.random() - 0.5) * 0.4 if random.random() < 0.15 else 0
                box(bm, (x + wb / 2, y, -1.9 + shelf * 0.62 + hb / 2 + 0.03), (wb, 0.22, hb), Quaternion((1, 0, 0), ang))
            x += wb + 0.01
finish("books", bm, PAPER)
bm = bmesh.new(); box(bm, (-10.5, 0, -1.63), (1.1, 0.7, 0.02), Quaternion((0, 0, 1), 0.1))
finish("map", bm, PAPER)
bm = bmesh.new(); cyl(bm, (-10.95, 0.25, -1.45), 0.06, 0.3, 'Z', 8); sph(bm, (-10.95, 0.25, -1.24), 0.12)
finish("lamp", bm, BRASS)

# ---------------- helm on the poop deck ----------------
bm = bmesh.new()
torus(bm, (0, 0, 0), 0.62, 0.05, Quaternion((1, 0, 0), math.pi / 2))
for k in range(8):
    a = k / 8 * math.tau
    beam(bm, (0, 0, 0), (0.62 * math.cos(a), 0, 0.62 * math.sin(a)), 0.06, 0.06)
    beam(bm, (0.62 * math.cos(a), 0, 0.62 * math.sin(a)), (0.85 * math.cos(a), 0, 0.85 * math.sin(a)), 0.07, 0.07)
cyl(bm, (0, 0, 0), 0.12, 0.3, 'Y', 12)
finish("wheel", bm, BRASS, Vector((-14.0, 0.45, 1.25)), rel=True)
bm = bmesh.new()
box(bm, (-14.0, 0.0, 0.75), (0.4, 0.6, 1.1)); box(bm, (-12.6, 0, 0.62), (0.9, 1.5, 0.85))
finish("helm_base", bm, DWOOD)
bm = bmesh.new()
v = [bm.verts.new(p) for p in ((-0.4, -0.65, 0), (0.4, -0.65, 0), (0.4, 0.65, 0), (-0.4, 0.65, 0))]
bm.faces.new(v)
sc = finish("screen", bm, (0.1, 0.9, 0.7, 0.0), Vector((-12.6, 0, 1.08)), rel=True)
sc.rotation_euler = (0, 0.45, 0)

# ---------------- porthole on the forward bulkhead (x ~ 8.6) ----------------
bm = bmesh.new()
torus(bm, (0, 0, 0), 0.8, 0.09, Quaternion((0, 1, 0), math.pi / 2))
for k in range(8):
    a = k / 8 * math.tau; beam(bm, (0, 0.88 * math.cos(a), 0.88 * math.sin(a)), (0, 1.02 * math.cos(a), 1.02 * math.sin(a)), 0.12, 0.12)
finish("porthole", bm, BRASS, Vector((8.5, 0, -1.0)), rel=True)
bm = bmesh.new(); cyl(bm, (0, 0, 0), 0.74, 0.04, 'X', 32)
finish("iris", bm, (0.5, 0.9, 1.0, 0.0), Vector((8.52, 0, -1.0)), rel=True)

# ---------------- cargo hold & chest (x 3..8) ----------------
bm = bmesh.new()
for (x, y, z, s) in [(4.5, -1.7, -1.85, 0.9), (4.5, -0.7, -1.85, 0.9), (5.5, -2.0, -1.9, 0.8), (4.8, -1.3, -1.0, 0.8),
                     (6.6, 1.7, -1.85, 0.9), (7.6, 1.3, -1.9, 0.8), (6.8, 1.6, -1.05, 0.7)]:
    q = Quaternion((0, 0, 1), random.random() * 0.5 - 0.25)
    box(bm, (x, y, z), (s, s, s), q); box(bm, (x, y, z), (s * 1.03, s * 0.12, s * 1.03), q)
finish("crates", bm, WOOD)
bm = bmesh.new()
for (x, y) in [(3.4, 1.9), (4.3, 2.2), (3.8, 1.1), (7.5, -1.6)]:
    cyl(bm, (x, y, -1.85), 0.42, 0.9, 'Z', 14); cyl(bm, (x, y, -1.55), 0.45, 0.06, 'Z', 14); cyl(bm, (x, y, -2.15), 0.45, 0.06, 'Z', 14)
finish("barrels", bm, DWOOD)
CHX, CHY, CHZ = 7.35, -0.7, -2.3
bm = bmesh.new()
box(bm, (0, 0, 0.3), (1.1, 0.7, 0.6)); box(bm, (0, 0, 0.3), (1.12, 0.1, 0.62)); box(bm, (0.3, 0, 0.3), (0.08, 0.72, 0.62)); box(bm, (-0.3, 0, 0.3), (0.08, 0.72, 0.62))
finish("chest_body", bm, DWOOD, Vector((CHX, CHY, CHZ)), rel=True)
bm = bmesh.new()
box(bm, (0.0, 0.35, 0.09), (1.1, 0.7, 0.18)); box(bm, (0.3, 0.35, 0.09), (0.08, 0.72, 0.2)); box(bm, (-0.3, 0.35, 0.09), (0.08, 0.72, 0.2))
finish("chest_lid", bm, DWOOD, Vector((CHX, CHY - 0.35, CHZ + 0.6)), rel=True)
bm = bmesh.new(); box(bm, (0, 0, 0), (0.14, 0.05, 0.18))
finish("chest_lock", bm, BRASS, Vector((CHX, CHY + 0.37, CHZ + 0.58)), rel=True)
bm = bmesh.new()
for k in range(30):
    sph(bm, (random.uniform(-0.45, 0.45), random.uniform(-0.26, 0.26), 0.5 + random.random() * 0.08), 0.085, (1, 1, 0.45))
finish("gold", bm, (1.0, 0.75, 0.2, 0.3), Vector((CHX, CHY, CHZ)), rel=True)

# ---------------- export ----------------
out = r"C:\Users\Aryan\abyssal-forge\public\models" + "\\"
sel = list(bpy.data.objects)


def export(objs, path):
    for o in bpy.data.objects: o.select_set(False)
    for o in objs: o.select_set(True)
    with bpy.context.temp_override(object=objs[0], active_object=objs[0], selected_objects=objs):
        bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', use_selection=True, export_apply=True,
                                  export_materials='NONE', export_yup=True,
                                  export_draco_mesh_compression_enable=True, export_draco_mesh_compression_level=7,
                                  export_draco_position_quantization=13, export_draco_normal_quantization=9,
                                  export_draco_color_quantization=8)


export(sel, out + "wreck.glb")
print("objects", len(bpy.data.objects), "tris", sum(len(o.data.polygons) for o in bpy.data.objects))
