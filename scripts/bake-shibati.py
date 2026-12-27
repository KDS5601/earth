"""Offline color tiles for the Earth surface. Supply a trusted, locally built GLB, destination and 'full' for the finest level."""
import bpy, sys, math
from pathlib import Path
from mathutils import Vector, Matrix

if not bpy.app.background or bpy.data.filepath:
    raise RuntimeError('Use Blender in a clean background process.')
argv=sys.argv[sys.argv.index('--')+1:]
source=Path(argv[0]).resolve()
out=Path(argv[1]).resolve()
out.mkdir(exist_ok=True,parents=True)
if not source.is_file() or source.suffix.lower()!='.glb':raise ValueError('Build the site GLB first')
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=str(source))
s=bpy.context.scene
for o in s.objects:
    if not o.parent:o.matrix_world=Matrix.Rotation(math.radians(-153),4,'Z') @ o.matrix_world
bpy.context.view_layer.update()

s.render.engine='CYCLES'
s.cycles.samples=12
s.cycles.use_denoising=True
s.cycles.adaptive_threshold=.055
s.cycles.max_bounces=4
try:
    devices=bpy.context.preferences.addons['cycles'].preferences
    devices.compute_device_type='OPTIX';devices.get_devices()
    for item in devices.devices:item.use=(item.type=='OPTIX')
    if any(item.use for item in devices.devices):s.cycles.device='GPU'
except Exception as err:print(err)
s.world=bpy.data.worlds.new('Daylight')
s.world.use_nodes=True
sky=next(n for n in s.world.node_tree.nodes if n.type=='BACKGROUND')
sky.inputs[0].default_value=(.76,.86,1.,1.)
sky.inputs[1].default_value=.77
s.view_settings.view_transform='AgX'
s.view_settings.look='AgX - Medium High Contrast'
s.view_settings.exposure=.34
s.render.image_settings.file_format='WEBP'
s.render.image_settings.color_mode='RGBA'
s.render.image_settings.quality=94
s.render.resolution_percentage=100
s.render.film_transparent=True
s.render.use_persistent_data=True
sun=bpy.data.lights.new('Sun','SUN');sun.energy=4.23;sun.angle=.124;sun.color=(1,.857,.691)
light=bpy.data.objects.new('Sun',sun);s.collection.objects.link(light)
light.rotation_euler=Vector((-.34,.65,-1)).to_track_quat('-Z','Y').to_euler()
camera=bpy.data.objects.new('Orthographic',bpy.data.cameras.new('Orthographic'));s.collection.objects.link(camera)
camera.data.type='ORTHO';s.camera=camera
for level,divisions,pixels in [(0,1,1024),(1,1,2048),(2,4,2048)]:
    if level>0 and 'full' not in argv:continue
    for name,t in [('plan',0),('slope',math.radians(53))]:
        camera.rotation_euler=(t,0,0)
        right=Vector((1,0,0))
        up=Vector((0,math.cos(t),math.sin(t)))
        offset=Vector((0,-math.sin(t),math.cos(t)))*90
        center=Vector((0,2,5))
        pad=8 if level==2 else 0
        s.render.resolution_x=s.render.resolution_y=pixels+pad*2
        camera.data.ortho_scale=52/divisions*(1+2*pad/pixels)
        for i in sorted(range(divisions**2),key=lambda i:abs(i%divisions-(divisions-1)/2)+abs(i//divisions-(divisions-1)/2)):
            x,y=i%divisions,i//divisions
            path=out/(f'{name}-{level}-{x}-{y}.webp')
            if path.exists():continue
            camera.location=center+offset+right*(52*((x+.5)/divisions-.5))+up*(52*(.5-(y+.5)/divisions))
            s.render.filepath=str(path)
            bpy.ops.render.render(write_still=True)
            print('TILE',path.name,path.stat().st_size,flush=True)
