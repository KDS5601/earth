// Offline preview pass. Only baked images are shipped to the browser.
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { gunzipSync } from 'node:zlib';
import jpeg from 'jpeg-js';
import { execFileSync } from 'node:child_process';
const root = resolve(import.meta.dirname, '..');
const assets = resolve(process.env.EARTH_ASSET_DIR || resolve(root, '../earth-assets'));
const dest = resolve(root, 'docs/previews');
await mkdir(dest, { recursive: true });
async function save(name, width, height, data) {
  const bytes = jpeg.encode({ width, height, data }, 92).data;
  await writeFile(resolve(dest, name + '.jpg'), bytes);
  console.log(name, width, height, bytes.length);
}
const palette = [
  [-11000, 8, 22, 39],
  [-5000, 15, 47, 76],
  [-2300, 24, 72, 108],
  [-400, 31, 104, 138],
  [-1, 52, 140, 154],
  [0, 123, 175, 126],
  [200, 94, 153, 100],
  [650, 125, 156, 91],
  [1400, 197, 178, 113],
  [2250, 204, 166, 119],
  [3300, 175, 136, 108],
  [4400, 198, 171, 147],
  [5700, 238, 240, 233],
  [8100, 255, 255, 255],
];
function tint(h, lat, shade, buf, k) {
  let i = 1;
  while (i < palette.length - 1 && h > palette[i][0]) i++;
  const a = palette[i - 1],
    b = palette[i],
    mix = Math.max(0, Math.min(1, (h - a[0]) / (b[0] - a[0])));
  const ice = h >= 0 ? Math.min(1, Math.max(0, (Math.abs(lat) - 66) / 14)) : 0;
  for (let c = 0; c < 3; c++) {
    const base = a[c + 1] + (b[c + 1] - a[c + 1]) * mix;
    buf[k + c] = Math.max(0, Math.min(255, Math.round(shade * (base + (240 - base) * ice))));
  }
  buf[k + 3] = 255;
}

// Bake height colour and oblique relief shading once from the generator's numerical source.
// The archive uses the same north-first row-delta layout as Earth Assets.
async function bake(name, w, h, rows, lat0, d) {
  const z = new Int16Array(w * h);
  for (let first = 0, i = 0; first < h; first += rows, i++) {
    const bytes = gunzipSync(await readFile(resolve(assets, 'grids', name + '-' + i + '.bin')));
    if (bytes.length !== 2 * w * Math.min(rows, h - first)) throw Error('Grid dimensions changed');
    let last = 0;
    for (let p = 0; p < bytes.length / 2; p++) {
      if (p % w === 0) last = 0;
      last += bytes.readInt16LE(p * 2);
      z[first * w + p] = last;
    }
  }
  const data = Buffer.alloc(w * h * 4);
  for (let y = 0; y < h; y++) {
    const lat = lat0 - y * d,
      dx = 111200 * d * Math.max(0.15, Math.cos((lat * Math.PI) / 180));
    for (let x = 0; x < w; x++) {
      const p = y * w + x;
      const west = x ? x - 1 : name === 'world' ? w - 1 : 0,
        east = x === w - 1 ? (name === 'world' ? 0 : x) : x + 1;
      const a = (z[y * w + east] - z[y * w + west]) / (2 * dx);
      const b = (z[Math.min(h - 1, y + 1) * w + x] - z[Math.max(0, y - 1) * w + x]) / (222400 * d);
      const dark = z[p] < 0 ? 0.65 : 1;
      const shade = 1 + dark * 0.38 * Math.tanh((a + b) * (name === 'world' ? 33 : 11));
      tint(z[p], lat, shade, data, 4 * p);
    }
  }
  await save(name, w, h, data);
}
await bake('world', 2160, 1081, 136, 90, 1 / 6);
await bake('korea', 600, 600, 300, 41 - 1 / 120, 1 / 60);

// Orthographic triangle rasterization of the generated GLBs. The camera and lighting
// are baked here. Vertices use the actual glTF metre scale with no vertical boost.
async function region(id) {
  const raw = await readFile(resolve(assets, 'out/glb/v1', id + '.glb'));
  const length = raw.readUInt32LE(12),
    doc = JSON.parse(raw.subarray(20, 20 + length).toString());
  const prim = doc.meshes[0].primitives[0];
  const view = (idx) => {
    const a = doc.accessors[idx],
      v = doc.bufferViews[a.bufferView];
    const offset = raw.byteOffset + 28 + length + (v.byteOffset || 0) + (a.byteOffset || 0);
    if (a.componentType === 5126) return new Float32Array(raw.buffer, offset, a.count * 3);
    return new Uint32Array(raw.buffer, offset, a.count);
  };
  const pos = view(prim.attributes.POSITION),
    colors = view(prim.attributes.COLOR_0),
    indices = view(prim.indices),
    normals = view(prim.attributes.NORMAL);
  const shade = (k) => 1 - 0.39 * Math.tanh(11 * normals[k * 3] + 6 * normals[k * 3 + 2]);
  const width = 1080,
    height = 720,
    buf = Buffer.alloc(width * height * 4);
  const projected = [],
    edge = -Infinity;
  const side = doc.nodes[0].extras.km * 1000;
  const scale = (0.65 * width) / side;
  const pixel = (x, y) => 4 * (y * width + x);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const k = pixel(x, y),
        g = 1 - Math.hypot(x - width * 0.5, y - height * 0.5) / width;
      buf[k] = 8 + g * 12;
      buf[k + 1] = 15 + g * 20;
      buf[k + 2] = 25 + g * 24;
      buf[k + 3] = 255;
    }
  for (let i = 0; i < pos.length; i += 3) {
    const x = pos[i],
      z = pos[i + 2],
      y = pos[i + 1],
      u = x * 0.8660254 - z * 0.5,
      v = x * 0.5 + z * 0.8660254;
    projected.push([
      width * 0.5 + scale * u,
      height * 0.49 + scale * (0.56 * v - 0.82849 * y),
      0.82849 * v + 0.56 * y,
    ]);
  }
  const depth = new Float32Array(width * height);
  depth.fill(edge);
  for (let i = 0; i < indices.length; i += 3) {
    const ia = indices[i],
      ib = indices[i + 1],
      ic = indices[i + 2];
    const a = projected[ia],
      b = projected[ib],
      c = projected[ic];
    const det = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1]);
    if (Math.abs(det) < 0.00001) continue;
    const la = shade(ia),
      lb = shade(ib),
      lc = shade(ic);
    for (
      let y = Math.max(0, Math.ceil(Math.min(a[1], b[1], c[1])));
      y <= Math.min(height - 1, Math.max(a[1], b[1], c[1]));
      y++
    ) {
      for (
        let x = Math.max(0, Math.ceil(Math.min(a[0], b[0], c[0])));
        x <= Math.min(width - 1, Math.max(a[0], b[0], c[0]));
        x++
      ) {
        const u = ((b[1] - c[1]) * (x - c[0]) + (c[0] - b[0]) * (y - c[1])) / det;
        const v = ((c[1] - a[1]) * (x - c[0]) + (a[0] - c[0]) * (y - c[1])) / det;
        const w = 1 - u - v;
        if (Math.min(u, v, w) < -1e-7) continue;
        const k = y * width + x,
          z = u * a[2] + v * b[2] + w * c[2];
        if (z < depth[k]) continue;
        depth[k] = z;
        const light = u * la + v * lb + w * lc;
        for (let j = 0; j < 3; j++) {
          const t = u * colors[ia * 3 + j] + v * colors[ib * 3 + j] + w * colors[ic * 3 + j];
          buf[k * 4 + j] = Math.min(
            255,
            Math.round(light * 255 * (1.055 * t ** (1 / 2.4) - 0.055)),
          );
        }
      }
    }
  }
  await save(id, width, height, buf);
}
await region('seoul-terrain');
await region('halla-terrain');

// Building previews are baked by the C# authoring tool. No model code enters docs.
if (process.argv.includes('--buildings')) {
  const next = execFileSync('dotnet', [
    'out/Earth.dll', 'preview', 'models/cn-cq-shibati-lantern-court.json', '-',
  ], { cwd: assets, maxBuffer: 4 * 1024 * 1024 });
  if (next.readUInt32BE(0) !== 0x89504e47 || next.readUInt32BE(16) !== 1280 || next.readUInt32BE(20) !== 896)
    throw Error('Unexpected scene preview format');
  await writeFile(resolve(dest, 'shibati.png'), next);
}
