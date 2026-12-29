import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync,writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { projectVisible } from '../scripts/compare-photo.mjs';
import { contribute } from '../scripts/submit-model.mjs';

const rectangle=[.25,.25,.75,.75];
const input={view:'v1',imageSize:[100,100],
  projection:[1,.5,0,0,0,.5,-1,0,0,1,0,0]}; // ENU, camera faces north
const candidate={
  xyz:[-1,1,-2,1,1,-2,1,-1,-2,-1,-1,-2, -2,2,-4,2,2,-4,2,-2,-4,-2,-2,-4],
  colours:Array(24).fill(.4),
  parts:[{key:'near',triangles:2},{key:'far',triangles:2}],
  batches:[[0,1,2,0,2,3],[4,5,6,4,6,7]],
};

test('calibrated checks use only visible pixels and respect glTF axes and overlapping faces',()=>{
  const {bounds}=projectVisible(candidate,input);
  assert.equal(bounds.has('far'),false);
  assert.equal(bounds.has('near'),true);
  assert.deepEqual(bounds.get('near'),[0,0,1,1]);
  const close=projectVisible({...candidate,xyz:candidate.xyz.map((v,i)=>i%3===2?v:v*.5)},input);
  assert.deepEqual(close.bounds.get('near'),rectangle);
  assert.throws(()=>projectVisible(candidate,{...input,projection:[]}),/calibrated/);
  const behind=projectVisible({...candidate,xyz:candidate.xyz.map((v,i)=>i%3===2?-v:v)},input);
  assert.equal(behind.bounds.size,0);
});

const dir=mkdtempSync(join(tmpdir(),'earth-review-'));
function file(name,data){
  const path=join(dir,name+'.json');
  writeFileSync(path,JSON.stringify(data));
  return path;
}
const model=file('proposal',{modelId:'exterior',baseVersion:1,additions:[
  {key:'trim',center:[0,0,2],size:[1,.1,.2],detail:1,evidence:[{view:'v1',rect:rectangle}]}
]});
const review={compared:true,regions:[{part:'trim',view:'v1',rect:rectangle,detail:2,projectedRect:rectangle}]};
const manifest=file('review',review);
test('failed photo checks return actionable region IDs and never send a live proposal',async()=>{
  const calls=[];
  await assert.rejects(contribute([model,'--review',manifest,'--submit'],async(url,o)=>{
    calls.push(url);
    assert.deepEqual(JSON.parse(o.body).photoReview,review);
    return Response.json({error:'photo_gaps',photoReview:{issues:[{index:0,reason:'outline_only'}]}},{status:422});
  }),/photo_gaps.*outline_only/);
  assert.equal(calls.length,1);
  assert.match(calls[0],/validateOnly=true/);
  await assert.rejects(contribute([model,'--submit'],async()=>{
    return Response.json({valid:true,received:false,photoReview:{status:'not_checked'}});
  }),/visible photo regions/);
  await assert.rejects(contribute([model,'--review',file('bad',{...review,projection:input.projection}),'--check'],
    async()=>assert.fail('Do not upload local calibration')),/remain local/);
});

test('a corrected photo inventory is validated and submitted byte-for-byte once',async()=>{
  const reviewed=file('fixed',{...review,regions:[{...review.regions[0],detail:1}]});
  const calls=[];
  const response=await contribute([model,'--review',reviewed,'--submit'],async(url,o)=>{
    calls.push(o.body);
    return url.endsWith('?validateOnly=true') ? Response.json({valid:true,received:false,photoReview:{status:'matched'}})
      : Response.json({received:true,published:false,contributionId:'00000000-0000-4000-8000-000000000001'},{status:202});
  });
  assert.equal(response.received,true);
  assert.equal(calls.length,2);
  assert.equal(calls[0],calls[1]);
});
