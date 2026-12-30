const {test}=require('node:test'),assert=require('node:assert/strict');
const {kernel,read}=require('../fixtures/kernel.cjs'),fixture=require('../fixtures/pmx-fixture.cjs');
const {parsePMX,rig,hybridSurface,collisionMesh,applyMeshVisibility,meshVisibility,toggleAccessory,accessoryPages,accessoryList}=
 new Function([kernel(),read('engine/formats/pmx/pmx'),read('src/scene/objects/groups'),
 'return {parsePMX,rig,hybridSurface,collisionMesh,applyMeshVisibility,meshVisibility,toggleAccessory,accessoryPages,accessoryList}'].join('\n'))();
test('PMX zero-alpha mesh stays hidden on legacy load, then supports picking and contact after reveal',()=>{
 const file=fixture(1,1,0,2,[],0),model=parsePMX(file,true),m=model.mats[0];
 assert.equal(parsePMX(file).mats[0].color[3],0);
 assert.equal(m.sourceAlpha,0);assert.ok(m.hidden);
 applyMeshVisibility(model.mats,{hidden:[]});assert.ok(m.hidden);
 const r=rig(model),s=r.surface=hybridSurface(model,r,[]);r.reset(0);s.reset();
 const p=[0,1,2].map(k=>(s.pt(0)[k]+s.pt(1)[k]+s.pt(2)[k])/3);
 const ray=()=>s.pick([p[0],p[1],p[2]+1],[0,0,-1]);
 const near=()=>collisionMesh(model,s)(p,.01);
 assert.ok(!ray()&&!near());
 assert.ok(toggleAccessory(model.mats,[0]));
 assert.equal(m.color[3],1);assert.ok(ray()&&near());
 const profile=JSON.parse(JSON.stringify(meshVisibility(model.mats)));
 assert.deepEqual(profile,{hidden:[],revealed:[0]});
 toggleAccessory(model.mats,[0]);assert.ok(!ray()&&!near());
 applyMeshVisibility(model.mats,profile);assert.ok(ray());
 applyMeshVisibility(model.mats,{hidden:[0],revealed:[0]});assert.ok(!ray());
});
test('originally visible materials keep original opacity and ordinary visibility settings',()=>{
 const {mats}=parsePMX(fixture(0,2,1,2,[],.55),true),alpha=mats[0].color[3];
 assert.ok(Math.abs(alpha-.55)<1e-5);
 assert.deepEqual(accessoryPages(mats,[]).alternate,[]);
 applyMeshVisibility(mats,{hidden:[0]});assert.ok(mats[0].hidden);
 assert.deepEqual(meshVisibility(mats),{hidden:[0],revealed:[]});
 toggleAccessory(mats,[0]);assert.equal(mats[0].color[3],alpha)
});
test('alternate mesh page includes unnamed candidates, honors registered groups and omits helper layers',()=>{
 const mats=['Scarf','Scarf B','Sleeve','Clasp','emo-star','helper','', 'Shadow'].map((label,i)=>({label,size:12,defaultHidden:!!i,hidden:!!i}));
 const items=accessoryList(mats,{0:'围巾',2:'袖口',3:'袖口'},[[2,3]]);
 const {regular,alternate}=accessoryPages(mats,items);
 assert.deepEqual(regular,[{ids:[0],name:'围巾'}]);
 assert.deepEqual(alternate.map(a=>a.ids),[[2,3],[1],[6]]);
 assert.ok(toggleAccessory(mats,[2,3]));
 assert.deepEqual(meshVisibility(mats),{hidden:[],revealed:[2,3]});
 assert.equal(mats[1].hidden,true);
 assert.equal(accessoryPages(mats,items).alternate.length,3)
});
