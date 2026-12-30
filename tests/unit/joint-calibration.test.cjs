'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const {kernel}=require('../fixtures/kernel.cjs');
const {joints:J,neck}=require('../../engine/animation/motion/calibration.cjs');
const {section}=require('../../engine/animation/motion/wrist.cjs');
const {arms}=require('../../engine/animation/motion/joint-review.cjs');
const {rotate,add}=require('../../engine/animation/motion/geometry.cjs');
const {header}=require('../../tools/build/joint-header.cjs');
test('WASM host, Liver and native joint stops use one calibration',()=>{
 const [stops,head]=new Function(kernel()+'\nreturn [jointCalibration,neckLimits]')();
 assert.deepEqual(stops,J);assert.deepEqual(head,neck);
 assert.equal(fs.readFileSync(__dirname+'/../../engine/physics/world/joint-calibration.h','utf8'),header());
 for(const [lo,hi] of Object.values(stops))assert.ok(lo<=0&&hi>0&&hi<=Math.PI)
});
test('C subtracts the bind angle and carries the wrist ellipse through axial rotation',()=>{
 const shaft=[0,-1,0],side=[1,0,0],flex=[0,0,1];
 const R=v=>rotate(rotate(v,side,-.204),shaft,1.41);
 const ref={shaft,axis:R(shaft),side:R(side),flex:R(flex),roll:1.41,has:true};
 const close=(x,y)=>assert.ok(Math.abs(x-y)<1e-8,x+' vs '+y);
 close(section(ref,shaft,ref.axis).usage,0);
 for(const d of [.5,.97,1,1.07]){
  const wrist=rotate(ref.axis,ref.side,-d*J.wrist[1]);
  close(section(ref,shaft,wrist).usage,d);
  close(section(ref,shaft,rotate(ref.axis,ref.flex,d*J.wristSide[1])).usage,d)
 }
 const p=[[0,1,0],[0,0,0],shaft,add(shaft,rotate(ref.axis,ref.side,-.97*J.wrist[1]))];
 const bands=Array(24).fill(1);bands[10]=.94;
 const frame={ranges:[1],wrists:[ref],bands};
 const report=()=>{const values=[];arms({arms:[[0,1,2,3]]},frame,p,(k,g,u)=>values[k]=u);return values};
 close(report()[2],.97);
 bands[9]=.5;
 close(report()[2],1.94)
});
