import { engines, marbleURL } from './config.js';
import { WGS84, HOME, MIN_HEIGHT, MAX_HEIGHT, viewHeight, clamp, routeView } from './geo.js';

const host = document.documentElement.dataset.host;
async function loadScript(spec) {
  const urls =
    host === 'pages'
      ? ['https://cdn.jsdelivr.net/npm/', 'https://unpkg.com/'].map(
          (url) => url + spec.module + '@' + spec.version + '/' + spec.entry,
        )
      : ['./vendor/' + spec.file];
  for (const url of urls) {
    try {
      const base = new URL('.', new URL(url, location.href)).href;
      if (spec.module === 'cesium') window.CESIUM_BASE_URL = base;
      await new Promise((resolve, reject) => {
        const s = document.createElement('script');
        s.src = url;
        s.integrity = spec.integrity;
        s.crossOrigin = 'anonymous';
        s.onload = resolve;
        s.onerror = reject;
        document.head.append(s);
      });
      if (spec.module === 'cesium') {
        const css = document.createElement('link');
        css.rel = 'stylesheet';
        css.href = base + 'Widgets/widgets.css';
        document.head.prepend(css);
      }
      return;
    } catch {
      /* Try the other pinned source. */
    }
  }
  throw Error('지구 지도 라이브러리를 불러오지 못했습니다. 네트워크를 확인해 주세요.');
}

export async function createGlobe(ui) {
  const { notify, paint, onClick, onMove, onLayer } = ui;
  await Promise.all(engines.map(loadScript));
  const C = window.Cesium;
  const ellipsoid = C.Ellipsoid.WGS84;
  if (ellipsoid.maximumRadius !== WGS84.a || Math.abs(ellipsoid.minimumRadius - WGS84.b) > 0.00001)
    throw Error('WGS84 타원체의 크기를 확인할 수 없습니다.');
  if (!window.WebGL2RenderingContext)
    throw Error(
      '이 지도는 WebGL 2가 필요합니다. 하드웨어 가속이 켜진 Edge 또는 Chrome에서 열어 주세요.',
    );
  const widget = new C.CesiumWidget('map', {
    baseLayer: false,
    skyBox: false,
    skyAtmosphere: false,
    scene3DOnly: true,
    ellipsoid,
    terrainProvider: new C.EllipsoidTerrainProvider({ ellipsoid }),
    creditContainer: 'cesium-credit',
    creditViewport: document.body,
    contextOptions: { webgl: { alpha: true, antialias: true } },
    requestRenderMode: true,
    maximumRenderTimeChange: Infinity,
    showRenderLoopErrors: false,
    msaaSamples: 2,
  });
  const { scene, camera, canvas, imageryLayers: layers } = widget;
  const { toDegrees: deg, toRadians: rad } = C.Math;
  const globe = scene.globe;
  scene.backgroundColor = C.Color.TRANSPARENT;
  globe.baseColor = C.Color.fromCssColorString('#0d3454');
  globe.enableLighting = false;
  globe.showGroundAtmosphere = false;
  // Stylized limb scattering in eye space. Fade out before the street map takes over.
  // This only affects the globe's color, never its geometry or coordinate picking.
  globe.material = new C.Material({
    fabric: {
      type: 'EarthLimb',
      uniforms: { strength: 1 },
      source: `
      czm_material czm_getMaterial(czm_materialInput surface) {
        czm_material m = czm_getDefaultMaterial(surface);
        vec3 n = normalize(-surface.positionToEyeEC - czm_view[3].xyz);
        vec3 v = normalize(surface.positionToEyeEC);
        float rim = pow(1.0 - clamp(dot(n,v),0.0,1.0),2.25);
        float light = dot(n,normalize(vec3(-0.55,0.64,0.61)));
        float dusk = 0.60 * (1.0 - smoothstep(-0.66,0.48,light));
        float haze = (0.095 + 0.78 * rim) * (1.0 - 0.56*dusk);
        vec3 air = mix(vec3(0.07,0.40,0.83),vec3(0.35,0.77,1.0),rim);
        m.diffuse = mix(vec3(0.002,0.014,0.052),air,haze/(dusk+haze));
        m.alpha = strength * min(0.92,dusk+haze);
        return m;
      }
    `,
    },
  });
  const aura = document.getElementById('aura');
  function lighting() {
    const distance = C.Cartesian3.magnitude(camera.positionWC);
    const strength = street ? 0 : clamp((height() - 3200000) / 5500000, 0, 1);
    globe.material.uniforms.strength = strength;
    aura.hidden = strength === 0;
    if (!strength) return;
    const origin = C.SceneTransforms.worldToWindowCoordinates(scene, C.Cartesian3.ZERO);
    if (!origin) return;
    const radius =
      (((canvas.clientHeight * 0.5) / Math.tan(camera.frustum.fovy * 0.5)) * WGS84.a) /
      Math.sqrt(distance * distance - WGS84.a * WGS84.a);
    aura.style.left = origin.x + 'px';
    aura.style.top = origin.y + 'px';
    aura.style.width = radius * 2.5 + 'px';
    aura.style.opacity = strength;
  }
  scene.fog.enabled = false;
  const controller = scene.screenSpaceCameraController;
  controller.minimumZoomDistance = MIN_HEIGHT;
  controller.maximumZoomDistance = MAX_HEIGHT;
  controller.maximumTiltAngle = rad(82);
  controller.inertiaZoom = 0.62;
  controller.inertiaSpin = 0.84;
  globe.tileCacheSize = 180;
  canvas.setAttribute('aria-label', '3D 지구본');
  canvas.tabIndex = 0;
  let layerMode = 'auto',
    street = null,
    photoSource = 'nasa',
    failedUntil = 0;
  window.addEventListener('online', () => {
    failedUntil = 0;
    redraw();
  });
  window.addEventListener('offline', () => {
    notify('오프라인에서는 지구 영상만 표시됩니다.');
    redraw();
  });
  let autoStreet = false,
    ready = false;
  const redraw = () => scene.requestRender();
  const height = () => camera.positionCartographic.height;
  const position = (p) => C.Cartesian3.fromDegrees(p.lon, p.lat, 0, ellipsoid);
  const scratch = new C.Cartesian3();
  const normal = new C.Cartesian3();
  const pixel = new C.Cartesian2();
  // Screen pixels are CSS pixels. Check the ellipsoid tangent plane before projecting
  // so annotations on the opposite hemisphere never show through the Earth.
  function project(p, margin = 0) {
    const point = p.xyz || C.Cartesian3.fromDegrees(p.lon, p.lat, 0, ellipsoid, scratch);
    ellipsoid.geodeticSurfaceNormal(point, normal);
    const eye = camera.positionWC;
    const depth = C.Cartesian3.dot(normal, eye) - C.Cartesian3.dot(normal, point);
    if (depth <= margin * height()) return null;
    const result = C.SceneTransforms.worldToWindowCoordinates(scene, point, pixel);
    return result ? { x: result.x, y: result.y } : null;
  }
  function pick(x, y) {
    pixel.x = x;
    pixel.y = y;
    const xyz = camera.pickEllipsoid(pixel, ellipsoid, scratch);
    if (!xyz) return null;
    const pos = ellipsoid.cartesianToCartographic(xyz);
    return { lat: deg(pos.latitude), lon: deg(pos.longitude) };
  }
  function center() {
    return pick(canvas.clientWidth / 2, canvas.clientHeight / 2);
  }
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
  function flyTo(p, seconds = 1.35, heading = 0) {
    const h = clamp(p.height, MIN_HEIGHT, MAX_HEIGHT);
    camera.cancelFlight();
    // Use a surface-based north/up frame, including for high orbital views.
    const frame = C.Transforms.eastNorthUpToFixedFrame(position(p), ellipsoid);
    const vector = (x, y, z) =>
      C.Matrix4.multiplyByPointAsVector(frame, new C.Cartesian3(x, y, z), new C.Cartesian3());
    camera.flyTo({
      destination: C.Cartesian3.fromDegrees(p.lon, p.lat, h, ellipsoid),
      orientation: {
        direction: vector(0, 0, -1),
        up: vector(Math.sin(heading), Math.cos(heading), 0),
      },
      duration: motion.matches ? 0 : seconds,
      complete: redraw,
    });
    redraw();
  }
  function home(seconds = 1.35) {
    widget.resize();
    flyTo(
      { ...HOME, height: viewHeight(canvas.clientWidth, canvas.clientHeight, camera.frustum.fovy) },
      seconds,
    );
  }
  function zoom(factor, p = center()) {
    const target = p || {
      lon: deg(camera.positionCartographic.longitude),
      lat: deg(camera.positionCartographic.latitude),
    };
    flyTo({ ...target, height: height() * factor }, 0.36, camera.heading);
  }
  function north() {
    const p = center() || {
      lon: deg(camera.positionCartographic.longitude),
      lat: deg(camera.positionCartographic.latitude),
    };
    flyTo({ ...p, height: height() }, 0.62);
  }
  function fitSegment(a, b) {
    flyTo(
      routeView(geod, a, b, camera.frustum.fovy, canvas.clientWidth / canvas.clientHeight),
      1.5,
    );
  }
  function setLayer(mode) {
    layerMode = mode;
    failedUntil = 0;
    updateLayer();
    redraw();
  }
  function updateLayer() {
    if (!ready) return;
    if (height() < 3300000) autoStreet = true;
    if (height() > 3850000) autoStreet = false;
    const active = layerMode === 'street' || (layerMode === 'auto' && autoStreet);
    const shouldLoad = active && navigator.onLine && Date.now() >= failedUntil;
    if (shouldLoad && !street) {
      // Only visible tiles are requested. The browser manages its normal HTTP cache.
      const provider = new C.UrlTemplateImageryProvider({
        url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
        maximumLevel: 19,
        tilingScheme: new C.WebMercatorTilingScheme({ ellipsoid }),
      });
      let errors = 0;
      provider.errorEvent.addEventListener((e) => {
        e.retry = false;
        if (++errors !== 3 || street?.imageryProvider !== provider) return;
        failedUntil = Date.now() + 60000;
        notify('일반 지도를 불러오지 못해 지구 영상을 표시합니다.');
        updateLayer();
        redraw();
      });
      street = layers.addImageryProvider(provider);
      street.saturation = 0.82;
      street.brightness = 0.96;
      onLayer(true, photoSource);
    } else if (!shouldLoad && street) {
      layers.remove(street);
      street = null;
      onLayer(false, photoSource);
    }
  }
  async function loadSurface() {
    let provider;
    try {
      if (host === 'natural' || scene.maximumTextureSize < 5400) throw Error('Use tiled earth');
      provider = await C.SingleTileImageryProvider.fromUrl(
        host === 'local' ? './blue-marble.jpg' : marbleURL,
        { ellipsoid },
      );
    } catch {
      photoSource = 'natural';
      provider = await C.TileMapServiceImageryProvider.fromUrl(
        C.buildModuleUrl('Assets/Textures/NaturalEarthII'),
        { ellipsoid },
      );
    }
    const photo = layers.addImageryProvider(provider, 0);
    photo.brightness = 1.1;
    photo.contrast = 1.02;
    photo.saturation = 1.05;
    ready = true;
    onLayer(false, photoSource);
    updateLayer();
    redraw();
  }
  const input = widget.screenSpaceEventHandler;
  input.setInputAction(
    ({ position: p }) => onClick(pick(p.x, p.y)),
    C.ScreenSpaceEventType.LEFT_CLICK,
  );
  input.setInputAction(
    ({ endPosition: p }) => onMove(pick(p.x, p.y)),
    C.ScreenSpaceEventType.MOUSE_MOVE,
  );
  canvas.addEventListener('pointerleave', () => onMove(null));
  camera.moveStart.addEventListener(() => onMove(null));
  scene.preRender.addEventListener(() => {
    updateLayer();
    lighting();
  });
  scene.postRender.addEventListener(() => {
    if (!ready) return;

    paint();
  });
  scene.renderError.addEventListener((scene, error) => {
    console.error(error);
    ui.fail(Error('3D 지도를 그리는 중 문제가 발생했습니다. 브라우저를 새로 고침해 주세요.'));
  });
  const cameraBounds = () => {
    const rect = camera.computeViewRectangle(ellipsoid);
    if (!rect) return null;
    return {
      north: deg(rect.north),
      south: deg(rect.south),
      west: deg(rect.west),
      east: deg(rect.west + rect.width),
    };
  };
  const geod = window.geodesic.Geodesic.WGS84;
  home(0);
  await loadSurface();
  return {
    home,
    zoom,
    flyTo,
    fitSegment,
    north,
    project,
    position,
    pick,
    center,
    setLayer,
    redraw,
    height,
    cameraBounds,
    heading: () => camera.heading,
    geod,
    resize: () => {
      widget.resize();
      redraw();
    },
  };
}
