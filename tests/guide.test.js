import test from 'node:test';
import assert from 'node:assert/strict';
import { access, readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';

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
  assert.match(guide, /<a class="primary" href="\.\/"/);
  assert.match(guide, /<figcaption>\s*<a href="\.\/#shibati"/);
  assert.doesNotMatch(guide, /(?:src|action)="https?:|<form\b|type="file"/i);
  assert.doesNotMatch(script, /fetch\(|XMLHttpRequest|sendBeacon|\.glb\b|\.obj\b|https?:\/\//i);
});

test('the default request renders locally and changing tabs keeps submission opt-in', async () => {
  assert.match(guide, /aria-pressed="true" aria-controls="render"/);
  const elements = new Map();
  function byId(id) {
    if (!elements.has(id)) elements.set(id, {
      addEventListener(type, handler) { this[type] = handler; },
    });
    return elements.get(id);
  }
  const tabs = ['render', 'lookup', 'photo', 'revise'];
  const groups = [...tabs, 'submission'].map(id => {
    const [, hidden, textContent] = guide.match(new RegExp('<div id="' + id + '"( hidden)?>([\\s\\S]*?)</div>'));
    return Object.assign(byId(id), { hidden: Boolean(hidden), textContent });
  });
  const buttons = tabs.map(id => Object.assign(byId(id + '-tab'), {
    getAttribute: () => id, setAttribute() {},
  }));
  byId('choices').querySelectorAll = () => buttons;
  byId('prompt').querySelectorAll = () => groups.filter(group => !group.hidden);
  let copied;
  runInNewContext(script, {
    document: { getElementById: byId },
    navigator: { clipboard: { writeText: async text => { copied = text; } } },
  });
  for (const id of ['render', 'photo', 'lookup', 'revise', 'render']) {
    if (copied) byId(id + '-tab').click();
    await byId('copy-request').click();
    if (id === 'render' || id === 'lookup') assert.doesNotMatch(copied, /git push|my fork|pull request|\/v1\/submissions/i);
    else {
      assert.match(copied, /\/v1\/submissions/);
      assert.match(copied,/GitHub plugin is unavailable.*without asking/);
      assert.match(copied,/presume permission.*strong contrary evidence/);
      assert.match(copied,/\/v1\/overview/);
      assert.match(copied,/cameraPosition/);
      assert.match(copied,/compare with each photo.*photoReview.*photo_gaps/);
    }
    if (id === 'render') assert.match(copied, /earth_extract.*select.*GLB/);
  }
  assert.match(instructions, /earth_extract/);
  assert.match(instructions, /missingLayers/);
});

test('the explorer links to the Korean request, which copies only its text and agent link', async () => {
  for (const location of ['nav', 'footer']) {
    const section = home.match(new RegExp('<'+location+'[^>]*>([\\s\\S]*?)</'+location+'>'))[1];
    assert.match(section, /href="\.\/guide\.html#contribute"[^>]*>[\s\S]*?사진 기여/);
  }
  const example = guide.match(/<blockquote id="photo-prompt">([\s\S]*?)<\/blockquote>/)[1];
  const lines = [...example.matchAll(/<(?:p|a)\b[^>]*>(.*?)<\/(?:p|a)>/g)]
    .map(([, text]) => text.replace('<wbr>', ''));
  assert.equal(lines.length, 2);
  assert.match(lines[0], /건물·도로·지형.*Earth.*원본 사진과 개인정보.*제출/);
  assert.match(lines[0],/광역 사진.*GitHub 연결 없이.*공공장소.*뚜렷할 때만/);
  assert.match(lines[0],/렌더와 원본을 비교/);
  assert.match(instructions,/projectedRect/);
  assert.match(instructions,/alignment\.conflicts/);
  assert.equal(lines[1], 'https://kds5601.github.io/earth/llms.txt');
  assert.match(guide, /직접 찍은 사진을 첨부하고.*붙여넣어 보내세요/);
  assert.match(guide, /복사만으로는 제출되지 않습니다/);
  assert.match(guide, /외부 API를 호출할 수 있는 AI/);

  const elements = new Map();
  function getElementById(id) {
    if (!elements.has(id)) elements.set(id, {
      addEventListener(type, handler) { this[type] = handler; },
      querySelectorAll() { return []; },
    });
    return elements.get(id);
  }
  const exampleBox = getElementById('photo-prompt');
  exampleBox.querySelectorAll = () => lines.map(textContent => ({ textContent }));
  let copied, selected;
  const clipboard = { writeText: async value => { copied = value; } };
  const selection = { selectAllChildren(source) { selected = source; } };
  exampleBox.scrollIntoView = () => {};
  runInNewContext(script, {
    document: { getElementById }, navigator: { clipboard }, window: { getSelection: () => selection },
  });
  await getElementById('copy-photo').click();
  assert.equal(copied, lines.join('\n\n'));
  assert.match(getElementById('photo-status').textContent, /붙여넣어/);
  clipboard.writeText = async () => { throw Error('Unavailable'); };
  await getElementById('copy-photo').click();
  assert.equal(selected, exampleBox);
  assert.match(getElementById('photo-status').textContent, /직접 복사/);
});

test('photo instructions separate contributor policy from the requested work', () => {
  const policy = guide.match(/<aside id="photo-rights"[^>]*>([\s\S]*?)<\/aside>/)[1];
  assert.match(policy, /공공장소 사진은 바로 분석/);
  assert.match(policy, /워터마크.*공유 금지.*때만/);
  assert.match(policy, /공용공간/);
  assert.match(policy, /사생활 공간은 구현하지 않습니다/);
  assert.match(policy, /직접 가릴 필요는 없습니다/);
  assert.doesNotMatch(policy, /가려 주세요|잘라 내/);
  assert.match(guide, /aria-pressed="false" aria-controls="photo"/);
  assert.match(guide, /id="prompt" lang="en"/);
  const photo = guide.match(/<div id="photo" hidden>([\s\S]*?)<\/div>/)[1];
  assert.doesNotMatch(photo, /[가-힣]|authorship|copyright/i);
  assert.match(photo, /Omit private and hidden areas/);
});

test('the AI can attach terrain and use a private receipt without reading submitted posts', () => {
  const submission = guide.match(/<div id="submission" hidden>([\s\S]*?)<\/div>/)[1];
  const contract = 'https://earth-contributions.vivaciousaccordion32.chatgpt.site';
  for (const text of [instructions, submission]) {
    assert.ok(text.includes(contract+'/openapi.json'));
    assert.ok(text.includes(contract+'/v1/submissions'));
    assert.ok(text.includes(contract+'/v1/terrain'));
    assert.ok(text.includes('/v1/contributions/stats'));
    assert.ok(text.includes('contributionId'));
    assert.match(text,/\bfeature\b.*\bterrain\b/i);
    assert.match(text, /202/);
  }
  assert.match(instructions,/validateOnly=true/);
  assert.match(instructions,/pnpm contribute FEATURE\.json --terrain PATCH\.json --check/);
  assert.doesNotMatch(instructions,/submit-model\.mjs|git push|contributor signs in/i);
  assert.match(instructions,/only when the maintainer requests it/);
  assert.match(submission, /Leave original files unchanged/);
  assert.match(submission, /windows and mirror reflections/);
  assert.match(submission, /Exclude raw media/);
  assert.match(guide, /로그인 없이/);
  assert.match(guide, /다시 조회할 수 없/);
  assert.match(guide, /자동 병합되지 않습니다/);
  assert.doesNotMatch(guide, /git push|my fork|pull request|본인 GitHub 계정|type="password"|<form\b/i);
  assert.doesNotMatch(script,/fetch\(|XMLHttpRequest|sendBeacon/);
});
