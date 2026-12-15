const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const {glb}=require('./fixtures.cjs'),{kernel}=require('./kernel.cjs');
global.window={};global.self=global;require('../desktop/loaders.js');
for(const portable of [false,true])test('ear groups inherit and override physical settings '+portable,async()=>{
 const {model}=await window.readAsset(new File([glb(1)],'test.vrm'));
 model.data[1]=0;
 for(const [name,x] of [['J_Sec_Ear_L',.1],['右耳',-.1]]){
  for(let i=0;i<3;i++)model.bones.push({label:i?name+i:name,english:'',parent:i?model.bones.length-1:4,pos:[x,1.59+i*.065,0]})
 }
 const {r,physicalGroups,applyChainSettings}=new Function('model',kernel(portable)+'\n'+fs.readFileSync(__dirname+'/../desktop/groups.js','utf8')+';return {r:rig(model),physicalGroups,applyChainSettings}')(model);
 const {groups,byBone}=physicalGroups(model,r),ears=groups.filter(g=>g.family==='耳朵');
 assert.equal(ears.length,2);assert.equal(r.chains.length,2);
 assert.ok(ears.every(g=>g.ids.length===3&&g.type==='软体'));
 assert.equal(byBone.length,model.bones.length);
 const [a,b]=r.chains;
 applyChainSettings(r,{'family:耳朵':{softness:80,damping:75},['chain:'+a.ids[0]]:{softness:40}});
 const snapshot=r.snapshot();applyChainSettings(r,{});r.restore(snapshot);
 assert.equal(a.softness,.4);assert.equal(b.softness,.8);assert.equal(b.damping,.75);
 for(let i=0;i<12;i++)r.step(1/120,9.8);
 assert.ok(r.P.every(q=>q.p.every(Number.isFinite)));
 assert.equal(physicalGroups(model,r,{[a.ids[0]]:'耳根'}).byBone[a.ids[0]].title,'耳根')
});
for(const portable of [false,true])test('local joint controls affect only the selected arm '+portable,async()=>{
 const {model}=await window.readAsset(new File([glb(1)],'actor.vrm'));
 model.data[1]=0;
 const r=new Function('model',kernel(portable)+';return rig(model)')(model);
 const arms=r.limits.filter(t=>!t.isLeg);
 r.configureParts({'左臂':{range:24,stiffness:80,friction:48},'左手掌':{range:33}});
 for(let i=0;i<120;i++)r.step(1/120,9.8);
 const state=r.snapshot();
 assert.ok(Math.abs(arms[0].range-.24)<.001);
 assert.ok(Math.abs(arms[0].tipRange-.33)<.001);
 assert.ok(arms[1].range>.8);
 assert.ok(Math.abs(state.parts['左臂'].friction-.48)<.001);
 assert.ok(Math.abs(state.parts['左臂'].stiffness-.8)<.001);
 assert.ok(r.P.every(q=>q.p.every(Number.isFinite)));
 r.configureParts({});r.restore(JSON.parse(JSON.stringify(state)));r.step(1/120,9.8);
 assert.ok(Math.abs(arms[0].range-.24)<.001);
 r.configureParts({});r.step(1/120,9.8);assert.equal(arms[0].range,arms[1].range)
});
for(const portable of [false,true])test('custom auxiliary bone bindings '+portable,async()=>{
 const {model}=await window.readAsset(new File([glb(1)],'actor.vrm'));
 model.data[1]=0;
 const root=model.bones.length;
 for(let i=0;i<3;i++)model.bones.push({label:'Unknown'+i,english:'',parent:i?root:4,pos:[.13+i*.05,1.65+i*.025,0]});
 const {r,manualRuns,rebuildBinding,physicalGroups}=new Function('model',kernel(portable)+'\n'+fs.readFileSync(__dirname+'/../desktop/groups.js','utf8')+';return {r:rig(model),manualRuns,rebuildBinding,physicalGroups}')(model);
 const bindings=manualRuns(model.bones,[root+1,root,root+2],'软体','头部');
 assert.equal(bindings.length,3);
 const next=rebuildBinding(model,r,bindings,[]);
 assert.equal(next.r.chains.length,3);
 assert.equal(physicalGroups(next.model,next.r,{}).byBone[root].type,'软体');
 for(let i=0;i<30;i++)next.r.step(1/120,9.8);
 assert.ok(next.r.P.every(q=>q.p.every(Number.isFinite)));
 const fixed=rebuildBinding(model,r,manualRuns(model.bones,[root],'刚性跟随','头部'),[]);
 assert.equal(fixed.r.active[root],fixed.r.cranium);
 assert.throws(()=>rebuildBinding(model,r,manualRuns(model.bones,[4],'链条','自动'),[]));
 assert.equal(r.chains.length,0)
});
