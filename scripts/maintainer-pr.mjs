// Maintainer-only GitHub integration after independent review. Contributors use submit-model.mjs.
// Run in a trusted earth-assets checkout. A dry run performs no GitHub operations.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync, realpathSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname, resolve } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';

const upstream = 'KDS5601/earth-assets';
const name = 'earth-assets';
const apiRoot = 'repos/' + upstream;
const identity = 'https://github.com/' + upstream;

function check(condition, message) {
  if (!condition) throw new Error(message);
}

function command(cwd, program, args, input, allowMissing = false) {
  const r = spawnSync(program, args, {
    cwd, input, encoding: 'utf8', windowsHide: true, timeout: 240000,
    env: { ...process.env, GH_HOST: 'github.com', GH_PROMPT_DISABLED: '1', GIT_TERMINAL_PROMPT: '0' },
  });
  if (r.error) throw new Error(program + ' failed: ' + r.error.code);
  if (allowMissing && r.status !== 0 && /\(HTTP 404\)/.test(r.stderr)) return null;
  // Credentials and remote response bodies must not enter the report.
  if (r.status !== 0) {
    const issue = program === 'dotnet' || (program === 'git' && args[0] !== '-c')
      ? (r.stderr.trim() || r.stdout.trim()).slice(-300) : r.stderr.match(/HTTP \d{3}/)?.[0];
    throw new Error([program, args[0], 'failed', issue].filter(Boolean).join(' '));
  }
  return r.stdout.trim();
}

function github(apiPath, body, allowMissing = false) {
  const args = ['api', '--hostname', 'github.com', apiPath];
  if (body) args.push('--method', 'POST', '--input', '-');
  const data = command(process.cwd(), 'gh', args, body && JSON.stringify(body), allowMissing);
  return data === null ? null : JSON.parse(data);
}

export function register(catalog, model) {
  const { id, version, kind } = model;
  check(catalog.code === identity && Array.isArray(catalog.items), 'Expected the Earth Assets catalog.');
  check(typeof id === 'string' && /^[a-z0-9][a-z0-9-]{0,63}$/.test(id), 'Invalid model ID.');
  check(['building', 'terrain', 'road'].includes(kind), 'Unsupported contribution kind.');
  const current = catalog.items.find(item => item.id === id);
  check(Number.isSafeInteger(version) && version >= 1 && (!current ||
    (current.kind === kind && version > current.version)), 'Refresh the model and its version.');
  const path = 'models/' + id + '.json';
  const entry = {
    version, id, kind, title: model.title, title_en: model.title_en, unit: model.unit,
    lat: model.lat, lon: model.lon, km: model.km,
    recipe: 'https://raw.githubusercontent.com/' + upstream + '/main/' + path,
    path,
  };
  if (kind === 'terrain') entry.parameters = { lat: model.lat, lon: model.lon, km: model.km };
  if (current) catalog.items[catalog.items.indexOf(current)] = entry;
  else catalog.items.push(entry);
  return path;
}

// Only the two validated files enter a fresh, single-parent commit. The original
// index, working tree, remotes, account configuration and branches stay untouched.
function prepare(cwd, recipe, base, user) {
  const git = (...args) => command(cwd, 'git', args);
  const earth = (...args) => command(cwd, 'dotnet', ['out/Earth.dll', ...args]);
  git('checkout', '--quiet', '--detach', base);
  const catalog = JSON.parse(readFileSync(join(cwd, 'catalog.json'), 'utf8'));
  const model = JSON.parse(recipe);
  const file = register(catalog, model);
  const path = join(cwd, file);
  command(cwd, 'dotnet', ['build', 'src/Earth.csproj', '-c', 'Release', '-o', 'out', '--warnaserror', '--nologo']);
  // Preserve original bytes so duplicate JSON properties cannot be silently folded.
  writeFileSync(join(cwd, 'out', 'candidate.json'), recipe, { flag: 'wx' });
  const report = JSON.parse(earth('validate', 'out/candidate.json'));
  check(report.valid && report.id === model.id && report.version === model.version, 'Validation mismatch.');
  writeFileSync(path, recipe);
  writeFileSync(join(cwd, 'catalog.json'), JSON.stringify(catalog, null, 2) + '\n');
  git('add', '--', file, 'catalog.json');
  git('diff', '--cached', '--check');
  const title = 'Contribute ' + model.id + ' v' + model.version;
  git('-c', 'user.name=' + user.login, '-c', 'user.email=' + user.id + '+' + user.login + '@users.noreply.github.com',
    'commit', '--quiet', '-m', title);
  const paths = git('diff', '--name-only', base, 'HEAD').split('\n');
  check(paths.length === 2 && paths.includes(file) && paths.includes('catalog.json'), 'Unexpected outgoing files.');
  earth('check-pr', base);
  earth('test');
  const tree = git('rev-parse', 'HEAD^{tree}');
  const branch = 'earth/' + model.id + '-v' + model.version + '-' + tree.slice(0, 12);
  const body = [
    'Model `' + model.id + '` · version ' + model.version + ' · ' + model.kind,
    'Recipe and provenance: `' + file + '`',
    'Base: `' + base + '`',
    'Bounds in metres: `' + JSON.stringify(report.bounds) + '`',
    'Observation summary: `' + JSON.stringify(report.observations ?? {}) + '`',
    'Passed local validation, catalog comparison and model tests. Review evidence, rights and scope before merging.',
  ].join('\n\n');
  return { base, tree, branch, title, body, paths, sha: git('rev-parse', 'HEAD') };
}

export async function publish(plan, user, { api, push, wait = pause }) {
  const { base, tree, branch, title, body } = plan;
  const owner = user.login;
  const self = owner.toLowerCase() === upstream.split('/')[0].toLowerCase();
  let repo = self ? upstream : owner + '/' + name;
  const currentBase = () => api(apiRoot + '/git/ref/heads/main').object.sha;
  check(currentBase() === base, 'Upstream changed. Refresh main and revalidate.');
  if (!self) {
    let fork = api('repos/' + repo, undefined, true);
    if (!fork) {
      const created = api(apiRoot + '/forks', { default_branch_only: true });
      check(created.owner.login === owner && /^[A-Za-z0-9_.-]+$/.test(created.name), 'Unexpected fork owner or name.');
      repo = owner + '/' + created.name;
      for (let attempt = 0; attempt < 12; attempt++) {
        await wait(1500);
        fork = api('repos/' + repo, undefined, true);
        if (fork && api('repos/' + repo + '/git/ref/heads/main', undefined, true)) break;
        fork = null;
      }
    }
    check(fork && fork.owner.login === owner && fork.full_name === repo && fork.permissions?.push &&
      !fork.archived && fork.fork && [fork.parent?.full_name, fork.source?.full_name].includes(upstream),
      'No verified writable Earth Assets fork. Check GitHub permissions or retry after fork creation.');
  }

  const root = 'repos/' + repo;
  const ref = root + '/git/ref/heads/' + branch;
  let remote = api(ref, undefined, true);
  if (!remote) {
    push(repo, branch);
    remote = api(ref);
  }
  // A retry may have a different local commit timestamp. Compare the entire
  // committed tree and parent, not just a branch name or a title.
  const sha = remote.object.sha;
  const commit = api(root + '/git/commits/' + sha);
  check(commit.tree.sha === tree && commit.parents.length === 1 && commit.parents[0].sha === base,
    'Unexpected remote changes. Leave the branch intact for review.');
  const head = owner + ':' + branch;
  const pulls = apiRoot + '/pulls';
  const existing = api(pulls + '?base=main&state=all&head=' + encodeURIComponent(head));
  check(existing.length <= 1 && !existing.some(p => p.state !== 'open'), 'Previous PR closed. Do not reopen automatically.');
  check(currentBase() === base, 'Upstream changed. Revalidate before opening the PR.');
  const result = existing[0] ?? api(pulls, { title, body, head, base: 'main', maintainer_can_modify: false });
  const pr = api(pulls + '/' + result.number);
  check(pr.state === 'open' && pr.base.repo.full_name === upstream && pr.base.ref === 'main' &&
    pr.base.sha === base && pr.head.repo.full_name === repo && pr.head.ref === branch &&
    pr.head.sha === sha && pr.user.login === owner && pr.html_url === identity + '/pull/' + result.number,
    'PR verification incomplete. Inspect the existing proposal before retrying.');
  return { status: 'submitted', url: pr.html_url, branch, sha, reused: existing.length === 1 };
}

export async function submit(recipePath, live) {
  check(recipePath.endsWith('.json') && statSync(recipePath).size <= 100 * 1024 * 1024, 'Expected one Git-sized model JSON.');
  const recipe = readFileSync(recipePath, 'utf8');
  const root = command(process.cwd(), 'git', ['rev-parse', '--show-toplevel']);
  const base = command(root, 'git', ['rev-parse', 'HEAD']);
  const user = live ? github('user') : { login: 'dry-run', id: 0 };
  check(/^[A-Za-z0-9-]+$/.test(user.login) && Number.isSafeInteger(user.id), 'Verify your GitHub login.');
  if (live) {
    check(github(apiRoot + '/git/ref/heads/main').object.sha === base, 'Use the latest trusted upstream main checkout.');
    const model = JSON.parse(recipe);
    check(!/^example-/.test(model.id) && !/private local study|test geometry only/i.test(model.license),
      'Keep local studies and test fixtures private.');
  }
  const tempRoot = realpathSync(tmpdir());
  const temp = mkdtempSync(join(tempRoot, 'earth-submit-'));
  try {
    const cwd = join(temp, 'repo');
    command(temp, 'git', ['clone', '--quiet', '--shared', '--no-checkout', '--', root, cwd]);
    const plan = prepare(cwd, recipe, base, user);
    if (!live) return { status: 'validated', base, branch: plan.branch, paths: plan.paths };
    return await publish(plan, user, {
      api: github,
      push: (repo, branch) => command(cwd, 'git', ['-c', 'credential.helper=',
        '-c', 'credential.helper=!gh auth git-credential', 'push',
        'https://github.com/' + repo + '.git', 'HEAD:refs/heads/' + branch]),
    });
  } finally {
    check(dirname(realpathSync(temp)) === tempRoot && realpathSync(temp) === temp, 'Unexpected temporary directory.');
    rmSync(temp, { recursive: true, force: true });
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    const [file, mode, ...rest] = process.argv.slice(2);
    check(file && (!mode || mode === '--submit') && !rest.length, 'Usage: node maintainer-pr.mjs MODEL.json [--submit]');
    console.log(JSON.stringify(await submit(resolve(file), mode === '--submit')));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
