import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { cameras, revision } from '../docs/globe/turn-cameras.js';
import { createTurnCache, turnFiles, turnFrame, turnSheet, pageCounts } from '../docs/globe/turns.js';
import { sites, frameFor, siteFocus, sheetFor } from '../docs/globe/sites.js';
import { sinchon } from '../docs/globe/regions.js';

const lobby = sinchon.stops.find(p=>p.id==='lobby');

test('all angled stops have a full orbit and keep the same world pivot on every ring',()=>{
  for (const site of sites) {
    const stops=[null,...site.stops??[]];
    assert.equal(Object.keys(cameras[site.id]).length,stops.length);
    for (const stop of stops) {
      const pivot=siteFocus(site,!stop && site.overview?'slope':null,stop,'slope');
      const base=sheetFor(site,stop);
      for(const pitch of [-1,0,1]){
        const seen=new Set();
        for(let angle=0;angle<360;angle+=pitch?10:5){
          const shot=turnFrame(site,stop,angle,pitch);
          assert.ok(shot.page<pageCounts[shot.row] && shot.slot<4);
          seen.add(shot.page+'-'+shot.slot);
          const sheet=turnSheet(site,stop,base,shot);
          const {origin}=frameFor(sheet,pivot.lat,pivot.lon,true,5,5);
          assert.ok(origin.every(x=>Math.abs(x-.5)<1e-8));
          assert.ok(Math.abs(Math.cos(shot.tilt*Math.PI/180))>.1);
        }
        assert.equal(seen.size,pitch?36:72);
      }
    }
  }
});

test('the published lobby sequence wraps both ways and preserves its ground point after panning',()=>{
  assert.deepEqual(turnFrame(sinchon,lobby,360,0),turnFrame(sinchon,lobby,0,0));
  assert.equal(turnFrame(sinchon,lobby,-5,0).index,71);
  const pivot=siteFocus(sinchon,null,lobby);
  const at=degrees=>frameFor(turnSheet(sinchon,lobby,sheetFor(sinchon,lobby),
    turnFrame(sinchon,lobby,degrees,0)),pivot.lat+.00001,pivot.lon,true,5,5).origin;
  assert.ok(at(0)[0]!==at(90)[0]);
  assert.ok(at(0).every((v,i)=>Math.abs(v+at(180)[i]-1)<1e-8));
});

test('an older decode cannot replace the current angle or leak into a different scene', async()=>{
  const loaders=[];
  const ready=()=>new Promise(resolve=>setImmediate(resolve));
  const cache=createTurnCache(()=>{},url=>new Promise(resolve=>loaders.push({url,resolve})));
  const first=turnFrame(sinchon,lobby,0,0);
  const side=turnFrame(sinchon,lobby,90,0);
  const back=turnFrame(sinchon,lobby,180,0);
  assert.equal(cache(first),null);
  assert.equal(loaders.length,0);
  cache(first,true);
  assert.equal(loaders.length,1);
  const quick={};
  loaders[0].resolve(quick);
  await ready();
  assert.equal(cache(side).image,quick);
  const expected={};
  cache(back);
  loaders[2].resolve(expected);
  await ready();
  assert.equal(cache(back).image,expected);
  loaders[1].resolve({});
  await ready();
  assert.equal(cache(back).image,expected);
  assert.equal(cache(turnFrame(sites[0],null,45,0)),null);
  assert.equal(cache(null),null);
});

test('all turn pages are registered pixel-only WebPs with matching dimensions and no private metadata',async()=>{
  const config=JSON.parse(await readFile(new URL('../scripts/turn-sources.json',import.meta.url)));
  assert.equal(config.revision,revision);
  assert.equal(sinchon.revision,config.sites.sinchon.revision);
  assert.equal(cameras.sinchon.area.revision,sinchon.revision);
  assert.equal(config.sites.sinchon.models['kr-seoul-sinchon-myeongmul-23-32'],6);
  const paths=turnFiles();
  assert.equal(paths.length,new Set(paths).size);
  for(const path of paths){
    assert.match(path,/^previews\/turns\/[a-z0-9-]+\/[a-z0-9-]+\/(drag|[012]-\d+)\.webp$/);
    const data=await readFile(new URL('../docs/'+path,import.meta.url));
    assert.equal(data.toString('ascii',8,16),'WEBPVP8X');
    const size=path.endsWith('/drag.webp')?1728:1792;
    assert.equal(data.readUIntLE(24,3)+1,size);
    assert.equal(data.readUIntLE(27,3)+1,2*size);
    assert.equal(data[20]&0x2e,0);
    assert.ok(data.length<2*1024*1024);
  }
});

test('scrubbing uses one overview and fetches the settled angle at full resolution',async()=>{
  const paths=[];
  const cache=createTurnCache(()=>{},async url=>{paths.push(url);return {}});
  cache(turnFrame(sinchon,lobby,0,0),true);
  await new Promise(resolve=>setImmediate(resolve));
  for(const angle of [15,30,70,90,120,180]){
    const frame=turnFrame(sinchon,lobby,angle,0);
    assert.equal(cache(frame,true,true).columns,12);
  }
  assert.equal(paths.length,1);
  const final=turnFrame(sinchon,lobby,180,0);
  cache(final,true,false);
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(cache(final).columns,2);
  assert.equal(paths.length,2);
});
