import { WGS84, clamp } from './geo.js?v=surface1';

const rad = Math.PI / 180;
const k = (WGS84.a / WGS84.b) ** 2;
const dot = (a, b) => a[0]*b[0] + a[1]*b[1] + a[2]*b[2];
const cross = (a, b) => [
  a[1]*b[2] - a[2]*b[1], a[2]*b[0] - a[0]*b[2], a[0]*b[1] - a[1]*b[0],
];
const unit = (lat, lon) => [
  Math.cos(lat * rad) * Math.cos(lon * rad),
  Math.sin(lat * rad),
  -Math.cos(lat * rad) * Math.sin(lon * rad),
];

export function position(p) {
  const d = unit(p.lat, p.lon);
  const r = 1 / Math.sqrt(1 - (1 - 1 / k) * d[1] * d[1]);
  return [d[0] * r, (d[1] * r) / k, d[2] * r];
}

// The ray origin on screen is shared by WebGL, the atmosphere, labels and picking.
export function cameraFrame({ lat, lon, h, roll, x, y, focal, vertical = 1 }) {
  const normal = unit(lat, lon);
  const right = unit(0, lon + 90), up = unit(lat + 90, lon);
  const c = Math.cos(roll * rad), s = Math.sin(roll * rad);
  const east = right.map((v,i) => c*v + s*up[i]);
  const north = up.map((v,i) => c*v - s*right[i]);
  const eye = position({lat,lon}).map((v,i) => v + normal[i]*h/WGS84.a);

  function project(p, margin = 0) {
    const delta = (p.xyz || position(p)).map((v,i) => v - eye[i]);
    if (-dot(unit(p.lat,p.lon), delta) <= h/WGS84.a * margin) return null;
    const z = -dot(delta, normal);
    return { x:x + focal*dot(east,delta)/z, y:y - focal*dot(north,delta)/(z*vertical) };
  }
  function pick(px, py) {
    const d = normal.map((v,i) => -v + (east[i]*(px-x) + vertical*north[i]*(y-py))/focal);
    const scaled = (a,b) => dot(a,b) + (k-1)*a[1]*b[1];
    const a = scaled(d,d), b = scaled(d,eye);
    const det = b*b - a*(scaled(eye,eye)-1);
    if (det < 0) return null;
    const p = eye.map((v,i) => v + d[i]*(-b-Math.sqrt(det))/a);
    return {lat:Math.atan2(p[1]*k,Math.hypot(p[0],p[2]))/rad,lon:Math.atan2(-p[2],p[0])/rad};
  }
  return { normal, east, north, eye, x, y, project, pick };
}

// Carry the screen axes across the pole with the grabbed surface. For a drag
// over the background, continue at the angular speed at the centre of the disc.
export function orbit(camera, from, to, metresPerPixel) {
  const {normal,east,north,pick} = camera;
  const a = pick(from.x,from.y), b = pick(to.x,to.y);
  let axis, cos;
  if (a && b) {
    const start = unit(a.lat,a.lon), end = unit(b.lat,b.lon);
    axis = cross(end,start);
    cos = dot(start,end);
  } else {
    const dx = to.x-from.x, dy = to.y-from.y;
    const length = Math.hypot(dx,dy);
    const angle = Math.min(Math.PI/2,length*metresPerPixel/WGS84.a);
    const factor = Math.sin(angle)/(length || 1);
    axis = east.map((v,i) => -(dy*v + dx*north[i])*factor);
    cos = Math.cos(angle);
  }
  // Rodrigues rotation with axis scaled by sin(angle).
  function rotate(v) {
    const u = cross(axis,v), w = cross(axis,u);
    return v.map((value,i) => value + u[i] + w[i]/(1+cos));
  }
  const n = rotate(normal), right = rotate(east);
  const lat = Math.atan2(n[1],Math.hypot(n[0],n[2]))/rad;
  const lon = Math.atan2(-n[2],n[0])/rad;
  const roll = Math.atan2(dot(right,unit(lat+90,lon)),dot(right,unit(0,lon+90)))/rad;
  return {lat,lon,roll};
}

// Offset in CSS pixels. At street level all dragging moves along the surface.
export function screenOffset(dx, dy, width, height, h) {
  const limit = .43 * clamp((h-3100000)/3900000,0,1);
  return { x:clamp(dx,-width*limit,width*limit), y:clamp(dy,-height*limit,height*limit) };
}

export function bindGlobeInput(canvas, { start, drag, gesture, click, hover }) {
  const pointers = new Map();
  let press = null, action = 'pan';
  const xy = e => ({x:e.clientX, y:e.clientY});
  function pair() {
    const [a,b] = pointers.values();
    return {x:(a.x+b.x)/2, y:(a.y+b.y)/2,
      length:Math.hypot(b.x-a.x,b.y-a.y), angle:Math.atan2(b.y-a.y,b.x-a.x)};
  }
  canvas.addEventListener('contextmenu', e => e.preventDefault());
  canvas.addEventListener('pointerdown', e => {
    if (e.button < 0 || e.button > 2 || pointers.size >= 2) return;
    canvas.setPointerCapture(e.pointerId);
    if (e.pointerType !== 'touch') canvas.focus?.({preventScroll:true});
    const p = xy(e);
    pointers.set(e.pointerId,p);
    // Lock the action at press time. After a pinch the remaining finger pans.
    const single = pointers.size === 1;
    const rotate = single && e.pointerType !== 'touch' && e.button === 2;
    action = rotate ? 'rotate' : 'pan';
    press = single ? { ...p, canPick: e.button === 0 && !e.shiftKey && !e.ctrlKey && !e.altKey && !e.metaKey } : null;
    start(action);
  });
  canvas.addEventListener('pointermove', e => {
    const p = xy(e), previous = pointers.get(e.pointerId);
    if (!previous) {
      if (!pointers.size) hover(p);
      return;
    }
    if (pointers.size === 2) {
      const before = pair();
      pointers.set(e.pointerId,p);
      const after = pair();
      const separated = Math.min(before.length,after.length)>8;
      gesture(before,after,separated ? before.length/after.length : 1,
        separated ? ((after.angle-before.angle)/rad+540)%360-180 : 0);
      return;
    }
    if (press && Math.hypot(p.x-press.x,p.y-press.y)<=4) return;
    press = null;
    pointers.set(e.pointerId,p);
    drag(previous,p,action);
  });
  canvas.addEventListener('pointerup', e => {
    if (!pointers.delete(e.pointerId)) return;
    if (press?.canPick && Math.hypot(e.clientX-press.x,e.clientY-press.y)<=4) click(xy(e));
    press = null;
  });
  function cancel(e) {
    if (pointers.delete(e.pointerId)) press = null;
  }
  canvas.addEventListener('pointercancel',cancel);
  canvas.addEventListener('lostpointercapture',cancel);
  canvas.addEventListener('pointerleave',()=>hover(null));
}


// A cutaway is a registered image plane. Near a facade looking straight on,
// deriving its pan from latitude would divide by a nearly zero cosine.
export function cutOffset(shift, width, height, projectedSide) {
  const bound = size => Math.max(.32 * size, projectedSide * .46 - size * .22);
  return {
    x: clamp(shift.x, -bound(width), bound(width)),
    y: clamp(shift.y, -bound(height), bound(height)),
  };
}

// Apply translation and scale about the same point, including during a pinch.
export function zoomOffset(shift, from, to, scale) {
  return {
    x: to.x + (shift.x - from.x) * scale,
    y: to.y + (shift.y - from.y) * scale,
  };
}

export function cutFit(side, width, height, focal) {
  const inset = width <= 600 ? 172 : 130;
  const usable = Math.min(width * .88, Math.max(height * .53, height - 2 * inset));
  return side * focal / usable;
}

export function wheelFactor(delta, mode, height, speed) {
  const pixels = delta * (mode === 1 ? 18 : mode === 2 ? height : 1);
  return Math.exp(clamp(pixels * .00155 * speed, -.45, .45));
}

// Easing in log space keeps the zoom speed proportional to the visible span.
// Events arriving before the next frame accumulate against the intended range.
export function zoomStep(current, target, milliseconds, reduced) {
  const gap = Math.log(target / current);
  if (reduced || Math.abs(gap) < .0008) return target;
  return current * Math.exp(gap * -Math.expm1(-clamp(milliseconds, 0, 64) / 53));
}

// Wait for a deliberate vertical stroke before switching elevation rings.
// Keep the remainder within the current stroke, never across separate drags.
export function rotationStep(dx, dy, remainder, width, height, sensitivity) {
  const degrees = dx * 180 * sensitivity / clamp(width * .58, 480, 920);
  const threshold = clamp(height * .12, 54, 105);
  const vertical = Math.abs(dy) > Math.abs(dx) * .55 ? dy * sensitivity : 0;
  const total = remainder - vertical;
  const elevation = Math.trunc(total / threshold);
  return { degrees, elevation, remainder: total - elevation * threshold };
}

export function cameraKey(event) {
  if (/^Key[WASDQEFNHM]$/.test(event.code)) return event.code.slice(3).toLowerCase();
  return event.key.toLowerCase();
}

export function cameraMotion(keys, size, seconds, fast) {
  const axis = (positive, negative) => Number(keys.has(positive)) - Number(keys.has(negative));
  const dx = axis('a','d'), dy = axis('w','s');
  const speed = clamp(size * .62, 175, 760) * (fast ? 2.1 : 1);
  const step = speed * seconds / Math.max(1, Math.hypot(dx,dy));
  return { x: dx * step, y: dy * step, turn: axis('e','q') * 90 * seconds };
}

// Use elapsed time instead of the operating system's key-repeat interval.
export function bindCameraKeys(doc, { blocked, size, move }) {
  const held = new Set();
  let frame = 0, last = 0, fast = false, turnAfter = 0;
  function cancel() {
    held.clear();
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
  }
  function tick(time) {
    frame = 0;
    if (!held.size || blocked(doc.activeElement)) return cancel();
    const dt = clamp(time - last, 0, 50) / 1000;
    last = time;
    const step = cameraMotion(held, size(), dt, fast);
    if (time < turnAfter) step.turn = 0;
    if (step.x || step.y || step.turn) move(step);
    frame = requestAnimationFrame(tick);
  }
  doc.addEventListener('keydown', e => {
    if (e.ctrlKey || e.metaKey || e.altKey || e.isComposing || blocked(e.target)) return cancel();
    fast = e.shiftKey;
    const key = cameraKey(e);
    if (!['w','a','s','d','q','e'].includes(key)) return;
    e.preventDefault();
    if (held.has(key) || e.repeat) return;
    held.add(key);
    // Give taps a visible first step, even below the frame time.
    const turning = key === 'q' || key === 'e';
    if (turning) turnAfter = performance.now() + 170;
    move(cameraMotion(new Set([key]), size(), turning ? 1/9 : 1/60, fast));
    if (!frame) {
      last = performance.now();
      frame = requestAnimationFrame(tick);
    }
  });
  doc.addEventListener('keyup', e => {
    fast = e.shiftKey;
    held.delete(cameraKey(e));
    if (!held.size) cancel();
  });
  doc.addEventListener('pointerdown', cancel, true);
  doc.addEventListener('visibilitychange', cancel);
  doc.defaultView.addEventListener('blur', cancel);
}
