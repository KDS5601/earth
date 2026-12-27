import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import lib from 'geographiclib-geodesic';
import {
  WGS84,
  geodesicPath,
  parseLatLon,
  surfaceDistance,
  viewHeight,
  scaleStep,
  measureLabel,
  routeView,
} from '../docs/globe/geo.js';
import { searchPlaces, places } from '../docs/globe/places.js';

const G = lib.Geodesic.WGS84;
const close = (x, y, tolerance = 1e-6) => assert.ok(Math.abs(x - y) < tolerance, x + ' != ' + y);

test('WGS84 axes use metre units', () => {
  close(WGS84.a, 6378137);
  close(WGS84.b, WGS84.a * (1 - 1 / WGS84.inverseFlattening));
});
test('explorer only requests static previews and contains no model delivery path', async () => {
  const files = [
    'index.html',
    'globe/engine.js',
    'globe/app.js',
    'globe/geo.js',
    'globe/places.js',
    'globe/styles.css',
  ];
  for (const path of files) {
    const content = await readFile(new URL('../docs/' + path, import.meta.url), 'utf8');
    assert.doesNotMatch(
      content,
      /\.glb|model\/gltf|\.blend|\.bin\b|\.dods|download|다운로드|구역 추출|api\.github|earth-assets|openstreetmap|Cesium|marbleURL|nasa\.gov|\.obj\b/i,
      path,
    );
  }
  for (const name of ['world', 'korea', 'seoul-terrain', 'halla-terrain']) {
    const img = await readFile(new URL('../docs/previews/' + name + '.jpg', import.meta.url));
    assert.equal(img.readUInt16BE(0), 0xffd8);
  }
});
test('geodesic is defined at the equator, meridian, poles and antimeridian', () => {
  const zero = { lat: 0, lon: 0 };
  close(surfaceDistance(G, zero, { lat: 0, lon: 1 }), (WGS84.a * Math.PI) / 180);
  close(surfaceDistance(G, zero, { lat: 1, lon: 0 }), 110574.388558, 1e-5);
  close(surfaceDistance(G, { lat: 0, lon: 179.9 }, { lat: 0, lon: -179.9 }), 22263.898159, 1e-5);
  close(surfaceDistance(G, { lat: 90, lon: 130 }, { lat: 90, lon: -60 }), 0);
  close(surfaceDistance(G, zero, { lat: 0, lon: 180 }), 20003931.458625, 1e-5);
  assert.equal(measureLabel(surfaceDistance(G, zero, { lat: 0, lon: 1 })), '111.319 km');
});
test('coordinates use latitude first and reject out-of-range data', () => {
  assert.deepEqual(parseLatLon(' 37.49227°, 127.00524° '), { lat: 37.49227, lon: 127.00524 });
  assert.deepEqual(parseLatLon('-90 180'), { lat: -90, lon: 180 });
  for (const input of ['1,', '0,181', '91 180', '1 2 3', 'N/A', '-91 1', '', '37, NaN'])
    assert.equal(parseLatLon(input), null);
});
test('presets, English aliases, geographic path and date-line midpoint', () => {
  for (const p of places)
    assert.ok(Math.abs(p.lat) <= 90 && Math.abs(p.lon) <= 180 && p.height > 0);
  assert.equal(searchPlaces('Supreme Court of Korea')[0].name, '대법원');
  assert.equal(searchPlaces('서울')[0].english, 'Seoul');
  assert.equal(searchPlaces('0, 0')[0].kind, 'point');
  const a = { lat: 0, lon: 179 },
    b = { lat: 0, lon: -179 };
  const pts = geodesicPath(G, a, b);
  close(
    pts.slice(1).reduce((sum, p, i) => sum + surfaceDistance(G, pts[i], p), 0),
    surfaceDistance(G, a, b),
  );
  close(Math.abs(routeView(G, a, b, 1, 1).lon), 180);
});
test('the initial camera fits the globe on landscape and portrait screens', () => {
  for (const [w, h] of [
    [1280, 720],
    [390, 844],
    [720, 720],
  ]) {
    const fovy = 2 * Math.atan(Math.tan(Math.PI / 6) * Math.min(1, h / w));
    const alt = viewHeight(w, h, fovy);
    const coverage = (h * Math.tan(Math.asin(WGS84.a / (alt + WGS84.a)))) / Math.tan(fovy / 2);
    assert.ok(coverage < Math.min(w, h) && coverage > Math.min(w, h) * 0.75);
  }
  assert.equal(scaleStep(135.2), 100);
  assert.equal(scaleStep(832000), 500000);
});
test('all markup controls and SVG icons referenced by the app exist', async () => {
  const read = (name) => readFile(new URL('../docs/' + name, import.meta.url), 'utf8');
  const [html, js] = await Promise.all([read('index.html'), read('globe/app.js')]);
  const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]);
  assert.equal(new Set(ids).size, ids.length);
  for (const [, key] of js.matchAll(/(?:\$|hide|icon)\('([^']+)'/g))
    assert.ok(ids.includes(key), key);
  for (const [, key] of html.matchAll(/href="#([^"]+)"/g)) assert.ok(ids.includes(key), key);
});

test('Shibati search and local preview only use pre-rendered pixels', async () => {
  for (const q of ['스바티', '十八梯', 'Shibati', '등롱 광장'])
    assert.equal(searchPlaces(q)[0].name, '충칭 스바티');
  const png = await readFile(new URL('../docs/previews/shibati.png', import.meta.url));
  assert.equal(png.readUInt32BE(0), 0x89504e47);
  assert.equal(png.readUInt32BE(16), 1280);
  assert.equal(png.readUInt32BE(20), 896);
  assert.ok(png.length < 1024 * 1024);
  const chunks = [];
  let offset = 8;
  while (offset < png.length) {
    chunks.push(png.toString('ascii', offset + 4, offset + 8));
    offset += png.readUInt32BE(offset) + 12;
  }
  assert.equal(offset, png.length);
  assert.deepEqual(chunks, ['IHDR', 'IDAT', 'IEND']);
  const html = await readFile(new URL('../docs/index.html', import.meta.url), 'utf8');
  assert.match(html, /id="shibati"/);
  assert.match(html, /src="\.\/previews\/shibati\.png" loading="lazy"/);
});
