import test from 'node:test';
import assert from 'node:assert/strict';
import {
  bindCameraKeys, bindGlobeInput, cameraFrame, cameraKey, cameraMotion, cutFit, cutOffset,
  orbit, rotationStep, screenOffset, wheelFactor, zoomOffset, zoomStep,
} from '../docs/globe/navigation.js';

const view = {lat:32,lon:128,roll:0,h:12500000,focal:800,x:640,y:360};
function close(a,b,tol=1e-6) {
  assert.ok(Math.abs(a-b)<tol, a+' versus '+b);
}

test('screen pan preserves geography, including a tilted globe and a date-line pick',()=>{
  for (const roll of [-80,0,47,180]) {
    const a=cameraFrame({...view,lon:175,roll});
    const b=cameraFrame({...view,lon:175,roll,x:853,y:247});
    const pt={lat:36,lon:-176};
    const before=a.project(pt), after=b.project(pt);
    close(after.x-before.x,213);
    close(after.y-before.y,-113);
    const hit=b.pick(after.x,after.y);
    close(hit.lat,pt.lat);
    close(hit.lon,pt.lon);
    assert.equal(b.pick(0,0),null);
    assert.equal(b.project({lat:-32,lon:-5}),null);
  }
  const huge=screenOffset(1e6,-1e6,390,844,view.h);
  assert.ok(huge.x<195 && huge.y> -422);
  const street=screenOffset(114,32,390,844,80);
  close(street.x,0);
  close(street.y,0);
});

test('a drag keeps its geographic anchor and rolls through the pole',()=>{
  const from={x:560,y:180},to={x:733,y:204},camera=cameraFrame(view);
  const point=camera.pick(from.x,from.y);
  const moved=orbit(camera,from,to,view.h/view.focal);
  const at=cameraFrame({...view,...moved}).project(point);
  close(at.x,to.x,1);
  close(at.y,to.y,1);
  const overPole=orbit(cameraFrame({...view,lat:88}),view,{x:view.x,y:view.y+50},view.h/view.focal);
  close(overPole.lon,-52);
  close(Math.abs(overPole.roll),180);
  assert.ok(overPole.lat>80 && overPole.lat<90);
  const away=orbit(camera,{x:2,y:2},{x:24,y:18},view.h/view.focal);
  assert.ok(away.lon<view.lon && away.lat>view.lat);
});

test('the registered sloped view still projects and picks the same location',()=>{
  const site=cameraFrame({...view,lat:37.5575,lon:126.93755,h:31,roll:25,vertical:1/Math.cos(58*Math.PI/180)});
  const at=site.project({lat:37.55752,lon:126.93759});
  const result=site.pick(at.x,at.y);
  close(result.lat,37.55752,1e-9);
  close(result.lon,126.93759,1e-9);
});

function inputs() {
  const events={},moves=[],gestures=[],taps=[];
  bindGlobeInput({
    addEventListener(key,fn){ events[key]=fn; },
    setPointerCapture(){},
  },{
    start(){}, hover(){}, click:p=>taps.push(p),
    drag:(...args)=>moves.push(args),gesture:(...args)=>gestures.push(args),
  });
  return {taps,moves,gestures,send:(event,id,x,y,options={})=>
    events[event]({pointerId:id,clientX:x,clientY:y,button:0,shiftKey:false,...options})};
}

test('left drag always pans with or without modifiers, including after rotation',()=>{
  const {send,moves,taps}=inputs();
  for(const options of [{},{button:2},{},{shiftKey:true},{ctrlKey:true},{button:1},{pointerType:'touch'}]){
    send('pointerdown',1,10,20,options);
    send('pointermove',1,35,22,{button:-1});
    send('pointerup',1,35,22);
  }
  assert.deepEqual(moves.map(m=>m[2]),['pan','rotate','pan','pan','pan','pan','pan']);
  assert.deepEqual(taps,[]);
});

test('the starting button determines the whole drag',()=>{
  const {send,moves,taps}=inputs();
  send('pointerdown',1,10,20);
  send('pointermove',1,40,20,{shiftKey:true});
  send('pointermove',1,60,20,{ctrlKey:true});
  send('pointerup',1,60,20);
  send('pointerdown',1,60,20,{button:2});
  send('pointermove',1,60,35,{button:-1,buttons:2});
  send('pointercancel',1,60,35);
  send('pointerdown',1,60,35);
  send('pointermove',1,60,60);
  send('pointerup',1,60,60);
  assert.deepEqual(moves.map(m=>m[2]),['pan','pan','rotate','pan']);
  assert.deepEqual(taps,[]);
});

test('only plain taps pick coordinates, even when other buttons move slightly',()=>{
  const {send,moves,taps}=inputs();
  for(const options of [{button:2},{button:1},{shiftKey:true},{ctrlKey:true}]){
    send('pointerdown',1,10,20,options);
    send('pointermove',1,11,22);
    send('pointerup',1,11,22);
  }
  send('pointerdown',2,30,40);
  send('pointermove',2,31,41);
  send('pointerup',2,31,41);
  send('pointerdown',3,0,0);
  send('pointercancel',3);
  send('pointerup',3,0,0);
  assert.equal(moves.length,0);
  assert.deepEqual(taps,[{x:31,y:41}]);
});

test('two fingers translate, pinch and twist without a jump or accidental click at release',()=>{
  const {send,moves,gestures,taps}=inputs();
  send('pointerdown',1,50,50);
  send('pointerdown',2,150,50);
  send('pointermove',2,50,250);
  assert.equal(gestures.length,1);
  const [a,b,scale,degrees]=gestures[0];
  assert.deepEqual([b.x-a.x,b.y-a.y],[-50,100]);
  close(scale,.5);
  close(degrees,90);
  send('pointerup',2,50,250);
  send('lostpointercapture',2);
  send('pointermove',1,52,54);
  assert.deepEqual(moves[0],[{x:50,y:50},{x:52,y:54},'pan']);
  send('pointerup',1,52,54);
  assert.equal(taps.length,0);
});

test('cutaways retain the cursor anchor through zoom, reverse zoom and pinch translation',()=>{
  const shift={x:-52,y:81}, p={x:180,y:-120}, q={x:220,y:-100};
  const magnified=zoomOffset(shift,p,p,1.6);
  close((p.x-magnified.x)/1.6,p.x-shift.x);
  close((p.y-magnified.y)/1.6,p.y-shift.y);
  const back=zoomOffset(magnified,p,p,1/1.6);
  close(back.x,shift.x);
  close(back.y,shift.y);
  const pinch=zoomOffset(shift,p,q,2);
  close(q.x-pinch.x,2*(p.x-shift.x));
  close(q.y-pinch.y,2*(p.y-shift.y));
});

test('a fitted detail clears controls and can be reached after panning at high magnification',()=>{
  for(const [width,height] of [[1280,720],[375,812],[844,390],[320,560]]){
    const focal=Math.min(width,height)*1.12;
    const range=cutFit(10,width,height,focal);
    const span=10*focal/range;
    assert.ok(span<=width*.89 && span<=height*.82);
    const small=cutOffset({x:1e6,y:-1e6},width,height,span);
    assert.ok(small.x<width/2 && small.y>-height/2);
    const large=cutOffset({x:1e6,y:1e6},width,height,span*8);
    assert.ok(large.x>small.x && large.y>-small.y);
    assert.deepEqual(cutOffset({x:78,y:50},width,height,span),{x:78,y:50});
  }
});

test('wheel sensitivity is bounded and zoom easing is reversible and frame independent',()=>{
  close(wheelFactor(-3,1,800,1),wheelFactor(-54,0,800,1));
  close(wheelFactor(1,2,800,1),wheelFactor(800,0,800,1));
  close(wheelFactor(-100,0,900,.8)*wheelFactor(100,0,900,.8),1);
  assert.ok(wheelFactor(100,0,900,1.2)>wheelFactor(100,0,900,.6));
  assert.ok(wheelFactor(1e9,0,900,1.8)<1.6);
  close(zoomStep(zoomStep(1000,800,16),800,16),zoomStep(1000,800,32));
  assert.equal(zoomStep(1000,800,16,true),800);
  let d=40;
  for(let i=0;i<60;i++) {d=zoomStep(d,28,16);assert.ok(d>=28 && d<=40)}
  assert.equal(d,28);
});

test('a lateral orbit ignores incidental vertical drift and an intentional stroke changes rings',()=>{
  const horizontal=rotationStep(160,-47,0,1280,720,1);
  assert.equal(horizontal.remainder,0);
  assert.ok(horizontal.degrees>30 && horizontal.degrees<50);
  const a=rotationStep(0,-60,0,1280,720,1);
  assert.equal(a.elevation,0);
  const b=rotationStep(2,-45,a.remainder,1280,720,1);
  assert.equal(b.elevation,1);
  close(rotationStep(160,0,0,1280,720,.5).degrees*2,horizontal.degrees);
});

test('WASD uses the physical key, screen axes, normalized diagonals and elapsed time',()=>{
  assert.equal(cameraKey({code:'KeyW',key:'ㅈ'}),'w');
  const step=(keys,dt=1,boost=false)=>cameraMotion(new Set(keys),800,dt,boost);
  const w=step('w'),d=step('d'),diag=step('wd');
  assert.ok(w.y>0 && d.x<0);
  close(Math.hypot(diag.x,diag.y),w.y);
  close(step('a',1/120).x*120,step('a',1/30).x*30);
  close(step('ws').y,0);
  assert.ok(step('w',1,true).y>w.y);
  assert.equal(step('q').turn,-step('e').turn);
});

test('camera keys release on focus loss and do not fire in search, dialogs, or shortcuts', t=>{
  const events={}, frames=new Map(), moves=[];
  let id=0, modal=false;
  const doc={addEventListener:(name,fn)=>events[name]=fn};
  doc.defaultView=doc;
  t.after(()=>{delete globalThis.requestAnimationFrame;delete globalThis.cancelAnimationFrame});
  globalThis.requestAnimationFrame=cb=>{frames.set(++id,cb);return id};
  globalThis.cancelAnimationFrame=frame=>frames.delete(frame);
  bindCameraKeys(doc,{blocked:target=>modal || target==='input',size:()=>720,move:m=>moves.push(m)});
  const key={key:'w',code:'KeyW',preventDefault(){}};
  for(const props of [{target:'input'},{isComposing:true},{ctrlKey:true},{altKey:true},{metaKey:true}])
    events.keydown({...key,...props});
  modal=true;events.keydown(key);modal=false;
  assert.equal(moves.length,0);
  events.keydown(key);
  events.keydown({...key,repeat:true});
  assert.equal(moves.length,1);
  assert.equal(frames.size,1);
  events.blur();
  assert.equal(frames.size,0);
  events.keydown(key);events.keyup(key);
  assert.equal(frames.size,0);
  events.keydown(key);events.visibilitychange();
  assert.equal(frames.size,0);
  const turn={...key,key:'e',code:'KeyE'};
  events.keydown(turn);
  assert.equal(moves.at(-1).turn,10);
  const advance = time => {
    const [index,fn] = frames.entries().next().value;
    frames.delete(index);
    fn(time);
  };
  const count = moves.length, start = performance.now();
  advance(start+50);
  advance(start+120);
  assert.equal(moves.length,count);
  advance(start+210);
  assert.equal(moves.length,count+1);
  assert.ok(moves.at(-1).turn>0 && moves.at(-1).turn<10);
  events.keyup(turn);
  assert.equal(frames.size,0);
});

test('two-finger twist uses the short arc across the angle seam',()=>{
  const {send,gestures}=inputs();
  send('pointerdown',1,200,100,{pointerType:'touch'});
  send('pointerdown',2,100,101,{pointerType:'touch'});
  send('pointermove',2,100,99,{pointerType:'touch'});
  assert.ok(Math.abs(gestures[0][3])<2);
});
