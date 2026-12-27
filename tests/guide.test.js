import test from 'node:test';
import assert from 'node:assert/strict';
import { access, readFile } from 'node:fs/promises';

const docs = new URL('../docs/', import.meta.url);
const read = (file) => readFile(new URL(file, docs), 'utf8');
const [home, guide, script, instructions] = await Promise.all(
  ['index.html', 'guide.html', 'guide.js', 'llms.txt'].map(read),
);

test('the explorer and guide expose the same static AI entry point without WebGL', () => {
  assert.match(home, /<a [^>]*href="\.\/guide.html"/);
  for (const html of [home, guide]) {
    assert.match(html, /<link [^>]*rel="describedby"[^>]*href="\.\/llms\.txt"/);
  }
  const meta = JSON.parse(guide.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1]);
  assert.equal(meta.about['@type'], 'DataCatalog');
  assert.equal(meta.url, new URL('guide.html', meta.isPartOf.url).href);
  assert.ok(instructions.includes(meta.url));
  assert.ok(guide.replace('<wbr>', '').includes(new URL('llms.txt', meta.isPartOf.url).href));
  for (const file of ['catalog.json', 'AGENTS.md', 'model.schema.json', 'openapi.json', 'translate.openapi.json']) {
    const url = new URL(file, meta.about.url).href;
    assert.ok(guide.includes(url) && instructions.includes(url), file);
  }
});

test('guide controls reference local elements and portable Pages assets', async () => {
  const ids = [...guide.matchAll(/\bid="([^"]+)"/g)].map((match) => match[1]);
  assert.equal(ids.length, new Set(ids).size);
  for (const [, id] of guide.matchAll(/(?:href="#|aria-labelledby=")([^"]+)"/g))
    assert.ok(ids.includes(id), id);
  for (const [, names] of guide.matchAll(/aria-controls="([^"]+)"/g))
    for (const id of names.split(' ')) assert.ok(ids.includes(id), id);
  for (const [, id] of script.matchAll(/byId\('([^']+)'\)/g))
    assert.ok(ids.includes(id), id);
  for (const [, path] of guide.matchAll(/(?:src|href)="(\.\/[^"?#]+)(?:\?[^"]*)?"/g))
    await access(new URL(path, docs));
  const mask = script.match(/mask\.src = '([^']+)'/)[1];
  await access(new URL(mask, docs));
  assert.match(guide, /href="\.\/#shibati"/);
  assert.doesNotMatch(guide, /(?:src|action)="https?:|<form\b|type="file"/i);
  assert.doesNotMatch(script, /fetch\(|XMLHttpRequest|sendBeacon|\.glb\b|\.obj\b|https?:\/\//i);
});

test('photo instructions separate contributor policy from the local API request', () => {
  const policy = guide.match(/<aside id="photo-rights"[^>]*>([\s\S]*?)<\/aside>/)[1];
  assert.match(policy, /직접 촬영한 사진/);
  assert.match(policy, /공용공간/);
  assert.match(policy, /사생활 공간은 구현하지 않습니다/);
  assert.match(guide, /aria-pressed="true" aria-controls="photo"/);
  assert.match(guide, /id="prompt" lang="en"/);
  const photo = guide.match(/<div id="photo">([\s\S]*?)<\/div>/)[1];
  assert.doesNotMatch(photo, /[가-힣]|authorship|copyright/i);
  assert.match(photo, /Never send images/);
  for (const term of ['/v1/review', '/v1/validate', 'translate.openapi.json']) {
    assert.ok(photo.includes(term) && instructions.includes(term), term);
  }
});
