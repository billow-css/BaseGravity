const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const {glb}=require('../fixtures/fixtures.cjs'),{kernel}=require('../fixtures/kernel.cjs');
global.window={};global.self=global;require('../../runtime/loaders/loaders.js');
const groupSource=fs.readFileSync(__dirname+'/../../src/scene/objects/groups.js','utf8');
test('legacy root options remain inert while ordinary chain settings apply',()=>{
 const {applyChainSettings}=new Function(kernel()+';'+groupSource+';return {applyChainSettings}')();
 const chain={ids:[4,5,6],kind:'尾巴'},r={chains:[chain],configureParts(){}};
 const config={'family:尾巴':{rootSegments:3,softness:65},'chain:4':{ignoreRoot:false,rootSegments:2,damping:80}};
 const original=structuredClone(config);
 applyChainSettings(r,config);
 assert.deepEqual(config,original);
 assert.equal(chain.softness,.65);assert.equal(chain.damping,.8);assert.ok(!('skipRoot' in chain))
 config['chain:4'].floorContact=false;applyChainSettings(r,config);assert.equal(chain.floorContact,false);
 delete config['chain:4'].floorContact;applyChainSettings(r,config);assert.equal(chain.floorContact,null)
});
test('accessories keep legacy switches independent and round-trip explicit groups',()=>{
 const {accessoryProfile,accessoryList,toggleAccessory}=new Function(groupSource+';return {accessoryProfile,accessoryList,toggleAccessory}')();
 const mats=[{size:3},{size:6},{size:3},{size:3,expressionLayer:true}];
 assert.equal(accessoryList(mats,{0:'眼镜',1:'眼镜'}).length,2);
 const items=[{ids:[1,0],name:'眼镜'},{ids:[2],name:'耳环'}];
 const saved=JSON.parse(JSON.stringify(accessoryProfile(items)));
 const loaded=accessoryList(mats,saved.parts,saved.accessoryGroups);
 assert.deepEqual(loaded,items);
 assert.equal(toggleAccessory(mats,loaded[0].ids),false);
 assert.deepEqual(mats.slice(0,2).map(m=>m.hidden),[true,true]);assert.equal(mats[2].hidden,undefined);
 assert.equal(toggleAccessory(mats,loaded[0].ids),true);
 assert.deepEqual(mats.slice(0,2).map(m=>m.hidden),[false,false]);
 assert.deepEqual(accessoryList(mats,{0:'眼镜',1:'眼镜',3:'表情'},[[0,1,1,3,42],[1]]),[{ids:[0,1],name:'眼镜'}]);
});
test('identically named hair chains stay separate and reset one property at a time',()=>{
 const {physicalGroups,chainParameter,applyChainSettings}=new Function(kernel()+'\n'+groupSource+';return {physicalGroups,chainParameter,applyChainSettings}')();
 const bones=Array.from({length:4},()=>({label:'Hair',english:'',pos:[0,1,0]}));
 const chains=[[0,1],[2,3]].map(ids=>({ids,kind:'头发'}));
 const r={chains,active:[],configureParts(){}};
 const {groups,byBone}=physicalGroups({bones},r);
 assert.equal(groups.length,2);assert.notEqual(groups[0].title,groups[1].title);
 assert.equal(byBone[0],byBone[1]);assert.notEqual(byBone[0],byBone[2]);
 const config={'family:头发':{softness:70},'chain:0':{softness:30,damping:150}};
 const read=()=>chainParameter(config,chains[0],'softness',{softness:80});
 applyChainSettings(r,config);assert.equal(chains[0].softness,.3);assert.equal(chains[1].softness,.7);
 assert.deepEqual(read(),{value:30,source:'单链'});
 delete config['chain:0'].softness;applyChainSettings(r,config);
 assert.deepEqual(read(),{value:70,source:'分组'});assert.equal(chains[0].damping,1.5);
 delete config['family:头发'];assert.deepEqual(read(),{value:80,source:'默认'})
});
for(const portable of [false,true])test('ear groups inherit and override physical settings '+portable,async()=>{
 const {model}=await window.readAsset(new File([glb(1)],'test.vrm'));
 model.data[1]=0;
 for(const [name,x] of [['J_Sec_Ear_L',.1],['右耳',-.1]]){
  for(let i=0;i<3;i++)model.bones.push({label:i?name+i:name,english:'',parent:i?model.bones.length-1:4,pos:[x,1.59+i*.065,0]})
 }
 const {r,physicalGroups,applyChainSettings}=new Function('model',kernel(portable)+'\n'+fs.readFileSync(__dirname+'/../../src/scene/objects/groups.js','utf8')+';return {r:rig(model),physicalGroups,applyChainSettings}')(model);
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
 const {r,manualRuns,rebuildBinding,physicalGroups}=new Function('model',kernel(portable)+'\n'+fs.readFileSync(__dirname+'/../../src/scene/objects/groups.js','utf8')+';return {r:rig(model),manualRuns,rebuildBinding,physicalGroups}')(model);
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
