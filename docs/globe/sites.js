import { WGS84 } from './geo.js?v=surface1';
import { park } from './park.js?v=ship2';

// Orthographic tile sheets. Offsets are metres in each site's own XY frame.
// A local site contributes pixels only where its alpha channel has coverage.
export const sites = [
  { id: 'shibati', evidence: true, name: '충칭 스바티', lat: 29.5552, lon: 106.5698, yaw: 153,
    side: 52, target: [0, 2, 5], tilt: 53, focus: [0, 11], approachHeight: 20 },
  park,
];
const rad = Math.PI/180;
export const wrap = (x) => ((x+540)%360+360)%360-180;
export function offset(site,lat,lon) {
  const e2=1-(WGS84.b/WGS84.a)**2;
  const a=site.lat*rad, scale=1-e2*Math.sin(a)**2;
  return [wrap(lon-site.lon)*rad*WGS84.a*Math.cos(a)/Math.sqrt(scale),
    (lat-site.lat)*rad*WGS84.a*(1-e2)/scale**1.5];
}
export function siteAt(point, range) {
  return sites.find(site=>Math.hypot(...offset(site,point.lat,point.lon))<range);
}
export function frameFor(site,lat,lon,sloped,groundWidth,groundHeight) {
  const [e,n]=offset(site,lat,lon);
  const t=sloped?site.tilt*rad:0, a=site.yaw*rad;
  const x=e*Math.cos(a)+n*Math.sin(a)-site.target[0];
  const y=-e*Math.sin(a)+n*Math.cos(a)-site.target[1];
  const c=sloped?1:Math.cos(a),s=sloped?0:Math.sin(a);
  // The WebGL surface uses north-up screen coordinates and top-left image UVs.
  const origin=[.5+x/site.side,.5-(y*Math.cos(t)-site.target[2]*Math.sin(t))/site.side];
  const dx=[groundWidth*.5*c/site.side,groundWidth*.5*s/site.side];
  const dy=[groundHeight*.5*s/site.side,-groundHeight*.5*c/site.side];
  const halfX=Math.abs(dx[0])+Math.abs(dy[0]), halfY=Math.abs(dx[1])+Math.abs(dy[1]);
  const extent=[origin[0]-halfX,origin[1]-halfY,origin[0]+halfX,origin[1]+halfY];
  if (extent[0]>=1 || extent[1]>=1 || extent[2]<=0 || extent[3]<=0) return null;
  return {site,origin,dx,dy,extent,view:sloped?'slope':'plan'};
}
export function terrainTiles(lat,lon,width,height,columns) {
  const step=360/columns, u=(wrap(lon)+180)/step, v=(90-lat)/step;
  const xRange=Math.min(columns/2,width*.54/111200/step/Math.max(.05,Math.cos(lat*rad)));
  const yRange=height*.54/111200/step;
  const result=[];
  for(let j=Math.max(0,Math.floor(v-yRange));j<=Math.min(columns/2-1,Math.floor(v+yRange));j++)
    for(let i=Math.floor(u-xRange);i<=Math.floor(u+xRange);i++){
      const x=(i%columns+columns)%columns;
      result.push({x,y:j,distance:Math.hypot(u-i-.5,v-j-.5)});
    }
  return result.sort((a,b)=>a.distance-b.distance);
}

// Inverse of the site's local tangent-frame offset, used to frame the plaza.
export function siteFocus(site, fitView) {
  const [x,y]= fitView ? [site.target[0],site.target[1]+(fitView==='slope'?site.target[2]*Math.tan(site.tilt*rad):0)] : (site.focus || [0,0]);
  const a=site.yaw*rad;
  const [east,north]=offset(site,site.lat+1,site.lon+1);
  return {lat:site.lat+(x*Math.sin(a)+y*Math.cos(a))/north,
    lon:wrap(site.lon+(x*Math.cos(a)-y*Math.sin(a))/east)};
}
