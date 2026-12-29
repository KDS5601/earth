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
    'globe/navigation.js',
    'globe/sites.js',
    'globe/park.js',
    'globe/gallery.js',
    'globe/surface.js',
    'globe/app.js',
    'globe/geo.js',
    'globe/places.js',
    'globe/styles.css',
  ];
  for (const path of files) {
    const source = await readFile(new URL('../docs/' + path, import.meta.url), 'utf8');
    // The only OSM links are static credits. No OSM tile or API calls.
    const content = path === 'index.html' ? source.replace(
      /<a id="(?:site|scene)-credit" href="https:\/\/www\.openstreetmap\.org\/copyright" target="_blank" rel="noopener noreferrer" hidden>© OpenStreetMap contributors<\/a>/g, ''
    ) : source;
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
  assert.doesNotMatch(html, /<dialog id="shibati"/);
  assert.match(html, /id="top-view"/);
  assert.match(html, /id="angle-view"/);
  assert.match(html, /id="scene-grid"/);
  assert.equal(regionCards(sites).find(card => card.place === '충칭 스바티').image, 'shibati/card.webp');
  const card = await readFile(new URL('../docs/previews/shibati/card.webp', import.meta.url));
  assert.equal(card.toString('ascii',8,12),'WEBP');
  assert.ok(card.length < 1024 * 1024);
});


import { sites, siteFocus, siteAt, frameFor, terrainTiles } from '../docs/globe/sites.js';
import { regionCards } from '../docs/globe/regions.js';
test('model pixels follow the WGS84 site on the same globe', () => {
  const site=sites[0];
  assert.equal(siteAt(site,1).id,'shibati');
  assert.equal(siteAt({lat:37,lon:127},1000),undefined);
  for(const view of ['plan','slope']){
    const origin=siteFocus(site,view);
    const frame=frameFor(site,origin.lat,origin.lon,view==='slope',52,52);
    close(frame.origin[0],.5,1e-7);
    close(frame.origin[1],.5,1e-7);
    close(Math.hypot(...frame.dx),.5);
    const zoom=frameFor(site,origin.lat,origin.lon,view==='slope',26,26);
    close(Math.hypot(...zoom.dx),.25);
    const next=frameFor(site,origin.lat+.00005,origin.lon,view==='slope',52,52);
    assert.notDeepEqual(frame.origin,next.origin);
  }
  assert.equal(frameFor(site,site.lat+1,site.lon,false,100,100),null);
  const wrapped=terrainTiles(0,179.99,450000,450000,24);
  assert.ok(wrapped.some(t=>t.x===0) && wrapped.some(t=>t.x===23));
  for(const lat of [-90,90]) assert.ok(terrainTiles(lat,0,1e5,1e5,24).every(t=>t.y>=0&&t.y<12));
});
test('all relief and site tiles exist with their required dimensions',async()=>{
  const asset = async path=>readFile(new URL('../docs/previews/'+path,import.meta.url));
  const jpeg=await import('jpeg-js');
  for (const level of [1,2]){
    const cols=level===1 ? 8:24;
    for(let x=0;x<cols;x++)for(let y=0;y<cols/2;y++){
      const data=await asset('relief/'+level+'-'+x+'-'+y+'.jpg');
      assert.equal(data.readUInt16BE(0),0xffd8);
      if(x===0 && y===0){
        const image=jpeg.default.decode(data);
        assert.equal(image.width,912);
        assert.equal(image.height,912);
      }
    }
  }
  for(const site of sites)for(const view of ['plan','slope'])for(const level of [0,1,2]){
    const n=level===2?4:1;
    for(let y=0;y<n;y++)for(let x=0;x<n;x++){
      const bytes=await asset(site.id+'/'+view+'-'+level+'-'+x+'-'+y+'.webp');
      assert.equal(bytes.toString('ascii',8,16),'WEBPVP8X');
      const width=bytes.readUIntLE(24,3)+1;
      assert.equal(width,[1024,2048,2064][level]);
      assert.equal(bytes.readUIntLE(27,3)+1,width);
      assert.equal(bytes[20]&0x0c,0);
    }
  }
});

test('evidence maps are co-registered with both views and contain no camera metadata', async () => {
  for (const site of sites.filter(site => site.evidence)) for (const view of ['plan','slope']) {
    const image = await readFile(new URL('../docs/previews/'+site.id+'/'+view+'-evidence.webp', import.meta.url));
    assert.equal(image.toString('ascii',8,16),'WEBPVP8X');
    assert.equal(image.readUIntLE(24,3)+1,2048);
    assert.equal(image.readUIntLE(27,3)+1,2048);
    assert.equal(image[20]&0x0c,0);
  }
  const html=await readFile(new URL('../docs/index.html',import.meta.url),'utf8');
  assert.match(html,/id="evidence-toggle"/);
  assert.match(html,/id="evidence-key"/);
  assert.doesNotMatch(html,/type="file"/i);
});
