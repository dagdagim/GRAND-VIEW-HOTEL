"""
The hotel and its surroundings, for the first page of the website. Run in this order:

  blender -b -P hotel.py -- <assets> <out> model            the building (hotel.blend and hotel.glb)
  blender -b -P hotel.py -- <assets> <out> trees <sky>      four trees as pictures; do midday first, the city uses them
  blender -b -P hotel.py -- <assets> <out> lamps            the light of the lamps in one room
  blender -b -P hotel.py -- <assets> <out> light <sky>      the light of one sky on the building
  blender -b -P hotel.py -- <assets> <out> view <sky>       everything around the building, painted on a wide picture
  blender -b -P hotel.py -- <assets> <out> finish [<sky>]   makes pictures of all the results; again after a change of EXPOSURE
  blender -b -P hotel.py -- <assets> <out> preview <sky>    only to look at

<assets> holds free (CC0) files from polyhaven.com, listed in credits.json. "node pack.mjs" then makes small files for the
website, which shows them and calculates no light itself.
"""
import random

sys_path = __import__('sys').path
sys_path.insert(0, __import__('os').path.dirname(__import__('os').path.abspath(__file__)))
from common import *  # noqa: E402

A, OUT, JOB, *REST = args()
SKY = REST[0] if REST else 'midday'
SAMPLES = int(os.environ.get('SAMPLES', 64))

FLOORS, BAYS, BAY, STOREY, BASE = 4, 8, 3.7, 3.3, 5.2
WIDTH = BAYS * BAY
ROOF = BASE + FLOORS * STOREY
FACE = 6.55  # front of the balconies
EYE = (-40, 17, 80)  # the surroundings are painted from here
VIEW = (-62, 75, -34, 24)  # degrees that the wide picture covers: left, right, down, up

# hdri, strength, turn, sun colour, sun strength, where the sun is, lamps, haze colour, haze length, window lights in the city
SKIES = {
    'morning': ('qwantani_sunrise_puresky', 1.15, 150, (1, 0.78, 0.55), 3.6, (-60, 24, 50), 0.35, (0.80, 0.68, 0.60), 520, 0.05),
    'midday': ('kloofendal_48d_partly_cloudy_puresky', 0.95, float(os.environ.get('TURN', 90)), (1, 0.94, 0.84), 6.0, (-40, 58, 46), 0.12, (0.50, 0.66, 0.84), 1700, 0),
    'evening': ('qwantani_dusk_2_puresky', 0.62, 255, (1, 0.6, 0.4), 0.0, (-70, 12, 34), 1.0, (0.30, 0.22, 0.30), 620, 0.75),
    'night': ('qwantani_night_puresky', 0.05, 60, (0.62, 0.74, 1), 0.10, (44, 46, 40), 1.0, (0.012, 0.018, 0.034), 520, 1.0),
}
EXPOSURE = {'morning': 1.3, 'midday': 1.7, 'evening': 1.15, 'night': 3.0}
grading = {'midday': (1.36, 1.42, 1.52)}.get(SKY, (1, 1, 1))
hdri, sky_power, sky_turn, sun_color, sun_power, sun_from, lamps, haze, haze_length, city_lights = SKIES[SKY]

scene = clean()
rnd = random.Random(32)


def tex(name, kind='diffuse'):
    return f'{A}/tex/{name}_{kind}.jpg'


def tilet():
    """The woven border of a netela, as a mask for the metal screens"""
    w, h, n = 1024, 256, 7
    x = (np.arange(w) + 0.5) / (w / n)
    y = np.abs((np.arange(h) + 0.5) / h * 2 - 1)[:, None]
    away = np.abs(x % 1 - 0.5) * 2 + y  # 0 in the middle of a diamond, 1 on its edge
    on = np.zeros((h, w), bool)
    for outer, inner in ((0.98, 0.80), (0.62, 0.44), (0.26, 0)):
        on |= (away <= outer) & (away >= inner)
    on |= (np.minimum(x % 1, 1 - x % 1) * (w / n) < 5)[None, :]
    on |= y > 0.94
    pixels = np.ones((h, w, 4), dtype=np.float32)
    pixels[..., :3] = on[..., None]
    save(pixels, f'{OUT}/tilet.png', 1)


os.makedirs(OUT, exist_ok=True)
if not os.path.exists(f'{OUT}/tilet.png'):
    tilet()

# ---- Materials ---------------------------------------------------------------------------------
material('plaster', (0.78, 0.755, 0.70), 0.85)
material('stone', (0.20, 0.205, 0.20), 0.55)
material('teak', (0.42, 0.24, 0.125), 0.6, image=tex('teak_veneer'), scale=1.6)
material('floor', (0.45, 0.33, 0.22), 0.5, image=tex('oak_veneer_01'), scale=2.2)
material('deck', (0.46, 0.45, 0.43), 0.8)
material('bronze', (0.055, 0.048, 0.042), 0.4, 0.6)
material('screen', (0.05, 0.075, 0.065), 0.45, 0.5, alpha=f'{OUT}/tilet.png')
material('white', (0.82, 0.81, 0.79), 0.9)
material('linen', (0.80, 0.77, 0.71), 0.95)
material('curtain', (0.62, 0.55, 0.45), 0.95)
material('green', (0.07, 0.16, 0.13), 0.9)
material('lamp', (1, 0.85, 0.65), 0.9, emit=(1, 0.62, 0.30), power=0)
material('glow', (1, 0.85, 0.65), 0.9, emit=(1, 0.66, 0.36), power=9 * lamps)
material('brass', (0.62, 0.43, 0.18), 0.35, 0.9)
material('paint', (0.80, 0.81, 0.80), 0.3)
material('window', (0.012, 0.015, 0.016), 0.1)
material('rubber', (0.018, 0.018, 0.019), 0.8)
material('steel', (0.45, 0.46, 0.47), 0.4)
material('beam', (0.9, 0.9, 0.86), 0.4)
material('red', (0.35, 0.02, 0.015), 0.4)


# ---- The hotel ---------------------------------------------------------------------------------
def body():
    b = Builder()
    side = WIDTH / 2 + 0.7
    tall = FLOORS * STOREY + 1.6
    # The two end walls stand free of the balconies and are clad in teak
    for s in (-1, 1):
        b.box(0.7, tall, 14.2, s * side, BASE + tall / 2 - 0.5, -0.1, 'plaster', 'bk')
        for i in range(23):
            b.box(0.1, FLOORS * STOREY - 0.5, 0.09, s * (side + 0.42), BASE + FLOORS * STOREY / 2, -5.2 + i * 0.42, 'teak', 'kb', flip=True)
        b.box(0.04, FLOORS * STOREY - 0.4, 9.6, s * (side + 0.36), BASE + FLOORS * STOREY / 2, -0.58, 'bronze', 'kb')
    # Roof: slab, parapet and a glass fence with a bronze rail (glass is added by the website)
    b.box(WIDTH + 2.2, 0.42, 14.5, 0, ROOF + 0.45, -0.1, 'plaster')
    b.box(WIDTH + 2.3, 0.07, 14.6, 0, ROOF + 0.695, -0.1, 'bronze', 'b')
    b.box(WIDTH + 1.6, 0.05, 0.06, 0, ROOF + 1.72, 6.7, 'bronze')
    for s in (-1, 1):
        b.box(0.06, 0.05, 13, s * (WIDTH / 2 + 0.8), ROOF + 1.72, 0.2, 'bronze')
    for i in range(17):
        b.box(0.04, 1.0, 0.04, -(WIDTH / 2 + 0.8) + i * (WIDTH + 1.6) / 16, ROOF + 1.22, 6.7, 'bronze', 'tb')
    # Roof bar with its pergola
    b.box(9.5, 3, 5, 8.2, ROOF + 2.2, -3.6, 'plaster', 'bk')
    b.box(8.3, 2.2, 0.05, 8.2, ROOF + 1.95, -1.08, 'glow', 'lrtbk')
    for i in range(10):
        b.box(0.06, 2.3, 0.08, 4.05 + i * 0.922, ROOF + 1.95, -1.03, 'bronze', 'kb')
    b.box(10.2, 0.22, 6, 8.2, ROOF + 3.78, -3.4, 'plaster', 'b')
    for i in range(15):
        b.box(0.12, 0.26, 6.2, 3.4 + i * 0.7, ROOF + 3.62, 2.5, 'teak')
    for x in (3.4, 13.2):
        b.box(0.18, 2.9, 0.18, x, ROOF + 2.05, 5.2, 'bronze', 'tb')
    b.box(10.1, 0.2, 0.18, 8.3, ROOF + 3.4, 5.2, 'bronze')
    # Parasols by the pool
    for x in (-10.6, -6.4, -2.2):
        b.tube(0.03, 0.03, 2.6, x, ROOF + 1.95, 1.5, 'bronze', 8, False)
        b.tube(1.75, 0.05, 0.55, x, ROOF + 3.45, 1.5, 'linen', 8, False)
        b.tube(0.05, 1.75, 0.02, x, ROOF + 3.17, 1.5, 'linen', 8, False)
    # Slab over the lobby
    b.box(WIDTH + 7, 0.6, 17.4, 0, BASE - 0.3, 0.7, 'plaster')
    b.box(WIDTH + 7.06, 0.1, 17.46, 0, BASE + 0.02, 0.7, 'bronze', 'b')
    # Lobby: columns, floor, back wall, ceiling lights, reception and seats
    for i in range(9):
        b.box(0.5, BASE - 0.6, 0.5, -WIDTH / 2 + i * BAY, (BASE - 0.6) / 2, 8.5, 'stone', 'tb')
    for s in (-1, 1):
        b.box(0.7, BASE - 0.6, 13.4, s * (WIDTH / 2 + 2), (BASE - 0.6) / 2, -0.1, 'stone', 'tbk')
    high = BASE - 0.6
    b.quad((-16.4, 0.05, 6.6), (16.4, 0.05, 6.6), (16.4, 0.05, -4), (-16.4, 0.05, -4), 'floor')
    b.quad((-16.4, high - 0.02, -4), (16.4, high - 0.02, -4), (16.4, high - 0.02, 6.6), (-16.4, high - 0.02, 6.6), 'white')
    b.quad((-16.4, 0, -4), (16.4, 0, -4), (16.4, high, -4), (-16.4, high, -4), 'white')
    for i in range(66):
        b.box(0.09, high - 0.3, 0.1, -8 + i * 0.25, high / 2, -3.9, 'teak', 'kb', flip=True)
    b.box(6.4, 1.15, 0.9, -1, 0.6, -2.3, 'stone', 'bk')
    b.box(6.6, 0.06, 1.0, -1, 1.2, -2.3, 'teak', 'k')
    b.box(6.4, 0.05, 0.03, -1, 0.12, -1.83, 'glow', 'k')
    for x in (-3.4, -1.8, -0.2, 1.4):
        b.tube(0.16, 0.16, 0.34, x, 2.7, -2.0, 'glow', 14)
        b.tube(0.01, 0.01, high - 2.85, x, (high + 2.85) / 2, -2.0, 'bronze', 5, False)
    for x in (-13.5, -9.8, 7.2, 10.9, 14.2):
        c = 'green' if int(x * 10) % 2 else 'linen'
        b.box(2.0, 0.42, 0.9, x, 0.3, 2.6, c)
        b.box(2.0, 0.5, 0.22, x, 0.65, 2.25, c)
        b.box(0.9, 0.06, 0.6, x, 0.42, 4.0, 'teak')
        b.tube(0.2, 0.26, 0.4, x + 1.45, 1.75, 2.4, 'glow', 14)
        b.tube(0.015, 0.015, 1.5, x + 1.45, 0.8, 2.4, 'brass', 6, False)
    for i in range(17):  # frames of the lobby glass
        b.box(0.07, high, 0.12, -16.4 + i * 2.05, high / 2, 6.6, 'bronze', 'tb')
    b.box(32.8, 0.12, 0.12, 0, high - 0.06, 6.6, 'bronze', 't')
    b.box(32.8, 0.1, 0.12, 0, 3.0, 6.6, 'bronze')
    b.box(32.8, 0.1, 0.12, 0, 0.06, 6.6, 'bronze', 'b')
    # Canopy over the door, teak below, with small lamps
    b.box(12.6, 0.42, 8.6, 0, 3.95, 12.5, 'bronze')
    b.box(12.2, 0.03, 8.2, 0, 3.72, 12.5, 'teak', 't')
    for x in (-5.9, 5.9):
        b.box(0.26, 3.75, 0.26, x, 1.87, 16.3, 'bronze', 'tb')
    for x in (-4.6, -1.55, 1.55, 4.6):
        for z in (10, 13, 15.6):
            b.tube(0.13, 0.13, 0.03, x, 3.7, z, 'glow', 12)
    # Lamps under the lobby slab, between the columns
    for i in range(8):
        b.tube(0.11, 0.11, 0.03, -WIDTH / 2 + (i + 0.5) * BAY, BASE - 0.62, 7.6, 'glow', 10)
    return b.build('body')


def cell_outer():
    """The balcony of one room: what the sky lights differently on every floor."""
    b = Builder()
    z = -0.74
    b.box(BAY, 0.24, 1.52, 0, STOREY / 2 - 0.12, z, 'plaster', 'tkb')
    b.box(BAY - 0.3, 0.02, 1.3, 0, STOREY / 2 - 0.25, z - 0.05, 'teak', 'tklr')
    b.box(BAY, 0.2, 1.52, 0, -STOREY / 2 + 0.1, z, 'plaster', 'bkt')
    b.quad((-BAY / 2, -STOREY / 2 + 0.2, 0.02), (BAY / 2, -STOREY / 2 + 0.2, 0.02), (BAY / 2, -STOREY / 2 + 0.2, -1.5), (-BAY / 2, -STOREY / 2 + 0.2, -1.5), 'deck')
    b.quad((-BAY / 2, STOREY / 2 - 0.24, -1.5), (BAY / 2, STOREY / 2 - 0.24, -1.5), (BAY / 2, STOREY / 2 - 0.24, 0.02), (-BAY / 2, STOREY / 2 - 0.24, 0.02), 'plaster')
    for s in (-1, 1):
        b.box(0.15, STOREY - 0.44, 1.52, s * (BAY / 2 - 0.075), -0.02, z, 'plaster', 'tbk' + ('l' if s < 0 else 'r'))
    return b.build('outer')


IN = BAY / 2 - 0.15


def cell_inner():
    """The room behind the glass and the metal of the balcony. All 32 rooms share the light of this one."""
    b = Builder()
    lo, hi, back = -STOREY / 2 + 0.2, STOREY / 2 - 0.24, -6.1
    b.quad((-IN, lo, -1.5), (IN, lo, -1.5), (IN, lo, back), (-IN, lo, back), 'floor')
    b.quad((-IN, hi, back), (IN, hi, back), (IN, hi, -1.5), (-IN, hi, -1.5), 'white')
    b.quad((-IN, lo, back), (IN, lo, back), (IN, hi, back), (-IN, hi, back), 'white')
    b.quad((-IN, lo, -1.5), (-IN, lo, back), (-IN, hi, back), (-IN, hi, -1.5), 'white')
    b.quad((IN, lo, back), (IN, lo, -1.5), (IN, hi, -1.5), (IN, hi, back), 'white')
    b.box(2.9, 1.25, 0.08, -0.15, lo + 0.75, back + 0.05, 'teak', 'kb', flip=True)
    b.box(1.8, 0.42, 2.0, -0.15, lo + 0.26, back + 1.1, 'linen', 'bk')
    b.box(1.84, 0.1, 0.6, -0.15, lo + 0.46, back + 1.7, 'green', 'bk')
    for x in (-0.6, 0.3):
        b.box(0.62, 0.3, 0.16, x, lo + 0.66, back + 0.24, 'white', 'bk')
    b.box(0.42, 0.45, 0.4, 1.1, lo + 0.25, back + 0.25, 'teak', 'bk')
    b.tube(0.15, 0.11, 0.22, 1.1, lo + 0.72, back + 0.26, 'lamp', 14)
    b.tube(0.02, 0.02, 0.2, 1.1, lo + 0.54, back + 0.26, 'brass', 6, False)
    b.tube(0.19, 0.14, 0.3, -1.25, lo + 1.55, -2.6, 'lamp', 14)
    b.tube(0.015, 0.015, 1.4, -1.25, lo + 0.7, -2.6, 'brass', 6, False)
    b.box(0.7, 0.4, 0.7, -0.9, lo + 0.25, -2.9, 'green', 'b')
    b.box(0.7, 0.5, 0.16, -0.9, lo + 0.62, -3.2, 'green', 'b')
    b.tube(0.17, 0.17, 0.05, 0.1, hi - 0.04, -3.6, 'lamp', 18)
    b.box(1.2, 0.7, 0.04, -0.15, hi - 0.75, back + 0.03, 'bronze', 'kb')  # picture
    # Glass doors
    for x in (-IN + 0.03, -0.03, 0.03, IN - 0.03):
        b.box(0.06, hi - lo, 0.07, x, (hi + lo) / 2, -1.48, 'bronze', 'tb')
    b.box(2 * IN, 0.07, 0.08, 0, hi - 0.035, -1.48, 'bronze', 't')
    b.box(2 * IN, 0.05, 0.08, 0, lo + 0.025, -1.48, 'bronze', 'b')
    # Balcony fence: rails and a metal screen with the woven tilet pattern, a chair and a small table
    b.box(2 * IN, 0.05, 0.07, 0, lo + 1.02, -0.03, 'bronze')
    b.box(2 * IN, 0.03, 0.03, 0, lo + 0.08, -0.03, 'bronze')
    r = BAY - 0.3
    b.quad((-IN, lo + 0.09, -0.03), (IN, lo + 0.09, -0.03), (IN, lo + 1.0, -0.03), (-IN, lo + 1.0, -0.03), 'screen', uv=[(0, 0), (r / BAY, 0), (r / BAY, 1), (0, 1)])
    b.tube(0.24, 0.24, 0.03, 0.55, lo + 0.55, -0.75, 'teak', 16)
    b.tube(0.02, 0.02, 0.5, 0.55, lo + 0.28, -0.75, 'bronze', 6, False)
    b.box(0.5, 0.05, 0.5, 1.15, lo + 0.42, -0.8, 'teak')
    b.box(0.05, 0.5, 0.5, 1.4, lo + 0.68, -0.8, 'teak')
    for dx in (-0.2, 0.2):
        for dz in (-0.2, 0.2):
            b.box(0.03, 0.4, 0.03, 1.15 + dx, lo + 0.2, -0.8 + dz, 'bronze', 'tb')
    return b.build('inner')


def curtains():
    """Drawn over the whole window. The website pushes them to the sides."""
    b = Builder()
    lo, hi = -STOREY / 2 + 0.22, STOREY / 2 - 0.26
    folds = 26
    for i in range(folds * 2):
        x0, x1 = (-IN + i * IN / folds for i in (i, i + 1))
        z0, z1 = (-1.72 + 0.05 * math.sin(i * 2.1) + 0.03 * math.sin(i * 0.9) for i in (i, i + 1))
        b.quad((x0, lo, z0), (x1, lo, z1), (x1, hi, z1), (x0, hi, z0), 'curtain')
    return b.build('curtains')


def sign():
    font = bpy.data.fonts.load(f'{A}/marcellus.ttf')
    curve = bpy.data.curves.new('sign', 'FONT')
    curve.font, curve.body, curve.size, curve.align_x = font, 'GRAND VIEW', 1.55, 'CENTER'
    curve.space_character, curve.extrude, curve.bevel_depth, curve.resolution_u = 1.25, 0.05, 0, 3
    o = bpy.data.objects.new('sign', curve)
    scene.collection.objects.link(o)
    o.location = to_blender(0, 4.42, 16.55)
    o.rotation_euler = (math.radians(90), 0, 0)
    only(o)
    bpy.ops.object.convert(target='MESH')
    o = bpy.context.object
    bpy.ops.object.transform_apply(location=True, rotation=True)
    o.data.materials.clear()
    m = material('sign', (0.75, 0.55, 0.28), 0.35, 0.8, emit=(1, 0.75, 0.45), power=2.2 * lamps)
    o.data.materials.append(m)
    if not o.data.uv_layers:
        o.data.uv_layers.new(name='uv')
    o.data.uv_layers[0].name = 'uv'
    return o


PARK = (11, 29.1)  # where the shuttle stops, on the hotel's side of the road


def shuttle():
    """The minibus from the airport, with its nose to the left"""
    import bmesh
    low = [(-2.28, 0.32), (-2.44, 0.42), (-2.47, 0.78), (-2.33, 1.08), (2.45, 1.08), (2.45, 0.42), (2.32, 0.32)]
    high = [(-2.33, 1.08), (-1.66, 1.84), (-1.40, 1.99), (2.22, 1.99), (2.38, 1.86), (2.45, 1.08)]
    half = lambda y: 0.86 - max(0, y - 1.08) * 0.14
    mesh = bpy.data.meshes.new('van')
    m = bmesh.new()
    made = {}

    def vert(p, side):
        key = (*p, side)
        if key not in made:
            made[key] = m.verts.new(to_blender(p[0], p[1], side * half(p[1])))
        return made[key]

    for side in (-1, 1):
        for shape in (low, high):
            m.faces.new([vert(p, side) for p in (shape if side < 0 else shape[::-1])])
    round_ = low[:4] + high[1:] + low[5:]
    for a, b in zip(round_, round_[1:] + round_[:1]):
        m.faces.new([vert(a, -1), vert(a, 1), vert(b, 1), vert(b, -1)])
    bmesh.ops.recalc_face_normals(m, faces=m.faces)
    m.to_mesh(mesh)
    m.free()
    mesh.materials.append(bpy.data.materials['paint'])
    van = bpy.data.objects.new('van', mesh)
    scene.collection.objects.link(van)
    bevel = van.modifiers.new('round', 'BEVEL')
    bevel.width, bevel.segments, bevel.limit_method, bevel.angle_limit = 0.09, 3, 'ANGLE', math.radians(14)
    only(van)
    bpy.ops.object.modifier_apply(modifier='round')
    bpy.ops.object.shade_smooth_by_angle(angle=math.radians(40))
    van.data.uv_layers.new(name='uv')
    b = Builder()
    for s in (-1, 1):
        z = lambda y: s * (half(y) + 0.006)
        for x0, x1, x2, x3 in ((-2.10, -1.02, -1.02, -1.52), (-0.92, 0.55, 0.55, -0.92), (0.65, 2.18, 2.12, 0.65)):
            p = [(x0, 1.14, z(1.14)), (x1, 1.14, z(1.14)), (x2, 1.80, z(1.80)), (x3, 1.80, z(1.80))]
            b.quad(*(p if s > 0 else (p[1], p[0], p[3], p[2])), 'window')
        for x in (-1.52, 1.45):
            b.tube(0.42, 0.42, 0.012, x, 0.42, s * 0.862, 'rubber', 20, axis='z')
            b.tube(0.33, 0.33, 0.2, x, 0.33, s * 0.78, 'rubber', 20, axis='z')
            b.tube(0.2, 0.2, 0.02, x, 0.33, s * 0.885, 'steel', 16, axis='z')
        b.box(4.2, 0.05, 0.012, 0.1, 0.98, s * 0.864, 'green', 'f' if s < 0 else 'k')
        b.box(0.05, 0.17, 0.36, -2.45, 0.80, s * 0.62, 'beam', 'r')
        b.box(0.04, 0.42, 0.16, 2.45, 0.92, s * 0.72, 'red', 'l')
        b.box(0.12, 0.2, 0.09, -1.98, 1.22, s * 0.95, 'rubber')
    b.box(0.05, 0.13, 0.8, -2.455, 0.80, 0, 'rubber', 'r')
    b.box(0.06, 0.1, 1.5, -2.44, 0.5, 0, 'rubber', 'r')
    n = (-0.75, 0.66)
    at = lambda t, side: (-2.33 + 0.67 * t + n[0] * 0.012, 1.08 + 0.76 * t + n[1] * 0.012, side * (half(1.08 + 0.76 * t) - 0.1))
    b.quad(at(0.08, -1), at(0.08, 1), at(0.94, 1), at(0.94, -1), 'window')
    b.quad((2.44, 1.2, 0.7), (2.44, 1.2, -0.7), (2.40, 1.78, -0.62), (2.40, 1.78, 0.62), 'window')
    rest = b.build('van-parts')
    only(van, rest)
    bpy.ops.object.join()
    van = bpy.context.object
    van.location = to_blender(PARK[0], 0, PARK[1])
    return van


# ---- Surroundings ------------------------------------------------------------------------------
def with_haze(m, amount=1.0, alpha=None):
    """Far things fade into the air. `alpha` keeps the holes of a picture clear."""
    nodes, links = m.node_tree.nodes, m.node_tree.links
    out = nodes['Material Output']
    shader = out.inputs['Surface'].links[0].from_socket
    view = nodes.new('ShaderNodeCameraData')
    math1 = nodes.new('ShaderNodeMath')
    math1.operation = 'DIVIDE'
    links.new(view.outputs['View Distance'], math1.inputs[0])
    math1.inputs[1].default_value = -haze_length / amount
    grow = nodes.new('ShaderNodeMath')
    grow.operation = 'EXPONENT'
    links.new(math1.outputs[0], grow.inputs[0])
    path = nodes.new('ShaderNodeLightPath')
    air = nodes.new('ShaderNodeEmission')
    air.inputs[0].default_value = (*haze, 1)
    mix = nodes.new('ShaderNodeMixShader')
    keep = nodes.new('ShaderNodeMath')
    keep.operation = 'SUBTRACT'
    keep.inputs[0].default_value = 1
    links.new(grow.outputs[0], keep.inputs[1])
    seen = nodes.new('ShaderNodeMath')
    seen.operation = 'MULTIPLY'
    links.new(keep.outputs[0], seen.inputs[0])
    links.new(path.outputs['Is Camera Ray'], seen.inputs[1])
    if alpha:
        solid = nodes.new('ShaderNodeMath')
        solid.operation = 'MULTIPLY'
        links.new(seen.outputs[0], solid.inputs[0])
        links.new(alpha, solid.inputs[1])
        seen = solid
    links.new(seen.outputs[0], mix.inputs[0])
    links.new(shader, mix.inputs[1])
    links.new(air.outputs[0], mix.inputs[2])
    links.new(mix.outputs[0], out.inputs['Surface'])
    return m


def house_material(name, wall, window=(0.05, 0.07, 0.09), size=(3.1, 3.2), hole=(0.52, 0.5)):
    """Walls with a grid of windows, some with a light on. Uses the UV map in metres."""
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nodes, links = m.node_tree.nodes, m.node_tree.links
    shader = nodes['Principled BSDF']
    shader.inputs['Roughness'].default_value = 0.85
    uv = nodes.new('ShaderNodeUVMap')
    uv.uv_map = 'uv'
    split = nodes.new('ShaderNodeSeparateXYZ')
    links.new(uv.outputs[0], split.inputs[0])

    def op(kind, a, b=None):
        n = nodes.new('ShaderNodeMath')
        n.operation = kind
        for i, v in enumerate((a, b)):
            if v is None:
                continue
            if isinstance(v, (int, float)):
                n.inputs[i].default_value = v
            else:
                links.new(v, n.inputs[i])
        return n.outputs[0]

    cells, holes = [], []
    for axis in (0, 1):
        scaled = op('DIVIDE', split.outputs[axis], size[axis])
        cells.append(op('FLOOR', scaled))
        holes.append(op('LESS_THAN', op('ABSOLUTE', op('SUBTRACT', op('FRACT', scaled), 0.5)), hole[axis] / 2))
    is_window = op('MULTIPLY', holes[0], holes[1])
    where = nodes.new('ShaderNodeObjectInfo')
    seed = nodes.new('ShaderNodeCombineXYZ')
    links.new(cells[0], seed.inputs[0])
    links.new(cells[1], seed.inputs[1])
    links.new(op('MULTIPLY', where.outputs['Random'], 97), seed.inputs[2])
    noise = nodes.new('ShaderNodeTexWhiteNoise')
    links.new(seed.outputs[0], noise.inputs[0])
    lit = op('MULTIPLY', op('LESS_THAN', noise.outputs['Value'], 0.34), is_window)
    dirt = nodes.new('ShaderNodeTexNoise')
    dirt.inputs['Scale'].default_value = 0.25
    links.new(uv.outputs[0], dirt.inputs['Vector'])
    shadeof = nodes.new('ShaderNodeMix')
    shadeof.data_type = 'RGBA'
    shadeof.inputs['A'].default_value = (*(c * 0.78 for c in wall), 1)
    shadeof.inputs['B'].default_value = (*wall, 1)
    links.new(dirt.outputs[0], shadeof.inputs['Factor'])
    mix = nodes.new('ShaderNodeMix')
    mix.data_type = 'RGBA'
    links.new(is_window, mix.inputs['Factor'])
    links.new(shadeof.outputs['Result'], mix.inputs['A'])
    mix.inputs['B'].default_value = (*window, 1)
    links.new(mix.outputs['Result'], shader.inputs['Base Color'])
    links.new(op('SUBTRACT', 0.85, op('MULTIPLY', is_window, 0.7)), shader.inputs['Roughness'])
    warm = nodes.new('ShaderNodeMix')
    warm.data_type = 'RGBA'
    warm.inputs['A'].default_value = (1, 0.62, 0.3, 1)
    warm.inputs['B'].default_value = (0.8, 0.9, 1, 1)
    links.new(op('GREATER_THAN', noise.outputs['Color'], 0.72), warm.inputs['Factor'])
    links.new(warm.outputs['Result'], shader.inputs['Emission Color'])
    links.new(op('MULTIPLY', lit, 1.6 * city_lights), shader.inputs['Emission Strength'])
    return with_haze(m)


def surroundings():
    ground = with_haze(material('ground', image=tex('leafy_grass'), scale=9, tint=(0.46, 0.68, 0.27), rough=1))
    with_haze(material('lawn', image=tex('leafy_grass'), scale=3.2, tint=(0.42, 0.70, 0.22), rough=1))
    with_haze(material('road', image=tex('clean_asphalt'), scale=4, tint=(1.7, 1.7, 1.75), rough=0.85))
    with_haze(material('path', image=tex('concrete_pavers_02'), scale=3.4, tint=(1.18, 1.38, 1.42), rough=0.7))
    with_haze(material('kerb', (0.5, 0.49, 0.47), 0.9))
    with_haze(material('line', (0.75, 0.75, 0.72), 0.8))
    with_haze(material('hedge', (0.045, 0.085, 0.03), 1))
    with_haze(material('roof', (0.33, 0.32, 0.31), 0.9))
    with_haze(material('rust', (0.34, 0.2, 0.15), 0.7))
    with_haze(material('tank', (0.02, 0.02, 0.022), 0.5))
    with_haze(material('earth', image=tex('leafy_grass'), scale=30, tint=(0.62, 0.70, 0.42), rough=1))
    b = Builder()
    b.quad((-900, -0.1, 700), (900, -0.1, 700), (900, -0.1, -900), (-900, -0.1, -900), 'earth')
    b.quad((-46, 0, 25.2), (46, 0, 25.2), (46, 0, -14), (-46, 0, -14), 'lawn')
    b.quad((-23, 0.03, 25.2), (23, 0.03, 25.2), (23, 0.03, 8), (-23, 0.03, 8), 'path')
    b.quad((-23, 0.03, 8), (23, 0.03, 8), (23, 0.03, -9), (-23, 0.03, -9), 'path')
    b.box(700, 0.16, 3, 0, 0, 25.2 + 0.4, 'kerb', 'b')
    b.quad((-400, 0.02, 35.6), (400, 0.02, 35.6), (400, 0.02, 27), (-400, 0.02, 27), 'road')
    b.box(700, 0.16, 4, 0, 0, 37.6, 'kerb', 'b')
    for i in range(-40, 41):
        b.quad((i * 7, 0.035, 31.4), (i * 7 + 3, 0.035, 31.4), (i * 7 + 3, 0.035, 31.22), (i * 7, 0.035, 31.22), 'line')
    b.quad((-120, 0.02, 130), (120, 0.02, 130), (120, 0.02, 39.6), (-120, 0.02, 39.6), 'ground')
    for s in (-1, 1):
        b.box(20, 0.75, 1.1, s * 34, 0.37, 23, 'hedge', 'b')
        b.box(1.1, 0.75, 14, s * 24.2, 0.37, 15.5, 'hedge', 'b')
    b.build('ground')

    walls = [(0.62, 0.56, 0.47), (0.55, 0.52, 0.47), (0.60, 0.46, 0.36), (0.50, 0.53, 0.52), (0.66, 0.62, 0.55), (0.46, 0.38, 0.32), (0.58, 0.53, 0.38)]
    houses = [house_material(f'house{i}', w, hole=(0.44 + 0.07 * (i % 3), 0.42 + 0.05 * (i % 4)), size=(2.7 + 0.3 * (i % 3), 3.1)) for i, w in enumerate(walls)]
    houses.append(house_material('glasshouse', (0.10, 0.13, 0.15), (0.12, 0.19, 0.24), (1.6, 3.4), (0.9, 0.84)))
    shapes = {}

    def house(x, z, w, d, h, turn):
        tower = h > 26
        kind = houses[-1] if tower and rnd.random() < 0.55 else rnd.choice(houses[:-1])
        b = Builder()
        bpy.data.materials  # noqa
        name = kind.name
        b.box(w, h, d, 0, h / 2, 0, name, 'tb')
        if h < 8 and rnd.random() < 0.5:  # low houses have tin roofs
            o = 0.5
            c = rnd.choice(('rust', 'roof'))
            for s in (-1, 1):
                p = [(-w / 2 - o, h, s * (d / 2 + o)), (w / 2 + o, h, s * (d / 2 + o)), (w / 2 + o, h + d * 0.16, 0), (-w / 2 - o, h + d * 0.16, 0)]
                b.quad(*(p if s > 0 else (p[1], p[0], p[3], p[2])), c)
        else:
            b.box(w + 0.3, 0.8, d + 0.3, 0, h + 0.1, 0, 'roof', 'b')
            b.box(w * 0.3, 2.4, d * 0.35, w * 0.2, h + 1.5, 0, name, 'b')
            for i in range(rnd.randint(1, 3)):
                b.tube(0.75, 0.75, 1.5, -w * 0.3 + i * 1.8, h + 1.9, d * 0.15, 'tank', 10)
            if not tower and rnd.random() < 0.6:  # balconies
                for f in range(1, int(h / 3.1)):
                    b.box(w * 0.55, 0.9, 1.1, -w * 0.1, f * 3.1 + 0.35, d / 2 + 0.5, 'kerb', 'k')
        o = b.build('house')
        o.location = to_blender(x, 0, z)
        o.rotation_euler[2] = turn

    for row in range(15):
        for column in range(-19, 20):
            x = column * 20 + (rnd.random() - 0.5) * 10 + (row % 2) * 9
            z = -44 - row * 21 + (rnd.random() - 0.5) * 9
            if rnd.random() < 0.12:
                continue
            r = rnd.random()
            h = 24 + rnd.random() * 26 if row > 5 and r > 0.93 else 11 + rnd.random() * 8 if r > 0.72 and row > 0 else 3.6 + rnd.random() * 5.5
            house(x, z, 8 + rnd.random() * 9, 8 + rnd.random() * 7, h, (rnd.random() - 0.5) * 0.25)
    for s in (-1, 1):
        for i in range(12):
            for back in (0, 1):
                house(s * (60 + i * 19), -2 - back * 22 - rnd.random() * 7, 10 + rnd.random() * 6, 9 + rnd.random() * 6, 4 + rnd.random() * 7, 0)

    # Greenery between the houses
    if os.path.exists(f'{OUT}/trees-midday-raw.png'):
        green = []
        for i in range(620):
            x, z = (rnd.random() - 0.5) * 760, -30 - rnd.random() ** 1.3 * 330
            green.append((3 if rnd.random() < 0.55 else 2 if rnd.random() < 0.8 else rnd.randint(0, 1), x, z, 6 + rnd.random() * 8))
        for i in range(90):
            s = rnd.choice((-1, 1))
            green.append((rnd.choice((0, 2, 3)), s * (52 + rnd.random() * 230), -16 + rnd.random() * 34, 6 + rnd.random() * 6))
        cards(green, 'greenery', f'{OUT}/trees-midday-raw.png', EYE)

    # Entoto: three ridges with woods and bare slopes
    for z, height, offset, k in ((-430, 46, 3, 0), (-620, 92, 11, 1), (-880, 150, 29, 2)):
        n, rows = 420, 60
        verts, faces = [], []
        for r in range(rows + 1):
            depth = r / rows  # 0 at the foot, 1 at the top
            for i in range(n + 1):
                x = -1500 + 3000 * i / n
                u = x * 0.0052 + offset
                ridge = 0.62 + 0.24 * math.sin(u * 1.1) + 0.14 * math.sin(u * 2.7 + 1) + 0.06 * math.sin(u * 6.1) + 0.03 * math.sin(u * 14 + 2)
                fold = 0.10 * math.sin(u * 9 + depth * 3) + 0.05 * math.sin(u * 21 - depth * 5) + 0.025 * math.sin(u * 47 + depth * 9)
                y = height * math.sin(depth * math.pi / 2) * (ridge + fold * (1 - depth * 0.6)) - 3
                verts.append(to_blender(x, y, z + 130 - depth * 260))
        for r in range(rows):
            for i in range(n):
                a = r * (n + 1) + i
                faces.append((a, a + 1, a + n + 2, a + n + 1))
        mesh = bpy.data.meshes.new('hill')
        mesh.from_pydata(verts, [], faces)
        for f in mesh.polygons:
            f.use_smooth = True
        o = bpy.data.objects.new('hill', mesh)
        scene.collection.objects.link(o)
        m = bpy.data.materials.new(f'hill{k}')
        m.use_nodes = True
        nodes, links = m.node_tree.nodes, m.node_tree.links
        shader = nodes['Principled BSDF']
        shader.inputs['Roughness'].default_value = 1
        co = nodes.new('ShaderNodeTexCoord')
        ramp = nodes.new('ShaderNodeValToRGB')
        e = ramp.color_ramp.elements
        e[0].position, e[0].color = 0.40, (0.030, 0.052, 0.024, 1)
        e[1].position, e[1].color = 0.62, (0.16, 0.15, 0.075, 1)
        noise = nodes.new('ShaderNodeTexNoise')
        noise.inputs['Scale'].default_value = 0.022
        noise.inputs['Detail'].default_value = 9
        noise.inputs['Roughness'].default_value = 0.68
        links.new(co.outputs['Object'], noise.inputs['Vector'])
        links.new(noise.outputs[0], ramp.inputs[0])
        links.new(ramp.outputs[0], shader.inputs['Base Color'])
        fine = nodes.new('ShaderNodeTexNoise')
        fine.inputs['Scale'].default_value = 0.16
        fine.inputs['Detail'].default_value = 6
        links.new(co.outputs['Object'], fine.inputs['Vector'])
        bump = nodes.new('ShaderNodeBump')
        bump.inputs['Strength'].default_value = 1
        bump.inputs['Distance'].default_value = 6
        links.new(fine.outputs[0], bump.inputs['Height'])
        links.new(bump.outputs[0], shader.inputs['Normal'])
        mesh.materials.append(with_haze(m))
    # Street lamps
    b = Builder()
    material('streetlamp', (1, 0.9, 0.7), emit=(1, 0.72, 0.42), power=60 * max(0, city_lights - 0.05))
    for x in range(-190, 191, 24):
        if JOB != 'preview' and abs(x) < 80:
            continue  # so near they would lie flat on the painted road
        b.tube(0.09, 0.06, 7.5, x, 3.75, 38, 'tank', 8, False)
        b.box(0.12, 0.1, 2.2, x, 7.5, 37, 'tank')
        b.box(0.3, 0.05, 0.7, x, 7.42, 36.1, 'streetlamp')
    b.build('streetlamps')


# ---- Trees -------------------------------------------------------------------------------------
# Card number, place, height. The same list is used by the website, through hotel.json.
TREES = [
    (0, -33, 21.5, 8.6), (2, -27.5, 13, 11), (1, -21.2, 22.2, 7.2), (3, -29, 2, 13.5), (2, -36, -4, 14.5), (3, -40.5, 9, 12),
    (1, 14.2, 22.4, 7.4), (0, 21.5, 21.6, 8.2), (2, 27, 10, 11.5), (3, 25.5, -2, 14), (2, 34, 3, 13), (0, 33, 21.5, 7.8), (3, 40, -5, 15), (1, 43, 20, 8),
    (0, -46, 21.8, 8), (2, -49, 4, 13), (3, 50, 6, 13), (1, 54, 21.5, 8.4), (0, -58, 21, 8.4), (3, -60, 0, 14),
]


KINDS = ((0.4, True), (2.6, True), (1.3, False), (4.1, False))  # turn, in flower
CARD_W, CARD_H = 640, 576


def one_tree(k):
    """A scanned tree, twice for a full crown, one metre high and with its foot in the ground. The jacarandas are in flower."""
    turn, flower = KINDS[k]
    source, = append(f'{A}/tree_small_02/tree_small_02.blend', ['tree_small_02_LOD1'])
    for m in source.data.materials:
        nodes, links = m.node_tree.nodes, m.node_tree.links
        if not flower or 'leaves' not in m.name:
            continue
        # The leaf pictures on a material of its own: pale violet, with light shining through
        pictures = {n.image.name.lower(): n for n in nodes if n.type == 'TEX_IMAGE'}
        color = next(n for name, n in pictures.items() if 'diff' in name)
        alpha = next(n for name, n in pictures.items() if 'alpha' in name or 'mask' in name or 'opacity' in name)
        grey = nodes.new('ShaderNodeRGBToBW')
        ramp = nodes.new('ShaderNodeValToRGB')
        e = ramp.color_ramp.elements
        e[0].position, e[0].color = 0.02, (0.12, 0.055, 0.27, 1)
        e[1].position, e[1].color = 0.20, (0.40, 0.25, 0.70, 1)
        flat, through, both, hole, cut = (nodes.new(f'ShaderNode{n}') for n in ('BsdfDiffuse', 'BsdfTranslucent', 'MixShader', 'BsdfTransparent', 'MixShader'))
        links.new(color.outputs[0], grey.inputs[0])
        links.new(grey.outputs[0], ramp.inputs[0])
        links.new(ramp.outputs[0], flat.inputs[0])
        links.new(ramp.outputs[0], through.inputs[0])
        both.inputs[0].default_value = 0.35
        links.new(flat.outputs[0], both.inputs[1])
        links.new(through.outputs[0], both.inputs[2])
        links.new(alpha.outputs[0], cut.inputs[0])
        links.new(hole.outputs[0], cut.inputs[1])
        links.new(both.outputs[0], cut.inputs[2])
        out = next(n for n in nodes if n.type == 'OUTPUT_MATERIAL')
        links.new(cut.outputs[0], out.inputs['Surface'])
    points = np.empty(len(source.data.vertices) * 3, dtype=np.float32)
    source.data.vertices.foreach_get('co', points)
    points = points.reshape(-1, 3)
    second = source.copy()
    scene.collection.objects.link(second)
    parts, spread = [(source, turn, 1.0), (second, turn + 1.9, 0.93)], []
    for o, angle, size in parts:
        spin = Matrix.Rotation(angle, 3, 'Z')
        spread.append(points @ np.array(spin).T * size)
    both = np.concatenate(spread)
    # As the camera of the card sees it: how far to the sides, and how high
    across = both[:, 0] * math.cos(-0.5) + both[:, 1] * math.sin(-0.5)
    low, high = both[:, 2].min(), both[:, 2].max()
    low += (high - low) * 0.2  # the trunk is long for a street tree
    middle = (across.min() + across.max()) / 2
    s = min(0.97 / (high - low), 0.97 * CARD_W / CARD_H / (across.max() - across.min()))
    for o, angle, size in parts:
        o.name = 'tree'
        o.scale = (s * size,) * 3
        o.rotation_euler = (0, 0, angle)
        o.location = (-middle * math.cos(-0.5) * s, -middle * math.sin(-0.5) * s, -low * s)


def cards(places, name, image, towards=None, shadow_only=False, shine=None):
    """Trees as flat pictures: for shadows on the building, and for the greenery of the city. The picture already
    holds the light of its sky: with `shine`, its brightest value, it is shown just like that."""
    m = bpy.data.materials.get(name)
    if not m:
        m = bpy.data.materials.new(name)
        m.use_nodes = True
        nodes, links = m.node_tree.nodes, m.node_tree.links
        t = nodes.new('ShaderNodeTexImage')
        t.image = bpy.data.images.load(image, check_existing=True)
        where = nodes.new('ShaderNodeUVMap')
        where.uv_map = 'uv'
        links.new(where.outputs[0], t.inputs[0])
        shader = nodes['Principled BSDF']
        links.new(t.outputs[1], shader.inputs['Alpha'])
        shader.inputs['Roughness'].default_value = 1
        shader.inputs['Specular IOR Level'].default_value = 0
        dark = nodes.new('ShaderNodeMix')
        dark.data_type, dark.blend_type = 'RGBA', 'MULTIPLY'
        dark.inputs['Factor'].default_value = 1
        dark.inputs['B'].default_value = (0.4, 0.4, 0.36, 1)
        links.new(t.outputs[0], dark.inputs['A'])
        if shine:
            shader.inputs['Base Color'].default_value = (0, 0, 0, 1)
            links.new(t.outputs[0], shader.inputs['Emission Color'])
            shader.inputs['Emission Strength'].default_value = shine
        else:
            links.new(dark.outputs['Result'], shader.inputs['Base Color'])
        if not shadow_only:
            with_haze(m, alpha=t.outputs[1])
    b = Builder()
    for k, x, z, h in places:
        w = h * CARD_W / CARD_H
        dx, dz = (towards[0] - x, towards[2] - z) if not shadow_only else (towards[0], towards[2])
        n = math.hypot(dx, dz)
        rx, rz = dz / n * w / 2, -dx / n * w / 2
        u = k / 4
        b.quad((x - rx, 0, z - rz), (x + rx, 0, z + rz), (x + rx, h, z + rz), (x - rx, h, z - rz), name, uv=[(u, 0), (u + 0.25, 0), (u + 0.25, 1), (u, 1)])
    o = b.build(name)
    o.visible_shadow = not shine
    if shadow_only:
        o.visible_camera = False
    return o


# ---- Light -------------------------------------------------------------------------------------
def set_light():
    back = world(f'{A}/hdri/{hdri}.hdr', sky_power, sky_turn)
    nodes, links = back.id_data.nodes, back.id_data.links
    # Our own sun does the bright part, so the sun in the picture is cut off
    cut = nodes.new('ShaderNodeVectorMath')
    cut.operation = 'MINIMUM'
    cut.inputs[1].default_value = (6, 6, 6)
    links.new(back.inputs[0].links[0].from_socket, cut.inputs[0])
    # Seen directly the sky is a little brighter and cooler than its light
    seen = nodes.new('ShaderNodeLightPath')
    grade = nodes.new('ShaderNodeMix')
    grade.data_type, grade.blend_type = 'RGBA', 'MULTIPLY'
    grade.inputs['B'].default_value = (*grading, 1)
    links.new(seen.outputs['Is Camera Ray'], grade.inputs['Factor'])
    links.new(cut.outputs[0], grade.inputs['A'])
    links.new(grade.outputs['Result'], back.inputs[0])
    if sun_power:
        sun = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN'))
        sun.data.energy, sun.data.color, sun.data.angle = sun_power, sun_color, math.radians(0.8)
        sun.rotation_euler = Vector(to_blender(*sun_from)).to_track_quat('Z', 'Y').to_euler()
        scene.collection.objects.link(sun)
    if lamps < 0.3:
        return
    warm = (1, 0.66, 0.38)

    def spot(x, y, z, aim, power, angle=100, size=0.12):
        o = bpy.data.objects.new('spot', bpy.data.lights.new('spot', 'SPOT'))
        o.data.energy, o.data.color, o.data.spot_size, o.data.spot_blend, o.data.shadow_soft_size = power * lamps, warm, math.radians(angle), 0.7, size
        o.location = to_blender(x, y, z)
        o.rotation_euler = (Vector(to_blender(*aim)) - Vector(o.location)).to_track_quat('-Z', 'Y').to_euler()
        scene.collection.objects.link(o)

    for x in (-4.6, 0, 4.6):
        spot(x, 3.6, 13, (x, 0, 13), 260)
    for i in range(8):
        x = -WIDTH / 2 + (i + 0.5) * BAY
        spot(x, BASE - 0.7, 7.7, (x, 0, 7.9), 90)
    for x in (-13, -8, -3, 3, 8, 13):  # the lobby itself
        spot(x, BASE - 0.75, 1.5, (x, 0, 1.2), 330, 140, 0.4)
    for s in (-1, 1):  # up the teak walls
        for z in (-3.5, 0, 3.4):
            spot(s * (WIDTH / 2 + 2.6), BASE + 0.2, z, (s * (WIDTH / 2 + 1.0), BASE + 9, z), 210, 60)


def camera(eye, look, fov, width, height, x=0.0, y=0.0):
    c = bpy.data.objects.new('camera', bpy.data.cameras.new('camera'))
    scene.collection.objects.link(c)
    c.location = to_blender(*eye)
    c.rotation_euler = (Vector(to_blender(*look)) - Vector(to_blender(*eye))).to_track_quat('-Z', 'Y').to_euler()
    c.data.sensor_fit = 'VERTICAL'
    c.data.angle = math.radians(fov)
    c.data.shift_x, c.data.shift_y = x * width / height / 2, y / 2
    if width > height:
        c.data.shift_x, c.data.shift_y = x / 2 * (width / height), y / 2
    c.data.clip_end = 5000
    scene.camera = c
    return c


def rooms(outer, inner, curtain):
    """32 linked copies, with the lamps of some rooms on"""
    made = []
    for i in range(FLOORS * BAYS):
        for o in (outer, inner) + ((curtain,) if curtain else ()):
            c = o.copy()
            c.location = to_blender((i % BAYS - (BAYS - 1) / 2) * BAY, BASE + (i // BAYS + 0.5) * STOREY, FACE)
            if curtain and o is curtain:
                c.scale[0] = 1
            scene.collection.objects.link(c)
            made.append(c)
    for o in (outer, inner, curtain):
        if o:
            o.hide_render = True
    return made


def building():
    """The objects made by the "model" job"""
    with bpy.data.libraries.load(f'{OUT}/hotel.blend') as (src, dst):
        dst.objects = src.objects
    made = {o.name: o for o in dst.objects}
    for o in made.values():
        scene.collection.objects.link(o)
        for slot in o.material_slots:  # the materials of this sky, not the saved ones
            slot.material = bpy.data.materials[slot.material.name.split('.')[0]]
    return made


def shadows():
    if os.path.exists(f'{OUT}/trees-midday-raw.png'):
        cards(TREES, 'treeshadow', f'{OUT}/trees-midday-raw.png', sun_from, True)


def joined_rooms(outer):
    """All 32 balconies as one object; each has its own square in the light picture."""
    copies = []
    for i in range(FLOORS * BAYS):
        c = outer.copy()
        c.data = outer.data.copy()
        c.location = to_blender((i % BAYS - (BAYS - 1) / 2) * BAY, BASE + (i // BAYS + 0.5) * STOREY, FACE)
        scene.collection.objects.link(c)
        move_uv(c, (i % BAYS) / BAYS, (i // BAYS) / FLOORS, 1 / BAYS, 1 / FLOORS)
        copies.append(c)
    outer.hide_render = True
    only(*copies)
    bpy.ops.object.join()
    return bpy.context.object


def store(name, pixels):
    """Keeps the picture as it is; the "finish" job makes files for the website from it."""
    np.save(f'{OUT}/{name}.npy', pixels.astype(np.float16))
    print('MADE', name, 'mean', pixels[..., :3].mean(), flush=True)


def finish():
    """Everything the website shows. Light on the building stays light: an sRGB curve with its brightest value beside it.
    The surroundings and the trees are finished pictures already, with the same film curve that the website uses."""
    done = {}
    only = REST[0] if REST else None
    if only and os.path.exists(f'{OUT}/light.json'):
        with open(f'{OUT}/light.json') as f:
            done = json.load(f)['light']
    for name in sorted(os.listdir(OUT)):
        if not name.endswith('.npy'):
            continue
        name = name[:-4]
        kind, _, sky = name.partition('-')
        if only and sky != only:
            continue
        pixels = np.load(f'{OUT}/{name}.npy').astype(np.float32)
        if kind in ('view', 'trees'):
            if kind == 'trees':
                pixels[..., :3] = bleed(pixels)
            if name == 'view-evening':  # like a graduated filter on a lens: the high sky is deep blue, and white text shows on it
                up = VIEW[2] + (np.arange(len(pixels)) + 0.5) / len(pixels) * (VIEW[3] - VIEW[2])
                t = np.clip((up - 1) / 9, 0, 1)
                pixels[..., :3] *= np.exp((t * t * (3 - 2 * t))[:, None] * np.log((0.07, 0.10, 0.19)))[:, None, :].astype(np.float32)
            if name == 'view-morning':  # the same filter, weaker: the haze stays warm at the hills and turns blue above them
                up = VIEW[2] + (np.arange(len(pixels)) + 0.5) / len(pixels) * (VIEW[3] - VIEW[2])
                pixels[..., :3] *= np.exp(ease(up, 2, 16)[:, None] * np.log((0.30, 0.46, 0.72)))[:, None, :].astype(np.float32)
            if name == 'view-night':  # the sky photo has a brown city glow: deep blue instead, darker higher up; lit windows keep their colour
                up = (VIEW[2] + (np.arange(len(pixels)) + 0.5) / len(pixels) * (VIEW[3] - VIEW[2]))[:, None]
                grey = pixels[..., :3] @ np.array([0.2126, 0.7152, 0.0722], dtype=np.float32)
                blue = (ease(up, -1.5, 2.5) * (1 - ease(grey, 0.06, 0.14)))[..., None]
                navy = (grey * np.exp(ease(up, 3, 20) * np.log(0.42)))[..., None] * np.array([0.66, 0.98, 1.75])
                pixels[..., :3] = pixels[..., :3] * (1 - blue) + navy * blue
            pixels[..., :3] = film(pixels[..., :3] * EXPOSURE[sky])
            if kind == 'trees':  # paler flowers and leaves, like behind some air
                grey = (pixels[..., :3] @ np.array([0.2126, 0.7152, 0.0722], dtype=np.float32))[..., None]
                pixels[..., :3] = grey + (pixels[..., :3] - grey) * 0.82
            save(pixels, f'{OUT}/{name}.png', 1)
            continue
        seen = pixels[..., 3] > 0.5
        top = float(np.quantile(pixels[..., :3][seen].max(axis=-1), 0.998))
        if kind != 'mirror':
            pixels[..., :3] = bleed(pixels)  # no dark edges when the picture is seen small
        save(pixels, f'{OUT}/{name}.png', top)
        done[name] = {'top': round(top, 4), 'mean': [round(float(v), 4) for v in pixels[..., :3][seen].mean(axis=0)]}
    with open(f'{OUT}/light.json', 'w') as f:
        json.dump({'exposure': EXPOSURE, 'light': done}, f, indent=1)
    print('MADE', done)


def ease(x, start, end):
    t = np.clip((x - start) / (end - start), 0, 1)
    return t * t * (3 - 2 * t)


def bleed(pixels):
    """The colour of the leaves goes on a little outside of them, so no dark seam shows around them."""
    color, solid = pixels[..., :3] * pixels[..., 3:], pixels[..., 3:].copy()
    total, weight = color.copy(), solid.copy()
    for step in (1, 2, 4, 8, 16):
        for axis in (0, 1):
            total = total + np.roll(total, step, axis) + np.roll(total, -step, axis)
            weight = weight + np.roll(weight, step, axis) + np.roll(weight, -step, axis)
    return np.where(solid > 0.5, pixels[..., :3], total / np.maximum(weight, 1e-6))


if JOB == 'model':
    parts = [body(), cell_outer(), cell_inner(), curtains(), shuttle()]
    for o, margin in zip(parts, (0.0025, 0.012, 0.006, 0.01, 0.008)):
        light_uv(o, margin)
    name = sign()
    name.data.uv_layers.new(name='light')
    bpy.data.libraries.write(f'{OUT}/hotel.blend', set(parts + [name]), fake_user=True)
    only(*parts, name)
    bpy.ops.export_scene.gltf(filepath=f'{OUT}/hotel.glb', use_selection=True, export_image_format='NONE', export_normals=True, export_yup=True, export_apply=True)
    with open(f'{OUT}/hotel.json', 'w') as f:
        json.dump({'eye': EYE, 'view': VIEW, 'park': PARK, 'trees': TREES, 'card': [CARD_W, CARD_H]}, f)
    print('MADE', {o.name: len(o.data.polygons) for o in parts + [name]})

if JOB == 'trees':
    set_light()
    scene.render.film_transparent = True
    ground = Builder()
    ground.quad((-40, 0, 40), (40, 0, 40), (40, 0, -40), (-40, 0, -40), 'deck')
    ground.build('ground').visible_camera = False
    sheet = np.zeros((CARD_H, CARD_W * 4, 4), dtype=np.float32)
    for k in range(4):
        one_tree(k)
        c = camera((math.sin(-0.5) * 5, 0.5, math.cos(-0.5) * 5), (0, 0.5, 0), 26, CARD_W, CARD_H)
        c.data.type = 'ORTHO'
        c.data.ortho_scale = 1.0
        c.data.shift_x = c.data.shift_y = 0
        pixels = render(f'{OUT}/tree.exr', CARD_W, CARD_H, SAMPLES)
        sheet[:, k * CARD_W:(k + 1) * CARD_W] = pixels
        for o in [o for o in scene.objects if o.name.startswith('tree')]:
            bpy.data.objects.remove(o)
        bpy.data.orphans_purge(do_recursive=True)
    alpha = np.clip(sheet[..., 3:], 0.001, 1)
    sheet[..., :3] = np.where(sheet[..., 3:] > 0.02, sheet[..., :3] / alpha, 0)
    if SKY == 'midday':  # also a picture for Blender itself
        top = float(np.quantile(sheet[..., :3][sheet[..., 3] > 0.5].max(axis=-1), 0.999))
        save(np.concatenate([bleed(sheet), sheet[..., 3:]], axis=-1), f'{OUT}/trees-midday-raw.png', top)
    store(f'trees-{SKY}', sheet)

if JOB == 'lamps':
    # One room with its neighbours, and nothing but its own lamps
    world(None, 0, 0)
    parts = building()
    outer, inner = parts['outer'], parts['inner']
    parts['body'].hide_render = parts['sign'].hide_render = parts['curtains'].hide_render = parts['van'].hide_render = True
    lo, hi = -STOREY / 2 + 0.2, STOREY / 2 - 0.24
    bpy.data.materials['lamp'].node_tree.nodes['Principled BSDF'].inputs['Emission Strength'].default_value = 5
    for x, y, z, power, size in ((1.1, lo + 0.72, -5.84, 26, 0.1), (-1.25, lo + 1.55, -2.6, 34, 0.12), (0.1, hi - 0.25, -3.6, 46, 0.2)):
        o = bpy.data.objects.new('bulb', bpy.data.lights.new('bulb', 'POINT'))
        o.data.energy, o.data.color, o.data.shadow_soft_size = power, (1, 0.62, 0.32), size
        o.location = to_blender(x, y, z)
        scene.collection.objects.link(o)
    strip = bpy.data.objects.new('strip', bpy.data.lights.new('strip', 'AREA'))  # a hidden line of light over the balcony door
    strip.data.shape, strip.data.size, strip.data.size_y, strip.data.energy, strip.data.color = 'RECTANGLE', 3.2, 0.05, 16, (1, 0.62, 0.32)
    strip.location = to_blender(0, hi - 0.06, -1.36)
    scene.collection.objects.link(strip)
    for lampshade in ('lamp',):
        bpy.data.materials[lampshade].node_tree.nodes['Principled BSDF'].inputs['Alpha'].default_value = 0.0
    store('lamps-inner', denoise(bake(inner, 512, 512, SAMPLES * 4)))
    store('lamps-outer', denoise(bake(outer, 256, 256, SAMPLES * 4)))

if JOB in ('light', 'view'):
    set_light()
    surroundings()
    shadows()
    parts = building()
    inner = parts['inner']
    parts['curtains'].hide_render = True
    outer = joined_rooms(parts['outer'])
    for i in range(FLOORS * BAYS):
        c = inner.copy()
        c.location = to_blender((i % BAYS - (BAYS - 1) / 2) * BAY, BASE + (i // BAYS + 0.5) * STOREY, FACE)
        scene.collection.objects.link(c)
        if i == 11:
            middle = c
    inner.hide_render = True

if JOB == 'light':
    store(f'body-{SKY}', denoise(bake(parts['body'], 1536, 1536, SAMPLES, margin=4)))
    store(f'outer-{SKY}', denoise(bake(outer, 2048, 1024, SAMPLES, margin=4)))
    middle.data = middle.data.copy()
    store(f'inner-{SKY}', denoise(bake(middle, 512, 512, SAMPLES * 2, margin=4)))
    store(f'van-{SKY}', denoise(bake(parts['van'], 256, 256, SAMPLES * 2, margin=4)))

if JOB == 'view':
    # The building throws its shadow, but is not in the picture
    parts['van'].hide_render = True
    for o in scene.objects:
        if o.type == 'MESH' and (o.name.split('.')[0] in ('body', 'sign', 'inner', 'outer')):
            o.visible_camera = False
    c = bpy.data.objects.new('around', bpy.data.cameras.new('around'))
    scene.collection.objects.link(c)
    scene.camera = c
    c.data.type, c.data.panorama_type, c.data.clip_end = 'PANO', 'EQUIRECTANGULAR', 6000
    c.location, c.rotation_euler = to_blender(*EYE), (math.radians(90), 0, 0)
    left, right, down, up = VIEW
    wide, high, slices = 4096, 4096 * (up - down) // (right - left), 4
    c.data.latitude_min, c.data.latitude_max = math.radians(down), math.radians(up)
    picture = np.ones((high, wide, 4), dtype=np.float32)
    for i in range(slices):
        c.data.longitude_min = math.radians(left + (right - left) * i / slices)
        c.data.longitude_max = math.radians(left + (right - left) * (i + 1) / slices)
        picture[:, wide // slices * i:wide // slices * (i + 1)] = render(f'{OUT}/slice.exr', wide // slices, high, SAMPLES)
        print('SLICE', i + 1, 'of', slices, flush=True)
    picture[..., 3] = 1
    store(f'view-{SKY}', picture)
    # What the windows mirror: everything as seen from the front of the building
    c.location = to_blender(0, 9, 12)
    c.data.latitude_min, c.data.latitude_max, c.data.longitude_min, c.data.longitude_max = -math.pi / 2, math.pi / 2, -math.pi, math.pi
    store(f'mirror-{SKY}', render(f'{OUT}/slice.exr', 768, 384, SAMPLES))

if JOB == 'preview':
    set_light()
    surroundings()
    parts = building()
    parts['curtains'].hide_render = True
    rooms(parts['outer'], parts['inner'], None)
    if os.path.exists(f'{OUT}/trees-midday-raw.png'):
        cards(TREES, 'trees', f'{OUT}/trees-midday-raw.png', EYE, shine=None if SKY != 'midday' else 0.9)
    shadows()
    turn, lift, far = -0.56, 0.085, 92
    wide = int(REST[1]) if len(REST) > 1 else 960
    look = (0, 9.5, 0)
    eye = (math.sin(turn) * math.cos(lift) * far, 9.5 + math.sin(lift) * far, math.cos(turn) * math.cos(lift) * far)
    c = camera(eye, look, 26, 16, 10)
    c.data.shift_x, c.data.shift_y = -0.24, 0.10
    scene.view_settings.view_transform = 'AgX'
    scene.view_settings.look = 'AgX - Medium High Contrast'
    scene.cycles.samples = 48
    scene.render.resolution_x, scene.render.resolution_y = wide, wide * 10 // 16
    scene.render.image_settings.file_format = 'JPEG'
    scene.render.filepath = f'{OUT}/preview-{SKY}.jpg'
    bpy.ops.render.render(write_still=True)

if JOB == 'finish':
    finish()
