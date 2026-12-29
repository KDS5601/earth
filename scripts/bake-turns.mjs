// Offline only. The public output contains colour and coverage pixels, never geometry.
import { execFileSync } from 'node:child_process';
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { resolve, join, sep } from 'node:path';
import { sites } from '../docs/globe/sites.js';

const root = resolve(import.meta.dirname, '..');
const config = JSON.parse(readFileSync(join(root, 'scripts/turn-sources.json')));
const assets = resolve(process.env.EARTH_ASSET_DIR ?? join(root, '../earth-assets'));
const git = (...args) => execFileSync('git', args, { cwd: assets, encoding: 'utf8' }).trim();
const [source, target, ...ids] = process.argv.slice(2);
if (!source || !target) throw Error('Use node scripts/bake-turns.mjs PRIVATE_GLB_FOLDER NEW_OUTPUT [SITE ...]');
const out = resolve(target);
if (![join(root, '.cache'),join(root,'exports')].some(p=>out.startsWith(p+sep)))
  throw Error('Use a private output folder.');
if (git('rev-parse','HEAD') !== config.revision || git('rev-parse','HEAD^{tree}') !== config.tree)
  throw Error('Check the reviewed source revision.');
const catalog = JSON.parse(git('show','HEAD:catalog.json'));
mkdirSync(out);
const cameras = {};
for (const id of ids.length ? ids : Object.keys(config.sites)) {
  const site = sites.find(s=>s.id===id);
  if (!site || !Object.hasOwn(config.sites,id)) throw Error('Unregistered site');
  const data=config.sites[id];
  for (const [model,version] of Object.entries(data.models))
    if (!catalog.items.some(row=>row.id===model && row.version===version))
      throw Error('Check model version for '+model);
  const sections = site.stops?.some(s=>s.cut)
    ? JSON.parse(readFileSync(join(root,'scripts',id+'-sections.json'))) : [];
  execFileSync(process.env.EARTH_PYTHON ?? 'python', ['-X','utf8','-u',join(root,'scripts/bake-turns.py'),
    resolve(source,id+'.glb'),join(out,id)], {
    input: JSON.stringify({...site,...data,sections}),stdio:['pipe','inherit','inherit'],
  });
  cameras[id] = JSON.parse(readFileSync(join(out,id+'.json')));
}
execFileSync(process.env.EARTH_PYTHON ?? 'python',
  ['-X','utf8',join(root,'scripts/turn-overview.py'),out],{stdio:'inherit'});
if (Object.keys(cameras).length===Object.keys(config.sites).length)
  writeFileSync(join(out,'turn-cameras.js'), '// Registered view sizes from bake-turns.mjs.\n' +
    "export const revision = '" + config.revision + "';\nexport const cameras = " + JSON.stringify(cameras,null,2) + ';\n');
