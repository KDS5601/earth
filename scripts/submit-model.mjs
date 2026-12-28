// AI clients need only Node and the approved JSON. No browser, Git or credentials.
import { readFileSync, statSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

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
  check(response.status === status, 'Earth API returned HTTP '+response.status+
    (response.status===429 || response.status===503 ? '. Retry later with the same input.' : '.'));
  return response.json();
}

export async function contribute(args, send = fetch) {
  const [file,...options] = args;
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
  const [mode] = options;
  check(file && options.length<=1 && (!mode || mode==='--check' || mode==='--submit') &&
    (!attached.length || attached[1]), 'Use FEATURE.json [--terrain PATCH.json] [--check | --submit]');
  const live = mode==='--submit';
  const feature=input(file);
  const terrain=attached.length?input(attached[1]):null;
  // Preserve the original text so the server can detect duplicate fields.
  const body=terrain?'{"feature":'+feature.raw+',"terrain":'+terrain.raw+'}':feature.raw;
  check(Buffer.byteLength(body)<=maxBytes,'Combined JSON exceeds 1 MiB.');
  inspect(feature.obj,live);
  if (terrain) inspect(terrain.obj,live);
  if (!mode) return {checkedLocally:true,received:false,bytes:Buffer.byteLength(body)};
  const reply=await call(live?'/submissions':'/submissions?validateOnly=true',body,live?202:200,send);
  check(live ? reply.received===true && reply.published===false && idPattern.test(reply.contributionId) :
    reply.valid===true && reply.received===false,'Unexpected Earth response.');
  return reply;
}

if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  try { console.log(JSON.stringify(await contribute(process.argv.slice(2)))); }
  catch(error) {
    console.error(error instanceof SyntaxError ? 'Expected valid JSON.' : error.message);
    process.exitCode=1;
  }
}
