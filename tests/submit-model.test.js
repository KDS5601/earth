import test from 'node:test';
import assert from 'node:assert/strict';
import { publish, register } from '../scripts/maintainer-pr.mjs';

const upstream = 'KDS5601/earth-assets';
const user = { login: 'person', id: 42 };
const plan = { base: 'baseline', tree: 'model-tree', branch: 'earth/court-v2-revision',
  title: 'Update court', body: 'Validation complete.' };

test('registration prepares the catalog for one recipe and preserves other entries', () => {
  const catalog = { code: 'https://github.com/' + upstream, items: [{id: 'other'}] };
  const candidate = { id: 'court', version: 1, title: 'Court', lat: 30, lon: 120, unit: 'm', kind: 'building' };
  assert.equal(register(catalog, candidate), 'models/court.json');
  assert.equal(catalog.items[1].recipe, 'https://raw.githubusercontent.com/KDS5601/earth-assets/main/models/court.json');
  assert.throws(() => register(catalog, candidate), /version/);
  assert.throws(() => register(catalog, {...candidate, id: 'test/invalid'}), /ID/);
  register(catalog, {...candidate, version: 2});
  assert.deepEqual(catalog.items.map(row => row.id), ['other', 'court']);
  assert.equal(catalog.items[1].version, 2);
});

// Fixed fake service. No GitHub account, network, git push or public PR is used.
function service(actor = user, options = {}) {
  const repo = actor.login + '/earth-assets';
  const parent = { full_name: upstream };
  const branchPath = '/git/ref/heads/' + plan.branch;
  const log = [];
  let fork = options.fork;
  let pr;
  let pushed = false;
  let readyIn = 0;
  function api(path, input) {
    if (path === 'repos/' + upstream + '/git/ref/heads/main')
      return {object:{sha: options.main || plan.base}};
    if (path === 'repos/' + repo) return readyIn-- > 0 ? null : fork;
    if (path === 'repos/' + upstream + '/forks') {
      assert.equal(input.default_branch_only, true);
      log.push('fork');
      readyIn = 1;
      fork = { name: 'earth-assets', owner: actor, full_name: repo, fork: true, parent, permissions: {push:true} };
      return fork;
    }
    if (path === 'repos/' + repo + '/git/ref/heads/main') return {object:{sha: 'older'}};
    if (path === 'repos/' + repo + branchPath) return (pushed || options.occupied) ? {object:{sha:'tip'}} : null;
    if (path === 'repos/' + repo + '/git/commits/tip')
      return {tree:{sha: options.occupied ? 'unrelated' : plan.tree},parents:[{sha:plan.base}]};
    if (path.startsWith('repos/' + upstream + '/pulls?')) {
      const url = new URL(path, 'https://example.invalid/');
      assert.equal(url.searchParams.get('head'), actor.login + ':' + plan.branch);
      return pr ? [pr] : [];
    }
    if (path === 'repos/' + upstream + '/pulls') {
      assert.equal(input.base,'main');
      assert.equal(input.head, actor.login + ':' + plan.branch);
      log.push('PR');
      pr = {
        number: 12, state: 'open', user: actor, html_url: 'https://github.com/' + upstream + '/pull/12',
        base: {repo: parent, ref: 'main', sha: plan.base},
        head: {repo: {full_name: repo}, ref: plan.branch, sha: options.mismatch ? 'wrong' : 'tip'},
      };
      return pr;
    }
    if (path === 'repos/' + upstream + '/pulls/12') { log.push('verify'); return pr; }
    assert.fail('Unexpected request '+path);
  }
  function push(dest, branch) {
    assert.equal(dest,repo);
    assert.equal(branch,plan.branch);
    log.push('push');
    pushed=true;
  }
  return {api, push, wait:async()=>{}, log};
}

test('first contribution creates the fork, waits for it, pushes and verifies the PR', async () => {
  const io = service();
  const first = await publish(plan,user,io);
  assert.deepEqual(io.log,['fork','push','PR','verify']);
  assert.equal(first.url,'https://github.com/KDS5601/earth-assets/pull/12');
  const second = await publish(plan,user,io);
  assert.equal(second.reused,true);
  assert.deepEqual(io.log,['fork','push','PR','verify','verify']);
});

test('owner uses a topic branch and never forks their own repository', async () => {
  const owner = {login: 'KDS5601'};
  const io = service(owner);
  await publish(plan,owner,io);
  assert.deepEqual(io.log,['push','PR','verify']);
});

test('stale main, unrelated repository and occupied branch cannot be overwritten', async () => {
  const stale = service(user,{main:'newer'});
  await assert.rejects(publish(plan,user,stale),/Upstream changed/);
  assert.deepEqual(stale.log,[]);
  const unrelated = service(user,{fork:{owner:user,full_name:'person/earth-assets',permissions:{push:true},fork:false}});
  await assert.rejects(publish(plan,user,unrelated),/verified writable/);
  assert.deepEqual(unrelated.log,[]);
  const occupied = service(user,{occupied:true});
  await assert.rejects(publish(plan,user,occupied),/Unexpected remote changes/);
  assert.deepEqual(occupied.log,['fork']);
});

test('a mismatched remote PR is never reported as verified', async () => {
  const io = service(user,{mismatch:true});
  await assert.rejects(publish(plan,user,io),/PR verification incomplete/);
});
