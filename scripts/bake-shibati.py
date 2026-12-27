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

sys.path.insert(0,str(Path(__file__).resolve().parent))
from appearance import dress
dress(s)
s.render.engine='CYCLES'
s.cycles.samples=10 if 'trial' in argv else 22
s.cycles.use_denoising=True
s.cycles.adaptive_threshold=.035
s.cycles.max_bounces=4
try:
    devices=bpy.context.preferences.addons['cycles'].preferences
    devices.compute_device_type='OPTIX';devices.get_devices()
    for item in devices.devices:item.use=(item.type=='OPTIX')
    if any(item.use for item in devices.devices):
        s.cycles.device='GPU'
        s.cycles.denoiser='OPTIX'
        s.cycles.use_denoising=True
except Exception as err:print(err)
s.world=bpy.data.worlds.new('Daylight')
s.world.use_nodes=True
sky=next(n for n in s.world.node_tree.nodes if n.type=='BACKGROUND')
sky.inputs[0].default_value=(.73,.842,1.0,1.)
sky.inputs[1].default_value=1.065
s.view_settings.view_transform='AgX'
s.view_settings.look='AgX - Medium High Contrast'
s.view_settings.exposure=.29
s.render.image_settings.file_format='WEBP'
s.render.image_settings.color_mode='RGBA'
s.render.image_settings.quality=96
s.render.resolution_percentage=100
s.render.film_transparent=True
s.render.use_persistent_data=True
sun=bpy.data.lights.new('Sun','SUN');sun.energy=3.72;sun.angle=.27;sun.color=(1,.873,.711)
light=bpy.data.objects.new('Sun',sun);s.collection.objects.link(light)
light.rotation_euler=Vector((.46,.5,-1.13)).to_track_quat('-Z','Y').to_euler()
camera=bpy.data.objects.new('Orthographic',bpy.data.cameras.new('Orthographic'));s.collection.objects.link(camera)
camera.data.type='ORTHO';s.camera=camera
def bake_evidence():
    import json, struct, numpy as np
    with source.open('rb') as stream:
        header=stream.read(20)
        meta=json.loads(stream.read(struct.unpack_from('<I',header,12)[0]))
    coverage=meta['nodes'][0]['extras']['coverage']
    obj=next(o for o in s.objects if o.type=='MESH' and o.name.startswith('cn-cq-shibati'))
    levels=np.array([0. if not part['views'] else .052 if part['detail']==1 else
                     .32 if part['views']==1 else 1. for part in coverage],np.float32)
    values=np.repeat(levels,[part['triangles'] for part in coverage])
    assert len(values)==len(obj.data.polygons)
    attr=obj.data.attributes.new('observed',type='FLOAT',domain='FACE')
    attr.data.foreach_set('value',values)
    obj.data.update()
    m=bpy.data.materials.new('Source coverage')
    m.use_nodes=True
    tree=m.node_tree
    color=tree.nodes.new('ShaderNodeAttribute')
    color.attribute_name='observed'
    emit=tree.nodes.new('ShaderNodeEmission')
    tree.links.new(color.outputs['Fac'],emit.inputs['Color'])
    tree.links.new(emit.outputs[0],next(n for n in tree.nodes if n.type=='OUTPUT_MATERIAL').inputs[0])
    s.view_layers[0].material_override=m
    s.view_settings.view_transform='Standard'
    s.view_settings.look='None'
    s.view_settings.exposure=0
    s.cycles.samples=1
    s.render.filter_size=.05
    s.cycles.use_denoising=False
    s.cycles.max_bounces=0
    s.render.image_settings.quality=100
    s.render.resolution_x=s.render.resolution_y=2048
    camera.data.ortho_scale=52
    for name,t in [('plan',0),('slope',math.radians(53))]:
        camera.rotation_euler=(t,0,0)
        camera.location=Vector((0,2,5))+Vector((0,-math.sin(t),math.cos(t)))*90
        s.render.filepath=str(out/(name+'-evidence.webp'))
        bpy.ops.render.render(write_still=True)
if 'evidence' in argv:
    bake_evidence()
    sys.exit(0)
if 'trial' in argv or 'showcase' in argv:
    s.render.image_settings.file_format='PNG'
    s.render.image_settings.color_mode='RGB'
    s.render.film_transparent=False
    bpy.ops.mesh.primitive_plane_add(size=500,location=(0,0,-2.19))
    ground=bpy.context.object
    ground.active_material=bpy.data.materials.new('Studio floor')
    ground.active_material.diffuse_color=(.34,.35,.31,1)
    for name,side,center in [('plaza',26,(0,10.9,0)),('leaves',10,(3,-3.5,5)),('roofs',23,(-6,4,8)),('site',58,(0,2,5))]:
        if name not in argv:continue
        t=math.radians(53 if name!='roofs' else 8)
        camera.rotation_euler=(t,0,0)
        camera.location=Vector(center)+Vector((0,-math.sin(t),math.cos(t)))*90
        camera.data.ortho_scale=side
        s.render.resolution_x=1300 if 'trial' in argv else 3200
        s.render.resolution_y=1000 if 'trial' in argv else 2460
        s.render.filepath=str(out/(name+'.png'))
        bpy.ops.render.render(write_still=True)
    if 'street' in argv:
        camera.data.type='PERSP'
        camera.data.lens=24
        camera.location=(-1.10,-10.5,7.15)
        camera.rotation_euler=(Vector((-1.07,6.6,4.65))-camera.location).to_track_quat('-Z','Y').to_euler()
        s.render.resolution_x=2880
        s.render.resolution_y=2080
        s.render.filepath=str(out/'street.png')
        bpy.ops.render.render(write_still=True)
    if 'card' in argv:
        camera.data.type='ORTHO'
        camera.data.ortho_scale=61
        camera.location=(30,-70,62)
        camera.rotation_euler=(Vector((0,2,4.45))-camera.location).to_track_quat('-Z','Y').to_euler()
        s.render.resolution_x=1440
        s.render.resolution_y=1080
        s.render.image_settings.file_format='WEBP'
        s.render.filepath=str(out/'card.webp')
        bpy.ops.render.render(write_still=True)
    sys.exit(0)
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
