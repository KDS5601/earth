import { cp, mkdir, readFile, writeFile, copyFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const root = resolve(import.meta.dirname, '..');
export const out = resolve(root, 'dist', 'explore');
export async function build() {
  await mkdir(out, { recursive: true });
  for (const path of [
    'globe/app.js',
    'globe/engine.js',
    'globe/geo.js',
    'globe/places.js',
    'globe/styles.css',
    'globe/earth.svg',
    'previews/world.jpg',
    'previews/korea.jpg',
    'previews/shibati.png',
    'previews/seoul-terrain.jpg',
    'previews/halla-terrain.jpg',
  ]) {
    await cp(resolve(root, 'docs', path), resolve(out, path));
  }
  await copyFile(
    resolve(root, 'node_modules/geographiclib-geodesic/geographiclib-geodesic.min.js'),
    resolve(out, 'geodesic.js'),
  );
  await copyFile(
    resolve(root, 'node_modules/geographiclib-geodesic/LICENSE.txt'),
    resolve(out, 'geodesic-license.txt'),
  );
  await copyFile(resolve(root, 'LICENSE'), resolve(out, 'LICENSE.txt'));
  const html = await readFile(resolve(root, 'docs/index.html'), 'utf8');
  const local = html.replace(
    'https://cdn.jsdelivr.net/npm/geographiclib-geodesic@2.2.0/geographiclib-geodesic.min.js',
    './geodesic.js',
  );
  if (local.includes('cdn.jsdelivr.net')) throw Error('Unexpected remote dependency');
  await writeFile(resolve(out, 'index.html'), local);
  console.log('Built explorer in ' + out);
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await build();
