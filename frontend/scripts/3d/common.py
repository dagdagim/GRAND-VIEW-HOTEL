"""Shared helpers for the Blender scripts. Everything is written in the axes of the website (x right, y up, z to the viewer)."""
import json
import math
import os
import sys

import bpy
import numpy as np
from mathutils import Matrix, Vector


def args():
    return sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []


def to_blender(x, y, z):
    return (x, -z, y)


def clean():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.engine = 'CYCLES'
    scene.cycles.device = 'CPU'
    scene.cycles.use_denoising = True
    scene.cycles.denoiser = 'OPENIMAGEDENOISE'
    scene.cycles.max_bounces = 6
    scene.cycles.diffuse_bounces = 4
    scene.cycles.transparent_max_bounces = 24
    scene.cycles.caustics_reflective = False
    scene.cycles.caustics_refractive = False
    scene.cycles.sample_clamp_indirect = 6
    scene.view_settings.view_transform = 'Standard'
    return scene


def material(name, color=(0.8, 0.8, 0.8), rough=0.8, metal=0.0, image=None, scale=1.0, tint=None, emit=None, power=0.0, normal=None, alpha=None, coords='UV', bump=1.0):
    """A plain material. `image` repeats every `scale` metres of the first UV map, `tint` multiplies it."""
    found = bpy.data.materials.get(name)
    if found:
        return found
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nodes, links = m.node_tree.nodes, m.node_tree.links
    shader = nodes['Principled BSDF']
    shader.inputs['Base Color'].default_value = (*color, 1)
    shader.inputs['Roughness'].default_value = rough
    shader.inputs['Metallic'].default_value = metal
    if emit:
        shader.inputs['Emission Color'].default_value = (*emit, 1)
        shader.inputs['Emission Strength'].default_value = power
    if image or normal:
        where = nodes.new('ShaderNodeTexCoord')
        mapping = nodes.new('ShaderNodeMapping')
        mapping.inputs['Scale'].default_value = (1 / scale,) * 3
        links.new(where.outputs[coords], mapping.inputs['Vector'])
    if image:
        t = nodes.new('ShaderNodeTexImage')
        t.image = bpy.data.images.load(image, check_existing=True)
        links.new(mapping.outputs[0], t.inputs[0])
        out = t.outputs['Color']
        if tint:
            mix = nodes.new('ShaderNodeMix')
            mix.data_type = 'RGBA'
            mix.blend_type = 'MULTIPLY'
            mix.inputs['Factor'].default_value = 1
            links.new(out, mix.inputs['A'])
            mix.inputs['B'].default_value = (*tint, 1)
            out = mix.outputs['Result']
        links.new(out, shader.inputs['Base Color'])
    if normal:
        t = nodes.new('ShaderNodeTexImage')
        t.image = bpy.data.images.load(normal, check_existing=True)
        t.image.colorspace_settings.name = 'Non-Color'
        links.new(mapping.outputs[0], t.inputs[0])
        n = nodes.new('ShaderNodeNormalMap')
        n.inputs['Strength'].default_value = bump
        links.new(t.outputs['Color'], n.inputs['Color'])
        links.new(n.outputs[0], shader.inputs['Normal'])
    if alpha:
        where = nodes.new('ShaderNodeUVMap')
        where.uv_map = 'uv'
        t = nodes.new('ShaderNodeTexImage')
        t.image = bpy.data.images.load(alpha, check_existing=True)
        links.new(where.outputs[0], t.inputs[0])
        links.new(t.outputs['Color'], shader.inputs['Alpha'])
    return m


class Builder:
    """Collects boxes and other simple shapes into one mesh, with a UV map in metres."""

    def __init__(self):
        self.verts, self.faces, self.mats, self.uvs, self.names = [], [], [], [], []

    def slot(self, m):
        if m not in self.names:
            self.names.append(m)
        return self.names.index(m)

    def quad(self, a, b, c, d, m, uv=None, flip=False):
        """Corners counter-clockwise seen from the front. Without `uv` the picture is laid flat on the face, in metres."""
        i = len(self.verts)
        points = [Vector(p) for p in (a, b, c, d)]
        n = (points[1] - points[0]).cross(points[3] - points[0])
        if uv is None:
            ax = max(range(3), key=lambda k: abs(n[k]))
            pick = {0: (2, 1), 1: (0, 2), 2: (0, 1)}[ax]
            uv = [(p[pick[1]], p[pick[0]]) if flip else (p[pick[0]], p[pick[1]]) for p in points]
        self.verts += [to_blender(*p) for p in points]
        self.faces.append((i, i + 1, i + 2, i + 3))
        self.uvs += uv
        self.mats.append(self.slot(m))

    def box(self, w, h, d, x, y, z, m, skip='', flip=False):
        """`skip` leaves out faces nobody sees: l r b t (bottom, top) k f (back, front)"""
        x0, x1, y0, y1, z0, z1 = x - w / 2, x + w / 2, y - h / 2, y + h / 2, z - d / 2, z + d / 2
        q = {
            'f': ((x0, y0, z1), (x1, y0, z1), (x1, y1, z1), (x0, y1, z1)),
            'k': ((x1, y0, z0), (x0, y0, z0), (x0, y1, z0), (x1, y1, z0)),
            'l': ((x0, y0, z0), (x0, y0, z1), (x0, y1, z1), (x0, y1, z0)),
            'r': ((x1, y0, z1), (x1, y0, z0), (x1, y1, z0), (x1, y1, z1)),
            't': ((x0, y1, z1), (x1, y1, z1), (x1, y1, z0), (x0, y1, z0)),
            'b': ((x0, y0, z0), (x1, y0, z0), (x1, y0, z1), (x0, y0, z1)),
        }
        for key, corners in q.items():
            if key not in skip:
                self.quad(*corners, m, flip=flip)

    def tube(self, r0, r1, h, x, y, z, m, sides=16, caps=True, axis='y'):
        ring = []
        for k, r in ((0, r0), (1, r1)):
            for i in range(sides):
                a = 2 * math.pi * i / sides
                p = (math.cos(a) * r, (k - 0.5) * h, math.sin(a) * r)
                if axis == 'x':
                    p = (p[1], p[0], p[2])
                if axis == 'z':
                    p = (p[0], p[2], p[1])
                ring.append((x + p[0], y + p[1], z + p[2]))
        start = len(self.verts)
        self.verts += [to_blender(*p) for p in ring]
        around = 2 * math.pi * max(r0, r1)
        order = (0, 1, 2, 3) if axis == 'x' else (3, 2, 1, 0)
        for i in range(sides):
            j = (i + 1) % sides
            f = [start + i, start + j, start + sides + j, start + sides + i]
            uv = [(i / sides * around, 0), ((i + 1) / sides * around, 0), ((i + 1) / sides * around, h), (i / sides * around, h)]
            self.faces.append(tuple(f[o] for o in order))
            self.uvs += [uv[o] for o in order]
            self.mats.append(self.slot(m))
        if caps:
            for k, r in ((0, r0), (1, r1)):
                if r < 1e-4:
                    continue
                loop = [start + k * sides + i for i in range(sides)]
                if (k == 1) != (axis == 'x'):
                    loop.reverse()
                self.faces.append(tuple(loop))
                self.uvs += [(ring[v - start][0], ring[v - start][2]) for v in loop]
                self.mats.append(self.slot(m))

    def build(self, name):
        mesh = bpy.data.meshes.new(name)
        mesh.from_pydata(self.verts, [], self.faces)
        layer = mesh.uv_layers.new(name='uv')
        for i, uv in enumerate(self.uvs):
            layer.data[i].uv = uv
        for m in self.names:
            mesh.materials.append(bpy.data.materials[m])
        for i, face in enumerate(mesh.polygons):
            face.material_index = self.mats[i]
        obj = bpy.data.objects.new(name, mesh)
        bpy.context.scene.collection.objects.link(obj)
        return obj


def only(*objects):
    bpy.ops.object.select_all(action='DESELECT')
    for o in objects:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objects[0]


def light_uv(obj, margin=0.004, angle=66):
    """A second UV map in which every face has its own place, for the light."""
    only(obj)
    layer = obj.data.uv_layers.get('light') or obj.data.uv_layers.new(name='light')
    obj.data.uv_layers.active = layer
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=math.radians(angle), island_margin=margin, area_weight=0, correct_aspect=False, scale_to_bounds=False)
    bpy.ops.uv.select_all(action='SELECT')
    bpy.ops.uv.average_islands_scale()
    bpy.ops.uv.pack_islands(margin=margin, rotate=True)
    bpy.ops.object.mode_set(mode='OBJECT')
    obj.data.uv_layers['uv'].active_render = True


def move_uv(obj, x, y, w, h, layer='light'):
    data = obj.data.uv_layers[layer].data
    uv = np.empty(len(data) * 2, dtype=np.float32)
    data.foreach_get('uv', uv)
    uv = uv.reshape(-1, 2) * (w, h) + (x, y)
    data.foreach_set('uv', uv.astype(np.float32).ravel())


def bake(obj, width, height, samples, lights_only=True, margin=6):
    """The light that falls on the object, without its own colour, as a float picture."""
    image = bpy.data.images.new(f'bake-{obj.name}', width, height, float_buffer=True, alpha=True)
    image.colorspace_settings.name = 'Non-Color'
    for slot in obj.material_slots:
        nodes = slot.material.node_tree.nodes
        node = nodes.get('bake') or nodes.new('ShaderNodeTexImage')
        node.name = 'bake'
        node.image = image
        nodes.active = node
    only(obj)
    obj.data.uv_layers.active = obj.data.uv_layers['light']
    scene = bpy.context.scene
    scene.cycles.samples = samples
    scene.render.bake.use_pass_color = False
    bpy.ops.object.bake(type='DIFFUSE', pass_filter={'DIRECT', 'INDIRECT'}, margin=margin, margin_type='EXTEND', use_clear=True)
    pixels = np.empty(width * height * 4, dtype=np.float32)
    image.pixels.foreach_get(pixels)
    bpy.data.images.remove(image)
    return pixels.reshape(height, width, 4)


def denoise(pixels):
    """Cleans a picture with the denoiser of Blender's compositor."""
    h, w, _ = pixels.shape
    noisy = bpy.data.images.new('noisy', w, h, float_buffer=True, alpha=True)
    noisy.colorspace_settings.name = 'Non-Color'
    solid = pixels.copy()
    solid[..., 3] = 1
    noisy.pixels.foreach_set(solid.ravel())
    noisy.update()
    before = bpy.context.scene
    scene = bpy.data.scenes.new('denoise')
    group = bpy.data.node_groups.new('denoise', 'CompositorNodeTree')
    group.interface.new_socket('Image', in_out='OUTPUT', socket_type='NodeSocketColor')
    scene.compositing_node_group = group
    source = group.nodes.new('CompositorNodeImage')
    source.image = noisy
    clean = group.nodes.new('CompositorNodeDenoise')
    out = group.nodes.new('NodeGroupOutput')
    group.links.new(source.outputs[0], clean.inputs['Image'])
    group.links.new(clean.outputs[0], out.inputs[0])
    scene.render.engine = 'BLENDER_WORKBENCH'
    scene.view_settings.view_transform = 'Standard'
    scene.camera = bpy.data.objects.new('denoise', bpy.data.cameras.new('denoise'))
    scene.render.resolution_x, scene.render.resolution_y, scene.render.resolution_percentage = w, h, 100
    scene.render.image_settings.file_format = 'OPEN_EXR'
    scene.render.image_settings.color_depth = '32'
    path = os.path.join(bpy.app.tempdir, 'clean.exr')
    scene.render.filepath = path
    bpy.ops.render.render(write_still=True, scene=scene.name)
    image = bpy.data.images.load(path)
    done = np.empty(w * h * 4, dtype=np.float32)
    image.pixels.foreach_get(done)
    done = done.reshape(h, w, 4)
    done[..., 3] = pixels[..., 3]
    for thing in (image, noisy):
        bpy.data.images.remove(thing)
    bpy.data.scenes.remove(scene)
    bpy.data.node_groups.remove(group)
    bpy.context.window.scene = before
    return done


def film(rgb):
    """The AgX film curve with more contrast and whiter whites. FILM in src/three/light.ts is the same one."""
    into = np.array([[0.856627153315983, 0.0951212405381588, 0.0482516061458583], [0.137318972929847, 0.761241990602591, 0.101439036467562], [0.11189821299995, 0.0767994186031903, 0.811302368396859]])
    back = np.array([[1.1271005818144368, -0.11060664309660323, -0.016493938717834573], [-0.1413297634984383, 1.157823702216272, -0.016493938717834257], [-0.14132976349843826, -0.11060664309660294, 1.2519364065950405]])
    to_wide = np.array([[0.6274, 0.3293, 0.0433], [0.0691, 0.9195, 0.0113], [0.0164, 0.0880, 0.8956]])
    to_srgb = np.array([[1.6605, -0.5876, -0.0728], [-0.1246, 1.1329, -0.0083], [-0.0182, -0.1006, 1.1187]])
    c = np.maximum(rgb @ to_wide.T @ into.T, 1e-10)
    c = np.clip((np.log2(c) + 12.47393) / 16.5, 0, 1)
    x2 = c * c
    x4 = x2 * x2
    c = 15.5 * x4 * x2 - 40.14 * x4 * c + 31.96 * x4 - 6.868 * x2 * c + 0.4298 * x2 + 0.1191 * c - 0.00232
    c = np.maximum(c, 0) ** 1.5
    grey = (c @ np.array([0.2126, 0.7152, 0.0722]))[..., None]
    c = np.maximum(grey + (c - grey) * 1.18, 0)
    c = np.maximum(np.maximum(c @ back.T, 0) ** 2.2 @ to_srgb.T, 0) * 1.4
    return c / (1 + c ** 5) ** 0.2


def save(pixels, path, top):
    """Stores light as an 8-bit picture: sRGB curve, `top` is the brightest value."""
    rgb = np.clip(pixels[..., :3] / top, 0, 1)
    rgb = np.where(rgb <= 0.0031308, rgb * 12.92, 1.055 * np.power(np.maximum(rgb, 1e-9), 1 / 2.4) - 0.055)
    h, w, _ = pixels.shape
    data = np.ones((h, w, 4), dtype=np.float32)
    data[..., :3] = rgb
    if pixels.shape[2] == 4:
        data[..., 3] = pixels[..., 3]
    image = bpy.data.images.new('save', w, h, alpha=True)
    image.colorspace_settings.name = 'Non-Color'
    image.alpha_mode = 'STRAIGHT'
    image.pixels.foreach_set(data.ravel())
    image.filepath_raw = path
    image.file_format = 'PNG'
    image.save()
    bpy.data.images.remove(image)


def render(path, width, height, samples):
    scene = bpy.context.scene
    scene.cycles.samples = samples
    scene.render.resolution_x, scene.render.resolution_y, scene.render.resolution_percentage = width, height, 100
    scene.render.image_settings.file_format = 'OPEN_EXR'
    scene.render.image_settings.color_depth = '32'
    scene.render.filepath = path
    bpy.ops.render.render(write_still=True)
    image = bpy.data.images.load(path)
    pixels = np.empty(width * height * 4, dtype=np.float32)
    image.pixels.foreach_get(pixels)
    bpy.data.images.remove(image)
    return pixels.reshape(height, width, 4)


def world(hdri, strength, turn):
    """`turn` in degrees around the vertical axis"""
    w = bpy.data.worlds.get('sky') or bpy.data.worlds.new('sky')
    bpy.context.scene.world = w
    w.use_nodes = True
    nodes, links = w.node_tree.nodes, w.node_tree.links
    nodes.clear()
    out = nodes.new('ShaderNodeOutputWorld')
    back = nodes.new('ShaderNodeBackground')
    back.inputs['Strength'].default_value = strength
    links.new(back.outputs[0], out.inputs[0])
    if hdri:
        where = nodes.new('ShaderNodeTexCoord')
        mapping = nodes.new('ShaderNodeMapping')
        mapping.inputs['Rotation'].default_value = (0, 0, math.radians(turn))
        t = nodes.new('ShaderNodeTexEnvironment')
        t.image = bpy.data.images.load(hdri, check_existing=True)
        if t.image.size[0] > 2048:
            t.image.scale(2048, 1024)
        links.new(where.outputs['Generated'], mapping.inputs[0])
        links.new(mapping.outputs[0], t.inputs[0])
        links.new(t.outputs[0], back.inputs[0])
    else:
        back.inputs[0].default_value = (0, 0, 0, 1)
    return back


def append(path, names=None):
    """Brings the meshes of a .blend file into the scene, all of them or only the named ones."""
    with bpy.data.libraries.load(path) as (src, dst):
        dst.objects = [n for n in src.objects if names is None or n in names]
    found = [o for o in dst.objects if o and o.type == 'MESH']
    for o in found:
        bpy.context.scene.collection.objects.link(o)
    bpy.context.view_layer.update()
    return found
