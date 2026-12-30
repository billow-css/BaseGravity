'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {kernel,read}=require('../fixtures/kernel.cjs'),fixture=require('../fixtures/pmx-fixture.cjs');
const ordinary=[
 ['まばたき',2,1,2,[0,-.012,0]],['口角上げ',3,1,0,[0,.014,0]],
 ['mask',4,1,1,[0,0,.04]],['EyeLookUp_L',2,1,1,[0,.025,0]],['jawOpen',3,1,0,[0,-.015,0]]
];
for(const portable of [false,true]){
 const mode=portable?'portable':'wasm';
 const {parsePMX,rig,hybridSurface}=new Function([kernel(portable),read('engine/formats/pmx/pmx'),
  'return {parsePMX,rig,hybridSurface}'].join('\n'))();
 function setup(motions=ordinary){
  const model=parsePMX(fixture(1,1,0,2,motions),true),r=rig(model),s=hybridSurface(model,r,[]);
  r.reset(0);s.reset();r.drive.enabled=true;r.drive.phase='free';
  function show(blink,smile){
   r.extensions.sideFace=blink==null?null:{blink,smile};
   s.display(true);return s.out.slice(0,12)
  }
  return {r,s,show}
 }
 test('side rest draws authored blink and smile without changing morph state · '+mode,()=>{
  const {r,s,show}=setup(),base=show(),before=s.captureDynamics();
  const out=show(.8,.35);
  assert.ok(Math.abs(out[9]+.012*.8*r.scale)<1e-7);
  assert.ok(Math.abs(out[1]-.014*.35*r.scale)<1e-7);
  assert.equal(out[5],0);assert.equal(out[6],0);
  assert.deepEqual(s.captureDynamics(),before);
  assert.equal(s.presetName,'');assert.equal(s.posing,false);
  assert.deepEqual(show(),base);
  r.drive.enabled=false;assert.deepEqual(show(1,1),base)
 });
 test('side rest yields to mask, manual preset, direct contact and jaw recovery · '+mode,()=>{
  const {s,show}=setup(),base=show(),smiling=show(1,1);
  for(const key of ['mask','闭眼']){
   assert.ok(s.setPreset(key,.4));
   const preset=show();
   assert.notDeepEqual(preset,base);assert.deepEqual(show(1,1),preset);
   s.setPreset('');assert.deepEqual(show(1,1),smiling)
  }
  s.start(s.pick([0,s.pt(0)[1]+.02,1],[0,0,-1]));
  assert.deepEqual(show(1,1),base);
  s.end();s.jaw.target=.75;
  assert.deepEqual(show(1,1),base);
  for(let i=0;i<20;i++)s.advance(1/120,true);
  s.jaw.target=0;
  assert.ok(s.jaw.x>0);assert.deepEqual(show(1,1),show());
  for(let i=0;i<180;i++)s.advance(1/120,true);
  assert.deepEqual(show(1,1),smiling)
 });
 test('side rest accepts complete side channels but skips wink-only or unsafe shapes · '+mode,()=>{
  const {show}=setup([
   ['eyeBlinkLeft',2,1,2,[0,-.012,0]],['eyeBlinkRight',2,1,0,[0,-.012,0]],
   ['mouthSmile_L',3,1,2,[.01,0,0]],['mouthSmile_R',3,1,0,[-.01,0,0]]
  ]);
  const out=show(1,1);
  assert.ok(out[0]<0&&out[8]>0&&out[1]<0&&out[9]<0);
  // The VRM importer supplies normalized preset names without a PMX catalog.
  const model=parsePMX(fixture(1,1,0,2),true);
  delete model.expressionCatalog;
  model.presets=new Map([['闭眼',[[0,0,-.012,0]]],['微笑',[[2,0,.01,0]]]]);
  const r=rig(model),s=hybridSurface(model,r,[]);
  r.drive.enabled=true;r.extensions.sideFace={blink:1,smile:1};
  s.display(true);
  assert.ok(s.out[1]<0&&s.out[9]>0);
  for(const channels of [[],[['ウィンク',2,1,0,[0,-.02,0]],['mouthSmile_L',3,1,2,[.012,0,0]]],
   [['blink',2,1,2,[0,-.2,0]],['smile',3,1,4,[.01,0,0]]]]){
   const actor=setup(channels),base=actor.show();
   actor.show(1,1);assert.deepEqual(actor.s.out.slice(0,12),base);
   assert.equal(actor.s.out[16],0)
  }
 })
}
