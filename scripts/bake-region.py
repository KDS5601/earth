"""Rasterize a reviewed Earth selection. Input is local, output is pixels only."""
from io import BytesIO
import json
import hashlib
import math
import re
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
        finishes.append(np.asarray(img.reduce(8)))

# Project buildings and roads together. The globe supplies its own ground.
textured = {}
positions, faces, colors, classes, owners, keys = [], [], [], [], [], []
found = {}
for node in doc['nodes']:
    meta = node['extras']
    if meta['kind'] == 'terrain':
        continue
    if meta['kind'] not in ('building', 'road') or meta['id'] in found:
        raise ValueError('Unexpected feature')
    found[meta['id']] = meta['version']
    primitives = doc['meshes'][node['mesh']]['primitives']
    attrs = primitives[0]['attributes']
    xyz = read(attrs['POSITION']).astype(float)
    x, y, z, w = node['rotation']
    if x or z or 'scale' in node:
        raise ValueError('Expected a rigid turn about up')
    c, s = 1-2*y*y, 2*y*w
    xyz = xyz @ np.array([[c, 0, -s], [0, 1, 0], [s, 0, c]]) + node['translation']
    # GLB east/up/south to east/north/up.
    points = xyz[:, [0, 2, 1]] * (1, -1, 1)
    # Earth emits coverage in material order, sharing one vertex array per mesh.
    indices = []
    first = len(faces)
    for primitive in primitives:
        attr = primitive['attributes']
        if any(attr[k] != attrs[k] for k in ('POSITION','COLOR_0')) or primitive.get('mode',4) != 4:
            raise ValueError('Inconsistent primitive layout')
        batch = read(primitive['indices'], True)
        if batch.max() >= len(points):
            raise ValueError('Index outside feature')
        material = doc['materials'][primitive['material']]['pbrMetallicRoughness']
        if 'baseColorTexture' in material:
            tile = finishes[doc['textures'][material['baseColorTexture']['index']]['source']]
            uv = read(attr['TEXCOORD_0'], width=2)
            for i, face in enumerate(batch):
                textured[first+i] = (tile, uv[face])
        first += len(batch)
        indices.append(batch)
    ind = np.concatenate(indices)
    coverage = meta.get('coverage')
    if meta['kind'] == 'road':
        # A centreline and estimated width have no traced surface observations.
        coverage = [dict(key=meta['id'],triangles=len(ind),views=0,detail=0)]
    face_class = np.repeat([0 if not p['views'] else 64 if p['detail'] == 1
                            else 148 if p['views'] == 1 else 255 for p in coverage],
                           [p['triangles'] for p in coverage])
    if len(face_class) != len(ind):
        raise ValueError('Coverage differs from geometry')
    for part in coverage:
        owners.extend([len(keys)] * part['triangles'])
        keys.append(part['key'])
    classes.extend(face_class)
    faces.extend(ind + len(positions))
    positions.extend(points)
    colors.extend(read(attrs['COLOR_0']))
if found != spec['models']:
    raise ValueError('Selection and reviewed model versions differ')

faces = np.array(faces)
owners = np.array(owners)
max_seen = np.zeros(len(keys), dtype=int)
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


def paint(projected, width, height, span, x0=0, y0=0, mask=False, card=False, selected=None, audit=False):
    # The same orthographic projection and depth test own colour and evidence.
    z = np.full((height,width), -np.inf, dtype=np.float32)
    image = np.zeros((height,width,4), dtype=np.uint8)
    if audit:
        owner = np.zeros((height,width),dtype=np.int32)
    if card:
        t = np.linspace(0,1,height)[:,None]
        image[:,:,:3] = ((1-t)*[41,73,95]+t*[12,30,46])[:,None,:]
        image[:,:,3] = 255
    vertices = projected.copy()
    vertices[:,:,:2] = (vertices[:,:,:2] - (x0,y0)) * (width/span) + (width/2-.5,height/2-.5)
    low = vertices.min(axis=1)
    high = vertices.max(axis=1)
    visible = (high[:,0]>=0)&(high[:,1]>=0)&(low[:,0]<width)&(low[:,1]<height)
    if selected is not None:
        visible &= selected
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
        if not mask and i in textured:
            texture, (o, j, k) = textured[i]
            uv = o + a[used,None]*(j-o) + b[used,None]*(k-o)
            col, row = np.floor(uv*len(texture)).astype(int).T % len(texture)
            # Both base colour and the generated tile are in sRGB.
            target[used,:3] = np.rint(palette[i]*(texture[row,col,None]/255.0)).astype('uint8')
        else:
            target[used,:3] = classes[i] if mask else palette[i]
        target[used,3] = 255
        if audit:
            owner[top:bottom,left:right][used] = 1+owners[i]
    if audit:
        core = owner[8:-8,8:-8] if width == 2064 else owner
        counts = np.bincount(core.ravel(),minlength=len(keys)+1)[1:]
        np.maximum(max_seen, counts, out=max_seen)
    return image


def save(name, pixels):
    # Lossy WebP preserves alpha separately. No EXIF, profiles or source metadata.
    Image.fromarray(pixels).save(dst/(name+'.webp'),quality=100 if 'evidence' in name else 95,method=4)


hero = spec['stops'][0]
save('card',paint(project(hero['target'],spec['tilt']),1440,1080,spec.get('cardSpan',38),card=True))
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
                                         step*(x-1.5),step*(y-1.5),audit=True))

if 'sections' in spec:
    print('Visible in original projections:', np.count_nonzero(max_seen), '/', len(keys))
    sections=[]
    for slug, name, include, exclude, yaw, tilt in spec['sections']:
        if not re.fullmatch('[a-z0-9-]+',slug):
            raise ValueError('Invalid section id')
        selected = np.array([bool(re.match(include,k)) and not bool(exclude and re.search(exclude,k))
                             for k in keys])[owners]
        # Reproject the SAME registered vertices. No independent recentering of parts.
        a=math.radians(yaw)
        c, s = math.cos(a), math.sin(a)
        points=np.array(positions) @ np.array([[c,-s,0],[s,c,0],[0,0,1]])
        tri=points[faces]
        focused=tri[selected].reshape(-1,3)
        center=(focused.max(axis=0)+focused.min(axis=0))/2
        projection=project(center,tilt)
        span=round(float(np.abs(projection[selected,:,:2]).max())*2.24,4)
        pixels=paint(projection,2048,2048,span,selected=selected,audit=True)
        evidence=paint(projection,2048,2048,span,selected=selected,mask=True)
        if not np.any(pixels[:,:,3]) or not np.array_equal(evidence[:,:,3],pixels[:,:,3]):
            raise ValueError('Section coverage mismatch')
        save('cut-'+slug,pixels)
        save('cut-'+slug+'-evidence',evidence)
        # The display plane passes through the inspected level. The cursor and
        # search position continue to use the ground point underneath the view.
        sections.append(dict(id=slug,name=name,cut=True,yaw=yaw,tilt=tilt,side=span,
                             target=[round(float(v),5) for v in center[:2]]+[0],
                             height=max(5,round(span*1.39,2))))
    missing=[k for k,num in zip(keys,max_seen) if num<100]
    print('Visible across all registered views:', len(keys)-len(missing), '/', len(keys),
          'smallest maximum:', max_seen.min(), 'pixels')
    if missing:
        raise ValueError('Add a clearer view for: '+', '.join(missing))
    frames=',\n'.join('  '+json.dumps(frame,ensure_ascii=False) for frame in sections)
    (dst.parent/'sections.js').write_text('// Registered cutaway frames. Generated by bake-region.py.\n'
                                    +'export const sections = [\n'+frames+'\n];\n',encoding='utf-8',newline='\n')
print('Verified', len(found), 'models and', len(tri), 'triangles')
