import { terrainTiles } from './sites.js';

// A fixed GPU working set, indexed by a tiny page table. Pixel data stays
// inside the globe material. The browser never requests editable scene files.
export const tileShader = `
uniform highp sampler2DArray pages;
uniform sampler2D tableMap, siteBase;
uniform vec2 siteOrigin, siteDx, siteDy;
uniform float level1, level2, siteStrength, fineMix;
vec3 relief(vec3 base,vec2 uv,float cols,int row0,float strength) {
  if(strength<=0.)return base;
  vec2 g=clamp(uv,vec2(0.),vec2(.9999999))*vec2(cols,cols*.5);
  int index=int(texelFetch(tableMap,ivec2(g)+ivec2(0,row0),0).r*255.+.5);
  if(index==0)return base;
  vec2 tex=(fract(g)*900.+6.)/1032.;
  return mix(base,texture(pages,vec3(tex,float(index-1))).rgb,strength);
}
vec3 localSurface(vec3 base,vec2 screen) {
  if(siteStrength<=0.)return base;
  vec2 uv=siteOrigin+siteDx*screen.x+siteDy*screen.y;
  // At neighbourhood scale the survey is much sparser than the render.
  // A subdued metre grid makes uncovered ground explicit without faking streets.
  float cell=length(siteDx)*2.;
  vec2 m=(uv-.5)*52.;
  vec2 grid=abs(fract(m/5.+.5)-.5)/max(fwidth(m/5.),vec2(.000001));
  float line=1.-smoothstep(.18,.9,min(grid.x,grid.y));
  float fade=1.-smoothstep(2.,14.,cell);
  vec3 ground=base*vec3(.48,.44,.57)+vec3(.045,.067,.094);
  ground+=.044*line;
  base=mix(base,ground,fade);
  if(min(uv.x,uv.y)<0. || max(uv.x,uv.y)>=1.)return base;
  vec2 g=uv*8.;
  int index=int(texelFetch(tableMap,ivec2(g)+ivec2(0,16),0).r*255.+.5);
  vec4 p=texture(siteBase,uv);
  if(index>0 && fineMix>0.){
    vec3 address=vec3((fract(g)*1024.+4.)/1032.,float(index-1));
    // A small box filter stays inside the gutter around each page.
    vec2 dx=clamp(dFdx(g)*.245,vec2(-.0015),vec2(.0015));
    vec2 dy=clamp(dFdy(g)*.245,vec2(-.0015),vec2(.0015));
    vec4 fine=(texture(pages,address+vec3(dx+dy,0.))+texture(pages,address-vec3(dx+dy,0.))+
               texture(pages,address+vec3(dx-dy,0.))+texture(pages,address-vec3(dx-dy,0.)))*.25;
    p=mix(p,fine,fineMix);
  }
  return mix(base,p.rgb,p.a*siteStrength);
}
`;

const URLFor = path=>new URL('../previews/'+path,import.meta.url).href;
const count=16,edge=1032;
const coords=(x,y)=>y*24+x;
export function createPages(gl,u,redraw){
  const array=gl.TEXTURE_2D_ARRAY;
  const cells=new Uint8Array(24*24),slots=Array(count).fill(null);
  const requests=new Map(),failed=new Set(),cache=new Map();
  let wanted=new Map(),focus='',baseLevel=-1,allocated=false,dirty=true;
  function texture(unit,name,target=gl.TEXTURE_2D){
    gl.activeTexture(gl.TEXTURE0+unit);
    const tex=gl.createTexture();
    gl.bindTexture(target,tex);
    gl.texParameteri(target,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);
    gl.texParameteri(target,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
    gl.texParameteri(target,gl.TEXTURE_MIN_FILTER,gl.LINEAR);
    gl.texParameteri(target,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
    gl.uniform1i(u(name),unit);
  }
  texture(2,'pages',array);
  gl.texImage3D(array,0,gl.RGBA8,1,1,1,0,gl.RGBA,gl.UNSIGNED_BYTE,null);
  texture(3,'tableMap');
  gl.texImage2D(gl.TEXTURE_2D,0,gl.R8,24,24,0,gl.RED,gl.UNSIGNED_BYTE,cells);
  texture(4,'siteBase');
  gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,1,1,0,gl.RGBA,gl.UNSIGNED_BYTE,null);
  function getImage(url) {
    if(cache.has(url)) return cache.get(url);
    const img=new Image();
    img.src=URLFor(url);
    const promise=img.decode().then(()=>img);
    cache.set(url,promise);
    if(cache.size>7) cache.delete(cache.keys().next().value);
    return promise;
  }
  async function resolve(page) {
    const {id,path,level,x,y}=page;
    const img=await getImage(path);
    if(!wanted.has(id)) return;
    if(level!=null){
      if(level<=baseLevel)return;
      gl.activeTexture(gl.TEXTURE4);
      gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,img);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);
      baseLevel=level;
      return;
    }
    const tile=page.site
      ? await createImageBitmap(img,4+1024*(x%2),4+1024*(y%2),edge,edge)
      : img;
    try {
      if(!wanted.has(id))return;
      let i=slots.findIndex(p=>!p);
      if(i<0)i=slots.findIndex(p=>!wanted.has(p.id));
      if(i<0)return;
      gl.activeTexture(gl.TEXTURE2);
      if(!allocated){
        gl.texImage3D(array,0,gl.RGBA8,edge,edge,count,0,gl.RGBA,gl.UNSIGNED_BYTE,null);
        allocated=true;
      }
      const size=page.site?edge:912;
      gl.texSubImage3D(array,0,0,0,i,size,size,1,gl.RGBA,gl.UNSIGNED_BYTE,tile);
      slots[i]=page;
      dirty=true;
    } finally {
      if(page.site)tile.close();
    }
  }
  function schedule(page){
    if(requests.has(page.id)||failed.has(page.id)||requests.size>=5)return;
    const pending=resolve(page).catch(()=>{
      failed.add(page.id);
      cache.delete(page.path);
      setTimeout(()=>{failed.delete(page.id);},15000);
    }).finally(()=>{requests.delete(page.id);redraw()});
    requests.set(page.id,pending);
  }
  return ({lat,lon,h,width,height,screenWidth,frame})=>{
    const mid=Math.min(1,Math.max(0,(7000000-h)/2800000));
    const hi=Math.min(1,Math.max(0,(2350000-h)/1150000));
    gl.uniform1f(u('level1'),mid);
    gl.uniform1f(u('level2'),hi);
    const next=frame?frame.site.id+'/'+frame.view:'';
    if(next!==focus){focus=next;baseLevel=-1;dirty=true;}
    const queue=[],base=[];
    if(frame){
      const {origin,dx,dy,site,extent}=frame;
      gl.uniform2fv(u('siteOrigin'),origin);
      gl.uniform2fv(u('siteDx'),dx);
      gl.uniform2fv(u('siteDy'),dy);
      const pixels=site.side*screenWidth/width;
      function addBase(level){
        const path=focus+'-'+level+'-0-0.webp';
        base.push({id:path,path,level});
      }
      if(baseLevel<0)addBase(0);
      if(pixels>480 && baseLevel<1)addBase(1);
      gl.uniform1f(u('fineMix'),Math.min(1,Math.max(0,(pixels-1520)/950)));
      if(pixels>1520) {
        for(let y=0;y<8;y++) for(let x=0;x<8;x++){
          if(x/8>extent[2] || (x+1)/8<extent[0] || y/8>extent[3] || (y+1)/8<extent[1])continue;
          const path=focus+'-2-'+(x>>1)+'-'+(y>>1)+'.webp';
          queue.push({id:focus+':'+x+'-'+y,path,x,y,site:true,cell:coords(x,16+y),
            priority:Math.hypot(x+.5-8*origin[0],y+.5-8*origin[1])});
        }
        queue.sort((a,b)=>a.priority-b.priority);
        queue.splice(12);
      }
    }
    for(const [level,cols,enabled] of [[2,24,hi],[1,8,mid]]){
      if(!enabled)continue;
      for(const {x,y} of terrainTiles(lat,lon,width,height,cols).slice(0,level===2?12:9)){
        const path='relief/'+level+'-'+x+'-'+y+'.jpg';
        queue.push({id:path,path,x,y,cell:coords(x,y+(level===2?4:0))});
      }
    }
    wanted=new Map([...base,...queue.slice(0,count)].map(p=>[p.id,p]));
    for(const page of wanted.values()){
      if(!slots.some(p=>p?.id===page.id))schedule(page);
    }
    if(dirty){
      cells.fill(0);
      slots.forEach((p,i)=>{if(p && (!p.site || p.id.startsWith(focus+':')))cells[p.cell]=i+1});
      gl.activeTexture(gl.TEXTURE3);
      gl.texSubImage2D(gl.TEXTURE_2D,0,0,0,24,24,gl.RED,gl.UNSIGNED_BYTE,cells);
      dirty=false;
    }
    gl.uniform1f(u('siteStrength'),frame&&baseLevel>=0?Math.min(1,Math.max(0,(6500-h)/3000)):0);
  };
}
