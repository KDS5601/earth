import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import jpeg from 'jpeg-js';
import { contribute, endpoint } from '../scripts/submit-model.mjs';

const path=mkdtempSync(join(tmpdir(),'earth-agent-'));
const file=(name,value)=>{
  const f=join(path,name+'.json');
  writeFileSync(f,typeof value==='string'?value:JSON.stringify(value));
  return f;
};
const id='00000000-0000-4000-8000-000000000001';
const structure={kind:'building',id:'building-a',lat:35,lon:137,parts:[]};
const surface={kind:'terrain',id:'terrain-a',lat:35,lon:137,corrections:[{key:'threshold',deltaM:1}]};
const a=file('building',structure),b=file('terrain',surface);

// Tiny synthetic JPEG with a GPS IFD, true bearing, 35 mm equivalent
// focal length and an unrelated artist tag that must stay on the device.
function cameraFixture() {
  const t=Buffer.alloc(278);
  const word=(i,v)=>t.writeUInt16LE(v,i),dword=(i,v)=>t.writeUInt32LE(v,i);
  const field=(offset,tag,type,n,v)=>{
    word(offset,tag);word(offset+2,type);dword(offset+4,n);dword(offset+8,v);
  };
  t.write('II');word(2,42);dword(4,8);word(8,3);
  field(10,315,2,8,258);field(22,0x8769,4,1,52);field(34,0x8825,4,1,72);
  word(52,1);field(54,0xa405,3,1,24);
  word(72,8);
  field(74,1,2,2,78);field(86,2,5,3,176);
  field(98,3,2,2,69);field(110,4,5,3,200);
  field(122,5,1,1,0);field(134,6,5,1,224);
  field(146,16,2,2,84);field(158,17,5,1,232);
  [37,30,0,126,45,0,81,123].forEach((x,i)=>{dword(176+i*8,x);dword(180+i*8,1)});
  t.write('private',258);
  const app=Buffer.from([255,225,0,0,69,120,105,102,0,0]);
  app.writeUInt16BE(t.length+8,2);
  const jpg=jpeg.encode({data:Buffer.alloc(16),width:2,height:2}).data;
  return Buffer.concat([jpg.subarray(0,2),app,t,jpg.subarray(2)]);
}

test('a local JPEG contributes only numeric camera metadata to a read-only area overview',async()=>{
  const photo=join(path,'local-photo.jpg');
  writeFileSync(photo,cameraFixture());
  const traces={imageSize:[1200,600],traces:[{kind:'road',points:[[0,400],[800,420]]}]};
  const result=await contribute(['--overview',file('wide',traces),'--photo',photo],async(url,options)=>{
    assert.equal(url,endpoint+'/overview');
    assert.deepEqual(JSON.parse(options.body),{...traces,camera:{lat:37.5,lon:126.75,altitudeM:81,headingDeg:123,focalLength35mm:24}});
    assert.doesNotMatch(options.body,/private|local-photo|Artist|exif|base64/i);
    return Response.json({received:false,approximate:true});
  });
  assert.equal(result.received,false);
  await contribute(['--overview',file('gps',{...traces,cameraPosition:[37.5,126.75,81]})],async(url,req)=>{
    assert.deepEqual(JSON.parse(req.body).cameraPosition,[37.5,126.75,81]);
    return Response.json({received:false});
  });
});

test('the contributor command uses a single write with no GitHub identity or original files',async()=>{
  const calls=[];
  const send=async(url,options)=>{
    calls.push([url,options]);
    assert.equal(options.credentials,'omit');
    assert.equal(options.redirect,'error');
    assert.equal(options.method,'POST');
    assert.deepEqual(JSON.parse(options.body),{feature:structure,terrain:surface});
    if(url.endsWith('?validateOnly=true'))return Response.json({valid:true,received:false});
    return Response.json({received:true,published:false,contributionId:id},{status:202});
  };
  assert.equal((await contribute([a,'--terrain',b],send)).received,false);
  assert.equal(calls.length,0);
  assert.equal((await contribute([a,'--terrain',b,'--submit'],send)).contributionId,id);
  assert.equal(calls.length,2);
  assert.equal(calls[0][0],endpoint+'/submissions?validateOnly=true');
  assert.equal(calls[1][0],endpoint+'/submissions');
  assert.equal(calls[0][1].body,calls[1][1].body);
});

test('validation cannot be confused with storage, and statistics use a private request body',async()=>{
  const dry=await contribute([b,'--check'],async(url,request)=>{
    assert.equal(url,endpoint+'/submissions?validateOnly=true');
    assert.deepEqual(JSON.parse(request.body),surface);
    return Response.json({valid:true,received:false});
  });
  assert.equal(dry.received,false);
  await assert.rejects(contribute([a,'--submit'],async()=>Response.json({valid:true,received:false})),/HTTP 200/);
  await assert.rejects(contribute([a,'--submit'],async url=>url.endsWith('?validateOnly=true')?
    Response.json({valid:true,received:false}):Response.json({received:true},{status:202})),/Unexpected/);
  let attempts=0;
  await assert.rejects(contribute([a,'--submit'],async()=>{attempts++;return Response.json({valid:false,received:false})}),/validation/);
  assert.equal(attempts,1);
  await contribute(['--stats',id,id],async(url,request)=>{
    assert.equal(url,endpoint+'/contributions/stats');
    assert.deepEqual(JSON.parse(request.body),{contributionIds:[id]});
    return Response.json({contributions:1});
  });
  await assert.rejects(contribute(['--stats','sequential-id']),/contribution IDs/);
});

test('raw or sensitive inputs and unknown CLI modes never leave the device',async()=>{
  const send=async()=>assert.fail('unexpected network call');
  for (const key of ['photo','cameraPosition','secret','media','raw','exif'])
    await assert.rejects(contribute([file(key,{...structure,[key]:'blocked'}),'--submit'],send),/Remove/);
  await assert.rejects(contribute([file('fixture',{...structure,id:'example-test'}),'--submit'],send),/fixtures/);
  await assert.rejects(contribute([a,'--terrain'],send),/Use FEATURE/);
  await assert.rejects(contribute([a,'--push'],send),/Use FEATURE/);
  await assert.rejects(contribute(['--ground',a],send),/coordinates/);
});

test('terrain query and uncompressed model bytes pass through without key folding',async()=>{
  const query={lat:1,lon:2,km:.5,points:[[5,2]],gridSize:5};
  await contribute(['--ground',file('query',query)],async(url,request)=>{
    assert.equal(url,endpoint+'/terrain');
    assert.deepEqual(JSON.parse(request.body),query);
    return Response.json({unit:'m'});
  });
  const raw='{"id":"a","id":"b"}';
  await assert.rejects(contribute([file('duplicate',raw),'--check'],async(url,request)=>{
    assert.equal(request.body,raw);
    return Response.json({error:'invalid_json'},{status:400});
  }),/HTTP 400/);
});
