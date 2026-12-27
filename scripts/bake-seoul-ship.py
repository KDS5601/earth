"""Render the park map from a trusted local Earth foredeck GLB.
Run in a clean Blender background process with -- INPUT.glb NEW_DIRECTORY.
A gallery uses separate color renders from this same revision, never the source photos.
"""
from pathlib import Path
import json
import math
import struct
import sys

import bpy
import numpy as np
from mathutils import Matrix, Vector

if not bpy.app.background or bpy.data.filepath:
    raise RuntimeError("Start a fresh background instance")
src, dst = (Path(s).resolve() for s in sys.argv[sys.argv.index('--') + 1:])
with src.open('rb') as stream:
    magic, ver, _, length, tag = struct.unpack('<5I', stream.read(20))
    if (magic, ver, tag) != (0x46546c67, 2, 0x4e4f534a):
        raise ValueError("Expected an Earth GLB")
    doc = json.loads(stream.read(length))
meta = doc['nodes'][0]['extras']
if (meta['id'], meta['version'], meta['lat'], meta['lon']) != ('kr-seoul-park-foredeck', 2, 37.5532, 126.89758):
    raise ValueError("Check the model and park reference in sites.js")
if doc.get('images') or len(doc['buffers']) != 1 or 'uri' in doc['buffers'][0]:
    raise ValueError("Only the local color geometry is used")
dst.mkdir(parents=True, exist_ok=False)
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=str(src))
s = bpy.context.scene
obj, = [o for o in s.objects if o.type == 'MESH']
coverage = meta['coverage']
assert sum(p['triangles'] for p in coverage) == len(obj.data.polygons)
# Presentation turn around local up. Neither the building nor its dimensions are surveyed.
yaw, side, tilt = 52, 32, 58
center = Vector((.87, .07, 5.62))
turn = Matrix.Rotation(math.radians(yaw), 3, 'Z')
cam = bpy.data.objects.new('Projection', bpy.data.cameras.new('Projection'))
s.collection.objects.link(cam)
s.camera = cam
cam.data.type = 'ORTHO'
cam.data.clip_end = 200
s.render.engine = 'CYCLES'
s.cycles.samples = 18
s.cycles.adaptive_threshold = .035
s.cycles.max_bounces = 4
s.cycles.use_denoising = True
try:
    prefs = bpy.context.preferences.addons['cycles'].preferences
    prefs.compute_device_type = 'OPTIX'
    prefs.get_devices()
    if any(d.type == 'OPTIX' for d in prefs.devices):
        for d in prefs.devices:
            d.use = d.type == 'OPTIX'
        s.cycles.device = 'GPU'
        s.cycles.denoiser = 'OPTIX'
except (AttributeError, TypeError, RuntimeError) as err:
    print("Using the default Cycles device", err)
s.render.use_persistent_data = True
s.render.resolution_percentage = 100
s.render.image_settings.file_format = 'WEBP'
s.render.image_settings.color_mode = 'RGBA'
s.render.image_settings.quality = 96
s.render.film_transparent = True
s.world = bpy.data.worlds.new('Daylight')
if not s.world.use_nodes:
    s.world.use_nodes = True
sky = next(n for n in s.world.node_tree.nodes if n.type == 'BACKGROUND')
sky.inputs[0].default_value = (.65, .81, 1., 1.)
sky.inputs[1].default_value = .83
s.view_settings.view_transform = 'AgX'
s.view_settings.look = 'AgX - Medium High Contrast'
sun = bpy.data.lights.new('Sun', 'SUN')
sun.energy = 3.08
sun.angle = .15
sun.color = (1.,.89,.77)
lamp = bpy.data.objects.new('Sun',sun)
s.collection.objects.link(lamp)
lamp.rotation_euler = Vector((-.44,1,-1.13)).to_track_quat('-Z','Y').to_euler()

def render(name, width, height, scale, target, degrees):
    rotation = turn @ Matrix.Rotation(math.radians(degrees), 3, 'X')
    cam.rotation_euler = rotation.to_euler()
    cam.data.ortho_scale = scale
    cam.location = turn @ target + rotation @ Vector((0,0,90))
    s.render.resolution_x = width
    s.render.resolution_y = height
    s.render.filepath = str(dst / (name + '.webp'))
    bpy.ops.render.render(write_still=True)

views = [('plan',0),('slope',tilt)]
render('card',1440,1080,35,center,tilt)
for level, divisions, pixels in [(0,1,1024), (1,1,2048), (2,4,2048)]:
    pad = 8 if level == 2 else 0
    span = side / divisions
    resolution = pixels + pad*2
    for name, degrees in views:
        up = Matrix.Rotation(math.radians(degrees),3,'X') @ Vector((0,1,0))
        for y in range(divisions):
            for x in range(divisions):
                target = center + Vector((span*(x+.5)-side/2,0,0)) + up*(side/2-span*(y+.5))
                render(f'{name}-{level}-{x}-{y}', resolution, resolution, span*resolution/pixels, target, degrees)

# Use the existing evidence palette in linear light, then convert to display sRGB.
levels = [0 if not c['views'] else .052 if c['detail']==1 else .32 if c['views']==1 else 1 for c in coverage]
values = np.repeat(np.array(levels,dtype=np.float32),[p['triangles'] for p in coverage])
attr = obj.data.attributes.new('observed',type='FLOAT',domain='FACE')
attr.data.foreach_set('value',values)
obj.data.update()
material = bpy.data.materials.new('Evidence')
if not material.use_nodes:
    material.use_nodes = True
tree = material.node_tree
source = tree.nodes.new('ShaderNodeAttribute')
source.attribute_name = 'observed'
emission = tree.nodes.new('ShaderNodeEmission')
tree.links.new(source.outputs['Fac'],emission.inputs['Color'])
tree.links.new(emission.outputs[0],next(n for n in tree.nodes if n.type=='OUTPUT_MATERIAL').inputs[0])
s.view_layers[0].material_override = material
s.view_settings.view_transform = 'Standard'
s.view_settings.look = 'None'
s.cycles.samples = 1
s.cycles.max_bounces = 0
s.cycles.filter_width = .05
s.cycles.use_denoising = False
s.render.image_settings.quality = 100
s.render.use_persistent_data = False
for name, degrees in views:
    render(name+'-evidence',2048,2048,side,center,degrees)
