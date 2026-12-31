import { WGS84 } from './geo.js?v=surface1';
import { park } from './park.js?v=ship2';
import { sinchon } from './regions.js?v=jun6-ae0d8cd';
import { registered } from './registered.js?v=palace2b-fb25a6f';

// Orthographic tile sheets. Offsets are metres in each site's own XY frame.
// A local site contributes pixels only where its alpha channel has coverage.
export const sites = [
  { id: 'shibati', evidence: true, name: '충칭 스바티', lat: 29.5552, lon: 106.5698, yaw: 153,
    title: '충칭 스바티 · 등롱 광장', area: '중국 충칭시 · 위중구 건물 외관',
    side: 52, target: [0, 2, 5], tilt: 53, focus: [0, 11], approachHeight: 20 },
  { ...park, area: '서울 마포구 · 서울함과 잠수정 등 전시 7곳' },
  sinchon,
  ...registered,
];
// A revised cut can use the same model source with a different visible selection.
export function previewVersion(id, cut, source) {
  const selection = sites.find(site => site.id === id)?.cutVersions?.[cut];
  return selection ? source + '-' + selection : source;
}

const rad = Math.PI/180;
export const wrap = (x) => ((x+540)%360+360)%360-180;
export function offset(site,lat,lon) {
  const e2=1-(WGS84.b/WGS84.a)**2;
  const a=site.lat*rad, scale=1-e2*Math.sin(a)**2;
  return [wrap(lon-site.lon)*rad*WGS84.a*Math.cos(a)/Math.sqrt(scale),
    (lat-site.lat)*rad*WGS84.a*(1-e2)/scale**1.5];
}
export function siteAt(point, range, includeSheet = false) {
  let best, nearest = Infinity;
  for (const site of sites) {
    const [east,north] = offset(site,point.lat,point.lon);
    // A public anchor can lie close to a corner of a regional sheet.
    const yaw = site.yaw*rad;
    const distance = includeSheet ? Math.hypot(
      east*Math.cos(yaw)+north*Math.sin(yaw)-site.target[0],
      -east*Math.sin(yaw)+north*Math.cos(yaw)-site.target[1],
    ) : Math.hypot(east,north);
    const extent = includeSheet ? site.side * Math.SQRT1_2 : 0;
    if (distance < range + extent && distance < nearest) {
      best = site;
      nearest = distance;
    }
  }
  return best;
}
export function frameFor(site,lat,lon,sloped,groundWidth,groundHeight,heading=0) {
  const [e,n]=offset(site,lat,lon);
  const t=sloped?site.tilt*rad:0, a=site.yaw*rad;
  const x=e*Math.cos(a)+n*Math.sin(a)-site.target[0];
  const y=-e*Math.sin(a)+n*Math.cos(a)-site.target[1];
  const c=sloped?1:Math.cos(a-heading*rad),s=sloped?0:Math.sin(a-heading*rad);
  // The WebGL surface uses north-up screen coordinates and top-left image UVs.
  const origin=[.5+x/site.side,.5-(y*Math.cos(t)-site.target[2]*Math.sin(t))/site.side];
  const dx=[groundWidth*.5*c/site.side,groundWidth*.5*s/site.side];
  const dy=[groundHeight*.5*s/site.side,-groundHeight*.5*c/site.side];
  const halfX=Math.abs(dx[0])+Math.abs(dy[0]), halfY=Math.abs(dx[1])+Math.abs(dy[1]);
  const extent=[origin[0]-halfX,origin[1]-halfY,origin[0]+halfX,origin[1]+halfY];
  if (extent[0]>=1 || extent[1]>=1 || extent[2]<=0 || extent[3]<=0) return null;
  return {site,origin,dx,dy,extent,view:site.cut ? 'cut-'+site.cut : sloped?'slope':'plan'};
}

// A cutaway is a projection of the same registered area, in its own camera frame.
export function sheetFor(site, stop) {
  if (!stop?.cut || !site?.stops?.includes(stop)) return site;
  const { yaw, tilt, side, target } = stop;
  return { ...site, yaw, tilt, side, target, cut: stop.id };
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
export function siteFocus(site, fitView, stop = site.stops?.[0], view = 'slope') {
  if (!fitView) site = sheetFor(site, stop);
  const target = fitView === 'slope' && site.overview ? site.overview.target : fitView ? site.target : stop?.target;
  const [x,y]= target ? [target[0],target[1]+((fitView || view)==='slope'?target[2]*Math.tan(site.tilt*rad):0)] : (site.focus || [0,0]);
  const a=site.yaw*rad;
  const [east,north]=offset(site,site.lat+1,site.lon+1);
  return {lat:site.lat+(x*Math.sin(a)+y*Math.cos(a))/north,
    lon:wrap(site.lon+(x*Math.cos(a)-y*Math.sin(a))/east)};
}
