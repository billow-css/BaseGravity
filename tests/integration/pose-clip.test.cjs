'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {kernel,read}=require('../fixtures/kernel.cjs');
const {sweep,prepare}=require('../../tools/experiments/animation/lab.cjs');
const fixture=require('../fixtures/pmx-fixture.cjs');
const {skeleton}=require('../../engine/animation/motion/reference.cjs');
const {observeRig}=require('../../engine/animation/motion/trace.cjs');
const {dt,generate,sampleAll}=require('../../engine/animation/motion/sequence.cjs');
const {poseAt,advance,topology}=require('../../engine/animation/motion/path.cjs');
const {finalize}=require('../../engine/animation/motion/audit.cjs');
const {skin}=require('../../tools/experiments/animation/preview-skin.cjs');
const {fingerprint,checksum}=require('../../engine/animation/motion/clip-cache.cjs');
const {execute}=require('../../tools/experiments/animation/clip-worker.cjs');
const {separation,norm,sub,add,rotate}=require('../../engine/animation/motion/geometry.cjs');
const {gesture,rigShape}=require('../../tools/experiments/animation/gesture.cjs');
const {build}=require('../../tools/experiments/animation/build-preview.cjs');
const api=new Function([kernel(),read('engine/formats/pmx/pmx'),read('engine/animation/motion/motion'),'return {parsePMX,rig,readVMDBones}'].join('\n'))();
const model=()=>fixture(1,1,0,2);
const asset=skeleton(api,model()),clip=api.readVMDBones(sweep(-.89));
function solve(frames,opts){
 return finalize(asset,frames,generate(asset,frames,opts))
}
function repeat(n){
 const clock={duration:clip.duration*n,sample:t=>clip.sample(t%clip.duration)};
 return sampleAll(asset,clock)
}
test('offline FK includes both endpoints and agrees with the observed WASM arm tracks',()=>{
 const {r}=prepare({motion:sweep(-.89)}),obs=observeRig(r);
 const frames=sampleAll(asset,clip);
 assert.equal(frames.length,85);
 const [cap,free]=r.limitSettings();
 assert.ok(frames[0].ranges.every(x=>Math.abs(x-cap)<1e-8));
 assert.equal(frames[0].bands[7],free);
 assert.equal(frames[0].time,0);assert.ok(Math.abs(frames.at(-1).time-clip.duration)<1e-10);
 const offset=sub(r.action.clip.anchor,asset.layout.anchor);
 for(let i=1;i<frames.length;i++){
  r.step(dt/2,9.8);r.step(dt/2,9.8);
  const p=obs.sample().A.points;
  for(const j of asset.body.meta.upper)assert.ok(norm(sub(add(frames[i].points[j],offset),p[j]))<1e-7)
 }
 obs.stop();
 for(const duration of [0,610])assert.throws(()=>sampleAll(asset,{duration}),/分钟/)
});
test('a complete clip is deterministic across overlaps and reverse seek, with dense independent resampling',()=>{
 const frames=repeat(4),saved=structuredClone(frames);
 const a=solve(frames),b=solve(frames);
 assert.deepEqual(a,b);assert.deepEqual(frames,saved);
 assert.ok(a.branches.length>=4);assert.equal(a.status,'verified');assert.ok(a.audit.A.over>0);
 assert.equal(a.audit.C.over,0);assert.equal(a.audit.checks.dynamics,null);
 const pairs=topology(asset.body).pairs;
 const first=poseAt(a,'C',.34);
 for(let i=a.count-2;i>=0;i--)for(const t of [.14,.37,.71,.93]){
  const {points:p}=poseAt(a,'C',(i+t)*dt);
  for(const {A,B} of pairs)assert.ok(separation(p,A,B).gap>=-.004001);
  for(const path of a.chain)for(let j=1;j<path.length;j++){
   const [u,v]=path.slice(j-1);
   const dist=q=>norm(sub(q[u],q[v]));
   assert.ok(Math.abs(dist(p)-dist(asset.layout.rest))<1e-8)
  }
 }
 assert.deepEqual(poseAt(a,'C',.34),first)
});
test('unobstructed tracks stay byte-identical and changing time has no skin history',()=>{
 const safe=api.readVMDBones(sweep(-.45)),t=solve(sampleAll(asset,safe));
 assert.deepEqual(t.A,t.C);assert.ok(t.loop.compatible);
 const display=skin(asset.layout,asset.model);
 const at=(layer,time)=>display.update(safe.sample(time),t,layer,time,poseAt(t,layer,time)).slice();
 const m=at('A',.443);at('C',.21);assert.deepEqual(m,at('C',.443));
 assert.ok(m.every(Number.isFinite))
});
test('periodic motion accumulates stage travel and orientation, rejects discontinuous endings',()=>{
 const frames=repeat(2),duration=frames.at(-1).time;
 const transformed=frames.map(f=>{
  const u=f.time/duration,heading=u*Math.PI/2;
  return {...f,heading,points:f.points.map(p=>add(rotate(p,[0,1,0],heading),[.12*u,0,0]))}
 });
 const t=solve(transformed);
 assert.ok(t.loop.compatible);
 for(const i of [0,1,4]){
  const a=poseAt(t,'C',duration,i),b=poseAt(t,'C',0,i+1);
  assert.ok(a.points.every((v,j)=>norm(sub(v,b.points[j]))<1e-7))
 }
 const stop=advance(duration,duration-.2,0,.3,false);
 assert.equal(stop.time,duration);assert.equal(stop.playing,false);
 const jump=advance(duration,0,1,2*duration+.25,true);
 assert.equal(jump.cycles,3);assert.ok(Math.abs(jump.time-.25)<1e-8);
 const cut=solve(frames.slice(0,45));
 assert.equal(cut.loop.compatible,false);assert.deepEqual(poseAt(cut,'A',0,3),poseAt(cut,'A',0))
});
test('unresolved collisions retain witnesses and never earn a verified cache label',()=>{
 const t=solve(sampleAll(asset,api.readVMDBones(sweep())));
 assert.equal(t.status,'diagnostic');assert.ok(t.audit.C.failed);
 assert.ok(t.audit.C.runs[0].first.gap<-.004);
 assert.equal(t.audit.regressions,0);assert.ok(t.audit.C.peak<=t.audit.A.peak)
});
test('single authored events spanning windows are evaluated once, and failed marks survive the final audit',()=>{
 const frames=repeat(2),input=gesture(rigShape(),'clap');
 const start=59;
 for(const [i,f] of input.frames.entries()){
  const row=frames[i+start];
  Object.assign(row,{points:f.points,normals:f.normals,twist:f.twist,busy:f.busy});
 }
 const time=(start+30)*dt;
 const result=solve(frames,{annotations:[{type:'clap',at:time}]});
 assert.equal(result.events.length,1);assert.equal(result.audit.intent.events[0].start,time);
 assert.ok(result.audit.intent.kept);
 const missed=solve(repeat(1),{annotations:[{type:'clap',at:.5}]});
 assert.ok(!missed.audit.intent.kept);assert.ok(missed.flags[30]&32);
 assert.equal(missed.status,'diagnostic')
});
test('model, motion, source, label and worker version invalidate independently, track corruption is visible',async()=>{
 const input={model:model(),motion:sweep(-.89)},key=await fingerprint(input,'x');
 for(const k of ['model','motion','source','annotations']){
  assert.notEqual(key,await fingerprint({...input,[k]:Uint8Array.of(7).buffer},'x'))
 }
 assert.notEqual(key,await fingerprint(input,'y'));
 const messages=[];
 await execute(api,{...input,version:'x'},m=>messages.push(m));
 const last=messages.at(-1);
 assert.equal(last.type,'ready');assert.equal(last.cache,'off');
 assert.ok(messages.some(m=>m.type==='reference'));
 const progress=messages.filter(m=>m.type==='progress').map(m=>m.progress);
 assert.deepEqual(progress,[...progress].sort((a,b)=>a-b));
 const sum=await checksum(key,last.track);
 last.track.C[0]+=.003;assert.notEqual(sum,await checksum(key,last.track))
});
test('the standalone page embeds a local worker without a web server',()=>{
 const html=build();assert.ok(html.includes('BaseGravity'));assert.ok(!html.includes('/*BOOT*/'));
 assert.equal((html.match(/<\/script>/gi)||[]).length,1);
 assert.ok(!html.includes('<script src='))
});
