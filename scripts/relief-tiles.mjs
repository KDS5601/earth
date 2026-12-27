// Bake two image levels from the native one-arc-minute numerical grid.
// One halo on each side lets the shader filter without crossing an image boundary.
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { isMainThread, Worker, workerData } from 'node:worker_threads';
import jpeg from 'jpeg-js';
import { tint } from './relief-colors.mjs';

const root=resolve(import.meta.dirname,'..');
const grid=resolve(process.env.EARTH_ASSET_DIR || resolve(root,'../earth-assets'),'grids/relief60');
const dest=resolve(root,'docs/previews/relief');
const side=900, border=6, dim=side+2*border;
if (isMainThread) {
  mkdirSync(dest,{recursive:true});
  const high = new Int16Array(new SharedArrayBuffer(21600*10800*2));
  for (let j=0;j<12;j++) for (let i=0;i<24;i++) {
    const data=gunzipSync(readFileSync(resolve(grid,i+'-'+j+'.bin')));
    if(data.length!==side*side*2) throw Error('Unexpected height tile size');
    let v=0;
    for(let y=0; y<side; y++){
      const k=(j*side+y)*21600+i*side;
      v=0;
      for(let x=0; x<side; x++){
        v+=data.readInt16LE((y*side+x)*2);
        if(v < -12000 || v > 9000) throw Error('Invalid elevation');
        high[k+x]=v;
      }
    }
  }
  // A 3600 × 1800 overview fits a 4096-pixel texture limit. Average 6 × 6
  // native cells at a time, preserving the half-pixel centre convention.
  const broad=new Int16Array(3600*1800);
  for(let y=0;y<1800;y++) for(let x=0;x<3600;x++){
    let sum=0;
    for(let r=0;r<6;r++){
      const k=(y*6+r)*21600+x*6;
      for(let j=0;j<6;j++)sum+=high[k+j];
    }
    broad[y*3600+x]=Math.round(sum/36);
  }
  const pixels=Buffer.alloc(3600*1800*4);
  for(let y=0;y<1800;y++){
    const lat=90-(y+.5)*.1, dx=11120*Math.max(.12,Math.cos(lat*Math.PI/180));
    for(let x=0;x<3600;x++){
      const p=y*3600+x;
      const a=(broad[y*3600+(x+1)%3600]-broad[y*3600+(x+3599)%3600])/(2*dx);
      const b=(broad[Math.min(y+1,1799)*3600+x]-broad[Math.max(y-1,0)*3600+x])/22240;
      tint(broad[p],lat,1+(broad[p]<0?.25:.38)*Math.tanh((-.78*a+.625*b)*22),pixels,p*4);
    }
  }
  writeFileSync(resolve(root,'docs/previews/world.jpg'),jpeg.encode({width:3600,height:1800,data:pixels},91).data);
  const mid = new Int16Array(new SharedArrayBuffer(7200*3600*2));
  for(let y=0;y<3600;y++) for(let x=0;x<7200;x++){
    let sum=0;
    for(let r=0;r<3;r++){
      const k=(y*3+r)*21600+x*3;
      sum+=high[k]+high[k+1]+high[k+2];
    }
    mid[y*7200+x]=Math.round(sum/9);
  }
  const counter=new Int32Array(new SharedArrayBuffer(4));
  await Promise.all(Array.from({length:4},()=>new Promise((ok,fail)=>{
    const worker=new Worker(new URL(import.meta.url),{workerData:{mid,high,counter}});
    worker.on('error',fail);
    worker.on('exit',code=>code?fail(Error('Relief worker failed')):ok());
  })));
  console.log('Baked 32 regional and 288 detailed relief tiles.');
} else {
  const {mid,high,counter}=workerData;
  const data=Buffer.alloc(dim*dim*4);
  for(;;) {
    const task=Atomics.add(counter,0,1);
    if(task>=320) break;
    const fine=task>=32, idx=fine?task-32:task, level=fine?2:1;
    const cols=fine?24:8, w=cols*side, h=w/2, metre=40030228/w;
    const z=fine?high:mid;
    const tx=idx%cols,ty=Math.floor(idx/cols);
    for(let j=0;j<dim;j++) {
      const y=Math.min(h-1,Math.max(0,ty*side+j-border)), lat=90-(y+.5)*180/h;
      const dx=metre*Math.max(.09,Math.cos(lat*Math.PI/180));
      const above=Math.max(0,y-1)*w,below=Math.min(h-1,y+1)*w;
      for(let i=0;i<dim;i++) {
        const x=(tx*side+i-border+w)%w, p=y*w+x;
        const a=(z[y*w+(x+1)%w]-z[y*w+(x+w-1)%w])/(2*dx);
        const b=(z[below+x]-z[above+x])/(2*metre);
        const slope=(-a*.78+b*.625);
        const shade=1+(z[p]<0?.25:.38)*Math.tanh(slope*(fine?9:15));
        tint(z[p],lat,shade,data,4*(j*dim+i));
      }
    }
    const bytes=jpeg.encode({width:dim,height:dim,data},88).data;
    writeFileSync(resolve(dest,level+'-'+tx+'-'+ty+'.jpg'),bytes);
  }
}
