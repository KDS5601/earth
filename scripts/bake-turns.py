"""Bake real camera turns from a reviewed Earth API extraction (numpy, Pillow, moderngl)."""
from concurrent.futures import ThreadPoolExecutor
from collections import deque
from pathlib import Path
from io import BytesIO
import hashlib
import json
import math
import re
import struct
import sys

import moderngl as gl
import numpy as np
from PIL import Image

src, dst = map(Path, sys.argv[1:3])
spec = json.load(sys.stdin)
dst.mkdir(exist_ok=False, parents=True)
raw = src.read_bytes()
magic, version, size, length, tag = struct.unpack_from('<5I', raw)
if (magic, version, size, tag) != (0x46546c67, 2, len(raw), 0x4e4f534a):
    raise ValueError('Invalid selection')
doc = json.loads(raw[20:20+length])
scene = doc['scenes'][0]['extras']
if (len(doc['buffers']) != 1 or 'uri' in doc['buffers'][0]
        or hashlib.sha256(raw).hexdigest() != spec['inputSha256']
        or not scene['selected'] or scene['horizontalDatum'] != 'WGS84'
        or scene['ground']['verticalDatum'] != 'EGM2008'
        or any(scene['origin'][k] != spec[k] for k in ('lat','lon'))):
    raise ValueError('Check revision, centre and material scope')

expected = {f"{name}@{patch['version']}/{key}"
            for name, patch in spec.get('groundControls', {}).items() for key in patch['keys']}
if set(scene['ground'].get('sharedControls', [])) != expected:
    raise ValueError('Check the shared terrain controls')


def read(index, indices=False, width=3):
    a = doc['accessors'][index]
    view = doc['bufferViews'][a['bufferView']]
    start = 28 + length + view.get('byteOffset', 0) + a.get('byteOffset', 0)
    if ('byteStride' in view or a['componentType'] != (5125 if indices else 5126)
            or a['type'] != ('SCALAR' if indices else 'VEC'+str(width))):
        raise ValueError('Unexpected layout')
    return np.frombuffer(raw, '<u4' if indices else '<f4',
                         a['count'] * (1 if indices else width), start).reshape(-1, width)


# Only allow pinned, procedurally generated grayscale finishes from the API.
# No external resources, uploaded textures or original photographs.
finishes = []
for item in doc.get('images') or []:
    view = doc['bufferViews'][item['bufferView']]
    start = 28 + length + view.get('byteOffset', 0)
    data = raw[start:start+view['byteLength']]
    if ('uri' in item or item['mimeType'] != 'image/png' or
            hashlib.sha256(data).hexdigest() != spec.get('generatedFinishes', {}).get(item['name'])):
        raise ValueError('Unreviewed material')
    with Image.open(BytesIO(data)) as img:
        if img.mode != 'L' or img.size != (8192,8192):
            raise ValueError('Expected a generated grayscale tile')
        finishes.append(np.asarray(img.reduce(4)))


# glTF groups triangles by finish. Build one private buffer for each group and
# carry its per-triangle evidence through the very same depth test as its colour.
ctx = gl.create_standalone_context(require=330)
program = ctx.program(vertex_shader="""#version 330
in vec3 pos, linearRGB;
in vec2 tex;
in float support;
uniform mat4 camera;
out vec3 tint;
out vec2 uv;
flat out float grade;
void main() {
  gl_Position = camera * vec4(pos, 1.);
  tint = linearRGB;
  uv = tex;
  grade = support;
}
""", fragment_shader="""#version 330
in vec3 tint;
in vec2 uv;
flat in float grade;
uniform sampler2D finish;
layout(location=0) out vec4 colour;
layout(location=1) out vec4 evidence;
void main() {
  vec3 c = clamp(tint, 0., 1.);
  vec3 srgb = mix(c*12.92, 1.055*pow(c,vec3(1./2.4))-.055, greaterThan(c,vec3(.0031308)));
  colour = vec4(srgb*texture(finish,uv).r,1.);
  evidence = vec4(vec3(grade),1.);
}
""")
ctx.enable(gl.DEPTH_TEST)
ctx.depth_func = '<'
groups = []
found = {}
textures = []
for data in [np.full((1, 1), 255, dtype=np.uint8), *finishes]:
    texture = ctx.texture(data.shape[::-1], 1, data.tobytes())
    texture.build_mipmaps()
    textures.append(texture)


def axes(yaw):
    c, s = math.cos(math.radians(yaw)), math.sin(math.radians(yaw))
    return np.array([[c, -s, 0], [s, c, 0], [0, 0, 1]])


light = axes(spec['yaw']) @ np.array([-.48, -.57, .66])
for node in doc['nodes']:
    meta = node['extras']
    if meta['kind'] == 'terrain':
        continue
    if meta['kind'] not in ('road','building') or meta['id'] in found:
        raise ValueError('Unexpected model')
    found[meta['id']] = meta['version']
    x, y, z, w = node['rotation']
    if x or z or 'scale' in node:
        raise ValueError('Expected a rigid registration')
    rot = axes(math.degrees(2*math.atan2(y,w))).T
    offset = np.array(node['translation'])[[0,2,1]] * [1,-1,1]
    batches = doc['meshes'][node['mesh']]['primitives']
    coverage = meta.get('coverage') or []
    if meta['kind'] == 'road':
        coverage = [dict(key=meta['id'],views=0,detail=0,
                         triangles=sum(doc['accessors'][p['indices']]['count']//3 for p in batches))]
    owners = np.repeat(np.arange(len(coverage)), [p['triangles'] for p in coverage])
    levels = np.array([0 if not p['views'] else 64 if p['detail']==1 else
                       148 if p['views']==1 else 255 for p in coverage],dtype=np.float32)/255
    start = 0
    for batch in batches:
        ids = read(batch['indices'], True).reshape(-1)
        parts = owners[start:start+len(ids)//3]
        start += len(ids)//3
        attr = batch['attributes']
        data = np.zeros((len(ids),9),dtype='f4')
        def directions(name):
            return (read(attr[name])[ids][:,[0,2,1]] * [1,-1,1]) @ rot
        data[:,:3] = directions('POSITION') + offset
        lighting = .69 + .52*np.abs(directions('NORMAL') @ light)
        data[:,3:6] = read(attr['COLOR_0'])[ids]*lighting[:,None]
        texture = textures[0]
        if 'TEXCOORD_0' in attr:
            material = doc['materials'][batch['material']]['pbrMetallicRoughness']
            tex = doc['textures'][material['baseColorTexture']['index']]['source']
            texture = textures[1+tex]
            data[:,6:8] = read(attr['TEXCOORD_0'],width=2)[ids]
        data[:,8] = np.repeat(levels[parts],3)
        buf = ctx.buffer(data)
        vao = ctx.vertex_array(program,[(buf,'3f 3f 2f 1f','pos','linearRGB','tex','support')])
        groups.append((vao,texture,parts,data[:,:3],[p['key'] for p in coverage]))
    if start != len(owners):
        raise ValueError('Coverage and triangles differ')
if found != spec['models']:
    raise ValueError('Selection mismatch')

size = 896
frame = ctx.framebuffer([ctx.texture((size,size),4) for _ in range(2)],ctx.depth_renderbuffer((size,size)))
frame.use()
cuts = {key:(include,exclude) for key,_,include,exclude,_,_ in spec['sections']}


def scene_for(stop):
    # The rotation axis runs vertically through the original view centre.
    # Recompute it from the same vertices as bake-region.py for cutaways.
    slug = stop['id'] if stop else 'area'
    yaw = stop['yaw'] if slug in cuts else spec['yaw']
    tilt = stop['tilt'] if slug in cuts else spec['tilt']
    # A nearly edge-on ground plane makes orbit navigation unstable.
    # Keep the original still and use the closest stable pitch for turns.
    if abs(tilt-90) < 6:
        tilt = 96 if tilt > 90 else 84
    base = axes(yaw)
    draws, chunks = [], []
    for vao, texture, owners, positions, keys in groups:
        if slug not in cuts:
            draws.append((vao,texture,0,len(positions)))
            continue
        include, exclude = cuts[slug]
        choose = np.array([bool(re.match(include,k)) and not (exclude and re.search(exclude,k))
                           for k in keys],dtype=bool)[owners]
        edges = np.flatnonzero(np.diff(np.r_[False,choose,False])).reshape(-1,2)
        for a,b in edges:
            draws.append((vao,texture,int(a*3),int((b-a)*3)))
            chunks.append(positions[3*a:3*b])
    if slug in cuts:
        xyz = np.vstack(chunks) @ base
        centre = (xyz.min(axis=0)+xyz.max(axis=0))*.5
        if not np.allclose(centre[:2],stop['target'][:2],atol=.0001):
            raise ValueError('Cutaway registration mismatch')
        side = max(stop['side'],2.04*np.linalg.norm(xyz-centre,axis=1).max())
    elif stop:
        centre = np.array(stop['target'])
        side = 2*stop['height']
    else:
        centre = np.array(spec.get('overview',{}).get('target',spec['target']),dtype=float)
        if 'focus' in spec:
            centre[:2] = spec['focus']
            centre[1] -= centre[2]*math.tan(math.radians(tilt))
        side = spec['side']*1.3
    return slug, yaw, tilt, round(float(side),4), base @ centre, draws


def render(centre, yaw, tilt, side, draws):
    # ENU scene to orthographic screen. The first row read from GL is the
    # top of the WebP. Near faces have smaller depth.
    c, s = math.cos(math.radians(tilt)), math.sin(math.radians(tilt))
    view = np.array([[2/side,0,0],[0,-2*c/side,-2*s/side],[0,s/512,-c/512]]) @ axes(yaw).T
    transform = np.eye(4,dtype='f4')
    transform[:3,:3] = view
    transform[:3,3] = -view @ centre
    program['camera'].write(transform.T.tobytes())
    frame.clear()
    for vao, texture, first, count in draws:
        texture.use(0)
        vao.render(gl.TRIANGLES,vertices=count,first=first)
    def pixels(i):
        return Image.frombytes('RGBA',(size,size),frame.read(attachment=i,components=4))
    colour, mask = pixels(0), pixels(1)
    if colour.getchannel('A').tobytes()!=mask.getchannel('A').tobytes():
        raise ValueError('Wrong evidence mask')
    return colour, mask


def encode(sheet,path):
    sheet.save(path,quality=92,method=3)


metadata = {}
waiting = deque()
with ThreadPoolExecutor(max_workers=4) as pool:
    for stop in [None,*spec.get('stops',[])]:
        slug, yaw, tilt, side, centre, draws = scene_for(stop)
        folder = dst/slug
        folder.mkdir()
        metadata[slug] = {'side':side}
        if slug in cuts and tilt != stop['tilt']:
            metadata[slug]['tilt'] = tilt
        # Four adjacent views above their matching evidence masks. A reader
        # fetches only the angular neighbourhood of the selected subject.
        for row, elevation in enumerate([tilt,max(100 if tilt>90 else 20,tilt-24),
                                        min(155 if tilt>90 else 82,tilt+20)]):
            steps = 72 if row==0 else 36
            for page in range(steps//4):
                sheet = Image.new('RGBA',(size*2,size*4))
                for slot in range(4):
                    direction = yaw + (page*4+slot)*360/steps
                    images = render(centre,direction,elevation,side,draws)
                    if not images[0].getbbox():
                        # A single observed plane projects to a line edge-on.
                        # Sample its real neighbour and register the precise yaw.
                        images = render(centre,direction+1,elevation,side,draws)
                        if not images[0].getbbox():
                            raise ValueError(f'Empty view for {slug} at {direction}')
                        metadata[slug].setdefault('edgeOn', []).append(f'{row}-{page*4+slot}')
                    for panel, im in enumerate(images):
                        sheet.paste(im,(size*(slot%2),size*(slot//2+panel*2)))
                waiting.append(pool.submit(encode,sheet,folder/f'{row}-{page}.webp'))
                if len(waiting)>=6:
                    waiting.popleft().result()
        print('Baked',spec['id'],slug,side,flush=True)
    for task in waiting:
        task.result()
(dst.parent/(spec['id']+'.json')).write_text(json.dumps(metadata,indent=2))
