"""Surface appearance for the public Shibati model, evaluated only by the bake."""
import bpy
import math
import numpy as np
from mathutils import Vector

# The generator uses stable sRGB palette values for each type of surface.
# Blender can import glTF COLOR_0 on face corners or on vertices.
PALETTE = {
    'crown': '275035 42652f 75933f 3e703e 618646 91aa52',
    'tile': '495059 3e434a 55585d 666868',
    'paving': 'afa696 b4ab9f c2baad c9c0b1 9e9588 a99e8e',
    'joinery': '402b24 654432 805739 ae7242 986741 533426 554030',
    'window': '26343a 4a5c5d',
    'paper': 'bd121a',
    'rib': 'dd3025',
    'metal': 'd59a42 af8551',
    'bulb': 'ffe3a2',
    'stucco': 'e2d6ba efe2ce',
    'masonry': '787772 99978f 686662',
    'stone': '8a8882 bcb8aa 544f4a 9f8974 806e5f 8a7768 a58d76 ac957f 987f68',
}
def unpack(mesh):
    if len(mesh.loops)!=3*len(mesh.polygons):
        raise ValueError('Expected triangles in the Earth GLB')
    faces=np.empty(len(mesh.loops),np.int32)
    mesh.loops.foreach_get('vertex_index',faces)
    faces=faces.reshape((-1,3))
    ca=mesh.color_attributes[0]
    colors=np.empty(len(ca.data)*4,np.float32)
    ca.data.foreach_get('color',colors)
    rgb=colors.reshape(-1,4)[::3,:3] if ca.domain=='CORNER' else colors.reshape(-1,4)[faces[:,0],:3]
    srgb=np.rint(np.where(rgb<=.0031308,rgb*12.92,1.055*np.maximum(rgb,0)**(1/2.4)-.055)*255).astype(np.int32)
    codes=srgb[:,0]*65536+srgb[:,1]*256+srgb[:,2]
    xyz=np.empty(len(mesh.vertices)*3,np.float32)
    mesh.vertices.foreach_get('co',xyz)
    return xyz.reshape((-1,3)),faces,codes

def normalized(v):
    return v/np.maximum(np.linalg.norm(v,axis=1)[:,None],1e-7)

def mesh_object(name,coords,indices,shade,material_ids,parent):
    points=np.ascontiguousarray(coords,dtype=np.float32).reshape((-1,3))
    index=np.ascontiguousarray(indices,dtype=np.int32)
    size=index.shape[1]
    data=bpy.data.meshes.new(name)
    data.vertices.add(len(points))
    data.vertices.foreach_set('co',points.ravel())
    data.loops.add(index.size)
    data.loops.foreach_set('vertex_index',index.ravel())
    data.polygons.add(len(index))
    data.polygons.foreach_set('loop_start',np.arange(len(index),dtype=np.int32)*size)
    for m in shade:data.materials.append(m)
    data.polygons.foreach_set('material_index',np.ascontiguousarray(material_ids,dtype=np.int32))
    data.update()
    ob=bpy.data.objects.new(name,data)
    bpy.context.scene.collection.objects.link(ob)
    ob.matrix_world=parent.matrix_world.copy()
    return ob

def leaf_mats():
    # Slightly different greens across whole shoots, with light through the blades.
    palette=[(0.028,0.080,0.014),(0.035,0.115,0.023),(.067,.168,.026),(.115,.223,.029),(.156,.281,.039),(.055,.142,.038),(.036,.093,.027)]
    result=[]
    for i,base in enumerate(palette):
        m=bpy.data.materials.new('Foliage %02d'%i)
        m.use_nodes=True
        p=next(n for n in m.node_tree.nodes if n.type=='BSDF_PRINCIPLED')
        p.inputs['Base Color'].default_value=base+(1,)
        p.inputs['Roughness'].default_value=.39
        p.inputs['Specular IOR Level'].default_value=.23
        p.inputs['Sheen Weight'].default_value=.085
        p.inputs['Subsurface Weight'].default_value=0
        tr=m.node_tree.nodes.new('ShaderNodeBsdfTranslucent')
        tr.inputs[0].default_value=tuple(c*1.7 for c in base)+(1,)
        blend=m.node_tree.nodes.new('ShaderNodeMixShader')
        blend.inputs[0].default_value=.18
        m.node_tree.links.new(p.outputs[0],blend.inputs[1])
        m.node_tree.links.new(tr.outputs[0],blend.inputs[2])
        m.node_tree.links.new(blend.outputs[0],next(n for n in m.node_tree.nodes if n.type=='OUTPUT_MATERIAL').inputs[0])
        result.append(m)
    return result

def grow(obj,xyz,canopy):
    # Existing crown faces delimit the plants. Sample by area rather than by
    # tessellation density, then grow tapered twigs with alternating leaf pairs.
    a,b,c=(xyz[canopy[:,k]] for k in range(3))
    crosses=np.cross(b-a,c-a)
    area=np.linalg.norm(crosses,axis=1)*.5
    normals=normalized(crosses)
    rng=np.random.default_rng(625032)
    weight=area*(.28+.72*np.clip(normals[:,2]+.68,0,1))
    density=min(52,72000/weight.sum())
    counts=np.floor(weight*density+rng.random(len(area))).astype(np.int32)
    idx=np.repeat(np.arange(len(area)),counts)
    n=len(idx)
    if n==0:raise ValueError('No crown surface detected')
    print('CANOPY',round(float(area.sum())),n,'shoots',n*7,'leaves',flush=True)
    uv=rng.random((n,2))
    uv[uv.sum(1)>1]=1-uv[uv.sum(1)>1]
    anchor=a[idx]+(b-a)[idx]*uv[:,0:1]+(c-a)[idx]*uv[:,1:2]
    base_norm=normals[idx]
    up=np.array([0,0,1.0])
    direction=normalized(base_norm*.7+rng.normal(0,.38,(n,3))+up*.24)
    twig_length=rng.uniform(.19,.42,(n,1))
    start=anchor-.14*base_norm
    stems=twig_length*direction
    tangent=normalized(np.cross(direction,rng.normal(size=(n,3))))
    bitangent=np.cross(direction,tangent)
    # Tiny tapering dark branches disappear into the proxy's interior.
    twig_pts=np.stack([start-tangent*.005,start+tangent*.005,start+bitangent*.006,start+1.08*stems],1)
    tri=(np.arange(n,dtype=np.int32)[:,None,None]*4+np.array([[[0,1,3],[1,2,3],[2,0,3]]])).reshape(-1,3)
    bark=bpy.data.materials.new('Summer twigs')
    bark.use_nodes=True
    barkp=next(m for m in bark.node_tree.nodes if m.type=='BSDF_PRINCIPLED')
    barkp.inputs['Base Color'].default_value=(.051,.028,.009,1.)
    barkp.inputs['Roughness'].default_value=.86
    barkp.inputs['Specular IOR Level'].default_value=.06
    mesh_object('Fine twigs',twig_pts,tri,[bark],np.zeros(n*3,np.int32),obj)
    # Hide the proxy hulls in the render. The editable source is unchanged.
    mask=obj.vertex_groups.new(name='Canopy scaffolding')
    mask.add(np.unique(canopy).tolist(),1.,'REPLACE')
    exclude=obj.modifiers.new('Crown proxies','MASK')
    exclude.vertex_group=mask.name
    exclude.invert_vertex_group=True
    leaves=leaf_mats()
    shoot_color=rng.choice(len(leaves),size=n,p=[.08,.17,.21,.19,.12,.14,.09])
    for j in range(7):
        phase=(j*2.4)+rng.uniform(-.28,.28,(n,1))
        bract=np.cos(phase)*tangent+np.sin(phase)*bitangent
        origin=start+(.344+j*.112)*stems
        axis=normalized(direction*(.38+j*.08)+bract*(.83 if j<6 else .2)-up*.18)
        span=normalized(np.cross(axis,up)+rng.normal(0,.29,(n,3)))
        face=normalized(np.cross(span,axis))
        length=rng.uniform(.092,.188,(n,1))
        width=length*rng.uniform(.20,.32,(n,1))
        mid=origin+axis*length*.45
        tip=origin+axis*length-up*length*.16
        offset=width*span
        pts=np.stack([origin,mid+offset-axis*length*.17,mid+.86*offset+axis*length*.20,
                      tip,mid-.86*offset+axis*length*.20,mid-offset-axis*length*.17,
                      mid+face*length*.074],1)
        ix=(np.arange(n,dtype=np.int32)[:,None,None]*7+np.array([[[0,1,2,3,6],[0,6,3,4,5]]])).reshape(-1,5)
        shades=np.where(rng.random(n)>.73,rng.integers(0,len(leaves),n),shoot_color)
        mesh_object('Leaves %02d'%j,pts,ix,leaves,np.repeat(shades,2),obj)
# Physically based responses. Colour modulation uses real local metres.
class Surface:
    def __init__(self, name, rough=.6, spec=.32):
        self.material=bpy.data.materials.new(name)
        self.material.use_nodes=True
        self.graph=self.material.node_tree
        self.p=next(n for n in self.graph.nodes if n.type=='BSDF_PRINCIPLED')
        self.set('Roughness',rough)
        self.set('Specular IOR Level',spec)
        self.P=self.node('ShaderNodeNewGeometry').outputs['Position']
        self.N=self.node('ShaderNodeNewGeometry').outputs['Normal']
        col=self.node('ShaderNodeAttribute')
        col.attribute_name='Color'
        self.color=col.outputs['Color']
    def node(self,kind):return self.graph.nodes.new(kind)
    def feed(self,socket,value):
        if hasattr(value,'node'):self.graph.links.new(value,socket)
        else:socket.default_value=value
    def set(self,key,value):self.feed(self.p.inputs[key],value)
    def op(self,func,a,b=0):
        nd=self.node('ShaderNodeMath');nd.operation=func
        self.feed(nd.inputs[0],a);self.feed(nd.inputs[1],b)
        return nd.outputs[0]
    def mix(self,fac,a,b,method='MIX'):
        nd=self.node('ShaderNodeMixRGB');nd.blend_type=method
        for i,x in enumerate([fac,a,b]):self.feed(nd.inputs[i],x)
        return nd.outputs[0]
    def mul(self,a,b):return self.op('MULTIPLY',a,b)
    def add(self,a,b):return self.op('ADD',a,b)
    def tint(self,a,b):return self.mix(1.,a,b,'MULTIPLY')
    def channel(self,v,axis):
        nd=self.node('ShaderNodeSeparateXYZ');self.feed(nd.inputs[0],v)
        return nd.outputs[axis]
    def noise(self,scale,detail=3,axis=None):
        point=self.P
        if axis:
            nd=self.node('ShaderNodeVectorMath');nd.operation='MULTIPLY'
            self.feed(nd.inputs[0],point);self.feed(nd.inputs[1],axis)
            point=nd.outputs[0]
        nd=self.node('ShaderNodeTexNoise')
        nd.inputs['Scale'].default_value=scale
        nd.inputs['Detail'].default_value=detail
        nd.inputs['Roughness'].default_value=.64
        self.feed(nd.inputs[0],point)
        return nd.outputs['Fac']
    def relief(self,height,strength,distance):
        bump=self.node('ShaderNodeBump')
        self.feed(bump.inputs['Height'],height)
        bump.inputs['Strength'].default_value=strength
        bump.inputs['Distance'].default_value=distance
        self.set('Normal',bump.outputs[0])
    def tile(self,img):
        nd=self.node('ShaderNodeTexImage')
        nd.image=img
        return nd.outputs['Color']

def appearance(name,images):
    m=Surface(name)
    base=m.color
    if name=='crown':
        # Dark, mottled interior shadow behind the openwork leaf clusters.
        large=m.noise(4.8,4)
        small=m.noise(31,2)
        base=m.mix(large,(.006,.018,.005,1),(.051,.113,.012,1))
        base=m.tint(base,m.add(-.55,m.mul(2.55,small)))
        m.set('Specular IOR Level',.08)
        m.relief(small,.46,.18)
    elif name=='window':
        base=m.mix(m.noise(.46,3),(.025,.046,.055,1),(.123,.18,.20,1))
        m.set('Metallic',.17)
        m.set('Coat Weight',.38)
        m.set('Coat Roughness',.115)
        m.set('Roughness',m.add(.078,m.mul(.24,m.noise(5.4,4))))
        m.relief(m.noise(1.9,2),.17,.017)
    elif name=='bulb':
        m.set('Emission Color',(1,.67,.27,1))
        m.set('Emission Strength',2.4)
        m.set('Roughness',.21)
    elif name=='metal':
        m.set('Metallic',.72)
        m.set('Roughness',.34)
        base=m.tint(base,m.add(.18,m.mul(1.04,m.noise(31,3))))
    elif name=='paper':
        # A red paper shell stretches over dark bamboo ribs.
        x=m.channel(m.N,0); y=m.channel(m.N,1); z=m.channel(m.N,2)
        turn=m.op('ARCTAN2',x,y)
        flute=m.op('COSINE',m.mul(18,turn))
        thread=m.op('COSINE',m.mul(83,z))
        crease=m.op('POWER',m.add(.5,m.mul(.5,flute)),8)
        center=m.op('SUBTRACT',1,m.op('ABSOLUTE',z))
        body=m.add(m.add(.75,m.mul(.41,center)),m.add(m.mul(-.32,crease),m.mul(.054,thread)))
        base=m.tint((.46,.01,.012,1),body)
        m.set('Emission Color',(.66,.021,.009,1))
        m.set('Emission Strength',m.mul(.26,m.mul(body,center)))
        m.set('Roughness',.57)
        m.set('Specular IOR Level',.17)
        m.set('Sheen Weight',.19)
        m.relief(m.add(m.mul(.41,flute),m.add(m.mul(.06,thread),m.mul(.27,m.noise(152,2)))),.47,.0021)
    elif name=='rib':
        base=(.22,.009,.005,1)
        m.set('Roughness',.66)
    elif name=='paving':
        grey=m.mix(.42,base,(.215,.213,.196,1))
        general=m.noise(.73,5)
        fleck=m.noise(9,5)
        chips=m.noise(125,3)
        mineral=m.add(.28,m.add(m.mul(.83,fleck),m.mul(.47,chips)))
        base=m.tint(m.tint(grey,mineral),m.add(.28,m.mul(.97,general)))
        base=m.tint(base,m.tile(images['stone']))
        m.set('Roughness',m.add(.12,m.mul(.60,general)))
        m.set('Coat Weight',.20)
        m.set('Coat Roughness',.23)
        m.relief(m.add(m.mul(.25,fleck),m.mul(.15,chips)),.52,.019)
    elif name=='tile':
        broad=m.noise(1.86,4)
        patina=m.noise(14,4)
        grain=m.noise(96,3)
        base=m.mix(.28,base,(.082,.075,.064,1))
        base=m.tint(base,m.add(-.39,m.add(m.mul(1.48,broad),m.mul(.95,patina))))
        # Raised rows of overlapping fired clay, roughly 11 cm of rise per course.
        h=m.add(m.mul(m.channel(m.P,2),8.65),m.mul(.12,patina))
        step=m.op('FRACT',h)
        seam=m.op('LESS_THAN',step,.084)
        base=m.tint(base,m.add(m.add(.72,m.mul(.37,grain)),m.mul(-.27,seam)))
        m.set('Roughness',m.add(.27,m.mul(.42,patina)))
        m.relief(m.add(m.mul(.7,step),m.mul(.21,grain)),.46,.017)
    elif name=='joinery':
        wood=m.tile(images['timber'])
        grain=m.noise(5,3,(1,1,14))
        streak=m.noise(2.6,3,(14,14,1))
        weather=m.noise(.57,4)
        base=m.tint(base,m.mix(.67,(1.,1.,1.,1.),wood))
        base=m.tint(base,m.add(-.28,m.add(m.mul(.62,grain),m.add(m.mul(.86,streak),m.mul(.98,weather)))))
        m.set('Roughness',m.add(.19,m.mul(.55,weather)))
        m.set('Coat Weight',.18)
        m.set('Coat Roughness',.32)
        m.relief(m.add(m.mul(.08,grain),m.mul(.15,streak)),.54,.009)
    elif name=='masonry':
        brick=m.tile(images['brick'])
        body=m.noise(.99,5)
        pores=m.noise(70,3)
        base=m.tint(m.tint(base,brick),m.add(-.10,m.add(m.mul(.92,body),m.mul(.76,pores))))
        m.relief(m.mix(.20,brick,pores),.58,.012)
        m.set('Roughness',.81)
    elif name in ('stucco','stone'):
        body=m.noise(.9,5)
        grain=m.noise(46,4)
        base=m.tint(base,m.add(.07,m.add(m.mul(.78,grain),m.mul(.79,body))))
        m.set('Roughness',.71)
        m.relief(grain,.59,.01)
    m.set('Base Color',base)
    return m.material

def dress(scene):
    images={im.name:im for im in bpy.data.images}
    for ob in list(scene.objects):
        if ob.type!='MESH':continue
        me=ob.data
        xyz,faces,codes=unpack(me)
        ids=np.empty(len(me.polygons),dtype=np.int32)
        me.polygons.foreach_get('material_index',ids)
        for name,keys in PALETTE.items():
            selected=np.isin(codes,[int(s,16) for s in keys.split()])
            if not selected.any():continue
            if name=='crown':grow(ob,xyz,faces[selected])
            ids[selected]=len(me.materials)
            me.materials.append(appearance(name,images))
            print('SHADE',name,int(selected.sum()),flush=True)
        me.polygons.foreach_set('material_index',ids)
        me.update()
