import { frameFor, siteAt, siteFocus, sheetFor, wrap } from './sites.js?v=streets-6d57813';
import { tileShader, createPages } from './surface.js?v=streets-6d57813';
import { createTurnCache, turnFrame, turnSheet } from './turns.js?v=streets-6d57813';
import { WGS84, HOME, MIN_HEIGHT, MAX_HEIGHT, viewHeight, clamp, routeView } from './geo.js?v=surface1';
import {
  bindGlobeInput, cameraFrame, cutFit, cutOffset, orbit, position, rotationStep,
  screenOffset, wheelFactor, zoomOffset, zoomStep,
} from './navigation.js?v=camera1';

const rad = Math.PI / 180, radius = WGS84.a;

export const lowLimit = MIN_HEIGHT;
// One ellipsoid pass samples overview, relief pages and site renders. No original
// vertices, elevation buffers, model definitions or export endpoints are used.
const vs = `#version 300 es
out vec2 st;
void main(){
 vec2 v=vec2((gl_VertexID<<1)&2,gl_VertexID&2);
 st=2.0*v-1.0;
 gl_Position=vec4(st,0.0,1.0);
}`;
const fs = `#version 300 es
precision highp float;
in vec2 st;
uniform vec3 eye, normal, east, north;
uniform vec2 span, screenCenter;
uniform sampler2D planet, detail;
uniform float rimStrength, gray;
${tileShader}
out vec4 color;
const float PI=3.141592653589793;
const vec3 K=vec3(1.0,1.006739497,1.0);
void main(){
  vec2 screen=st-screenCenter;
  vec3 d=normal*-1.0+east*screen.x*span.x+north*screen.y*span.y;
  float a=dot(d*K,d),b=dot(eye*K,d),c=dot(eye*K,eye)-1.;
  float det=b*b-a*c;
  if(det<0.)discard;
  vec3 p=eye+d*((-b-sqrt(det))/a);
  vec3 n=normalize(p*K);
  vec2 coord=vec2(atan(-n.z,n.x),asin(clamp(n.y,-1.,1.)))*180./PI;
  vec2 uv=vec2((coord.x+180.)/360.,(90.-coord.y)/180.);
  // Ignore the 180-degree seam when estimating the filter footprint.
  vec2 dx=dFdx(uv),dy=dFdy(uv);
  dx.x-=round(dx.x);
  dy.x-=round(dy.x);
  vec3 albedo=textureGrad(planet,uv,dx,dy).rgb;
  vec2 fine=vec2((coord.x-123.)*.1,(41.-coord.y)*.1);
  vec2 inset=min(fine,1.-fine);
  vec3 regional=texture(detail,clamp(fine,vec2(0.),vec2(1.))).rgb;
  albedo=mix(albedo,regional,smoothstep(0.,.025,min(inset.x,inset.y)));
  vec2 globalUV=vec2(fract((coord.x+180.)/360.),(90.-coord.y)/180.);
  albedo=relief(albedo,globalUV,8.,0,level1);
  albedo=relief(albedo,globalUV,24.,4,level2);
  albedo=localSurface(albedo,screen);
  vec3 view=normalize(-d);
  float rim=pow(1.-clamp(dot(view,n),0.,1.),2.35);
  float light=dot(n,normalize(normal*.64+north*.45-east*.48));
  vec3 lit=albedo*(.52+.58*smoothstep(-.55,.86,light));
  lit=mix(lit,vec3(.2,.59,.94),rim*.63);
  vec3 rgb=mix(albedo,lit,rimStrength);
  color=vec4(mix(rgb,vec3(dot(rgb,vec3(.26,.62,.12))),gray),1.);
}`;

async function previewRenderer(canvas, redraw) {
  const gl = canvas.getContext('webgl2', {
    alpha: true,
    depth: false,
    powerPreference: 'low-power',
  });
  if (!gl) throw Error('미리보기를 보려면 WebGL 2가 지원되는 브라우저가 필요합니다.');
  const program = gl.createProgram();
  for (const [type, src] of [
    [gl.VERTEX_SHADER, vs],
    [gl.FRAGMENT_SHADER, fs],
  ]) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, src);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS))
      throw new Error(gl.getShaderInfoLog(shader));
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program));
  gl.useProgram(program);
  const u = (name) => gl.getUniformLocation(program, name);
  await Promise.all(
    ['world', 'korea'].map(async (name, i) => {
      const image = new Image();
      image.src = new URL('../previews/' + name + '.jpg?v=surface1', import.meta.url).href;
      await image.decode();
      gl.activeTexture(gl.TEXTURE0 + i);
      const target = gl.TEXTURE_2D;
      gl.bindTexture(target, gl.createTexture());
      gl.texImage2D(target, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
      gl.texParameteri(target, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(target, gl.TEXTURE_WRAP_S, i ? gl.CLAMP_TO_EDGE : gl.REPEAT);
      gl.texParameteri(target, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(target, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.generateMipmap(target);
      gl.uniform1i(u(i ? 'detail' : 'planet'), i);
    }),
  );
  const applyPages = createPages(gl, u, redraw);
  return ({eye, normal, east, north}, sx, sy, rim, gray, offset, state) => {
    applyPages(state);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clear(gl.COLOR_BUFFER_BIT);
    for (const [key, value] of Object.entries({ eye, normal, east, north }))
      gl.uniform3fv(u(key), value);
    gl.uniform2f(u('span'), sx, sy);
    gl.uniform2f(u('screenCenter'), offset.x, offset.y);
    gl.uniform1f(u('rimStrength'), rim);
    gl.uniform1f(u('gray'), gray ? 1 : 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };
}

export async function createGlobe({ paint, onClick, onMove }) {
  const geod = window.geodesic.Geodesic.WGS84;
  const canvas = document.createElement('canvas');
  document.getElementById('map').append(canvas);
  canvas.tabIndex = 0;
  canvas.setAttribute('aria-label', '지구 지형 미리보기');
  const show = await previewRenderer(canvas, redraw);
  const aura = document.getElementById('aura');
  let lat = HOME.lat,
    lon = HOME.lon,
    h = 18000000,
    flight = null,
    raf = 0,
    width = 1,
    height = 1;
  let camera,
    roll = 0,
    shift = {x:0, y:0},
    focal,
    fovy,
    gray = false,
    evidence = false,
    activeSite = null,
    activeSheet = null,
    section = null,
    bearing = 0,
    pitch = 0,
    turnInfo = null,
    preferred = 'plan',
    angled = false,
    vertical = 1,
    tiltTravel = 0,
    rotating = false,
    settleTimer,
    zooming = null;
  const controls = { rotation: 1, zoom: 1 };
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  const resolveTurn = createTurnCache(redraw);
  let autoFit = true;
  function redraw() {
    if (!raf) raf = requestAnimationFrame(render);
  }
  const globeVisible = () => h > 3100000;
  const heading = () => angled ? 0 : roll;
  const angle = () => angled && activeSheet ? activeSheet.yaw : heading();
  // h is the visible range. At the 5 m ground limit, magnify small details
  // optically without moving the WGS84 eye inside the ellipsoid.
  const altitude = () => Math.max(lowLimit,h);
  const cutSide = () => section?.side ?? activeSheet?.side;
  const cutMinimum = side => clamp(side * .29, .65, lowLimit);
  const minimum = () => activeSheet?.cut ? cutMinimum(cutSide()) : lowLimit;
  function updateCamera() {
    shift = activeSheet?.cut
      ? cutOffset(shift, width, height, cutSide() * focal / h)
      : screenOffset(shift.x,shift.y,width,height,h);
    camera = cameraFrame({lat,lon,h:altitude(),roll:angle(),vertical,focal:focal*altitude()/h,
      x:width/2+shift.x, y:height/2+shift.y});
  }
  function render(time) {
    raf = 0;
    if (zooming) {
      const { target, point, last } = zooming;
      const next = zoomStep(h, target, time-last, motion.matches);
      zoomAt(next, point);
      if (next === target) zooming = null;
      else {
        zooming.last = time;
        redraw();
      }
    }
    if (flight) {
      const t = clamp((time - flight.start) / flight.duration, 0, 1),
        s = t * t * (3 - 2 * t),
        a = flight.from,
        b = flight.to;
      // Finish the geographic travel before diving through local scales.
      const pan = b.h < 1000 && a.h > 10000 ? 1 - (1-s)**4 : s;
      lat = a.lat + (b.lat - a.lat) * pan;
      shift = {x:a.x*(1-s),y:a.y*(1-s)};
      roll = a.roll*(1-s);
      lon = wrap(a.lon + wrap(b.lon - a.lon) * pan);
      h =
        Math.exp(Math.log(a.h) * (1 - s) + Math.log(b.h) * s) + flight.lift * Math.sin(s * Math.PI);
      if (t >= 1) {
        flight = null;
        h = b.h;
      } else redraw();
    }
    const groundWidth = h * width / focal;
    const groundHeight = h * height / focal;
    const site = h < 6500 ? siteAt({lat,lon}, Math.hypot(groundWidth,groundHeight),true) : null;
    angled = Boolean(site && h < Math.max(450, (site.fitHeights?.slope ?? 0) + 20) && preferred === 'slope');
    const stop = angled && site.stops?.includes(section) && h <= Math.max(50,section.height*2)
      ? section : null;
    const original = sheetFor(site,stop);
    const desired = angled ? turnFrame(site,stop,bearing,pitch) : null;
    const displayed = resolveTurn(desired, !flight && Boolean(activeSite), rotating);
    const sheet = displayed ? turnSheet(site,stop,original,displayed) : original;
    const frame = sheet ? frameFor(sheet,lat,lon,angled,groundWidth,groundHeight,heading()) : null;
    if (frame && displayed) frame.turn = displayed;
    turnInfo = frame && desired ? {
      degrees: (360 - Math.round(displayed?.delta ?? 0)) % 360,
      row: displayed?.row ?? 0,
      loading: !desired.initial && (displayed?.index!==desired.index || displayed?.row!==desired.row || displayed?.columns===12),
    } : null;
    if (activeSheet?.cut && !frame?.site.cut) {
      shift = {x:0,y:0};
      if (h < lowLimit && !flight) h = lowLimit;
    }
    activeSheet = frame?.site || null;
    activeSite = frame ? site : null;
    vertical = angled ? 1 / Math.cos(sheet.tilt * rad) : 1;
    updateCamera();
    const rim = clamp((h - 3100000) / 6100000, 0, 1);
    aura.hidden = !rim;
    if (rim) {
      aura.style.left = camera.x + 'px';
      aura.style.top = camera.y + 'px';
      aura.style.width = (focal * radius * 2.5) / Math.sqrt(h * (2 * radius + h)) + 'px';
      aura.style.opacity = rim;
    }
    // Request relief pages across the rotated viewport, including off-centre margins.
    const c = Math.abs(Math.cos(heading()*rad)), s = Math.abs(Math.sin(heading()*rad));
    const wide = groundWidth * (1+2*Math.abs(shift.x)/width);
    const high = groundHeight * (1+2*Math.abs(shift.y)/height) * Math.abs(vertical);
    show(camera, width / (2 * focal), vertical * height / (2 * focal), rim, gray,
      {x:2*shift.x/width,y:-2*shift.y/height},
      {lat,lon,h,width:c*wide+s*high,height:s*wide+c*high,screenWidth:canvas.width,frame,evidence});
    paint();
  }
  function fitHeight() {
    return viewHeight(width, height, fovy);
  }
  function resize() {
    const oldFocal = focal;
    width = canvas.parentElement.clientWidth || innerWidth;
    height = canvas.parentElement.clientHeight || innerHeight;
    fovy = 2 * Math.atan(Math.tan(24 * rad) * Math.max(1, height / width));
    focal = (height * 0.5) / Math.tan(fovy / 2);
    const dpi = Math.min(devicePixelRatio || 1, 2);
    canvas.width = width * dpi;
    canvas.height = height * dpi;
    if (autoFit) h = fitHeight();
    else if (activeSheet?.cut && oldFocal) {
      shift.x *= focal/oldFocal;
      shift.y *= focal/oldFocal;
    }
    redraw();
  }
  const project = (p,margin) => camera?.project(p,margin) ?? null;
  const pick = (x,y) => camera?.pick(x,y) ?? null;
  function stopMotion() {
    flight = null;
    zooming = null;
  }
  function flyTo(p, seconds = 1.15, floor = lowLimit) {
    stopMotion();
    autoFit = false;
    onMove(null);
    const goal = { lat: p.lat, lon: wrap(p.lon), h: clamp(p.height, floor, MAX_HEIGHT) };
    const travel = Math.hypot(p.lat - lat, wrap(p.lon - lon) * Math.cos(lat * rad));
    flight = {
      from: { lat, lon, h, roll, ...shift },
      to: goal,
      start: performance.now(),
      duration: Math.max(1, motion.matches ? 1 : seconds * 1000),
      lift: Math.max(0, Math.min(13000000, travel * 135000) - Math.max(h, goal.h)),
    };
    redraw();
  }
  function changed() {
    flight = null;
    autoFit = false;
    updateCamera();
    onMove(null);
    redraw();
  }
  function rotateLocal(degrees, elevation=0, continuous=false) {
    if (angled) {
      bearing = wrap(bearing - degrees);
      pitch = clamp(pitch + elevation,-1,1);
      clearTimeout(settleTimer);
      rotating = continuous && !motion.matches;
      if (rotating) settleTimer = setTimeout(() => { rotating = false; redraw(); }, 105);
    } else {
      roll = wrap(roll + degrees);
    }
  }
  function resetAngles() {
    clearTimeout(settleTimer);
    rotating = false;
    tiltTravel = 0;
    bearing = 0;
    pitch = 0;
    roll = 0;
  }
  function moveSurface(dx,dy) {
    const a = angle()*rad;
    const east = -dx*Math.cos(a) - dy*vertical*Math.sin(a);
    const north = dy*vertical*Math.cos(a) - dx*Math.sin(a);
    const point = geod.Direct(lat,lon,Math.atan2(east,north)/rad,Math.hypot(east,north)*h/focal);
    lat = point.lat2;
    lon = point.lon2;
  }
  function translate(dx,dy) {
    if (globeVisible() || activeSheet?.cut) shift = {x:shift.x+dx, y:shift.y+dy};
    else moveSurface(dx,dy);
  }
  function drag(from,to,action) {
    const dx = to.x-from.x, dy = to.y-from.y;
    if (action === 'pan') {
      translate(dx,dy);
    } else if (globeVisible()) {
      const target = {x:from.x+dx*controls.rotation, y:from.y+dy*controls.rotation};
      ({lat,lon,roll} = orbit(camera,from,target,h/focal));
    } else {
      const step = rotationStep(dx,dy,tiltTravel,width,height,controls.rotation);
      tiltTravel = step.remainder;
      rotateLocal(step.degrees,step.elevation,true);
    }
    changed();
  }
  function gesture(from,to,ratio,twist) {
    const next = clamp(h*ratio,minimum(),MAX_HEIGHT);
    if (activeSheet?.cut) {
      shift = zoomOffset(shift, relative(from), relative(to), h/next);
      rotateLocal(twist,0,true);
    } else if (globeVisible()) {
      const scale = Math.sqrt(h*(2*radius+h)/(next*(2*radius+next)));
      const c = scale*Math.cos(twist*rad), s = scale*Math.sin(twist*rad);
      const dx = camera.x-from.x, dy = camera.y-from.y;
      shift = {x:to.x-width/2+c*dx-s*dy, y:to.y-height/2+s*dx+c*dy};
      roll = wrap(roll+twist);
    } else {
      const a=relative(from), b=relative(to);
      moveSurface(b.x*next/h-a.x,b.y*next/h-a.y);
      rotateLocal(twist,0,true);
    }
    h = next;
    changed();
  }
  function relative(point) {
    return {x:point.x-width/2,y:point.y-height/2};
  }
  function zoomAt(next, point) {
    if (next === h) return;
    const p = relative(point);
    if (activeSheet?.cut) {
      shift = zoomOffset(shift,p,p,h/next);
    } else if (h < 6500) {
      moveSurface(p.x*(next/h-1),p.y*(next/h-1));
    } else {
      // Reproject on the ellipsoid in both directions. A ray can miss the
      // shrinking globe near its limb, in which case keep the current centre.
      const anchor = pick(point.x,point.y);
      h = next;
      if (anchor) {
        for (let i=0;i<3;i++) {
          updateCamera();
          const underneath = pick(point.x,point.y);
          if (!underneath) break;
          const dLat = anchor.lat-underneath.lat, dLon = wrap(anchor.lon-underneath.lon);
          if (Math.abs(dLat)+Math.abs(dLon)<1e-9) break;
          lat = clamp(lat+dLat,-90,90);
          lon = wrap(lon+dLon);
        }
      }
    }
    h = next;
  }
  function zoom(factor,point=null) {
    if (!camera || factor===1) return;
    flight = null;
    autoFit = false;
    // A reversal should brake immediately even if a wheel burst is queued.
    const prior = zooming && (zooming.target-h)*(factor-1)>0 ? zooming.target : h;
    zooming = {
      target: clamp(prior*factor,minimum(),MAX_HEIGHT),
      point: point || {x:width/2,y:height/2},
      last: zooming?.last ?? performance.now(),
    };
    onMove(null);
    redraw();
  }
  bindGlobeInput(canvas,{
    start:() => { stopMotion(); tiltTravel=0; },
    drag, gesture,
    hover:p => onMove(p ? pick(p.x,p.y) : null),
    click:p => onClick(pick(p.x,p.y)),
  });
  canvas.parentElement.parentElement.addEventListener('wheel',e=>{
    e.preventDefault();
    zoom(wheelFactor(e.deltaY,e.deltaMode,height,controls.zoom),{x:e.clientX,y:e.clientY});
  }, {passive:false});
  resize();
  return {
    geod,
    position,
    project,
    pick,
    flyTo,
    redraw,
    resize,
    center: () => activeSheet?.cut ? pick(width/2,height/2) ?? {lat,lon} : {lat,lon},
    screenCenter: () => ({x:camera.x,y:camera.y}),
    turnInfo: () => turnInfo,
    heading,
    nudge(dx,dy,degrees=0) {
      if (!camera) return;
      if (globeVisible() && (dx || dy)) {
        // Keyboard travel follows the surface even when the disc is at its
        // screen limit. Cap angular speed when zoomed far out into space.
        const scale = Math.min(1, radius * focal / (h * Math.min(width,height)));
        const to = {x:camera.x+dx*scale, y:camera.y+dy*scale};
        ({lat,lon,roll} = orbit(camera,camera,to,h/focal));
      } else if (dx || dy) translate(dx,dy);
      if (degrees) rotateLocal(degrees,0,true);
      changed();
    },
    setControls({rotation,zoom}) {
      controls.rotation=rotation;
      controls.zoom=zoom;
    },
    turn(degrees) {
      if (degrees) rotateLocal(degrees);
      else resetAngles();
      changed();
    },
    tilt(direction) {
      if (!turnInfo) return;
      rotateLocal(0,direction);
      changed();
    },
    site: () => activeSite,
    cut: () => activeSheet?.cut,
    sloped: () => angled,
    showEvidence: (value) => { evidence = value; redraw(); },
    setView: (view) => { stopMotion(); preferred = view; resetAngles(); redraw(); },
    visit: (site, view = 'slope', fit = false, stop = site.stops?.[0]) => {
      preferred = view;
      resetAngles();
      section = !fit && stop ? stop : null;
      const span = fit && view === 'slope' && site.overview?.span;
      const distance = span ? focal*Math.max(span[0]/width,span[1]/height) :
        fit ? (site.fitHeights?.[view] ?? (view === 'slope' ? 68 : 84)) : (stop?.height ?? site.approachHeight ?? 22);
      const detail = section?.cut && view==='slope';
      const range = detail ? cutFit(stop.side,width,height,focal) : distance;
      flyTo({ ...siteFocus(site,fit?view:null,stop,view), height:range },
        activeSite?.id === site.id ? .32 : 1.25, detail ? cutMinimum(stop.side) : lowLimit);
    },
    recenter() {
      stopMotion();
      shift = {x:0,y:0};
      resetAngles();
      changed();
    },
    height: altitude,
    magnification: () => altitude()/h,
    canZoomIn: () => h > minimum() + 1e-6,
    home: () => {
      section = null;
      bearing = pitch = 0;
      preferred = 'plan';
      flyTo({ ...HOME, height: fitHeight() });
      autoFit = true;
    },
    zoom,
    fitSegment: (a, b) => flyTo(routeView(geod, a, b, fovy, width / height)),
    setLayer: (mode) => {
      gray = mode === 'gray';
      redraw();
    },
    cameraBounds: () => {
      const extent = Math.min(90, (2.5 * h) / WGS84.a / rad);
      const span = Math.min(
        180,
        (extent * Math.max(1, width / height)) / Math.max(0.01, Math.cos(lat * rad)),
      );
      return {
        west: lon - span,
        east: lon + span,
        north: Math.min(90, lat + extent),
        south: Math.max(-90, lat - extent),
      };
    },
  };
}
