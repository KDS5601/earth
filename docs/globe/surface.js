import { previewVersion, terrainTiles } from './sites.js?v=palace2b-fb25a6f';

// A fixed GPU working set, indexed by a tiny page table. Pixel data stays
// inside the globe material. The browser never requests editable scene files.
export const tileShader = `
uniform highp sampler2DArray pages;
uniform sampler2D tableMap, siteBase, evidenceMap;
uniform sampler2D turnAtlas;
uniform vec3 turnCell;
uniform bool hasTurn;
uniform float evidenceMode;
uniform vec2 siteOrigin, siteDx, siteDy;
uniform float level1, level2, siteStrength, fineMix, siteSide;
vec3 relief(vec3 base,vec2 uv,float cols,int row0,float strength) {
  if(strength<=0.)return base;
  vec2 g=clamp(uv,vec2(0.),vec2(.9999999))*vec2(cols,cols*.5);
  int index=int(texelFetch(tableMap,ivec2(g)+ivec2(0,row0),0).r*255.+.5);
  if(index==0)return base;
  vec2 tex=(fract(g)*900.+6.)/1032.;
  return mix(base,texture(pages,vec3(tex,float(index-1))).rgb,strength);
}
vec3 supportColour(vec3 colour,float support){
  float luminance=dot(colour,vec3(.21,.72,.07));
  vec3 key=support>.82?vec3(.14,.91,.73):support>.44?vec3(.47,.75,1.):
          support>.13?vec3(1.,.73,.27):vec3(.51,.53,.59);
  return key*(.44+.82*luminance);
}
vec3 localSurface(vec3 base,vec2 screen) {
  if(siteStrength<=0.)return base;
  vec2 uv=siteOrigin+siteDx*screen.x+siteDy*screen.y;
  // At neighbourhood scale the survey is much sparser than the render.
  // A subdued metre grid makes uncovered ground explicit without faking streets.
  float cell=length(siteDx)*2.;
  vec2 m=(uv-.5)*siteSide;
  vec2 grid=abs(fract(m/5.+.5)-.5)/max(fwidth(m/5.),vec2(.000001));
  float line=1.-smoothstep(.18,.9,min(grid.x,grid.y));
  float fade=1.-smoothstep(2.,14.,cell);
  vec3 ground=base*vec3(.48,.44,.57)+vec3(.045,.067,.094);
  ground+=.044*line;
  base=mix(base,ground,fade);
  if(min(uv.x,uv.y)<0. || max(uv.x,uv.y)>=1.)return base;
  if(hasTurn){
    // A page contains four views over their four matching evidence masks.
    vec2 size=vec2(textureSize(turnAtlas,0));
    vec2 side=size*vec2(1.,.5)/turnCell.z;
    vec2 pixel=turnCell.xy*side+clamp(uv*side,vec2(.5),side-.5);
    vec4 colour=texture(turnAtlas,pixel/size);
    if(evidenceMode>0.){
      float support=texelFetch(turnAtlas,ivec2(pixel+vec2(0.,size.y*.5)),0).r;
      colour.rgb=supportColour(colour.rgb,support);
    }
    return mix(base,colour.rgb,colour.a*siteStrength);
  }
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
  // Authored coverage is categorical, independent of painted texture detail.
  // Unverified features use a lower mip without changing the source mesh.
  if(evidenceMode>=0. && p.a>.01){
    // Labels use one categorical texel. Interpolating classes would invent
    // single-photo or outline labels along edges of multi-photo parts.
    ivec2 pixel=ivec2(uv*vec2(textureSize(evidenceMap,0)));
    float support=evidenceMode>0. ? texelFetch(evidenceMap,pixel,0).r : texture(evidenceMap,uv).r;
    float guess=1.-smoothstep(.10,.56,support);
    float mip=log2(float(textureSize(siteBase,0).x)/490.);
    vec4 soft=textureLod(siteBase,uv,max(0.,mip));
    vec3 desaturated=mix(soft.rgb,vec3(dot(soft.rgb,vec3(.21,.72,.07))),.20);
    // Keep silhouettes and high-contrast geometric edges legible even on
    // inferred surfaces. The overlay never promotes them to photo evidence.
    float luminanceBefore=dot(p.rgb,vec3(.21,.72,.07));
    float edge=smoothstep(.055,.19,fwidth(luminanceBefore));
    p.rgb=mix(p.rgb,desaturated,guess*.81*soft.a*(1.-.8*edge));
    if(evidenceMode>0.)p.rgb=supportColour(p.rgb,support);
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
  let evidenceReady=false, wanted=new Map(),focus='',baseLevel=-1,allocated=false,dirty=true;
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
  texture(5,'evidenceMap');
  gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,1,1,0,gl.RGBA,gl.UNSIGNED_BYTE,null);
  texture(6,'turnAtlas');
  gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,1,1,0,gl.RGBA,gl.UNSIGNED_BYTE,null);
  let atlas=null;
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
    if(page.evidence){
      gl.activeTexture(gl.TEXTURE5);
      gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,img);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);
      evidenceReady=true;
      return;
    }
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
  return ({lat,lon,h,width,height,screenWidth,frame,evidence})=>{
    const mid=Math.min(1,Math.max(0,(7000000-h)/2800000));
    const hi=Math.min(1,Math.max(0,(2350000-h)/1150000));
    gl.uniform1f(u('level1'),mid);
    gl.uniform1f(u('level2'),hi);
    const next=frame?frame.site.id+'/'+frame.view:'';
    if(next!==focus){focus=next;baseLevel=-1;evidenceReady=false;dirty=true;}
    const queue=[],base=[];
    if(frame){
      const {origin,dx,dy,site,extent}=frame;
      const version='?v='+previewVersion(site.id,site.cut,site.revision ?? 'daylight1');
      gl.uniform1f(u('siteSide'),site.side);
      gl.uniform2fv(u('siteOrigin'),origin);
      gl.uniform2fv(u('siteDx'),dx);
      gl.uniform2fv(u('siteDy'),dy);
      const pixels=site.side*screenWidth/width;
      function addBase(level){
        const path=focus+'-'+level+'-0-0.webp'+version;
        base.push({id:path,path,level});
      }
      if (frame.turn) {
        const {image,slot,columns}=frame.turn;
        if (image!==atlas) {
          gl.activeTexture(gl.TEXTURE6);
          gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,image);
          atlas=image;
        }
        gl.uniform3f(u('turnCell'),slot%columns,Math.floor(slot/columns),columns);
      } else if (site.cut) {
        const path=focus+'.webp'+version;
        if (baseLevel<0) base.push({id:path,path,level:1});
      } else if(baseLevel<0)addBase(0);
      if(!frame.turn && !evidenceReady && site.evidence && h < Math.max(400, (site.fitHeights?.plan ?? 0) + 20)){
        const path=focus+'-evidence.webp'+version;
        base.push({id:path,path,evidence:true});
      }
      if(!frame.turn && !site.cut && pixels>480 && baseLevel<1)addBase(1);
      gl.uniform1f(u('fineMix'),Math.min(1,Math.max(0,(pixels-1520)/950)));
      if(!frame.turn && !site.cut && pixels>1520) {
        for(let y=0;y<8;y++) for(let x=0;x<8;x++){
          if(x/8>extent[2] || (x+1)/8<extent[0] || y/8>extent[3] || (y+1)/8<extent[1])continue;
          const path=focus+'-2-'+(x>>1)+'-'+(y>>1)+'.webp'+version;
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
    gl.uniform1i(u('hasTurn'),frame?.turn?1:0);
    gl.uniform1f(u('evidenceMode'),(frame?.turn||evidenceReady)?(evidence?1:0):-1);
    gl.uniform1f(u('siteStrength'),frame&&(frame.turn||baseLevel>=0)?Math.min(1,Math.max(0,(6500-h)/3000)):0);
  };
}
