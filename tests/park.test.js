import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { searchPlaces } from '../docs/globe/places.js';
import { sites, siteAt, siteFocus, frameFor } from '../docs/globe/sites.js';
import { regionCards } from '../docs/globe/regions.js';
import { park, exhibits, thumbnail, still, parkRoot, exhibitHash, parseExhibit } from '../docs/globe/park.js';

test('one park search reference, seven distinct exhibit selections', () => {
  assert.equal(sites.filter(s => s.id === park.id).length, 1);
  assert.equal(siteAt(park, 1).id, park.id);
  for (const term of ['서울함', '서울함 공원', 'Seoul Battleship Park', '망원한강공원']) {
    assert.equal(searchPlaces(term)[0].name, park.name, term);
  }
  assert.equal(searchPlaces('서울')[0].name, '서울');
  assert.equal(searchPlaces('잠수함')[0].exhibit.id, 'dolgorae');
  assert.equal(searchPlaces('잠망경')[0].shot, 1);
  assert.equal(searchPlaces('함교 정면')[0].shot, 3);
  assert(searchPlaces('').some(p => p.name === park.name));
  assert.equal(exhibits.length, 7);
  for (const item of exhibits) {
    for (const query of [item.name, item.english, 'kr-seoul-park-' + item.id]) {
      const result = searchPlaces(query)[0];
      assert.equal(result.exhibit.id, item.id, query);
      assert.equal(siteAt(result, 1).id, park.id);
    }
    for (let index=0; index<item.views.length; index++) {
      assert.deepEqual(parseExhibit(exhibitHash(item,index)), {exhibit:item,index});
    }
  }
  for(const suffix of ['', '/none', '/berth/0','/berth/3','/berth/2/foo','/../x','/dolgorae/-2']) {
    assert.equal(parseExhibit('#' + park.id + suffix), null);
  }
});

test('plan and slope frames use the correct park sheet size and centre', () => {
  for (const view of ['slope','plan']) {
    const center=siteFocus(park,view);
    const frame=frameFor(park,center.lat,center.lon,view==='slope',park.side,park.side);
    assert.equal(frame.view,view);
    for(const n of frame.origin)assert(Math.abs(n-.5)<1e-6);
    assert(Math.abs(Math.hypot(...frame.dx)-.5)<1e-7);
    assert(Math.abs(Math.hypot(...frame.dy)-.5)<1e-7);
  }
  const focus=siteFocus(park);
  assert(Math.abs(frameFor(park,focus.lat,focus.lon,true,32,32).origin[1]-.5)<.001);
});

test('the preview directory contains only reviewed map layers, thumbnails and full-size color views', async () => {
  const root=new URL('../docs/',import.meta.url);
  const names=new Set(['card.webp']);
  for (const view of ['plan','slope']) {
    names.add(view+'-evidence.webp');
    for(const level of [0,1,2])for(let x=0;x<(level===2?4:1);x++)for(let y=0;y<(level===2?4:1);y++)
      names.add([view,level,x,y].join('-')+'.webp');
  }
  for(const item of exhibits) {
    const thumb = await readFile(new URL(thumbnail(item),root));
    names.add(item.id+'.webp');
    assert.equal(thumb.toString('ascii',8,12),'WEBP');
    assert.equal(thumb[20]&0x0c,0);
    for(let i=0;i<item.views.length;i++){
      const file=still(item,i);
      const jpg=await readFile(new URL(file,root));
      names.add(file.split('/').pop());
      assert.equal(jpg.readUInt16BE(0),0xffd8);
      let frame=false;
      for(let k=2;k<jpg.length;){
        assert.equal(jpg[k],255);
        const kind=jpg[k+1];
        if(kind===0xda)break;
        assert(kind!==254 && (kind<225||kind>239),file);
        if(kind===0xc0 || kind===0xc2){
          assert.equal(jpg.readUInt16BE(k+5),2536);
          assert.equal(jpg.readUInt16BE(k+7),4000);
          frame=true;
        }
        k+=2+jpg.readUInt16BE(k+2);
      }
      assert(frame,file);
    }
  }
  assert.equal(names.size,67);
  assert.deepEqual(new Set(await readdir(new URL(parkRoot+'/',root))),names);
  const html=await readFile(new URL('index.html',root),'utf8');
  assert.equal(regionCards(sites).find(card => card.place === park.name).image, 'seoul-ship/card.webp');
  assert.match(html,/id="open-exhibits"/);
});
