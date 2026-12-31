import test from 'node:test';
import assert from 'node:assert/strict';
import { bindGlobeInput, cameraFrame, orbit, screenOffset } from '../docs/globe/navigation.js';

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

test('a normal drag always pans, including immediately after a rotation',()=>{
  const {send,moves,taps}=inputs();
  for(const options of [{},{button:2},{},{shiftKey:true},{ctrlKey:true},{button:1},{pointerType:'touch'}]){
    send('pointerdown',1,10,20,options);
    send('pointermove',1,35,22,{button:-1});
    send('pointerup',1,35,22);
  }
  assert.deepEqual(moves.map(m=>m[2]),['pan','rotate','pan','rotate','rotate','pan','pan']);
  assert.deepEqual(taps,[]);
});

test('the starting button and modifiers determine the whole drag',()=>{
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
