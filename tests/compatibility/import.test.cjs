const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const {glb,fbx}=require('../fixtures/fixtures.cjs');
global.window={};global.self=global;
require('../../runtime/loaders/loaders.js');
const {kernel,read}=require('../fixtures/kernel.cjs');
const source=kernel()+'\n'+read('src/scene/scene');
const {rig,hybridSurface,scene,sim}=new Function('let dirty=false;const gpu={upload(){},remove(){}};'+source+
 ';const ball=makeBall(),sim=ball.sim;sim.surface=hybridSurface(ball.model,sim);return {rig,hybridSurface,sim,scene:window.castScene}')();
for(const version of [0,1])test('VRM '+version+' maps human bones, weights, and jaw',async()=>{
 const {model,avatar}=await window.readAsset(new File([glb(version)],'avatar.vrm'));
 assert.ok(avatar&&model.jaw.length===2);
 assert.ok(model.bones.find(b=>b.label==='leftHand').pos[0]>0);
 const r=rig(model),s=r.surface=hybridSurface(model,r);
 s.jaw.target=1;
 for(let i=0;i<48;i++){
  r.step(1/120,9.8);s.advance(1/120,true);s.sync();s.display(true)
 }
 assert.ok(s.jaw.x>.95&&s.base.every(Number.isFinite)&&s.out.every(Number.isFinite))
});
test('GLB world transform, placement, collision, occlusion and removal',async()=>{
 const asset=await window.readAsset(new File([glb()],'floor.glb'));
 assert.equal(asset.model.data[1],1);
 const p=scene.addProp(asset);
 p.y=.5;p.z=0;p.update();
 assert.deepEqual(p.query([0,.54,0],.2),[0,.5,0]);
 assert.equal(p.surface.pick([0,2,0],[0,-1,0]).d,1.5);
 sim.top.p=sim.top.old=[0,1.8,0];scene.prepare();
 for(let i=0;i<120;i++)sim.step(1/120,9.8);
 assert.ok(Math.abs(sim.top.p[1]-1.14)<.015);
 p.x=4;p.update();assert.equal(p.query([0,.54,0],.2),null);
 scene.removeProp(p);assert.equal(scene.props.length,0);
});
test('ASCII FBX becomes a static triangle',async()=>{
 const asset=await window.readAsset(new File([fbx],'wall.fbx'));
 assert.equal(asset.avatar,false);assert.equal(asset.model.faces.length,3);
 const p=scene.addProp(asset);assert.ok(Math.abs(p.surface.base[0]+.5)<1e-5);scene.removeProp(p)
});
test('Missing VRM metadata fails explicitly',async()=>{
 await assert.rejects(window.readAsset(new File([glb()],'bad.vrm')),/人形扩展/)
});
test('compressed binary FBX',async()=>{
 const {binaryFBX}=require('../fixtures/fixtures.cjs');
 const asset=await window.readAsset(new File([binaryFBX()],'mesh.fbx'));
 assert.equal(asset.model.faces.length,3);assert.ok(asset.model.data.every(Number.isFinite))
});
test('pressure changes vertex normals smoothly and rigid translation does not',()=>{
 const ball=new Function(source+';return makeBall()')();
 const s=hybridSurface(ball.model,ball.sim),bends=new Int8Array(s.out.length);
 assert.equal(s.contactBends(bends),null);
 for(let j=0;j<s.out.length;j+=4){s.out[j]=.03;s.out[j+3]=.01}
 s.contactBends(bends);
 assert.ok(bends.every((x,i)=>i%4===3||x===0));
 for(let j=0;j<s.base.length;j+=3)s.out[j/3*4]=.1*s.base[j+1];
 s.contactBends(bends);
 assert.ok(bends.some((x,i)=>i%4!==3&&Math.abs(x)>5));
 for(let i=64*20;i<64*21-1;i++){
  for(let j=0;j<3;j++)assert.ok(Math.abs(bends[i*4+j]-bends[i*4+4+j])<5)
 }
});

for(const [type,jointName] of [
 ['standard',key=>key],
 ['Mixamo',key=>'mixamorig:'+key[0].toUpperCase()+key.slice(1).replace('UpperArm','Arm').replace('LowerArm','ForeArm').replace('UpperLeg','UpLeg').replace('LowerLeg','Leg')],
 ['side suffix',key=>key.replace(/^(left|right)(.*)$/,(_,side,part)=>part+'.'+side[0].toUpperCase())]
])test('GLB humanoid with '+type+' joints uses the ragdoll solver',async()=>{
 const {model,avatar}=await window.readAsset(new File([glb(0,{jointName})],'figure.glb'));
 assert.ok(avatar&&model.jaw?.length===2);assert.ok(model.bones.find(b=>b.label==='leftHand').pos[0]>0);
 const r=rig(model),s=r.surface=hybridSurface(model,r);
 r.push([.12,.4,.7]);s.jaw.target=1;
 for(let i=0;i<60;i++){r.step(1/120,9.8);s.advance(1/120,true)}
 s.sync();s.display(true);
 assert.equal(r.limits.length,4);assert.ok(s.jaw.x>.9&&s.base.every(Number.isFinite))
});
test('a non-humanoid skin stays static even if some joint names match',async()=>{
 const {avatar,model}=await window.readAsset(new File([glb(1,{jointName:key=>key==='leftLowerLeg'?'other':key})],'object.glb'));
 assert.equal(avatar,false);assert.equal(model.bones.length,1)
});
test('static selection returns the closest visible prop, follows edits and forgets deleted objects',async()=>{
 const asset=await window.readAsset(new File([glb()],'panel.glb'));
 const p=scene.addProp(asset),q=scene.addProp(asset);
 p.x=q.x=3;p.y=.5;q.y=.75;p.update();q.update();
 const down=()=>scene.trace([3,3,-1],[0,-1,0]).prop;
 assert.equal(down(),q);scene.removeProp(q);assert.equal(down(),p);
 p.pitch=90;p.size=2;p.update();
 assert.equal(down(),undefined);
 assert.ok(p.query([3,1,-.99],.03));
 assert.equal(scene.trace([3,1,2],[0,0,-1]).prop,p);
 p.reset();assert.equal(p.pitch,0);assert.equal(p.size,1);
 assert.equal(scene.trace([0,3,-1],[0,-1,0]).prop,p);
 scene.removeProp(p);assert.equal(scene.trace([0,3,-1],[0,-1,0]).prop,undefined)
});
for(const version of [0,1])test('VRM '+version+' remaps shared vertex tables per primitive',async()=>{
 const {model}=await window.readAsset(new File([glb(version,{split:true})],'split.vrm'));
 assert.equal(model.nv,4);
 assert.deepEqual([...model.faces],[1,0,1,2,3,2]);
 assert.deepEqual(model.jaw.map(row=>row[0]),[0,2])
});
