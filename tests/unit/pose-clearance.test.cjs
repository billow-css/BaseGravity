'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {route,deep}=require('../../engine/animation/motion/clearance.cjs');
const {assessClearance}=require('../../engine/animation/motion/clearance-audit.cjs');
const {clusters,digits,probe}=require('../../engine/animation/motion/hand-shell.cjs');
const {sub,separation,norm}=require('../../engine/animation/motion/geometry.cjs');
const ids=[0,1,2,3],arm={a:0,b:1,r:.048},fore={a:1,b:2,r:.05},palm={a:2,b:3,r:.055};
const head={a:4,b:4,r:.145,group:'head'},chest={a:5,b:5,r:.13,group:'thorax'};
const meta={capsules:[arm,fore,palm,head,chest],pairs:[[0,3],[1,3],[2,3],[2,4]]};
const top={pairs:meta.pairs.map(([a,b],id)=>({id,A:meta.capsules[a],B:meta.capsules[b]}))};
const body={arms:[ids],palms:[palm],head,chest,meta};
function reach(height=0){
 return [[0,0,0],[.26,.04,0],[.5,0,0],[.67,0,0],[.56,height,0],[0,-.4,0]]
}
const depth=p=>Math.max(...top.pairs.map(({A,B})=>-separation(p,A,B).gap));
test('a central palm crossing takes a continuous detour before impact without changing bone lengths',()=>{
 const rows=Array.from({length:91},(_,i)=>reach((i-45)*.012));
 const original=structuredClone(rows),result=route(body,rows,top,1/60);
 assert.deepEqual(rows,original);assert.deepEqual(result,route(body,rows,top,1/60));
 assert.ok(depth(rows[45])>.18);
 assert.ok(Math.max(...result.map(depth))<deep);
 assert.ok(depth(rows[26])<0&&norm(sub(result[26][3],rows[26][3]))>.001);
 for(const [i,p] of result.entries()){
  for(const j of [1,2,3]){
   const len=r=>norm(sub(r[j],r[j-1]));
   assert.ok(Math.abs(len(p)-len(rows[i]))<1e-8);
   if(i)assert.ok(norm(sub(p[j],result[i-1][j]))<.06)
  }
  assert.deepEqual(p[0],rows[i][0]);assert.deepEqual(p[4],rows[i][4])
 }
});
test('light compression, untracked arms and reserved gesture intervals keep their original poses',()=>{
 const rows=Array.from({length:36},()=>reach(.19));
 assert.ok(depth(rows[0])>0&&depth(rows[0])<.012);
 assert.deepEqual(route(body,rows,top,1/60),rows);
 const deepRows=rows.map(()=>reach());
 assert.deepEqual(route(body,deepRows,top,1/60,deepRows.map(()=>({busy:[true]}))),deepRows);
 const locked=rows.map((_,i)=>i>=9&&i<27);
 const out=route(body,deepRows,top,1/60,[],locked);
 assert.deepEqual(out.slice(9,27),deepRows.slice(9,27))
});
test('finger contacts are measured even when the wrist capsule misses and are counted once per sample',()=>{
 const p=reach(.245),data=new Float32Array(64);
 for(let i=0;i<4;i++){data[i*16]=.56;data[i*16+1]=.19;data[i*16+2]=i%2?.02:-.02;data[i*16+12]=1}
 const model={data,bones:[{label:'左親指２',pos:[.56,.19,0]}],mats:[{start:0,size:4,color:[1,1,1,1]}],faces:[0,1,2,3]};
 const bind=clusters(model,{pmx:{}}),world=[{p:model.bones[0].pos,q:[0,0,0,1]}];
 const f={points:p,digits:digits(bind,world)};
 assert.ok(depth(p)<0);
 assert.ok(probe(f,0,ids)(p,head).gap<-.08);
 const rows=Array.from({length:21},()=>p),frames=rows.map(()=>f);
 const measure=r=>assessClearance(body,frames,r,{contacts:new Map()}).summary;
 const base=measure(rows);
 assert.equal(base.head,21);assert.equal(base.deep,21);assert.equal(base.spans.length,1);
 const result=route(body,rows,top,1/60,frames);
 assert.equal(measure(result).head,0);
 assert.ok(Math.max(...result.map(depth))<deep);
 model.mats[0].hidden=true;assert.equal(clusters(model,{pmx:{}})[0].length,0)
});
test('shoulder compression keeps its measured depth but does not start a detour or mask a head hit',()=>{
 const upper={...arm,r:.068},pairs=[[0,1],[0,2],[3,1]],capsules=[upper,chest,head,fore];
 const shape={...body,meta:{capsules,pairs}};
 const topology={pairs:pairs.map(([a,b],id)=>({id,A:capsules[a],B:capsules[b]}))};
 const p=reach(.52);p[5]=[0,.16,0];
 const rows=Array.from({length:60},()=>p);
 assert.deepEqual(route(shape,rows,topology,1/60),rows);
 const {rules}=require('../../engine/animation/motion/relations.cjs');
 const measure=(...values)=>assessClearance(shape,[{}],[p],{contacts:new Map(
  values.map(([id,d])=>[id,d-rules.compression]))}).summary;
 const shoulder=measure([0,.038]);
 assert.equal(shoulder.deep,0);assert.equal(shoulder.compressed,1);
 assert.ok(Math.abs(shoulder.armPeak-.038)<1e-8);
 assert.equal(measure([0,.052]).deep,1);
 assert.equal(measure([2,.038]).deep,1);
 const both=measure([0,.038],[1,.035]);
 assert.equal(both.head,1);assert.equal(both.deep,1);assert.equal(both.compressed,0)
});
