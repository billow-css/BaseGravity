'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {rigShape,gesture,transfer}=require('../../tools/experiments/animation/gesture.cjs');
const {rules,assess,evidence,infer,validate}=require('../../engine/animation/motion/relations.cjs');
const {plan,evaluateTask}=require('../../engine/animation/motion/intent.cjs');
const {matrix,capture,palmBinding}=require('../../tools/experiments/animation/intent-lab.cjs');
const {arc}=require('../../engine/animation/motion/sweep.cjs');
const {sub,norm,separation}=require('../../engine/animation/motion/geometry.cjs');
const s=rigShape(),{body}=s,head=gesture(s,'head'),cross=gesture(s,'cross'),clap=gesture(s,'clap');
const {dt}=head,values=g=>g.frames.map(f=>evidence(body,f));
const reference=g=>({dt,sourceBody:g.body,sourceFrames:g.frames});
test('source episodes preserve safe controls exactly, target-only evidence cannot pull a hand',()=>{
 for(const g of [head,cross,clap]){
  const x=plan(body,g.frames,reference(g)),y=plan(body,g.frames,{dt});
  assert.equal(x.status,'unchanged');
  assert.equal(x.tasks[0].type,g.annotations[0].type);
  assert.equal(y.status,'uncertain');assert.ok(y.inferred[0].confidence<.5);
  assert.equal(x.frames,g.frames);assert.equal(y.frames,g.frames)
 }
});
test('manual labels override inference, malformed and overlapping windows are rejected',()=>{
 assert.equal(plan(body,head.frames,{...reference(head),annotations:[]}).tasks.length,0);
 assert.equal(plan(body,head.frames,head).tasks[0].source,'manual');
 for(const entry of [[{type:'clap',at:2}],[{type:'head',start:.1,end:.5}],
  [...head.annotations,...clap.annotations],[{type:'invalid'}]])assert.throws(()=>validate(entry,1,dt));
 assert.throws(()=>plan(body,clap.frames,{...reference(clap),dt:.01}),/clock/);
 assert.throws(()=>plan(body,head.frames,{...reference(head),sourceFrames:[]}),/clock/)
});
test('no magnet for a glancing touch or an inverted or unobservable palm',()=>{
 const a=values(head);
 assert.deepEqual(infer(a.map((v,i)=>i===30?v:a[0]),dt,true),[]);
 for(const facing of [null,-1]){
  const b=structuredClone(a);
  for(const v of b)v.crown[0].facing=facing;
  assert.ok(infer(b,dt,true)[0].confidence<.5);
  assert.equal(assess(b,validate(head.annotations,1,dt),dt).kept,false)
 }
});
test('a moving contact must not collapse to a single stationary crown point',()=>{
 const a=values(head),b=structuredClone(a);
 for(let i=21;i<=39;i++)b[i].crown[0].anchor[2]+=(i-21)*.003;
 const tasks=infer(b,dt,true);
 assert.equal(tasks[0].evidence,'crown-slide');
 assert.ok(assess(b,tasks,dt).kept);assert.equal(assess(a,tasks,dt).kept,false)
});
test('outer forearm order is signed in the chest frame',()=>{
 const a=values(cross);
 assert.ok(assess(a,validate(cross.annotations,1,dt),dt).kept);
 assert.ok(!assess(a,validate([{...cross.annotations[0],outer:'left'}],1,dt),dt).kept)
});
test('a clap requires release, cannot count twice or shift beyond one VMD frame',()=>{
 const a=values(clap),check=(input,...times)=>assess(input,validate(times.map(at=>({type:'clap',at})),1,dt),dt);
 assert.ok(check(a,.5).kept);
 assert.equal(check(a,.5,.52).events[1].status,'missed');
 assert.equal(check(a,.6).extras.length,1);
 assert.ok(!check(a.map((v,i)=>i<30?v:a[30]),.5).kept);
 const deep=structuredClone(a);deep[30].clap.gap=-.045;
 assert.ok(!check(deep,.5).kept);
 const ripple=structuredClone(a);ripple[32].clap.gap=.0021;
 assert.equal(infer(ripple,dt,true).length,1)
});
test('two separate beats retain both times and both arms across retargeting',()=>{
 const g={...clap,frames:clap.frames.concat(clap.frames.slice(1)).map((f,i)=>({...f,time:i*dt}))};
 const t=rigShape({length:1.1}),a=transfer(g,t),copy=structuredClone(a);
 const x=plan(t.body,a,reference(g));
 assert.equal(x.status,'verified');assert.deepEqual(a,copy);
 assert.deepEqual(x.result.intent.events.map(e=>e.start),[.5,1.5]);
 assert.ok(x.result.intent.events.every(e=>Math.abs(e.delay)<=rules.beat));
 const {arms,meta}=t.body;
 for(let i=0;i<60;i++){
  const curve=arc(x.frames[i].points,x.frames[i+1].points,arms);
  for(const u of [.15,.36,.5,.84]){
   const p=curve.at(u);
   for(const path of arms)for(let j=1;j<4;j++){
    const [b,c]=path.slice(j-1);
    assert.ok(Math.abs(norm(sub(p[b],p[c]))-norm(sub(a[i].points[b],a[i].points[c])))<1e-7)
   }
   for(const [l,r] of meta.pairs){
    const A=meta.capsules[l],B=meta.capsules[r];
    if([A.a,A.b,B.a,B.b].some(k=>arms.some(chain=>chain.slice(1).includes(k))))
     assert.ok(separation(p,A,B).gap>=-rules.compression)
   }
  }
 }
});
test('missing auxiliary bones allow a feasible path but missing palm evidence never passes',()=>{
 const t=rigShape({length:.8,radius:.12}),a=transfer(clap,t);
 for(const f of a)f.twist=[false,false];
 assert.equal(plan(t.body,a,clap).status,'verified');
 for(const f of a)f.normals=[null,null];
 const x=plan(t.body,a,clap);
 assert.equal(x.status,'unresolved');assert.equal(x.frames,a);
 assert.ok(x.result.reasons.includes('unknown-palm'));
 a[30].busy[0]=true;
 assert.equal(plan(t.body,a,clap).status,'blocked')
});
test('real trace adapter never invents missing digit bones or arm tracks',()=>{
 const r=capture({seconds:.5});
 assert.equal(r.frames.length,60);assert.deepEqual(r.calibrated,[false,false]);
 assert.equal(plan(r.body,r.frames,{dt:r.dt,annotations:[{type:'clap',at:.25}]}).status,'blocked');
 const b=['手首','人指１','小指１','手捩'].map((key,i)=>({label:'左'+key,flags:2,
  pos:[[0,0,0],[1,0,1],[1,0,-1],[0,0,0]][i]}));
 const p=palmBinding(b,'左');
 assert.ok(p.twist&&p.calibrated);assert.equal(p.at({},[1,0,0])[1],-1);
 assert.equal(palmBinding(b,'右').at({},[-1,0,0]),null)
});
test('a palm flip outside the contact is still rejected',()=>{
 const a=structuredClone(clap.frames);
 a[4].normals[0]=a[4].normals[0].map(x=>-x);
 const x=evaluateTask(body,a,clap.frames,validate(clap.annotations,1,dt),dt);
 assert.ok(x.reasons.includes('palm-flip'))
});
test('three tasks by six shapes, only the two difficult crosses use collar motion',()=>{
 const rows=matrix();
 assert.equal(rows.length,18);
 for(const name of ['head','cross','clap'])assert.ok(rows.some(x=>x.name===name&&x.status==='verified'));
 for(const x of rows){
  const needs=x.name==='cross'&&x.length===.8&&x.radius>=.16;
  assert.deepEqual(x.shoulders??[],needs?['coordinated']:[]);
  assert.ok(['unchanged','verified'].includes(x.status));
  assert.deepEqual(x.after,[])
 }
});
