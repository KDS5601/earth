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
const head = git('rev-parse','HEAD'), tree = git('rev-parse','HEAD^{tree}');
const chosen = ids.length ? ids : Object.keys(config.sites).filter(id =>
  (config.sites[id].revision ?? config.revision) === head);
if (!chosen.length) throw Error('Check the reviewed source revision.');
const catalog = JSON.parse(git('show','HEAD:catalog.json'));
mkdirSync(out);
const cameras = {};
for (const id of chosen) {
  const site = sites.find(s=>s.id===id);
  if (!site || !Object.hasOwn(config.sites,id)) throw Error('Unregistered site');
  const data=config.sites[id];
  if (head !== (data.revision ?? config.revision) || tree !== (data.tree ?? config.tree) ||
      (site.revision && head !== site.revision)) throw Error('Check source revision for '+id);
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
  if (data.revision) cameras[id].area.revision = head;
}
execFileSync(process.env.EARTH_PYTHON ?? 'python',
  ['-X','utf8',join(root,'scripts/turn-overview.py'),out],{stdio:'inherit'});
// Preserve other sites when baking a subset or a different source revision.
const previous = await import('../docs/globe/turn-cameras.js');
const combined = { ...previous.cameras, ...cameras };
writeFileSync(join(out,'turn-cameras.js'), '// Registered view sizes from bake-turns.mjs.\n' +
  "export const revision = '" + config.revision + "';\nexport const cameras = " + JSON.stringify(combined,null,2) + ';\n');
