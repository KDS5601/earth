// Offline check of a single Earth building GLB from the local translator.
// No network, source media, camera poses or projection matrices in the result.
import { readFileSync, mkdirSync, writeFileSync, realpathSync, statSync } from 'node:fs';
import { resolve, dirname, sep } from 'node:path';
import jpeg from 'jpeg-js';

function check(pass, message) {
  if (!pass) throw Error(message);
}

function readBuilding(file) {
  check(file.endsWith('.glb') && statSync(file).size<=512*1024*1024,'Use a local Earth building GLB.');
  const data=readFileSync(file);
  check(data.readUInt32LE(0)===0x46546c67 && data.readUInt32LE(4)===2 &&
    data.readUInt32LE(8)===data.length && data.readUInt32LE(16)===0x4e4f534a,'Invalid GLB.');
  const end=20+data.readUInt32LE(12);
  const doc=JSON.parse(data.toString('utf8',20,end));
  const node=doc.nodes?.[0];
  check(doc.asset?.generator==='Earth Assets' && doc.nodes.length===1 &&
    node.extras?.kind==='building' && node.extras.coverage && doc.buffers.length===1 &&
    !doc.buffers[0].uri && !node.rotation && !node.translation && !node.matrix && !node.scale &&
    data.readUInt32LE(end+4)===0x004e4942,'Use one translated building in its local frame.');
  function array(index,faces=false) {
    const a=doc.accessors[index], v=doc.bufferViews[a.bufferView];
    const offset=(v.byteOffset??0)+(a.byteOffset??0);
    const length=a.count*(faces?1:3);
    check(v.buffer===0 && !v.byteStride && !a.sparse && a.type===(faces?'SCALAR':'VEC3') &&
      a.componentType===(faces?5125:5126) && Number.isSafeInteger(length) && length>0 &&
      Number.isSafeInteger(offset) && offset>=0 && length*4+(a.byteOffset??0)<=v.byteLength &&
      end+8+offset+length*4<=data.length,'Unexpected mesh layout.');
    const Type=faces?Uint32Array:Float32Array;
    return new Type(data.buffer,data.byteOffset+end+8+offset,length);
  }
  const sets=doc.meshes[node.mesh].primitives;
  const attributes=sets[0].attributes;
  const xyz=array(attributes.POSITION), colours=array(attributes.COLOR_0);
  const batches=sets.map(p=>{
    check(p.attributes.POSITION===attributes.POSITION && p.attributes.COLOR_0===attributes.COLOR_0 &&
      (p.mode??4)===4,'Expected shared Earth vertices.');
    return array(p.indices,true);
  });
  const parts=node.extras.coverage;
  check(colours.length===xyz.length && batches.every(a=>a.length%3===0) &&
    parts.every(p=>Number.isSafeInteger(p.triangles)&&p.triangles>0) &&
    batches.reduce((n,b)=>n+b.length/3,0)===parts.reduce((n,p)=>n+p.triangles,0),'Incomplete part mapping.');
  return {xyz,colours,batches,parts};
}

// P maps local east/north/up metres to homogeneous normalized coordinates
// of an upright source photo. A positive third coordinate is forward depth.
export function projectVisible({xyz,colours,batches,parts}, {imageSize,projection}) {
  check(Array.isArray(projection)&&projection.length===12&&projection.every(Number.isFinite),
    'Provide a calibrated 3 x 4 projection per view or compare manually.');
  check(Array.isArray(imageSize)&&imageSize.length===2&&imageSize.every(n=>Number.isInteger(n)&&n>=2&&n<=100000),
    'Expected the upright image size.');
  const scale=Math.min(1,1600/Math.max(...imageSize));
  const [width,height]=imageSize.map(n=>Math.max(2,Math.round(n*scale)));
  const depth=new Float64Array(width*height);
  const owner=new Int32Array(depth.length).fill(-1);
  const pixels=Buffer.alloc(depth.length*4,26);
  const coordinates=new Float64Array(xyz.length);
  for(let i=0;i<xyz.length;i+=3){
    for(let j=0;j<3;j++){
      const k=j*4;
      coordinates[i+j]=projection[k]*xyz[i]-projection[k+1]*xyz[i+2]+projection[k+2]*xyz[i+1]+projection[k+3];
    }
  }
  const srgb=v=>Math.round(255*Math.min(1,Math.max(0,v))**(1/2.2));
  let budget=180000000;
  function draw(p,q,r,id,col){
    const [x,y,z]=p,dx=q[0]-x,dy=q[1]-y,ex=r[0]-x,ey=r[1]-y;
    const det=dx*ey-dy*ex;
    if(!Number.isFinite(det)||Math.abs(det)<1e-8)return;
    const left=Math.max(0,Math.ceil(Math.min(x,q[0],r[0]))),right=Math.min(width-1,Math.floor(Math.max(x,q[0],r[0])));
    const top=Math.max(0,Math.ceil(Math.min(y,q[1],r[1]))),bottom=Math.min(height-1,Math.floor(Math.max(y,q[1],r[1])));
    if(right<left||bottom<top)return;
    budget-=(bottom-top+1)*(right-left+1);
    check(budget>=0,'Reduce the candidate to the photographed area.');
    for(let v=top;v<=bottom;v++)for(let u=left;u<=right;u++){
      const a=((u-x)*ey-(v-y)*ex)/det,b=((v-y)*dx-(u-x)*dy)/det;
      if(a<0||b<0||a+b>1)continue;
      const d=(1-a-b)*z+a*q[2]+b*r[2],j=v*width+u;
      if(d<=depth[j])continue;
      owner[j]=id;depth[j]=d;
      pixels[j*4]=col[0];pixels[j*4+1]=col[1];pixels[j*4+2]=col[2];pixels[j*4+3]=255;
    }
  }
  let id=0,left=parts[0].triangles;
  for(const indices of batches)for(let i=0;i<indices.length;i+=3){
    const ix=[indices[i]*3,indices[i+1]*3,indices[i+2]*3];
    check(ix.every(j=>j+2<xyz.length),'Index outside building.');
    const source=ix.map(j=>coordinates.subarray(j,j+3));
    const clipped=[];
    // Clip segments crossing the camera plane before division.
    for(let e=0;e<3;e++){
      const p=source[e],q=source[(e+1)%3],near=1e-5;
      if(p[2]>=near)clipped.push(p);
      if((p[2]>=near)!==(q[2]>=near)){
        const t=(near-p[2])/(q[2]-p[2]);
        clipped.push([p[0]+t*(q[0]-p[0]),p[1]+t*(q[1]-p[1]),near]);
      }
    }
    if(clipped.length>=3){
      const pts=clipped.map(([x,y,z])=>[x/z*width-.5,y/z*height-.5,1/z]);
      const col=[0,1,2].map(k=>srgb(ix.reduce((s,j)=>s+colours[j+k],0)/3));
      for(let j=2;j<pts.length;j++)draw(pts[0],pts[j-1],pts[j],id,col);
    }
    if(--left===0)left=parts[++id]?.triangles;
  }
  const bounds=new Map();
  for(let i=0;i<owner.length;i++){
    if(owner[i]<0)continue;
    const key=parts[owner[i]].key;
    const x=i%width,y=Math.floor(i/width);
    if(!bounds.has(key))bounds.set(key,[1,1,0,0]);
    const b=bounds.get(key);
    b[0]=Math.min(b[0],x/width);b[1]=Math.min(b[1],y/height);
    b[2]=Math.max(b[2],(x+1)/width);b[3]=Math.max(b[3],(y+1)/height);
  }
  return {bounds,width,height,pixels};
}

export function comparePhoto(model, inventory, output) {
  check(model&&inventory&&output,'Use --compare MODEL.glb VIEWS.json NEW_DIRECTORY.');
  const folder=resolve(output),parent=realpathSync(dirname(folder));
  check(['.cache','exports'].some(base=>parent===resolve(base)||parent.startsWith(resolve(base)+sep)),
    'Use a new private folder under .cache or exports.');
  const building=readBuilding(model);
  const {views}=JSON.parse(readFileSync(inventory,'utf8'));
  check(Array.isArray(views)&&views.length>0&&views.length<=64,'Expected 1–64 calibrated photo views.');
  const regions=[],unresolved=[],seen=new Set();
  mkdirSync(folder);
  for(const source of views){
    const {view}=source;
    check(typeof view==='string' && /^v[1-9][0-9]{0,7}$/.test(view) && !seen.has(view) &&
      Array.isArray(source.regions) && source.regions.length>0,'Supply distinct anonymous views with visible regions.');
    seen.add(view);
    const {bounds,width,height,pixels}=projectVisible(building,source);
    writeFileSync(resolve(folder,view+'.jpg'),jpeg.encode({data:pixels,width,height},92).data,{flag:'wx'});
    for(const {part,detail,rect} of source.regions){
      check(typeof part==='string'&&/^[a-z0-9][a-z0-9-]{0,63}$/.test(part) && [1,2].includes(detail) &&
        Array.isArray(rect)&&rect.length===4&&rect.every(n=>Number.isFinite(n)&&n>=0&&n<=1)&&
        rect[0]<rect[2]&&rect[1]<rect[3],'Check part, detail and normalized visible bounds.');
      const projectedRect=bounds.get(part);
      if(!projectedRect)unresolved.push({view,part,reason:'missing_or_occluded'});
      regions.push({view,part,detail,rect,projectedRect});
    }
  }
  if(!unresolved.length)
    writeFileSync(resolve(folder,'review.json'),JSON.stringify({compared:false,regions},null,2)+'\n',{flag:'wx'});
  return {received:false,views:seen.size,regions:regions.length,unresolved,
    next:unresolved.length?'review_geometry_and_camera':'compare_local_renders_to_originals'};
}
