"""
The six room types, with the front walls taken off like a doll's house. Run for each room:

  blender -b -P room.py -- <assets> <out> build <room>           furniture, bedding and walls (room-<room>.blend and .glb)
  blender -b -P room.py -- <assets> <out> color <room>           the colours of everything on one picture
  blender -b -P room.py -- <assets> <out> light <room> day       the light by day, and then "night"
  blender -b -P room.py -- <assets> <out> preview <room> day     only to look at

The floor has the real size and the beds follow the bed type; where the furniture stands is an example.
"""
import random

__import__('sys').path.insert(0, __import__('os').path.dirname(__import__('os').path.abspath(__file__)))
from common import *  # noqa: E402

A, OUT, JOB, *REST = args()
SAMPLES = int(os.environ.get('SAMPLES', 96))
HEIGHT = 2.9

# size in square metres, widths of the beds, sofa, second bedroom
ROOMS = {
    'single': (24, [1.0], False, False),
    'double': (32, [1.6], False, False),
    'twin': (36, [1.0, 1.0], False, False),
    'king': (48, [1.85], True, False),
    'junior': (68, [2.0], True, False),
    'presidential': (140, [2.15], True, True),
}

scene = clean()
rnd = random.Random(5)


def tex(name):
    return f'{A}/tex/{name}_diffuse.jpg'


def woven(path, base, colors, repeats, w=1024, h=256):
    """The border of a netela: diamonds in diamonds"""
    x = (np.arange(w) + 0.5) / (w / repeats)
    y = np.abs((np.arange(h) + 0.5) / h * 2 - 1)[:, None]
    away = np.abs(x % 1 - 0.5) * 2 + y
    pixels = np.ones((h, w, 4), dtype=np.float32)
    pixels[..., :3] = base
    for size, color in zip((0.94, 0.66, 0.36), colors):
        pixels[away <= size] = (*color, 1)
    thread = 1 - 0.10 * (np.indices((h, w)).sum(axis=0) // 2 % 2)
    pixels[..., :3] *= thread[..., None]
    save(pixels, path, 1)


def materials():
    if not os.path.exists(f'{OUT}/weave.png'):
        woven(f'{OUT}/weave.png', (0.80, 0.76, 0.68), ((0.25, 0.03, 0.045), (0.72, 0.42, 0.10), (0.03, 0.09, 0.07)), 9)
        woven(f'{OUT}/weave-green.png', (0.035, 0.10, 0.08), ((0.72, 0.42, 0.10), (0.035, 0.10, 0.08), (0.80, 0.76, 0.68)), 8)
    material('wall', (0.80, 0.78, 0.735), 0.9)
    material('cut', (0.022, 0.058, 0.046), 0.6)
    material('parquet', image=tex('rectangular_parquet'), scale=1.9, rough=0.45)
    material('teak', image=tex('teak_veneer'), scale=1.4, rough=0.5)
    material('walnut', image=tex('walnut_veneer'), scale=1.4, rough=0.5)
    material('marble', image=tex('marble_01'), scale=2.0, tint=(0.88, 0.99, 1.16), rough=0.25)
    material('sheet', (0.86, 0.85, 0.83), 0.95)
    material('duvet', (0.84, 0.82, 0.785), 0.95)
    material('pine', (0.045, 0.125, 0.10), 0.9)
    material('sand', (0.52, 0.44, 0.33), 0.95)
    material('madder', (0.27, 0.045, 0.055), 0.95)
    material('drape', (0.60, 0.55, 0.47), 0.95)
    material('rugwool', image=tex('curly_teddy_natural'), scale=0.8, tint=(0.86, 0.95, 0.98), rough=1)
    material('weave', image=f'{OUT}/weave.png', scale=1, rough=0.95)
    material('weavegreen', image=f'{OUT}/weave-green.png', scale=1, rough=0.95)
    material('clay', (0.028, 0.022, 0.020), 0.35)
    material('china', (0.85, 0.85, 0.83), 0.2)
    material('brass', (0.55, 0.37, 0.15), 0.35)
    material('bronze', (0.045, 0.040, 0.036), 0.5)
    material('water', (0.30, 0.55, 0.58), 0.05)
    material('shade', (0.86, 0.76, 0.60), 0.9, emit=(1, 0.66, 0.36), power=0)


# ---- Shapes --------------------------------------------------------------------------------------
def smooth(o, angle=50):
    only(o)
    bpy.ops.object.shade_smooth_by_angle(angle=math.radians(angle))
    return o


def soft(w, h, d, x, y, z, m, r=0.05, turn=0, tilt=0, puff=0.0):
    """A box with round edges, a little swollen when it is a cushion"""
    b = Builder()
    b.box(w, h, d, 0, 0, 0, m)
    o = b.build('soft')
    only(o)
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.mesh.remove_doubles(threshold=0.0001)
    if puff:
        bpy.ops.mesh.subdivide(number_cuts=7)
    bpy.ops.object.mode_set(mode='OBJECT')
    if puff:
        for v in o.data.vertices:
            u = [v.co[0] / (w / 2), v.co[1] / (d / 2), v.co[2] / (h / 2)]
            bulge = [(1 - u[1] ** 2) * (1 - u[2] ** 2), (1 - u[0] ** 2) * (1 - u[2] ** 2), (1 - u[0] ** 2) * (1 - u[1] ** 2)]
            for k in range(3):
                v.co[k] += (1 if u[k] > 0 else -1) * (abs(u[k]) > 0.99) * bulge[k] * puff
    bevel = o.modifiers.new('round', 'BEVEL')
    bevel.width, bevel.segments, bevel.limit_method, bevel.angle_limit = min(r, w / 2.1, h / 2.1, d / 2.1), 3, 'ANGLE', math.radians(40)
    bpy.ops.object.modifier_apply(modifier='round')
    o.rotation_euler = (tilt, 0, turn)
    o.location = to_blender(x, y, z)
    bpy.ops.object.transform_apply(location=True, rotation=True)
    return smooth(o, 60)


def pillow(w, d, h, x, y, z, m, tilt=0.0, turn=0.0, roll=0.0):
    """Thin at the seam, full in the middle, with corners that stand out"""
    n = 14
    verts, faces, uvs = [], [], []
    for side in (1, -1):
        for j in range(n + 1):
            for i in range(n + 1):
                u, v = i / n * 2 - 1, j / n * 2 - 1
                full = max(0, (1 - abs(u) ** 2.6) * (1 - abs(v) ** 2.6)) ** 0.55
                pull = 1 - 0.07 * (1 - v * v) * abs(u) ** 3, 1 - 0.07 * (1 - u * u) * abs(v) ** 3
                crease = 0.035 * math.sin(u * 5 + v * 3 + x * 9) * math.sin(v * 6 - u * 2) * full
                verts.append((u * w / 2 * pull[0], v * d / 2 * pull[1], side * h / 2 * (full + crease)))
                uvs.append((u * w / 2, v * d / 2))
    size = (n + 1) ** 2
    for s in (0, 1):
        for j in range(n):
            for i in range(n):
                a = s * size + j * (n + 1) + i
                f = (a, a + 1, a + n + 2, a + n + 1)
                faces.append(f if s == 0 else f[::-1])
    mesh = bpy.data.meshes.new('pillow')
    mesh.from_pydata(verts, [], faces)
    layer = mesh.uv_layers.new(name='uv')
    for loop in mesh.loops:
        layer.data[loop.index].uv = uvs[loop.vertex_index]
    mesh.materials.append(bpy.data.materials[m])
    o = bpy.data.objects.new('pillow', mesh)
    scene.collection.objects.link(o)
    o.rotation_mode = 'YXZ'
    o.rotation_euler = (tilt, roll, turn)
    o.location = to_blender(x, y, z)
    only(o)
    bpy.ops.object.transform_apply(location=True, rotation=True)
    return smooth(o, 80)


def lathe(outline, x, y, z, m, sides=28):
    b = Builder()
    for (r0, h0), (r1, h1) in zip(outline, outline[1:]):
        for i in range(sides):
            a, c = 2 * math.pi * i / sides, 2 * math.pi * (i + 1) / sides
            p = [(x + math.cos(t) * r, y + h, z + math.sin(t) * r) for t, r, h in ((c, r0, h0), (a, r0, h0), (a, r1, h1), (c, r1, h1))]
            b.quad(*p, m, uv=[(c * 0.1, h0), (a * 0.1, h0), (a * 0.1, h1), (c * 0.1, h1)])
    o = b.build('lathe')
    only(o)
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.mesh.remove_doubles(threshold=0.0003)
    bpy.ops.object.mode_set(mode='OBJECT')
    return smooth(o, 50)


def cloth(w, d, x, y, z, m, on, frames=70, step=0.034, thick=0.0, stiff=12, uv=None):
    """Lets a piece of cloth fall on other things"""
    nx, nz = max(2, round(w / step)), max(2, round(d / step))
    verts = [to_blender(x - w / 2 + w * i / nx, y + 0.004 * math.sin(i * 0.9) * math.sin(j * 0.7), z - d / 2 + d * j / nz) for j in range(nz + 1) for i in range(nx + 1)]
    faces = [(a, a + nx + 1, a + nx + 2, a + 1) for j in range(nz) for i in range(nx) for a in (j * (nx + 1) + i,)]
    mesh = bpy.data.meshes.new('cloth')
    mesh.from_pydata(verts, [], faces)
    layer = mesh.uv_layers.new(name='uv')
    for loop in mesh.loops:
        i, j = loop.vertex_index % (nx + 1), loop.vertex_index // (nx + 1)
        layer.data[loop.index].uv = (w * i / nx, d * j / nz) if uv is None else (uv[0] * i / nx, uv[1] * j / nz)
    mesh.materials.append(bpy.data.materials[m])
    o = bpy.data.objects.new('cloth', mesh)
    scene.collection.objects.link(o)
    for other in on:
        only(other)
        other.modifiers.new('hit', 'COLLISION')
        other.collision.thickness_outer = 0.006
        other.collision.cloth_friction = 30
    sim = o.modifiers.new('cloth', 'CLOTH')
    s = sim.settings
    s.quality, s.mass = 8, 0.35
    s.tension_stiffness = s.compression_stiffness = stiff
    s.shear_stiffness, s.bending_stiffness, s.air_damping = 5, 0.6, 1.5
    sim.collision_settings.distance_min = 0.006
    sim.collision_settings.collision_quality = 3
    sim.point_cache.frame_start, sim.point_cache.frame_end = 1, frames
    for f in range(1, frames + 1):
        scene.frame_set(f)
    only(o)
    bpy.ops.object.modifier_apply(modifier='cloth')
    scene.frame_set(1)
    for other in on:
        other.modifiers.remove(other.modifiers['hit'])
    if thick:
        solid = o.modifiers.new('thick', 'SOLIDIFY')
        solid.thickness, solid.offset = thick, 1
        only(o)
        bpy.ops.object.modifier_apply(modifier='thick')
    even = o.modifiers.new('even', 'SMOOTH')
    even.factor, even.iterations = 0.5, 3
    only(o)
    bpy.ops.object.modifier_apply(modifier='even')
    return smooth(o, 80)


loaded = {}


def put(name, x, z, turn=0.0, scale=1.0, y=0.0, most=3500, dye=None):
    """A free model by its name, standing at a place"""
    if name not in loaded:
        parts = append(f'{A}/{name}/{name}.blend')
        for o in parts:
            only(o)
            for mod in list(o.modifiers):
                if mod.type != 'WEIGHTED_NORMAL':
                    o.modifiers.remove(mod)
            if o.data.shape_keys:
                bpy.ops.object.shape_key_remove(all=True)
            count = len(o.data.polygons)
            limit = 700 if 'dirt' in o.name else most
            if count > limit:
                cut = o.modifiers.new('less', 'DECIMATE')
                cut.ratio = limit / count
                bpy.ops.object.modifier_apply(modifier='less')
            o.data.uv_layers[0].name = 'uv'
            o.parent = None
            o.matrix_world = o.matrix_world.copy()
            bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
            o['own'] = 1
            o.hide_render = True
        loaded[name] = parts
    made = []
    for o in loaded[name]:
        c = o.copy()
        c.data = o.data.copy()
        c.hide_render = False
        c.location, c.rotation_euler, c.scale = to_blender(x, y, z), (0, 0, turn), (scale,) * 3
        scene.collection.objects.link(c)
        only(c)
        bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
        made.append(c)
    return made


# ---- The room --------------------------------------------------------------------------------------
def build(room):
    size, beds, sofa, guest = ROOMS[room]
    materials()
    W = math.sqrt(size * 1.28)
    D = size / W
    left, right, back, front = -W / 2, W / 2, -D / 2, D / 2
    big = size >= 60
    lamps = []

    b = Builder()
    # Faces that the camera never sees are left out: they would only take room on the pictures
    b.box(W + 0.4, 0.3, D + 0.4, 0, -0.15, 0, 'cut', 'tbkl')
    b.box(W + 0.4, 0.002, 0.2, 0, -0.001, front + 0.1, 'cut', 'lrbkf')
    b.box(0.2, 0.002, D, right + 0.1, -0.001, 0, 'cut', 'lrbkf')
    b.quad((left, 0, front), (right, 0, front), (right, 0, back), (left, 0, back), 'parquet')
    b.box(W + 0.4, HEIGHT, 0.2, 0, HEIGHT / 2, back - 0.1, 'wall', 'tbkl')
    b.box(W + 0.42, 0.04, 0.22, 0, HEIGHT + 0.02, back - 0.1, 'cut', 'b')
    b.box(W, 0.11, 0.02, 0, 0.055, back + 0.01, 'wall', 'bk')  # skirting
    # The window wall, from floor to ceiling
    w0, w1 = back + D * 0.34, front - 0.45
    for z0, z1 in ((back - 0.2, w0), (w1, front)):
        b.box(0.2, HEIGHT, z1 - z0, left - 0.1, HEIGHT / 2, (z0 + z1) / 2, 'wall', 'tbkl')
    b.box(0.2, 0.28, w1 - w0, left - 0.1, HEIGHT - 0.14, (w0 + w1) / 2, 'wall', 'tl')
    b.box(0.2, 0.06, w1 - w0, left - 0.1, 0.03, (w0 + w1) / 2, 'bronze', 'b')
    b.box(0.22, 0.04, D + 0.21, left - 0.1, HEIGHT + 0.02, 0.105, 'cut', 'bk')
    panes = max(2, round((w1 - w0) / 1.3))
    for i in range(panes + 1):
        b.box(0.07, HEIGHT - 0.34, 0.05, left - 0.1, HEIGHT / 2 - 0.11, w0 + (w1 - w0) * i / panes, 'bronze', 'tb')
    b.box(0.03, 0.03, w1 - w0 + 0.7, left + 0.12, HEIGHT - 0.2, (w0 + w1) / 2, 'bronze')
    b.build('shell')

    # Curtains, gathered at both ends of the window
    b = Builder()
    for start, way in ((w0 - 0.25, 1), (w1 + 0.2, -1)):
        length, folds = min(0.85, (w1 - w0) * 0.24), 9
        steps = folds * 8
        p = [(left + 0.13 + 0.055 * math.sin(i / steps * folds * 2 * math.pi) * (0.75 + 0.25 * math.sin(i * 0.37)), start + way * length * i / steps) for i in range(steps + 1)]
        for (x0, z0), (x1, z1) in zip(p, p[1:]):
            q = [(x0, 0.02, z0), (x1, 0.02, z1), (x1, HEIGHT - 0.22, z1), (x0, HEIGHT - 0.22, z0)]
            b.quad(*(q if way < 0 else (q[1], q[0], q[3], q[2])), 'drape')
    smooth(b.build('curtains'), 80)

    def table_lamp(x, y, z):
        lathe([(0, 0), (0.075, 0), (0.09, 0.03), (0.105, 0.09), (0.085, 0.16), (0.035, 0.215), (0.018, 0.25), (0, 0.25)], x, y, z, 'china')
        lathe([(0.165, 0.25), (0.12, 0.46)], x, y, z, 'shade')
        lathe([(0.12, 0.459), (0.164, 0.251)], x, y, z, 'shade')
        lamps.append((x, y + 0.36, z, 1.0))

    def floor_lamp(x, z):
        lathe([(0, 0), (0.15, 0), (0.15, 0.018), (0.012, 0.03), (0.011, 1.42), (0, 1.42)], x, 0, z, 'brass', 20)
        lathe([(0.235, 1.38), (0.17, 1.68)], x, 0, z, 'shade')
        lathe([(0.17, 1.679), (0.234, 1.381)], x, 0, z, 'shade')
        lamps.append((x, 1.54, z, 1.7))

    def coffee(x, y, z):
        lathe([(0, 0), (0.2, 0), (0.215, 0.022), (0.205, 0.022), (0.195, 0.01), (0, 0.01)], x, y, z, 'walnut')
        lathe([(0, 0), (0.05, 0), (0.088, 0.035), (0.092, 0.065), (0.07, 0.105), (0.03, 0.14), (0.021, 0.19), (0.030, 0.215), (0.012, 0.222), (0, 0.23)], x, y + 0.01, z - 0.04, 'clay')
        b = Builder()
        for i in range(8):  # the handle and the spout
            a0, a1 = -1.2 + i * 0.32, -1.2 + (i + 1) * 0.32
            b.tube(0.008, 0.008, 0.024, x + 0.055 + math.cos((a0 + a1) / 2) * 0.035, y + 0.135 + math.sin((a0 + a1) / 2) * 0.05, z - 0.04, 'clay', 6)
            b.tube(0.012 - i * 0.0006, 0.012 - i * 0.0006, 0.016, x - 0.07 - i * 0.008, y + 0.09 + i * 0.011, z - 0.04, 'clay', 6)
        smooth(b.build('jebena'))
        for dx, dz in ((-0.1, 0.08), (0, 0.12), (0.1, 0.08)):
            lathe([(0, 0.002), (0.018, 0), (0.033, 0.042), (0.030, 0.042), (0.016, 0.006), (0, 0.006)], x + dx, y + 0.01, z + dz, 'china', 18)

    def bed(width, x, spare=False):
        length = 2.05
        z = back + 0.13 + length / 2
        soft(width + 0.1, 0.20, length + 0.05, x, 0.19, z, 'walnut', 0.02)
        for dx in (-1, 1):
            soft(0.06, 0.1, 0.06, x + dx * width * 0.42, 0.05, z + length * 0.44, 'bronze', 0.008)
        mattress = soft(width, 0.27, length, x, 0.43, z, 'sheet', 0.07, puff=0.012)
        long = length * 0.70
        cover = cloth(width + 0.74, long, x, 0.63, back + 0.13 + length - long / 2 + 0.05, 'duvet', [mattress], thick=0.035)
        cloth(width + 0.70, 0.58, x, 0.69, back + 0.13 + length * 0.80, 'weave', [cover, mattress], frames=60, uv=((width + 0.70) / 1.5, 1), thick=0.006, stiff=20)
        # The top of the duvet is turned back
        soft(width + 0.06, 0.055, 0.30, x, 0.615, back + 0.13 + length - long + 0.12, 'sheet', 0.027, puff=0.008)
        for p in ((-width / 4, width / 4) if width > 1.3 else (0,)):
            wide = min(0.74, width * 0.8)
            pillow(wide, 0.48, 0.20, x + p, 0.80, back + 0.27, 'sheet', tilt=0.95 + rnd.random() * 0.1, turn=(rnd.random() - 0.5) * 0.06)
            pillow(wide * 0.97, 0.46, 0.19, x + p, 0.755, back + 0.44, 'duvet', tilt=0.75, turn=(rnd.random() - 0.5) * 0.08)
            pillow(0.46, 0.30, 0.13, x + p * 0.9, 0.745, back + 0.66, 'madder' if spare else 'pine', tilt=0.85, turn=(rnd.random() - 0.5) * 0.16)

    def headboard(x, width):
        b = Builder()
        b.box(width, 1.28, 0.05, x, 0.64, back + 0.03, 'walnut', 'kb', flip=True)
        for i in range(int(width / 0.075)):
            b.box(0.042, 1.28, 0.03, x - width / 2 + 0.04 + i * 0.075, 0.64, back + 0.068, 'teak', 'kb', flip=True)
        b.box(width + 0.03, 0.035, 0.12, x, 1.297, back + 0.06, 'walnut', 'k')
        b.build('headboard')

    def night_table(x, light=True):
        put('side_table_01', x, back + 0.30, scale=0.86)
        if light:
            table_lamp(x, 0.475, back + 0.27)

    def rug(w, d, x, z):
        soft(w, 0.022, d, x, 0.011, z, 'rugwool', 0.008)
        b = Builder()
        for s in (-1, 1):
            cx = x + s * (w / 2 - 0.17)
            b.quad((cx - 0.13, 0.0235, z + d / 2 - 0.02), (cx + 0.13, 0.0235, z + d / 2 - 0.02), (cx + 0.13, 0.0235, z - d / 2 + 0.02), (cx - 0.13, 0.0235, z - d / 2 + 0.02), 'weavegreen',
                   uv=[(0, 0), (0, 1), (d / 1.3, 1), (d / 1.3, 0)])
        b.build('border')

    def couch(width, x, z, turn, m='pine'):
        made = [soft(width, 0.20, 0.86, 0, 0.27, 0, m, 0.05), soft(width, 0.50, 0.20, 0, 0.50, -0.35, m, 0.07)]
        for s in (-1, 1):
            made.append(soft(0.17, 0.42, 0.86, s * (width / 2 - 0.085), 0.40, 0, m, 0.06))
            for dz in (-0.34, 0.34):
                made.append(lathe([(0, 0), (0.014, 0), (0.022, 0.17), (0, 0.17)], s * (width / 2 - 0.12), 0, dz, 'walnut', 10))
        seats = 3 if width > 2.2 else 2
        for i in range(seats):
            w = (width - 0.36) / seats
            cx = -(width - 0.36) / 2 + w * (i + 0.5)
            made.append(soft(w - 0.012, 0.15, 0.64, cx, 0.435, 0.08, m, 0.045, puff=0.018))
            made.append(soft(w - 0.02, 0.38, 0.17, cx, 0.68, -0.21, m, 0.06, tilt=-0.18, puff=0.025))
        made.append(pillow(0.46, 0.46, 0.15, -(width / 2 - 0.40), 0.70, -0.05, 'sand', tilt=1.15, turn=0.35))
        made.append(pillow(0.44, 0.30, 0.13, width / 2 - 0.42, 0.66, -0.03, 'madder', tilt=1.1, turn=-0.3))
        only(*made)
        bpy.ops.object.join()
        o = bpy.context.object
        o.rotation_euler, o.location = (0, 0, turn), to_blender(x, 0, z)
        bpy.ops.object.transform_apply(location=True, rotation=True)

    # ---- Beds
    bath_w = min(2.6, W * 0.33)
    sleep = W * 0.44 if guest else W - bath_w
    gap = 0.72
    all_beds = sum(beds) + gap * (len(beds) - 1)
    middle = left + max(sleep / 2, all_beds / 2 + 0.75)
    headboard(middle, min(all_beds + 1.35, sleep - 0.1))
    edge = middle - all_beds / 2
    for i, width in enumerate(beds):
        bed(width, edge + width / 2)
        if i < len(beds) - 1:
            night_table(edge + width + gap / 2)
        edge += width + gap
    if len(beds) == 1:
        night_table(middle - all_beds / 2 - 0.36)
    night_table(middle + all_beds / 2 + 0.36, len(beds) == 1)
    put('hanging_picture_frame_02', middle, back + 0.045, scale=1.25, y=1.95)

    # ---- Bathroom in the back corner, behind low walls
    bath_d = min(2.9, D * 0.5)
    bx = right - bath_w
    low = 1.15
    b = Builder()
    b.quad((bx, 0.012, back + bath_d), (right, 0.012, back + bath_d), (right, 0.012, back), (bx, 0.012, back), 'marble')
    b.quad((bx + 0.05, 0.012, back + 0.012), (right, 0.012, back + 0.012), (right, 1.25, back + 0.012), (bx + 0.05, 1.25, back + 0.012), 'marble')
    b.box(0.1, low, bath_d, bx, low / 2, back + bath_d / 2, 'wall', 'bk')
    b.box(0.12, 0.03, bath_d + 0.06, bx, low + 0.015, back + bath_d / 2 + 0.03, 'cut', 'k')
    b.box(bath_w - 0.9, low, 0.1, right - (bath_w - 0.9) / 2, low / 2, back + bath_d, 'wall', 'b')
    b.box(bath_w - 0.89, 0.03, 0.12, right - (bath_w - 0.9) / 2, low + 0.015, back + bath_d, 'cut')
    b.build('bath')
    tub = min(1.7, bath_w - 0.35)
    tx, tz = right - tub / 2 - 0.14, back + 0.52
    outline = []
    for k, (grow, y) in enumerate(((0.80, 0.0), (0.93, 0.18), (1.0, 0.55), (1.0, 0.57), (0.955, 0.57), (0.93, 0.5), (0.90, 0.44))):
        outline.append([(tx + math.copysign(abs(math.cos(a)) ** 0.6, math.cos(a)) * tub / 2 * grow, y, tz + math.copysign(abs(math.sin(a)) ** 0.75, math.sin(a)) * 0.39 * (grow if grow > 0.95 else grow * 0.98)) for a in (2 * math.pi * i / 48 for i in range(48))])
    b = Builder()
    for lower, upper in zip(outline, outline[1:]):
        for i in range(48):
            j = (i + 1) % 48
            b.quad(lower[j], lower[i], upper[i], upper[j], 'china', uv=[(0, 0)] * 4)
    b.faces.append(tuple(range(len(b.verts), len(b.verts) + 48)))
    b.verts += [to_blender(*p) for p in reversed(outline[-1])]
    b.uvs += [(p[0], p[2]) for p in reversed(outline[-1])]
    b.mats.append(b.slot('water'))
    smooth(b.build('tub'), 60)
    vz = back + bath_d - 0.72
    soft(0.5, 0.5, 1.0, right - 0.28, 0.5, vz, 'walnut', 0.01)
    soft(0.54, 0.04, 1.04, right - 0.28, 0.77, vz, 'marble', 0.008)
    lathe([(0, 0.0), (0.12, 0), (0.2, 0.12), (0.19, 0.12), (0.11, 0.02), (0, 0.02)], right - 0.28, 0.79, vz, 'china')
    lathe([(0, 0), (0.014, 0), (0.014, 0.24), (0, 0.24)], right - 0.09, 0.79, vz, 'brass', 10)
    soft(0.16, 0.018, 0.02, right - 0.15, 1.03, vz, 'brass', 0.008)
    soft(0.42, 0.06, 0.24, bx + 0.32, 0.03, back + bath_d - 0.45, 'sheet', 0.02)

    # ---- Sitting by the window
    end = back + 2.35
    lz = (end + front) / 2 + 0.05
    if sofa:
        wide = min(2.5 if big else 1.9, W * 0.36)
        depth = min(2.6, front - end - 0.25)
        x = left + 0.75 + wide / 2
        rug(wide + 0.8, depth, x + 0.1, lz)
        sz = min(front - 0.55, lz + depth / 2 - 0.35)
        couch(wide, x, sz, math.pi)
        ty = sz - 0.98
        put('modern_coffee_table_01', x, ty, scale=0.92)
        coffee(x + 0.12, 0.36, ty)
        if front - end > 1.9:
            put('mid_century_lounge_chair', x + wide / 2 + 0.60, ty - 0.12, -math.pi / 2 - 0.25, 0.92)
        floor_lamp(left + 0.42, sz + 0.05)
    elif size >= 30:
        x = left + 0.95
        rug(2.5, 1.7, x + 0.42, front - 0.98)
        put('modern_arm_chair_01', x, front - 0.75, 2.45, 0.95)
        put('side_table_01', x + 0.78, front - 0.62, 0.3, 0.8)
        coffee(x + 0.78, 0.44, front - 0.62)
        floor_lamp(left + 0.40, end + 0.20)
    else:
        put('side_table_01', left + 0.62, front - 0.62, 0.2, 0.9)
        coffee(left + 0.62, 0.495, front - 0.62)

    if size >= 100:  # a second, wider lounge
        x, z = W * 0.04, front - 2.05
        rug(4.1, 3.0, x, z)
        couch(2.6, x, z + 1.15, math.pi, 'sand')
        couch(2.6, x, z - 1.15, 0, 'pine')
        put('coffee_table_round_01', x, z, scale=0.92)
        coffee(x - 0.2, 0.45, z)
        put('ceramic_vase_02', x + 0.28, z + 0.05, y=0.45, scale=0.9)
        floor_lamp(x + 1.78, z - 1.2)
        put('modern_wooden_cabinet', bx - 0.33, back + bath_d / 2, -math.pi / 2, min(1, (bath_d - 0.2) / 2.44))

    # ---- A desk, or a table to eat at
    if big:
        x, z = right - 1.6, (back + bath_d + front) / 2 + 0.1
        soft(2.0, 0.045, 0.98, x, 0.735, z, 'teak', 0.015)
        for s in (-1, 1):
            soft(0.06, 0.71, 0.70, x + s * 0.72, 0.355, z, 'bronze', 0.01)
        for dx in (-0.46, 0.46):
            for s in (-1, 1):
                put('modern_arm_chair_01', x + dx, z + s * 0.78, math.pi if s > 0 else 0, 0.84)
        put('ceramic_vase_02', x + 0.1, z, y=0.757)
        put('potted_plant_02', right - 0.5, front - 0.5, 0.8, 1.35)
        put('potted_plant_02', left + 0.42, end + 0.12, 2.0, 1.2)
    else:
        z = max(back + bath_d + 0.85, front - 1.25)
        x = right - 0.36
        soft(0.60, 0.035, 1.35, x, 0.735, z, 'teak', 0.012)
        for s in (-1, 1):
            soft(0.52, 0.715, 0.035, x, 0.357, z + s * 0.62, 'walnut', 0.008)
        put('modern_arm_chair_01', x - 0.72, z, math.pi / 2, 0.88)
        table_lamp(x + 0.08, 0.753, z - 0.46)
        corner = middle - all_beds / 2 - 0.62 - left
        if corner > 0.7:
            put('potted_plant_02', left + 0.42, back + 0.42, 0.5, min(1.15, corner * 1.2))

    if guest:  # the second bedroom behind its own low wall
        x = left + sleep + 0.15
        space = bx - x
        b = Builder()
        b.box(0.1, low, 2.75, x, low / 2, back + 1.375, 'wall', 'bk')
        b.box(0.12, 0.03, 2.81, x, low + 0.015, back + 1.405, 'cut', 'k')
        b.build('divider')
        width = min(1.6, space - 1.2)
        headboard(x + space / 2, min(width + 1.0, space - 0.2))
        bed(width, x + space / 2, True)
        put('side_table_01', x + space / 2 - width / 2 - 0.30, back + 0.28, scale=0.72)
        table_lamp(x + space / 2 - width / 2 - 0.30, 0.40, back + 0.26)

    # ---- One object with one picture for everything
    for parts in loaded.values():
        for o in parts:
            bpy.data.objects.remove(o)
    things = [o for o in scene.objects if o.type == 'MESH']
    for o in things:
        layers = o.data.uv_layers
        o.data.uv_layers.active = layers['uv']
        light = layers.new(name='light')
        if o.get('own'):
            continue  # free models come with a good layout; the new layer is a copy of it
        layers.active = light
        only(o)
        bpy.ops.object.mode_set(mode='EDIT')
        bpy.ops.mesh.select_all(action='SELECT')
        bpy.ops.uv.smart_project(angle_limit=math.radians(66), island_margin=0.002)
        bpy.ops.object.mode_set(mode='OBJECT')
    only(*things)
    bpy.ops.object.join()
    o = bpy.context.object
    o.name = o.data.name = 'room'
    for layer in [l for l in o.data.uv_layers if l.name not in ('uv', 'light')]:
        o.data.uv_layers.remove(layer)
    o.data.uv_layers.active = o.data.uv_layers['light']
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.mesh.quads_convert_to_tris()
    bpy.ops.uv.select_all(action='SELECT')
    bpy.ops.uv.average_islands_scale()
    bpy.ops.uv.pack_islands(margin=0.0012, rotate=True)
    bpy.ops.object.mode_set(mode='OBJECT')
    o.data.uv_layers['uv'].active_render = True
    o['lamps'] = json.dumps(lamps)
    bpy.ops.file.pack_all()
    bpy.data.libraries.write(f'{OUT}/room-{room}.blend', {o}, fake_user=True)
    bpy.ops.export_scene.gltf(filepath=f'{OUT}/room-{room}.glb', use_selection=True, export_image_format='NONE', export_normals=True, export_yup=True)
    with open(f'{OUT}/room-{room}.json', 'w') as f:
        json.dump({'size': size, 'beds': beds, 'sofa': sofa, 'guest': guest, 'width': round(W, 3), 'depth': round(D, 3), 'window': [round(w0, 3), round(w1, 3)]}, f)
    print('MADE', room, len(o.data.polygons), 'triangles', len(lamps), 'lamps')


def open_room(room):
    with bpy.data.libraries.load(f'{OUT}/room-{room}.blend') as (src, dst):
        dst.objects = ['room']
    o = dst.objects[0]
    scene.collection.objects.link(o)
    return o


def set_light(o, room, time):
    size = ROOMS[room][0]
    W = math.sqrt(size * 1.28)
    back = world(None, 1.0 if time == 'day' else 0.10, 0)
    back.inputs[0].default_value = (0.86, 0.93, 1.0, 1) if time == 'day' else (0.32, 0.45, 0.85, 1)
    if time == 'day':  # the sun comes in through the window
        sun = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN'))
        sun.data.energy, sun.data.color, sun.data.angle = 5.5, (1, 0.90, 0.76), math.radians(1.2)
        sun.rotation_euler = Vector(to_blender(-1, 0.80, 0.30)).to_track_quat('Z', 'Y').to_euler()
        scene.collection.objects.link(sun)
        return
    for x, y, z, power in json.loads(o['lamps']):
        bulb = bpy.data.objects.new('bulb', bpy.data.lights.new('bulb', 'POINT'))
        bulb.data.energy, bulb.data.color, bulb.data.shadow_soft_size = 17 * power, (1, 0.62, 0.32), 0.05
        bulb.location = to_blender(x, y, z)
        scene.collection.objects.link(bulb)
    soft_fill = bpy.data.objects.new('fill', bpy.data.lights.new('fill', 'AREA'))  # as if there were lamps in the ceiling
    soft_fill.data.shape, soft_fill.data.size, soft_fill.data.size_y = 'RECTANGLE', W, W * 0.7
    soft_fill.data.energy, soft_fill.data.color = size * 4.6, (1, 0.72, 0.45)
    soft_fill.location = to_blender(0, 4.2, 0)
    scene.collection.objects.link(soft_fill)


def shades(o, power):
    for slot in o.material_slots:
        if slot.material.name.startswith('shade'):
            slot.material.node_tree.nodes['Principled BSDF'].inputs['Emission Strength'].default_value = power


if JOB == 'build':
    build(REST[0])

if JOB == 'color':
    o = open_room(REST[0])
    size = 4096
    image = bpy.data.images.new('color', size, size, alpha=True, float_buffer=True)
    image.colorspace_settings.name = 'Non-Color'
    for slot in o.material_slots:
        nodes = slot.material.node_tree.nodes
        node = nodes.new('ShaderNodeTexImage')
        node.image = image
        nodes.active = node
        for n in nodes:  # metal has no colour of its own for a light picture
            if n.type == 'BSDF_PRINCIPLED':
                for link in list(n.inputs['Metallic'].links):
                    slot.material.node_tree.links.remove(link)
                n.inputs['Metallic'].default_value = 0
    only(o)
    o.data.uv_layers.active = o.data.uv_layers['light']
    scene.cycles.samples = 4
    bpy.ops.object.bake(type='DIFFUSE', pass_filter={'COLOR'}, margin=8, margin_type='EXTEND', use_clear=True)
    pixels = np.empty(size * size * 4, dtype=np.float32)
    image.pixels.foreach_get(pixels)
    save(pixels.reshape(size, size, 4), f'{OUT}/room-{REST[0]}-color.png', 1)
    print('MADE color', REST[0])

if JOB == 'light':
    room, time = REST
    o = open_room(room)
    set_light(o, room, time)
    size = 1536 if ROOMS[room][0] > 100 else 1024
    pixels = denoise(bake(o, size, size, SAMPLES, margin=5))
    # Right beside a lamp everything is white anyway; a lower limit leaves more steps for the dark corners
    top = min(5.0, float(np.quantile(pixels[..., :3][pixels[..., 3] > 0.5].max(axis=-1), 0.998)))
    save(pixels, f'{OUT}/room-{room}-{time}.png', top)
    with open(f'{OUT}/room-{room}-{time}.json', 'w') as f:
        json.dump(round(top, 4), f)
    print('MADE light', room, time, top)

if JOB == 'preview':
    room, time = REST[:2]
    o = open_room(room)
    set_light(o, room, time)
    shades(o, 0 if time == 'day' else 5)
    size = ROOMS[room][0]
    W = math.sqrt(size * 1.28)
    D = size / W
    c = bpy.data.objects.new('camera', bpy.data.cameras.new('camera'))
    scene.collection.objects.link(c)
    scene.camera = c
    angle, lift, far = 0.62, 0.62, ((W + D) * 0.4 + HEIGHT * 1.05) / (2 * math.tan(math.radians(12))) * 1.09
    c.location = to_blender(math.sin(angle) * math.cos(lift) * far, math.sin(lift) * far + 0.7, math.cos(angle) * math.cos(lift) * far)
    c.rotation_euler = (Vector(to_blender(0, 0.7, 0)) - c.location).to_track_quat('-Z', 'Y').to_euler()
    c.data.sensor_fit, c.data.angle, c.data.clip_end = 'VERTICAL', math.radians(24), 200
    scene.view_settings.view_transform, scene.view_settings.look = 'AgX', 'AgX - Medium High Contrast'
    scene.cycles.samples = SAMPLES
    scene.render.film_transparent = True
    scene.render.resolution_x, scene.render.resolution_y = 1200, 820
    scene.render.image_settings.file_format = 'PNG'
    scene.render.filepath = f'{OUT}/preview-{room}-{time}.png'
    bpy.ops.render.render(write_still=True)
