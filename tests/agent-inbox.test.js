import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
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

test('the contributor command uses a single write with no GitHub identity or original files',async()=>{
  const calls=[];
  const send=async(url,options)=>{
    calls.push([url,options]);
    assert.equal(options.credentials,'omit');
    assert.equal(options.redirect,'error');
    assert.equal(options.method,'POST');
    assert.deepEqual(JSON.parse(options.body),{feature:structure,terrain:surface});
    return Response.json({received:true,published:false,contributionId:id},{status:202});
  };
  assert.equal((await contribute([a,'--terrain',b],send)).received,false);
  assert.equal(calls.length,0);
  assert.equal((await contribute([a,'--terrain',b,'--submit'],send)).contributionId,id);
  assert.equal(calls.length,1);
  assert.equal(calls[0][0],endpoint+'/submissions');
});

test('validation cannot be confused with storage, and statistics use a private request body',async()=>{
  const dry=await contribute([b,'--check'],async(url,request)=>{
    assert.equal(url,endpoint+'/submissions?validateOnly=true');
    assert.deepEqual(JSON.parse(request.body),surface);
    return Response.json({valid:true,received:false});
  });
  assert.equal(dry.received,false);
  await assert.rejects(contribute([a,'--submit'],async()=>Response.json({valid:true,received:false})),/HTTP 200/);
  await assert.rejects(contribute([a,'--submit'],async()=>Response.json({received:true},{status:202})),/Unexpected/);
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
