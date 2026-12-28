import { frameFor, siteAt, siteFocus, sheetFor, wrap } from './sites.js?v=regions2';
import { tileShader, createPages } from './surface.js?v=regions2';
import { WGS84, HOME, MIN_HEIGHT, MAX_HEIGHT, viewHeight, clamp, routeView } from './geo.js?v=surface1';

const rad = Math.PI / 180,
  radius = WGS84.a,
  k = (radius / WGS84.b) ** 2;

export const lowLimit = MIN_HEIGHT;
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (lat, lon) => [
  Math.cos(lat * rad) * Math.cos(lon * rad),
  Math.sin(lat * rad),
  -Math.cos(lat * rad) * Math.sin(lon * rad),
];
function position(p) {
  const d = unit(p.lat, p.lon),
    r = 1 / Math.sqrt(1 - (1 - 1 / k) * d[1] * d[1]);
  return [d[0] * r, (d[1] * r) / k, d[2] * r];
}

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
uniform vec2 span;
uniform sampler2D planet, detail;
uniform float rimStrength, gray;
${tileShader}
out vec4 color;
const float PI=3.141592653589793;
const vec3 K=vec3(1.0,1.006739497,1.0);
void main(){
  vec3 d=normal*-1.0+east*st.x*span.x+north*st.y*span.y;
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
  albedo=localSurface(albedo,st);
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
  return (eye, normal, east, north, sx, sy, rim, gray, state) => {
    applyPages(state);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clear(gl.COLOR_BUFFER_BIT);
    for (const [key, value] of Object.entries({ eye, normal, east, north }))
      gl.uniform3fv(u(key), value);
    gl.uniform2f(u('span'), sx, sy);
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
  let east,
    north,
    eye,
    normal,
    focal,
    fovy,
    gray = false,
    evidence = false,
    activeSite = null,
    activeSheet = null,
    section = null,
    preferred = 'plan',
    angled = false,
    vertical = 1;
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  let autoFit = true;
  function redraw() {
    if (!raf) raf = requestAnimationFrame(render);
  }
  function render(time) {
    raf = 0;
    if (flight) {
      const t = clamp((time - flight.start) / flight.duration, 0, 1),
        s = t * t * (3 - 2 * t),
        a = flight.from,
        b = flight.to;
      // Finish the geographic travel before diving through local scales.
      const pan = b.h < 1000 && a.h > 10000 ? 1 - (1-s)**4 : s;
      lat = a.lat + (b.lat - a.lat) * pan;
      lon = wrap(a.lon + wrap(b.lon - a.lon) * pan);
      h =
        Math.exp(Math.log(a.h) * (1 - s) + Math.log(b.h) * s) + flight.lift * Math.sin(s * Math.PI);
      if (t >= 1) {
        flight = null;
        h = b.h;
      } else redraw();
    }
    normal = unit(lat, lon);
    east = unit(0, lon + 90);
    north = unit(lat + 90, lon);
    const groundWidth = h * width / focal;
    const groundHeight = h * height / focal;
    const site = h < 6500 ? siteAt({lat,lon}, Math.hypot(groundWidth,groundHeight),true) : null;
    angled = Boolean(site && h < 450 && preferred === 'slope');
    const sheet = angled && section && h <= Math.max(50,section.height*2)
      ? sheetFor(site,section) : site;
    const frame = sheet ? frameFor(sheet,lat,lon,angled,groundWidth,groundHeight) : null;
    activeSheet = frame?.site || null;
    activeSite = frame ? site : null;
    vertical = angled ? 1 / Math.cos(sheet.tilt * rad) : 1;
    if (angled) {
      const a = sheet.yaw * rad, c = Math.cos(a), s = Math.sin(a);
      const e = east;
      east = e.map((v,i)=>c*v+s*north[i]);
      north = north.map((v,i)=>c*v-s*e[i]);
    }
    eye = position({ lat, lon }).map((v, i) => v + (normal[i] * h) / radius);
    const rim = clamp((h - 3100000) / 6100000, 0, 1);
    aura.hidden = !rim;
    if (rim) {
      aura.style.left = '50%';
      aura.style.top = '50%';
      aura.style.width = (focal * radius * 2.5) / Math.sqrt(h * (2 * radius + h)) + 'px';
      aura.style.opacity = rim;
    }
    show(eye, normal, east, north, width / (2 * focal), vertical * height / (2 * focal), rim, gray,
      {lat,lon,h,width:groundWidth,height:groundHeight*Math.abs(vertical),screenWidth:canvas.width,frame,evidence});
    paint();
  }
  function fitHeight() {
    return viewHeight(width, height, fovy);
  }
  function resize() {
    width = canvas.parentElement.clientWidth || innerWidth;
    height = canvas.parentElement.clientHeight || innerHeight;
    fovy = 2 * Math.atan(Math.tan(24 * rad) * Math.max(1, height / width));
    focal = (height * 0.5) / Math.tan(fovy / 2);
    const dpi = Math.min(devicePixelRatio || 1, 2);
    canvas.width = width * dpi;
    canvas.height = height * dpi;
    if (autoFit) h = fitHeight();
    redraw();
  }
  function project(p, margin = 0) {
    if (!eye) return null;
    const world = p.xyz || position(p),
      delta = world.map((v, i) => v - eye[i]);
    if (-dot(unit(p.lat, p.lon), delta) <= (h / radius) * margin) return null;
    const z = -dot(delta, normal);
    return {
      x: width / 2 + (focal * dot(east, delta)) / z,
      y: height / 2 - (focal * dot(north, delta)) / (z * vertical),
    };
  }
  function pick(x, y) {
    if (!eye) return null;
    const d = normal.map(
      (v, i) =>
        -v + (east[i] * (x - width * 0.5)) / focal + (vertical * north[i] * (height * 0.5 - y)) / focal,
    );
    const scaled = (a, b) => dot(a, b) + (k - 1) * a[1] * b[1];
    const a = scaled(d, d),
      b = scaled(d, eye),
      det = b * b - a * (scaled(eye, eye) - 1);
    if (det < 0) return null;
    const p = eye.map((v, i) => v + (d[i] * (-b - Math.sqrt(det))) / a);
    return {
      lat: Math.atan2(p[1] * k, Math.hypot(p[0], p[2])) / rad,
      lon: Math.atan2(-p[2], p[0]) / rad,
    };
  }
  function flyTo(p, seconds = 1.15) {
    autoFit = false;
    onMove(null);
    const goal = { lat: p.lat, lon: wrap(p.lon), h: clamp(p.height, lowLimit, MAX_HEIGHT) };
    const angle = Math.hypot(p.lat - lat, wrap(p.lon - lon) * Math.cos(lat * rad));
    flight = {
      from: { lat, lon, h },
      to: goal,
      start: performance.now(),
      duration: Math.max(1, motion.matches ? 1 : seconds * 1000),
      lift: Math.max(0, Math.min(13000000, angle * 135000) - Math.max(h, goal.h)),
    };
    redraw();
  }
  const pointers = new Map();
  let down = null,
    maybeClick = false,
    pinch = 0;
  const separation = () => {
    const [a, b] = pointers.values();
    return Math.hypot(a.x - b.x, a.y - b.y);
  };
  const xy = (e) => ({ x: e.clientX, y: e.clientY });
  canvas.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    canvas.setPointerCapture(e.pointerId);
    flight = null;
    down = xy(e);
    pointers.set(e.pointerId, down);
    maybeClick = pointers.size === 1;
    if (pointers.size === 2) pinch = separation();
  });
  canvas.addEventListener('pointermove', (e) => {
    const p = xy(e),
      a = pointers.get(e.pointerId);
    if (!a) {
      onMove(pick(p.x, p.y));
      return;
    }
    pointers.set(e.pointerId, p);
    if (Math.hypot(p.x - down.x, p.y - down.y) > 4) maybeClick = false;
    const speed = (2 * h * Math.tan(fovy / 2)) / height / WGS84.a / rad;
    if (pointers.size === 1) {
      const angle = angled && activeSheet ? activeSheet.yaw * rad : 0;
      const dx = p.x - a.x, dy = (p.y - a.y)*vertical;
      lon = wrap(lon - ((dx*Math.cos(angle) + dy*Math.sin(angle)) * speed) / Math.max(0.015, Math.cos(lat * rad)));
      lat = clamp(lat + (dy*Math.cos(angle)-dx*Math.sin(angle)) * speed, -90, 90);
    } else if (pointers.size === 2) {
      const next = separation();
      if (pinch > 1 && next > 1) h = clamp((h * pinch) / next, lowLimit, MAX_HEIGHT);
      pinch = next;
    }
    autoFit = false;
    onMove(null);
    redraw();
  });
  canvas.addEventListener('pointerup', (e) => {
    if (!pointers.delete(e.pointerId)) return;
    if (maybeClick) onClick(pick(e.clientX, e.clientY));
    maybeClick = false;
  });
  function cancel(e) {
    pointers.delete(e.pointerId);
    maybeClick = false;
  }
  canvas.addEventListener('pointercancel', cancel);
  canvas.addEventListener('lostpointercapture', cancel);
  canvas.addEventListener('pointerleave', () => onMove(null));
  canvas.parentElement.parentElement.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      flight = null;
      autoFit = false;
      let before = pick(e.clientX, e.clientY);
      if (h > 180 && h < 4500000) {
        const nearby = siteAt({lat,lon},h*1.2);
        const mark = nearby && project(nearby);
        if (mark && Math.hypot(e.clientX-mark.x,e.clientY-mark.y)<32) before = nearby;
      }
      const delta = e.deltaY * (e.deltaMode === 1 ? 18 : e.deltaMode === 2 ? height : 1);
      const next = clamp(h * Math.exp(clamp(delta * 0.002, -0.6, 0.6)), lowLimit, MAX_HEIGHT);
      if (before && next < h) {
        const weight = 1 - next / h;
        lat = clamp(lat + (before.lat - lat) * weight, -90, 90);
        lon = wrap(lon + wrap(before.lon - lon) * weight);
      }
      h = next;
      onMove(null);
      redraw();
    },
    { passive: false },
  );
  resize();
  return {
    geod,
    position,
    project,
    pick,
    flyTo,
    redraw,
    resize,
    center: () => ({ lat, lon }),
    site: () => activeSite,
    cut: () => activeSheet?.cut,
    sloped: () => angled,
    showEvidence: (value) => { evidence = value; redraw(); },
    setView: (view) => { preferred = view; redraw(); },
    visit: (site, view = 'slope', fit = false, stop = site.stops?.[0]) => {
      preferred = view;
      section = !fit && stop?.cut ? stop : null;
      const span = fit && view === 'slope' && site.overview?.span;
      const distance = span ? focal*Math.max(span[0]/width,span[1]/height) :
        fit ? (site.fitHeights?.[view] ?? (view === 'slope' ? 68 : 84)) : (stop?.height ?? site.approachHeight ?? 22);
      flyTo({ ...siteFocus(site,fit?view:null,stop,view), height:distance }, activeSite?.id === site.id ? .48 : 1.6);
    },
    height: () => h,
    home: () => {
      section = null;
      preferred = 'plan';
      flyTo({ ...HOME, height: fitHeight() });
      autoFit = true;
    },
    zoom: (factor) => flyTo({ lat, lon, height: h * factor }, 0.28),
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
