"""Rasterize a reviewed, untextured Earth selection. Input is local, output is pixels only."""
import json
import math
import struct
import sys
from pathlib import Path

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
if (doc.get('images') or len(doc['buffers']) != 1 or 'uri' in doc['buffers'][0]
        or scene['integration']['verifiedTree'] != spec['tree']
        or any(scene['origin'][k] != spec[k] for k in ('lat','lon'))):
    raise ValueError('Check revision, centre and material scope')


def read(index, indices=False):
    a = doc['accessors'][index]
    view = doc['bufferViews'][a['bufferView']]
    start = 28 + length + view.get('byteOffset', 0) + a.get('byteOffset', 0)
    if 'byteStride' in view or a['componentType'] != (5125 if indices else 5126):
        raise ValueError('Unexpected layout')
    return np.frombuffer(raw, '<u4' if indices else '<f4',
                         a['count'] * (1 if indices else 3), start).reshape(-1, 3)


# Project all the selected buildings together. The globe supplies its own ground.
positions, faces, colors, classes = [], [], [], []
found = {}
for node in doc['nodes']:
    meta = node['extras']
    if meta['kind'] == 'terrain':
        continue
    if meta['kind'] != 'building' or meta['id'] in found:
        raise ValueError('Unexpected feature')
    found[meta['id']] = meta['version']
    primitive, = doc['meshes'][node['mesh']]['primitives']
    attrs = primitive['attributes']
    xyz = read(attrs['POSITION']).astype(float)
    x, y, z, w = node['rotation']
    if x or z or 'scale' in node:
        raise ValueError('Expected a rigid turn about up')
    c, s = 1-2*y*y, 2*y*w
    xyz = xyz @ np.array([[c, 0, -s], [0, 1, 0], [s, 0, c]]) + node['translation']
    # GLB east/up/south to east/north/up.
    points = xyz[:, [0, 2, 1]] * (1, -1, 1)
    ind = read(primitive['indices'], True)
    face_class = np.repeat([0 if not p['views'] else 64 if p['detail'] == 1
                            else 148 if p['views'] == 1 else 255 for p in meta['coverage']],
                           [p['triangles'] for p in meta['coverage']])
    if len(face_class) != len(ind):
        raise ValueError('Coverage differs from geometry')
    classes.extend(face_class)
    faces.extend(ind + len(positions))
    positions.extend(points)
    colors.extend(read(attrs['COLOR_0']))
if found != spec['models']:
    raise ValueError('Selection and reviewed model versions differ')

faces = np.array(faces)
classes = np.array(classes, dtype=np.uint8)
angle = math.radians(spec['yaw'])
c, s = math.cos(angle), math.sin(angle)
local = np.array(positions) @ np.array([[c,-s,0],[s,c,0],[0,0,1]])
tri = local[faces]
cross = np.cross(tri[:,1]-tri[:,0], tri[:,2]-tri[:,0])
normals = cross / np.linalg.norm(cross, axis=1)[:,None]
linear = np.array(colors)[faces].mean(axis=1)
lighting = .69 + .52 * np.abs(normals @ np.array([-.48, -.57, .66]))
rgb = np.minimum(1, linear * lighting[:, None])
palette = np.rint(255 * np.where(rgb <= .0031308, rgb * 12.92, 1.055 * rgb**(1/2.4) - .055)).astype('uint8')


def project(center, angle):
    a = math.radians(angle)
    ct, st = math.cos(a), math.sin(a)
    return (tri - center) @ np.array([[1,0,0],[0,-ct,-st],[0,-st,ct]])


def paint(projected, width, height, span, x0=0, y0=0, mask=False, card=False):
    # The same orthographic projection and depth test own colour and evidence.
    z = np.full((height,width), -np.inf, dtype=np.float32)
    image = np.zeros((height,width,4), dtype=np.uint8)
    if card:
        t = np.linspace(0,1,height)[:,None]
        image[:,:,:3] = ((1-t)*[41,73,95]+t*[12,30,46])[:,None,:]
        image[:,:,3] = 255
    vertices = projected.copy()
    vertices[:,:,:2] = (vertices[:,:,:2] - (x0,y0)) * (width/span) + (width/2-.5,height/2-.5)
    low = vertices.min(axis=1)
    high = vertices.max(axis=1)
    visible = (high[:,0]>=0)&(high[:,1]>=0)&(low[:,0]<width)&(low[:,1]<height)
    for i in np.flatnonzero(visible):
        p, q, r = vertices[i]
        u, v = q-p, r-p
        det = u[0]*v[1] - u[1]*v[0]
        if abs(det) < 1e-8:
            continue
        left, top = np.maximum(0,np.ceil(low[i,:2])).astype(int)
        right, bottom = np.minimum([width,height],np.floor(high[i,:2])+1).astype(int)
        if left>=right or top>=bottom:
            continue
        yy, xx = np.ogrid[top:bottom,left:right]
        a = ((xx-p[0])*v[1] - (yy-p[1])*v[0]) / det
        b = ((yy-p[1])*u[0] - (xx-p[0])*u[1]) / det
        depth = p[2] + u[2]*a + v[2]*b
        tile = z[top:bottom,left:right]
        used = (a>=-1e-7)&(b>=-1e-7)&(a+b<=1.0000001)&(depth>tile)
        tile[used] = depth[used]
        target = image[top:bottom,left:right]
        target[used,:3] = classes[i] if mask else palette[i]
        target[used,3] = 255
    return image


def save(name, pixels):
    # Lossy WebP preserves alpha separately. No EXIF, profiles or source metadata.
    Image.fromarray(pixels).save(dst/(name+'.webp'),quality=100 if 'evidence' in name else 95,method=4)


hero = spec['stops'][0]
save('card',paint(project(hero['target'],spec['tilt']),1440,1080,38,card=True))
for key, tilt in [('plan',0), ('slope',spec['tilt'])]:
    projection = project(spec['target'],tilt)
    if np.abs(projection[:,:,:2]).max() >= spec['side']/2:
        raise ValueError('Surface exceeds projected bounds')
    for level in [0,1]:
        dim = 1024 << level
        pixels = paint(projection,dim,dim,spec['side'])
        if not np.any(pixels[:,:,3]):
            raise ValueError('Empty projection')
        save(f'{key}-{level}-0-0', pixels)
        if level == 1:
            evidence = paint(projection,dim,dim,spec['side'],mask=True)
            if not np.array_equal(evidence[:,:,3],pixels[:,:,3]):
                raise ValueError('Mask mismatch')
            save(key+'-evidence',evidence)
    step=spec['side']/4
    for y in range(4):
        for x in range(4):
            save(f'{key}-2-{x}-{y}',paint(projection,2064,2064,step*2064/2048,
                                         step*(x-1.5),step*(y-1.5)))
print('Verified', len(found), 'models and', len(tri), 'triangles')
