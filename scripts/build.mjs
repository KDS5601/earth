import { cp, mkdir, readFile, writeFile, copyFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { marbleURL, marbleDigest, engines } from '../docs/globe/config.js';

const root = resolve(import.meta.dirname, '..');
export const out = resolve(root, 'dist');

async function earthTexture() {
  const cache = resolve(root, '.cache/blue-marble.jpg');
  const verify = (data) => createHash('sha256').update(data).digest('hex') === marbleDigest;
  let image = await readFile(cache).catch(() => null);
  if (!image || !verify(image)) {
    const response = await fetch(marbleURL, { signal: AbortSignal.timeout(25000) });
    if (!response.ok) throw new Error('NASA HTTP ' + response.status);
    image = Buffer.from(await response.arrayBuffer());
    if (!verify(image)) throw new Error('Unexpected Blue Marble file');
    await mkdir(resolve(root, '.cache'), { recursive: true });
    await writeFile(cache, image);
  }
  await copyFile(cache, resolve(out, 'blue-marble.jpg'));
}

// docs/ runs on Pages as-is. This variant also works without a CDN or an ion account.
export async function build() {
  await mkdir(out, { recursive: true });
  await cp(resolve(root, 'docs/globe'), resolve(out, 'globe'), { recursive: true });
  const vendor = resolve(out, 'vendor');
  await mkdir(vendor, { recursive: true });
  const cesium = resolve(root, 'node_modules/cesium/Build/Cesium');
  for (const dir of ['Widgets', 'ThirdParty', 'Workers', 'Assets']) {
    await cp(resolve(cesium, dir), resolve(vendor, dir), { recursive: true });
  }
  for (const spec of engines) {
    const code = await readFile(resolve(root, 'node_modules', spec.module, spec.entry));
    if ('sha384-' + createHash('sha384').update(code).digest('base64') !== spec.integrity)
      throw new Error('Unexpected library version for ' + spec.module);
    await writeFile(resolve(vendor, spec.file), code);
  }
  await copyFile(
    resolve(root, 'node_modules/cesium/LICENSE.md'),
    resolve(vendor, 'cesium-license.md'),
  );
  await copyFile(
    resolve(root, 'node_modules/geographiclib-geodesic/LICENSE.txt'),
    resolve(vendor, 'geographiclib-license.txt'),
  );
  await copyFile(resolve(root, 'LICENSE'), resolve(out, 'LICENSE.txt'));
  let localMarble = true;
  try {
    await earthTexture();
  } catch (err) {
    localMarble = false;
    console.warn('NASA image unavailable. Using bundled Natural Earth imagery.', err.message);
  }
  const html = await readFile(resolve(root, 'docs/index.html'), 'utf8');
  await writeFile(
    resolve(out, 'index.html'),
    html.replace('data-host="pages"', 'data-host="' + (localMarble ? 'local' : 'natural') + '"'),
  );
  console.log('Built Earth in ' + out);
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await build();
