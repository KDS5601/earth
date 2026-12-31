import test from 'node:test';
import assert from 'node:assert/strict';
import { access, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { sites, siteAt, frameFor, siteFocus, sheetFor } from '../docs/globe/sites.js';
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

test('overview and registered cutaways stay on the shared Sinchon ground', async () => {
  assert.equal(regionRoute('#sinchon', sites).stop, null);
  assert.equal(searchPlaces('신촌')[0].stop, null);
  assert.equal(regionRoute('#sinchon/galbi', sites).stop.id, 'galbi');
  const sections=sinchon.stops.filter(s=>s.cut);
  assert.equal(sections.length,24);
  for(const key of ['mail','stair-entry','lift-hall','downstairs','range-pair','range-line','wood']){
    const route=regionRoute('#sinchon/'+key,sites);
    assert.equal(route.stop.cut,true);
    assert.ok(searchPlaces(route.stop.name).some(hit=>hit.stop?.id===key));
  }
  assert.ok(['floor4','floor4-full','lobby'].every(id=>sections.some(stop=>stop.id===id)));
  assert.equal(regionRoute('#sinchon/floor4',sites).stop.name,'4층 연결 보기');
  assert.equal(regionRoute('#sinchon/floor4-full',sites).stop.name,'4층 천장 포함');
  assert.equal(searchPlaces('명물1길 교차로')[0].stop.id,'junction');
  assert.equal(regionRoute('#sinchon/junction',sites).stop.cut,undefined);
  assert.ok(['northwest','m14'].every(id=>sections.some(s=>s.id===id)));
  for(const stop of sections){
    const pos=siteFocus(sinchon,null,stop);
    const sheet=sheetFor(sinchon,stop);
    const f=frameFor(sheet,pos.lat,pos.lon,true,5,5);
    assert.equal(f.view,'cut-'+stop.id);
    assert.ok(f.origin.every(v=>Math.abs(v-.5)<1e-6));
    assert.equal(siteAt(pos,5,true).id,'sinchon');
    assert.equal(regionRoute('#sinchon/'+stop.id,sites).stop.id,stop.id);
    assert.equal(searchPlaces(stop.name)[0].stop.id,stop.id);
    for(const suffix of ['','-evidence']){
      const stream=await readFile(new URL('../docs/previews/sinchon/'+f.view+suffix+'.webp',import.meta.url));
      assert.equal(stream.toString('ascii',8,16),'WEBPVP8X');
      assert.equal(stream.readUIntLE(24,3)+1,2048);
      assert.equal(stream.readUIntLE(27,3)+1,2048);
      assert.equal(stream[20]&0x2c,0);
    }
  }
});

test('published regions match the reviewed sets and carry no image metadata', async () => {
  for (const [id,record] of Object.entries(state.regions)) {
    const site=sites.find(s=>s.id===id);
    assert.equal(site.revision,record.revision);
    const cuts=(site.stops??[]).filter(stop=>stop.cut).map(stop=>stop.id);
    assert.equal(imageDigest(fileURLToPath(new URL('../docs/previews/'+id+'/',import.meta.url)),cuts),record.imagesSha256);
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
