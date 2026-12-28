import test from 'node:test';
import assert from 'node:assert/strict';
import { access, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { sites, siteAt, frameFor, siteFocus } from '../docs/globe/sites.js';
import { sampleRegions, regionCards, regionRoute, sinchon } from '../docs/globe/regions.js';
import { places, searchPlaces } from '../docs/globe/places.js';
import { imageDigest, pending, state } from '../scripts/preview-sync.mjs';

const cards = regionCards(sites);

test('each region has one reachable card, independent of the number of models', async () => {
  assert.equal(new Set(cards.map(c => c.place)).size, cards.length);
  assert.ok(cards.length > 4);
  for (const card of cards) {
    assert.equal(places.filter(p => p.name === card.place).length, 1);
    assert.ok(card.area && card.title);
    await access(new URL('../docs/previews/' + card.image, import.meta.url));
  }
  const page = await readFile(new URL('../docs/index.html', import.meta.url),'utf8');
  assert.match(page, /id="shuffle-scenes" aria-controls="scene-grid"/);
  assert.match(page, /id="scene-grid" aria-live="polite"><\/div>/);
  assert.doesNotMatch(page, /<img[^>]+previews\/.*card\.webp/);
});

test('random draws have no repeats, rotate on a redraw, and leave search order intact', () => {
  const copy = cards.slice();
  const first = sampleRegions(cards, [], () => 0);
  assert.deepEqual(first, cards.slice(0,4));
  assert.notDeepEqual(new Set(sampleRegions(cards, first, () => 0)), new Set(first));
  const pool = Array.from({length:10000}, (_,i)=>i);
  const end = sampleRegions(pool, [], () => .999999);
  assert.equal(end[0], 9999);
  assert.equal(new Set(end).size, 4);
  assert.deepEqual(sampleRegions([]), []);
  assert.deepEqual(sampleRegions([1]),[1]);
  for (let i=0; i<cards.length; i++) {
    const draw = sampleRegions(cards, [], () => (i+.1)/cards.length);
    assert.equal(draw[0], cards[i]);
    assert.equal(new Set(draw).size, 4);
  }
  assert.deepEqual(cards, copy);
});

test('Sinchon stops share a registration and stay on the sheet at maximum zoom', () => {
  assert.equal(regionRoute('#sinchon', sites).site.id, 'sinchon');
  assert.equal(regionRoute('#sinchon/no-such-place', sites), null);
  assert.equal(regionRoute('#sinchon/uplex/extra', sites), null);
  assert.equal(searchPlaces('신촌')[0].site.id, 'sinchon');
  for (const [q, id] of [['유플렉스','uplex'],['형제갈비','galbi'],['명물길 27','shops'],['양궁카페','junseong']]) {
    const stop=searchPlaces(q)[0].stop;
    assert.equal(stop.id,id);
    assert.equal(regionRoute('#sinchon/'+id,sites).stop.id,id);
    for (const view of ['slope','plan']) {
      const p=siteFocus(sinchon,null,stop,view);
      assert.equal(siteAt(p,5,true)?.id,'sinchon');
      const frame=frameFor(sinchon,p.lat,p.lon,view==='slope',5,5);
      const a=view==='slope'?sinchon.tilt*Math.PI/180:0;
      const [x,y,z]=stop.target;
      const [tx,ty,tz]=sinchon.target;
      assert.ok(Math.abs(frame.origin[0]-(.5+(x-tx)/sinchon.side))<1e-7);
      assert.ok(Math.abs(frame.origin[1]-(.5-((y-ty)*Math.cos(a)+(z-tz)*Math.sin(a))/sinchon.side))<1e-7);
      assert.ok(frame.origin.every(v=>v>0 && v<1));
    }
  }
  assert.equal(siteAt(sinchon,10000).id,'sinchon');
});

test('published regions match the reviewed sets and carry no image metadata', async () => {
  for (const [id,record] of Object.entries(state.regions)) {
    const site=sites.find(s=>s.id===id);
    assert.equal(site.revision,record.revision);
    assert.equal(imageDigest(fileURLToPath(new URL('../docs/previews/'+id+'/',import.meta.url))),record.imagesSha256);
    const card = await readFile(new URL('../docs/previews/'+id+'/card.webp',import.meta.url));
    assert.equal(card.toString('ascii',8,12),'WEBP');
    assert.ok(card.length<1024*1024);
    for (let k=12;k<card.length;) {
      const name=card.toString('ascii',k,k+4);
      assert.ok(!['ICCP','EXIF','XMP '].includes(name));
      const size=card.readUInt32LE(k+4);
      k+=8+size+(size%2);
    }
  }
});

test('preview sync follows first-parent merges and detects source removals', () => {
  const from='1'.repeat(40), docs='2'.repeat(40), model='3'.repeat(40), head='4'.repeat(40);
  const fake=(command,...args)=>{
    if(command==='merge-base')return '';
    if(command==='rev-list') {
      assert.ok(args.includes('--first-parent'));
      return [docs,model,head].join('\n');
    }
    assert.equal(command,'diff');
    return args.includes(model)?'models/test.json\ncatalog.json':args.includes(head)?'grids/korea-0.bin':'';
  };
  assert.deepEqual(pending(from,from,fake),[]);
  assert.deepEqual(pending(from,head,fake).map(m=>m.revision),[model,head]);
  assert.throws(()=>pending(from,'main',fake));
});
