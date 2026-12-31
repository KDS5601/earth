import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {sites, previewVersion, sheetFor, siteAt, siteFocus, frameFor} from '../docs/globe/sites.js';
import {regionCards, regionRoute} from '../docs/globe/regions.js';
import {registered} from '../docs/globe/registered.js';
import {searchPlaces} from '../docs/globe/places.js';
import {cameras} from '../docs/globe/turn-cameras.js';
import {state} from '../scripts/preview-sync.mjs';

const load = async file => JSON.parse(await readFile(new URL('../'+file, import.meta.url), 'utf8'));

test('registered regions each appear once and their landmarks and sections resolve independently', () => {
  const cards = regionCards(sites);
  for (const region of registered) {
    const site = sites.find(s => s.id === region.id);
    assert.equal(cards.filter(card => card.place === site.name).length, 1);
    assert.equal(searchPlaces(site.name)[0].site.id, site.id);
    assert.equal(regionRoute('#'+site.id,sites).site,site);
    assert.equal(site.stops.length,new Set(site.stops.map(s=>s.id)).size);
    for (const stop of site.stops) {
      const place = searchPlaces(stop.name)[0];
      assert.equal(place.site?.id,site.id,stop.name);
      assert.equal(place.stop?.id,stop.id,stop.name);
      assert.equal(regionRoute('#'+site.id+'/'+stop.id,sites).stop,stop);
      const point = siteFocus(site,null,stop);
      assert.equal(siteAt(point,5,true)?.id,site.id,stop.id);
      const sheet = sheetFor(site,stop);
      const frame = frameFor(sheet,point.lat,point.lon,true,5,5);
      assert.equal(frame.view,stop.cut ? 'cut-'+stop.id : 'slope');
      if (stop.cut) assert.ok(frame.origin.every(v=>Math.abs(v-.5)<1e-6));
      else assert.ok(frame.origin.every(v=>v>0 && v<1));
    }
  }
  for (const [text,id] of [['경복궁','gyeongbokgung'],['豫园','yuyuan'],['武康大楼','wukang'],
    ['台东','taidong'],['济南','jinan'],['사판탁신','sathon'],['나프라란','phralan']]) {
    assert.equal(searchPlaces(text)[0].site?.id,id,text);
  }
});

test('reviewed frames, masks and orbits use the same registered model versions and camera pivots',async()=>{
  const turns = await load('scripts/turn-sources.json');
  for (const region of registered) {
    const key = region.id, record=state.regions[key], source=turns.sites[key];
    assert.equal(region.revision,record.revision);
    assert.equal(cameras[key].area.revision,record.revision);
    for (const field of ['models','inputSha256','revision','tree','generatedFinishes','groundControls'])
      assert.deepEqual(record[field],source[field]);
    const selection=await load(record.selection);
    assert.deepEqual([region.lat,region.lon],[selection.lat,selection.lon]);
    assert.deepEqual(Object.fromEntries(selection.select.filter(p=>p.modelId in record.models)
      .map(p=>[p.modelId,p.baseVersion])),record.models);
    const definitions = record.sections ? await load('scripts/'+record.sections) : [];
    const cuts = region.stops.filter(p=>p.cut);
    assert.deepEqual(cuts.map(c=>[c.id,c.yaw,c.tilt]),definitions.map(c=>[c[0],c[4],c[5]]));
    for (const cut of cuts) {
      const f = cameras[key][cut.id];
      assert.ok(f.side>=cut.side);
      assert.ok(Math.abs(Math.cos((f.tilt??cut.tilt)*Math.PI/180))>.1);
      for (const suffix of ['','-evidence']) {
        const data=await readFile(new URL('../docs/previews/'+key+'/cut-'+cut.id+suffix+'.webp',import.meta.url));
        assert.equal(data.toString('ascii',8,16),'WEBPVP8X');
        assert.equal(data.readUIntLE(24,3)+1,2048);
        assert.equal(data.readUIntLE(27,3)+1,2048);
        assert.equal(data[20]&0x2e,0);
      }
    }
  }
});

test('the Geunjeongjeon throne cutaway excludes the Sajeongjeon throne', async()=>{
  const cuts=await load('scripts/gyeongbokgung-sections.json');
  for (const id of ['throne','hall']) {
    const include=new RegExp('^'+cuts.find(row=>row[0]===id)[2]);
    assert.match('royal-throne-and-screen',include);
    assert.doesNotMatch('royal-throne-eoja',include);
  }
});

test('Choryang and Washington Square keep the road and ground in the area view and isolate the facade', async () => {
  for (const [id, query, roadStop, buildingPart, pavingPart, count] of [
    ['choryang', '중앙대로195번길', 'jungang-195', 'hangul', 'stripes', 7],
    ['washington-square', 'Fifth Avenue', 'fifth-avenue', 'coffers', 'paving-seams', 8],
  ]) {
    const road = searchPlaces(query)[0];
    assert.equal(road.site.id, id);
    assert.equal(road.stop.id, roadStop);
    assert.equal(regionRoute('#'+id+'/'+roadStop, sites).stop, road.stop);
    const record = state.regions[id];
    const {select} = await load(record.selection);
    const [ground] = Object.keys(record.groundControls);
    const patch = record.groundControls[ground];
    assert.equal(new Set(patch.keys).size, count);
    assert.deepEqual(select.find(p => p.modelId === ground), {modelId:ground, baseVersion:patch.version});
    const roadId = Object.keys(record.models).find(name => name.endsWith('-road'));
    assert.equal(searchPlaces(roadId)[0].stop.id, roadStop);
    const [[cut, , include, exclude]] = await load('scripts/'+record.sections);
    const visible = key => new RegExp('^(?:'+include+')').test(key) && !new RegExp(exclude).test(key);
    assert.ok(visible(buildingPart));
    assert.ok(!visible(roadId) && !visible(pavingPart));
    assert.ok(regionRoute('#'+id+'/'+cut, sites).stop.cut);
  }
});

test('palace detail views select their own hall and retain the courtyard-facing gate', async () => {
  const rows = await load('scripts/gyeongbokgung-sections.json');
  const cases = [
    ['canopy', 'throne-canopy-inlays', 'council-seat-insets'],
    ['council-screen', 'council-screen-joins', 'throne-screen-crest'],
    ['bridge-stone', 'bridge-lion-bases', 'court-east-joints'],
    ['gate-tiles', 'geunjeongmun-window-grilles', 'hall-lattice-stiles'],
    ['hall-corner', 'hall-hip-bands', 'pav-east-flowers'],
  ];
  for (const [id, key, unrelated] of cases) {
    const row = rows.find(([name]) => name === id);
    const [, label, include, exclude, yaw] = row;
    const selected = part => new RegExp('^(?:' + include + ')').test(part) &&
      !(exclude && new RegExp(exclude).test(part));
    assert.ok(selected(key), key);
    assert.ok(!selected(unrelated), unrelated);
    assert.equal(searchPlaces(label)[0].stop.id, id);
    if (id === 'gate-tiles') assert.ok(Math.cos(yaw * Math.PI / 180) < 0);
  }
});

test('the Gyeonghoeru walkway and masonry never share a cutaway depth plane', async () => {
  const rows = await load('scripts/gyeongbokgung-sections.json');
  for (const [id,, include, exclude] of rows) {
    const selected = part => new RegExp('^(?:' + include + ')').test(part) &&
      !(exclude && new RegExp(exclude).test(part));
    const road = selected('kr-seoul-gyeongbokgung-gyeonghoeru-bridge-road');
    const version = previewVersion('gyeongbokgung', id, 'source');
    if (['pavilion', 'bridge-stone', 'bridge'].includes(id)) assert.match(version, /^source-[a-f0-9]+$/);
    const stone = selected('central-bridge-deck');
    assert.ok(!(stone && road), id);
    if (id === 'bridge') assert.ok(road);
    if (['bridge-stone', 'bridge-finials', 'pavilion', 'pavilion-base'].includes(id)) assert.ok(stone, id);
  }
});
