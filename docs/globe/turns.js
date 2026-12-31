import { offset, previewVersion, siteFocus, wrap } from './sites.js?v=palace2b-fb25a6f';
import { cameras, revision } from './turn-cameras.js?v=palace2b-fb25a6f';

export const pageCounts = [18, 9, 9];
const rad = Math.PI / 180;

export function turnFiles() {
  return Object.entries(cameras).flatMap(([site, views]) =>
    Object.keys(views).flatMap(view => [`previews/turns/${site}/${view}/drag.webp`, ...pageCounts.flatMap((count, row) =>
      Array.from({length:count}, (_, page) => {
        if (![site,view].every(name=>/^[a-z0-9-]+$/.test(name))) throw Error('Unexpected orbit view');
        return `previews/turns/${site}/${view}/${row}-${page}.webp`;
      })
    )])
  );
}

// The native pitch has 72 views. A higher and a lower ring each have 36.
// Split positions are expressed in screen pixels by the input controller.
export function turnFrame(site, stop, degrees, pitch) {
  const view = stop?.id ?? 'area';
  const config = cameras[site.id]?.[view];
  if (!config) return null;
  const row = pitch < -.5 ? 1 : pitch > .5 ? 2 : 0;
  const count = pageCounts[row]*4;
  const index = Math.round((wrap(degrees)+360)*count/360)%count;
  const page = Math.floor(index/4);
  const key = `${site.id}/${view}`;
  const slot = index%4;
  const delta = index*360/count + (config.edgeOn?.includes(row+'-'+index) ? 1 : 0);
  const base = stop?.cut ? stop : site;
  const level = config.tilt ?? base.tilt;
  const tilt = [level,Math.max(level>90?100:20,level-24),
    Math.min(level>90?155:82,level+20)][row];
  return {key,row,index,page,slot,tilt,delta,side:config.side,
    initial:row===0 && index===0, yaw:wrap(base.yaw + delta)};
}

// The target stays under the same world point at every bearing. Only the
// camera changes. No perspective warp of a single rendered image.
export function turnSheet(site, stop, sheet, frame) {
  const focus = siteFocus(site,!stop && site.overview?'slope':null,stop ?? null,'slope');
  const [e,n] = offset(site,focus.lat,focus.lon);
  const c = Math.cos(frame.yaw*rad), s = Math.sin(frame.yaw*rad);
  return {...sheet, side:frame.side, yaw:frame.yaw, tilt:frame.tilt,
    target:[e*c+n*s,-e*s+n*c,0]};
}

// Keep the last complete view while fetching the requested direction. Late
// image decodes can populate the cache but never choose a camera.
export function createTurnCache(redraw, load = async url => {
  const image = new Image();
  image.src = url;
  await image.decode();
  if (image.width*2!==image.height) throw Error('Invalid turn image');
  return image;
}) {
  const cache = new Map(), pending = new Set(), failed = new Map();
  let shown = null;
  function pageFor(key, request = true) {
    if (cache.has(key)) {
      const image = cache.get(key);
      cache.delete(key);
      cache.set(key,image);
      return image;
    }
    if (!request || pending.has(key) || pending.size>=3 || failed.get(key)>Date.now()) return null;
    pending.add(key);
    const [id, view] = key.split('/');
    const version = previewVersion(id, view, cameras[id]?.area?.revision ?? revision);
    const path = new URL('../previews/turns/'+key+'.webp?v='+version,import.meta.url);
    load(path.href).then(image=>{
      cache.set(key,image);
      if (cache.size>4) cache.delete(cache.keys().next().value);
      failed.delete(key);
    }).catch(()=>{
      failed.set(key,Date.now()+15000);
    }).finally(()=>{
      pending.delete(key);
      redraw();
    });
    return null;
  }
  return (frame, warm=false, moving=false)=>{
    if (!frame || shown?.key!==frame.key || frame.initial) shown=null;
    if (!frame || (frame.initial && !warm)) return null;
    const quick = pageFor(frame.key+'/drag');
    if (frame.initial) return null;
    // While scrubbing use the small full orbit. Don't queue obsolete angles
    // ahead of the requested high-resolution view when the pointer settles.
    const image = pageFor(frame.key+'/'+frame.row+'-'+frame.page, !moving || !quick);
    if (image) shown={...frame,image,columns:2};
    else if (quick) {
      const slot = [0,72,108][frame.row]+frame.index;
      shown={...frame,image:quick,slot,columns:12};
    }
    return shown;
  };
}
