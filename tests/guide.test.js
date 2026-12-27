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

test('photo instructions separate contributor policy from the requested work', () => {
  const policy = guide.match(/<aside id="photo-rights"[^>]*>([\s\S]*?)<\/aside>/)[1];
  assert.match(policy, /직접 촬영한 사진/);
  assert.match(policy, /공용공간/);
  assert.match(policy, /사생활 공간은 구현하지 않습니다/);
  assert.match(policy, /직접 가릴 필요는 없습니다/);
  assert.doesNotMatch(policy, /가려 주세요|잘라 내/);
  assert.match(guide, /aria-pressed="true" aria-controls="photo"/);
  assert.match(guide, /id="prompt" lang="en"/);
  const photo = guide.match(/<div id="photo">([\s\S]*?)<\/div>/)[1];
  assert.doesNotMatch(photo, /[가-힣]|authorship|copyright/i);
  assert.match(photo, /Omit private and hidden areas/);
});

test('contribution prompts target a fork and a PR, while lookup stays read-only', () => {
  const submission = guide.match(/<div id="submission">([\s\S]*?)<\/div>/)[1];
  const lookup = guide.match(/<div id="lookup" hidden>([\s\S]*?)<\/div>/)[1];
  assert.match(lookup, /Read only/);
  assert.doesNotMatch(lookup, /git push|pull request/i);
  assert.match(submission, /git push.*my fork/i);
  assert.match(submission, /Create or reuse my fork automatically/);
  assert.match(submission, /new branch from upstream main/);
  assert.match(submission, /Verify the submitted commit/);
  assert.match(submission, /without duplicate PRs/);
  assert.match(submission, /Never push directly to main or merge/);
  assert.match(submission, /href="\.\/llms\.txt"/);
  assert.match(submission, /pull request against KDS5601\/earth-assets:main/);
  assert.match(submission, /PR URL/);
  assert.match(submission, /Exclude raw media/);
  assert.match(submission, /windows and mirror reflections/);
  assert.match(submission, /Leave original files unchanged/);
  assert.match(submission, /AGENTS\.md/);
  assert.doesNotMatch(guide.match(/<div id="prompt"[^>]*>([\s\S]*?)<div class="copy-row">/)[1],
    /\/v1\/|localhost|127\.0\.0\.1/);
});

test('the guide distinguishes local checks from attributed GitHub contributions', () => {
  const section = guide.match(/<section id="contribute"[^>]*>([\s\S]*?)<\/section>/)[1];
  assert.match(section, /로그인 없이/);
  assert.match(section, /본인 GitHub 계정/);
  assert.match(section, /제출 계정과 변경 내역/);
  assert.match(section, /관리자가 요청할 때만/);
  assert.match(section, /자동 병합되지 않습니다/);
  assert.match(guide, /일반 채팅만으로는 기여를 제출할 수 없습니다/);
  assert.match(section, /AI가 제출하고 링크를 드립니다/);
  assert.doesNotMatch(section, /Fork를 눌러|확인해 주세요|브랜치에 .*푸시합니다|\/compare/);
  assert.match(instructions, /scripts\/submit-model\.mjs/);
  for (const name of ['Codex', 'Claude Code', 'Antigravity', 'https://github.com/KDS5601/earth-assets/pulls']) {
    assert.ok(guide.includes(name) && instructions.includes(name), name);
  }
  assert.match(instructions, /only when the maintainer requests it/);
  assert.doesNotMatch(guide, /type="password"|<form\b/i);
});
