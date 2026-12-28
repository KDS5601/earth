// Compare an isolated Earth Assets checkout with the last published model merge.
// This code never executes source-repository files or writes into the public tree.
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve, join, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { sites } from '../docs/globe/sites.js';

const root = resolve(import.meta.dirname, '..');
export const state = JSON.parse(readFileSync(join(root, 'scripts/preview-sources.json')));
const assets = resolve(process.env.EARTH_ASSET_DIR ?? join(root, '../earth-assets'));
const git = (...args) => execFileSync('git', args, { cwd: assets, encoding: 'utf8' }).trim();

export function imageDigest(dir, sections = []) {
  const hash = createHash('sha256');
  const names = readdirSync(dir).sort();
  const extra = new Set(sections.flatMap(id=>['cut-'+id+'.webp','cut-'+id+'-evidence.webp']));
  const regular = names.filter(n=>!extra.has(n));
  if (names.length !== 39 + extra.size || regular.length !== 39 ||
      regular.some(n => !/^(card|(plan|slope)-(evidence|[01]-0-0|2-[0-3]-[0-3]))\.webp$/.test(n)))
    throw Error('Check the two projections, thumbnail and all registered section and mask pairs.');
  for (const name of names) {
    hash.update(name);
    hash.update(readFileSync(join(dir, name)));
  }
  return hash.digest('hex');
}

export function pending(base, current, run = git) {
  if (![base, current].every(s => /^[a-f0-9]{40}$/.test(s))) throw Error('Expected full asset revisions.');
  if (base === current) return [];
  run('merge-base', '--is-ancestor', base, current);
  const commits = run('rev-list', '--reverse', '--first-parent', base + '..' + current);
  return commits.split('\n').filter(Boolean).map(revision => ({
    revision,
    paths: run('diff', '--no-renames', '--name-only', revision + '^1', revision, '--',
      'models', 'catalog.json', 'grids', 'src', 'model.schema.json').split('\n').filter(Boolean),
  })).filter(change => change.paths.length);
}

function bake(id, input, dest) {
  const region = state.regions[id];
  const site = sites.find(s => s.id === id);
  if (!region || !site || site.revision !== region.revision ||
      git('rev-parse', 'HEAD') !== region.revision || git('rev-parse', 'HEAD^{tree}') !== region.tree)
    throw Error('Check the region, source revision and verified tree.');
  const catalog = JSON.parse(git('show', 'HEAD:catalog.json'));
  for (const [model, version] of Object.entries(region.models))
    if (!catalog.items.some(entry => entry.id === model && entry.version === version))
      throw Error('Review the current version of ' + model);
  for (const [id, patch] of Object.entries(region.groundControls ?? {}))
    if (!catalog.items.some(entry => entry.id === id && entry.kind === 'terrain' && entry.version === patch.version))
      throw Error('Review the ground patch ' + id);
  if (createHash('sha256').update(readFileSync(input)).digest('hex') !== region.inputSha256)
    throw Error('The local selection differs from the reviewed geometry.');
  const output = resolve(dest);
  if (![resolve(root, '.cache'), resolve(root, 'exports')].some(p => output.startsWith(p + sep)))
    throw Error('Render to a fresh directory inside .cache or exports.');
  const sections = region.sections ? JSON.parse(readFileSync(join(root,'scripts',region.sections))) : [];
  const pixels = join(output,'images');
  execFileSync(process.env.EARTH_PYTHON ?? 'python', ['-X','utf8',join(root,'scripts/bake-region.py'),resolve(input),pixels], {
    input: JSON.stringify({ ...site, ...region, sections }),
    stdio: ['pipe','inherit','inherit'],
  });
  console.log(JSON.stringify({ region:id, revision:region.revision, imagesSha256:imageDigest(pixels,sections.map(row=>row[0])) }));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [command='status', id, input, dest] = process.argv.slice(2);
  if (command === 'status') {
    const head = git('rev-parse','HEAD');
    console.log(JSON.stringify({ from:state.assetsRevision, head, pending:pending(state.assetsRevision,head) }, null, 2));
  } else if (command === 'bake' && id && input && dest) bake(id,input,dest);
  else throw Error('Use preview:sync status or preview:sync bake REGION SELECTION NEW_DIRECTORY');
}
