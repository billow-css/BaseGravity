const test=require('node:test'),assert=require('node:assert/strict');
const context={};
for(const file of ['../../src/liver/preview.js','../../src/liver/liver.js'])
 require('node:vm').runInNewContext(require('node:fs').readFileSync(require.resolve(file),'utf8'),context);
const data=new Float32Array(48),ear={},head={},groups=[ear,head,head];
for(let i=0;i<3;i++){data[i*16+8]=i;data[i*16+12]=1}
test('Liver framing respects narrow viewports and does not move the selection',()=>{
 const points=[[-1,1,0],[1,3,2]];
 const wide=context.liverFrame(points,900,600,2),narrow=context.liverFrame(points,300,600,2);
 assert.deepEqual([...wide.target],[0,2,1]);assert.equal(narrow.d,wide.d*2);
 assert.deepEqual(points,[[-1,1,0],[1,3,2]])
});
test('Liver keeps single bones in front of the camera and skips empty selections',()=>{
 assert.ok(context.liverFrame([[0,1,0]],800,600,1).d>=.25);
 assert.equal(context.liverFrame([],800,600,1),null);
 assert.equal(context.liverFrame([[0,1,0]],0,600,1),null)
});
test('named parts share bones without modifying saved or invalid selections',()=>{
 const raw=[{name:'左耳',ids:[0,1,1]},{name:'双耳',ids:[0,1,2,99]},{name:'已删除',ids:[-1]}];
 const parts=context.liverNamedParts(raw,[{},{},{}]);
 assert.equal(parts.length,2);assert.deepEqual([...parts[0].ids],[0,1]);
 parts[0].ids.pop();assert.deepEqual([...parts[1].ids],[0,1,2]);
 assert.deepEqual(raw[0].ids,[0,1,1]);assert.equal(context.liverNamedParts(undefined,[]).length,0)
});
const pick=w=>context.liverSurfaceBone({ids:[0,1,2],w},data,groups);
test('shared spine does not merge coat and body, including duplicate labels',()=>{
 const mats=[0,3].map(start=>({start,size:3,label:'fabric'}));
 const mesh={bones:[{}],mats,faces:[0,1,2,3,4,5],data:new Float32Array(96)};
 for(let i=0;i<6;i++)mesh.data[16*i+12]=1;
 const {regions,byBone,byMaterial}=context.liverRegions(mesh);
 assert.equal(regions.size,2);
 assert.deepEqual([...byBone[0]],[0,1]);
 assert.equal(byMaterial.get(mats[1]).id,1);
 assert.notEqual(byMaterial.get(mats[0]),byMaterial.get(mats[1]))
});
test('head region lists all influenced bones but skips expression overlays and zero weights',()=>{
 const mats=[{start:0,size:3},{start:0,size:3,expressionLayer:true},{size:0}];
 const {regions,byBone}=context.liverRegions({bones:[{},{},{},{}],mats,faces:[0,1,2],data});
 assert.equal(regions.size,1);
 assert.deepEqual([...regions.get(0).ids],[0,1,2]);
 assert.equal(byBone[3].size,0)
});
test('Liver uses the exact surface hit near the ear',()=>assert.equal(pick([.9,.05,.05]),0));
test('Liver sums influences belonging to the same part',()=>assert.equal(pick([.4,.25,.35]),2));
test('Liver ignores missing or unweighted hits',()=>{
 assert.equal(context.liverSurfaceBone(null,data,groups),-1);
 assert.equal(pick([0,0,0]),-1);
});
test('Liver drive stages round-trip through the actor physics profile',()=>{
 const vm=require('node:vm');
 const env=vm.createContext({jointPresets:{natural:{}},$:()=>({min:0,max:999}),clamp:(x)=>x,
  document:{createElement:()=>({children:[],append(...items){this.children.push(...items)},addEventListener(k,f){this[k]=f}})}});
 for(const file of ['../../src/liver/liver.js','../../src/liver/inspector/inspector.js','../../src/explore/interaction/active-grip.js'])
  vm.runInContext(require('node:fs').readFileSync(require.resolve(file),'utf8'),env);
 const controls=env.liverDriveControls({reset(){}},{});
 const boxes=controls.demoBox.children.slice(1,6).map(row=>row.children[1]);
 const actor={drive:{enabled:true},tune(){},surface:{settings:{}}};
 const keys=['armTrial','predictSteps','legTrial','coordinate','adaptive'];
 let stage;
 controls.onStage(value=>stage=value);
 controls.setStage(0);
 boxes[4].checked=true;boxes[4].onchange();boxes[4].change();
 assert.equal(stage,5);
 for(const level of [stage,4,3,2,1,0,undefined,6,-1,2.5]){
  const values=env.liverSettings(JSON.parse(JSON.stringify({physics:{driveStage:level}})));
  controls.setStage(values.driveStage);
  env.tuneActor(actor,values);
  const expected=keys.map((_,i)=>Number.isInteger(level)&&level<=5&&i<level);
  assert.deepEqual(boxes.map(x=>x.checked),expected);
  assert.deepEqual(keys.map(k=>actor.drive[k]),expected)
 }
 actor.drive.armTrial=true;actor.drive.phase='stand';
 const target=[1,2,3];
 actor.step=(dt,g,grip)=>assert.equal(grip.target,target);
 env.activeGripResponse().step(actor,1/120,9.8,{target})
});
