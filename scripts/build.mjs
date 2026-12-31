import { cp, mkdir, readFile, writeFile, copyFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { exhibits, thumbnail, still } from '../docs/globe/park.js';
import { sites } from '../docs/globe/sites.js';
import { turnFiles } from '../docs/globe/turns.js';
const root = resolve(import.meta.dirname, '..');
export const out = resolve(root, 'dist', 'explore');
export async function build() {
  if (sites.some(({id}) => !/^[a-z0-9][a-z0-9-]*$/.test(id))) throw Error('Invalid preview folder');
  await mkdir(out, { recursive: true });
  for (const path of [
    'guide.html',
    'guide.css',
    'guide.js',
    'llms.txt',
    'globe/app.js',
    'globe/engine.js',
    'globe/navigation.js',
    'globe/turns.js',
    'globe/turn-cameras.js',
    ...turnFiles(),
    'globe/sites.js',
    'globe/surface.js',
    'globe/geo.js',
    'globe/places.js',
    'globe/park.js',
    'globe/gallery.js',
    'globe/styles.css',
    'globe/earth.svg',
    'previews/world.jpg',
    'previews/korea.jpg',
    'globe/regions.js',
    'globe/registered.js',
    'globe/sections.js',
    ...sites.flatMap(({id,evidence})=>[
      'previews/'+id+'/card.webp',
      ...(evidence ? ['plan','slope'].map(view=>'previews/'+id+'/'+view+'-evidence.webp') : []),
    ]),
    ...sites.flatMap(site => (site.stops ?? []).filter(stop=>stop.cut).flatMap(stop=>{
      if (!/^[a-z0-9-]+$/.test(stop.id)) throw Error('Invalid section');
      const image='previews/'+site.id+'/cut-'+stop.id;
      return [image+'.webp',image+'-evidence.webp'];
    })),
    ...exhibits.flatMap(exhibit => [
      thumbnail(exhibit), ...exhibit.views.map((_, i) => still(exhibit, i)),
    ]),
    'previews/seoul-terrain.jpg',
    'previews/halla-terrain.jpg',
  ]) {
    await cp(resolve(root, 'docs', path), resolve(out, path));
  }
  // Include only the named image levels. Source files never enter this build.
  for (const [folder, level, columns] of [
    ['relief',1,8],['relief',2,24],
    ...sites.flatMap(({id})=>[[id,0,1],[id,1,1],[id,2,4]]),
  ]) {
    const relief = folder === 'relief';
    for (let x=0;x<columns;x++) for(let y=0;y<(relief?columns/2:columns);y++)
      for(const view of relief?['']:['plan-','slope-']){
        const file = 'previews/'+folder+'/'+view+level+'-'+x+'-'+y+(relief?'.jpg':'.webp');
        await cp(resolve(root,'docs',file),resolve(out,file));
      }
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
