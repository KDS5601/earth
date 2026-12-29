// AI clients need only Node and the approved JSON. No browser, Git or credentials.
import { readFileSync, statSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import exifr from 'exifr';

export const endpoint = 'https://earth-contributions.vivaciousaccordion32.chatgpt.site/v1';
const maxBytes = 1024 * 1024;
const idPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
function check(ok, reason) {
  if (!ok) throw new Error(reason);
}

function input(path) {
  const stat = statSync(path);
  check(stat.isFile() && path.endsWith('.json') && stat.size <= maxBytes, 'Expected a JSON file up to 1 MiB.');
  const raw = new TextDecoder('utf-8',{fatal:true}).decode(readFileSync(path));
  const obj = JSON.parse(raw);
  check(obj && typeof obj === 'object' && !Array.isArray(obj), 'Expected a JSON object.');
  return { raw, obj };
}

const cameraRanges = {
  lat:[-90,90],lon:[-180,180],altitudeM:[-12000,100000],accuracyM:[0,100000],
  headingDeg:[0,360],pitchDeg:[-90,90],rollDeg:[-180,180],horizontalFovDeg:[1,175],
  focalLength35mm:[1,10000],heightAboveGroundM:[.01,20000],
};
const allowed = (key,v) => Object.hasOwn(cameraRanges,key) && Number.isFinite(v) &&
  v>=cameraRanges[key][0] && v<=cameraRanges[key][1];

// Only geometry-related numbers can leave the device. Never pass a path or URL
// to the metadata reader and never treat magnetic headings as true bearings.
export async function cameraFromPhoto(path) {
  const stat=statSync(path);
  check(stat.isFile() && stat.size<=100*1024*1024,'Expected a local photo up to 100 MiB.');
  const tags=await exifr.parse(readFileSync(path),{
    gps:true,translateValues:false,
    pick:['GPSLatitude','GPSLatitudeRef','GPSLongitude','GPSLongitudeRef','GPSAltitude','GPSAltitudeRef',
      'GPSImgDirectionRef','GPSImgDirection','GPSHPositioningError','FocalLengthIn35mmFormat'],
  }) ?? {};
  const camera={};
  if(allowed('lat',tags.latitude)&&allowed('lon',tags.longitude)){
    camera.lat=tags.latitude;
    camera.lon=tags.longitude;
  }
  if(Number.isFinite(tags.GPSAltitude)){
    const elevation=(tags.GPSAltitudeRef===1?-1:1)*tags.GPSAltitude;
    if(allowed('altitudeM',elevation))camera.altitudeM=elevation;
  }
  if(tags.GPSImgDirectionRef==='T'&&allowed('headingDeg',tags.GPSImgDirection))camera.headingDeg=tags.GPSImgDirection;
  if(allowed('accuracyM',tags.GPSHPositioningError))camera.accuracyM=tags.GPSHPositioningError;
  if(allowed('focalLength35mm',tags.FocalLengthIn35mmFormat))camera.focalLength35mm=tags.FocalLengthIn35mmFormat;
  return camera;
}

function inspect(obj, live, depth = 0) {
  check(depth <= 32, 'Input is too deeply nested.');
  if (typeof obj === 'string') {
    check(!/(?:data:(?:image|application|audio|video)|;base64,|[A-Za-z0-9+/_-]{256}|file:\/\/|[a-z]:\\|\/Users\/|\/home\/|-----BEGIN|gh[pousr]_|github_pat_|[\w.+-]+@[\w.-]+\.[a-z]{2,})/i.test(obj),
      'Remove private paths, media, email addresses and secrets.');
    return;
  }
  if (!obj || typeof obj !== 'object') return;
  if (live) check(!/^example-/.test(obj.id ?? obj.modelId ?? '') &&
    !/private local study|test geometry only|test fixture/i.test(obj.license ?? ''),
    'Do not submit test fixtures or private drafts.');
  for (const [key, value] of Object.entries(obj)) {
    if (depth===0 && (key==='camera' || key==='cameraPosition')) {
      const valid=Array.isArray(value) ? key==='cameraPosition' && [2,3].includes(value.length) &&
        value.every((v,i)=>allowed(['lat','lon','altitudeM'][i],v)) :
        value && typeof value==='object' && Object.keys(value).length &&
        Object.entries(value).every(([k,v])=>allowed(k,v));
      check(valid,'Remove unrecognized camera metadata. Use only numeric position and viewing parameters.');
      continue;
    }
    check(!/^(?:raw|exif|media|photo|videoData|file|filePath|camera|cameraPosition|cameraLocation|email|token|password|apiKey|secret|account|author)$/i.test(key),
      'Remove files, capture locations, credentials and personal data.');
    if (key === 'sourceUrl') {
      const url = new URL(value);
      check(url.protocol === 'https:' && !url.username && !url.password &&
        ![...url.searchParams.keys()].some(k=>/^(key|token|auth|signature|password|access_token)$/i.test(k)), 'Use a public source URL.');
    }
    inspect(value, live, depth+1);
  }
}

async function call(path, body, status, send) {
  check(Buffer.byteLength(body) <= maxBytes, 'Combined JSON exceeds 1 MiB.');
  const response = await send(endpoint+path, {
    method:'POST', body, redirect:'error', credentials:'omit', signal:AbortSignal.timeout(35000),
    headers:{'content-type':'application/json',accept:'application/json'},
  });
  if (response.status===422 && path.startsWith('/submissions')) {
    const failure=await response.json().catch(()=>null);
    if(failure?.error==='photo_gaps' && Array.isArray(failure.photoReview?.issues)){
      const gaps=failure.photoReview.issues.slice(0,64).map(r=>({
        index:Number.isInteger(r.index)?r.index:undefined,
        reason:['missing_observation','outline_only','verify_existing_detail','evidence_mismatch',
          'projection_mismatch','compare_render_on_device'].includes(r.reason)?r.reason:'check_region',
      }));
      throw Error('photo_gaps '+JSON.stringify(gaps));
    }
  }
  check(response.status === status, 'Earth API returned HTTP '+response.status+
    (response.status===429 || response.status===503 ? '. Retry later with the same input.' : '.'));
  return response.json();
}

export async function contribute(args, send = fetch) {
  const [file,...options] = args;
  if (file === '--compare') {
    check(options.length===3,'Use --compare MODEL.glb VIEWS.json NEW_DIRECTORY');
    const {comparePhoto}=await import('./compare-photo.mjs');
    return comparePhoto(...options);
  }
  if (file === '--overview') {
    check(options.length===1 || (options.length===3 && options[1]==='--photo'),
      'Use --overview TRACES.json [--photo FILE]');
    const query=input(options[0]);
    check(Object.keys(query.obj).every(k=>['imageSize','traces','registration','tolerancePx','camera','cameraPosition'].includes(k)),
      'Use image coordinates and numeric camera metadata only.');
    inspect(query.obj,false);
    let body=query.raw;
    if(options[2]){
      const camera=await cameraFromPhoto(options[2]);
      if(query.obj.cameraPosition){
        for(const key of ['lat','lon','altitudeM'])delete camera[key];
      }
      if(Object.keys(camera).length)body=JSON.stringify({...query.obj,camera:{...camera,...query.obj.camera}});
    }
    return call('/overview',body,200,send);
  }
  if (file === '--stats') {
    const ids = [...new Set(options)];
    check(ids.length > 0 && ids.length <= 32 && ids.every(id=>idPattern.test(id)), 'Use 1–32 contribution IDs.');
    return call('/contributions/stats',JSON.stringify({contributionIds:ids}),200,send);
  }
  if (file === '--ground') {
    check(options.length===1,'Use --ground QUERY.json');
    const query = input(options[0]);
    check(Object.keys(query.obj).every(k=>['lat','lon','km','points','gridSize'].includes(k)), 'Use public terrain coordinates only.');
    inspect(query.obj,false);
    return call('/terrain',query.raw,200,send);
  }
  const attached = options[0] === '--terrain' ? options.splice(0,2) : [];
  const review = options[0] === '--review' ? options.splice(0,2) : [];
  const [mode] = options;
  check(file && options.length<=1 && (!mode || mode==='--check' || mode==='--submit') &&
    (!attached.length || attached[1]) && (!review.length || review[1]),
    'Use FEATURE.json [--terrain PATCH.json] [--review REVIEW.json] [--check | --submit]');
  const live = mode==='--submit';
  const feature=input(file);
  const terrain=attached.length?input(attached[1]):null;
  const inventory=review.length?input(review[1]):null;
  if(inventory){
    const {regions,compared}=inventory.obj;
    check(typeof compared==='boolean' && Object.keys(inventory.obj).every(k=>['regions','compared'].includes(k)) &&
      Array.isArray(regions) && regions.length>0 && regions.length<=2048 &&
      regions.every(r=>r && Object.keys(r).every(k=>['view','part','rect','detail','projectedRect'].includes(k)) &&
        /^v[1-9][0-9]{0,7}$/.test(r.view) && /^[a-z0-9][a-z0-9-]{0,63}$/.test(r.part) &&
        [1,2].includes(r.detail) && [r.rect,...(r.projectedRect?[r.projectedRect]:[])].every(a=>
          Array.isArray(a)&&a.length===4&&a.every(n=>Number.isFinite(n)&&n>=0&&n<=1)&&a[0]<a[2]&&a[1]<a[3])),
      'Use only anonymous visible regions. Camera matrices and photos must remain local.');
  }
  // Preserve the original text so the server can detect duplicate fields.
  const proposal=terrain?'{"feature":'+feature.raw+',"terrain":'+terrain.raw+'}':feature.raw;
  const body=inventory?'{"proposal":'+proposal+',"photoReview":'+inventory.raw+'}':proposal;
  check(Buffer.byteLength(body)<=maxBytes,'Combined JSON exceeds 1 MiB.');
  inspect(feature.obj,live);
  if (terrain) inspect(terrain.obj,live);
  if (!mode) return {checkedLocally:true,received:false,bytes:Buffer.byteLength(body)};
  const validation=await call('/submissions?validateOnly=true',body,200,send);
  check(validation.valid===true && validation.received===false,'Unexpected Earth validation response.');
  if(!live)return validation;
  check(!validation.photoReview || validation.photoReview.status==='matched',
    'Compare the visible photo regions first and include --review REVIEW.json.');
  const reply=await call('/submissions',body,202,send);
  check(reply.received===true && reply.published===false && idPattern.test(reply.contributionId),
    'Unexpected Earth response.');
  return reply;
}

if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  try { console.log(JSON.stringify(await contribute(process.argv.slice(2)))); }
  catch(error) {
    console.error(error instanceof SyntaxError ? 'Expected valid JSON.' : error.message);
    process.exitCode=1;
  }
}
