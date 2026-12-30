'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {capture,record}=require('../../engine/animation/motion/live-strip.cjs');

test('D removes translation and heading, ignores unpowered limbs and separates cuts from jitter',()=>{
 const order=Array.from({length:19},(_,i)=>i);
 const clip={layer:{enabled:true},time:0,duration:1};
 const body=order.map(()=>({p:[2,1,-3]}));
 const s={binding:{order},r:{body,action:{clip}},info:{weights:[1,0,0,0,0,0]}};
 const reference=i=>i===5?[.4,0,0]:[0,0,0];
 body[13].p[0]+=2; // Unpowered right wrist.
 function tick(i,offset=0,cut=false){
  clip.time=i/120;body[5].p=[2+offset,1,-3.4];
  record(s,capture(s,clip,reference,[0,0,0],cut),Math.PI/2)
 }
 tick(1);tick(2);tick(3);
 const {flags}=clip.layer.live;
 assert.ok(flags.every(x=>x===0));
 tick(4,.006);tick(5);
 assert.equal(flags[4],2);
 tick(6,.18,true);assert.equal(flags[5],0);assert.equal(flags[6],1);
 tick(6,0,true);assert.equal(flags[6],0);
 clip.layer.enabled=false;tick(9);
 assert.ok(clip.layer.live.flags.every(x=>x===0))
});
