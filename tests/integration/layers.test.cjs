const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const surface=new Function(require('../fixtures/kernel.cjs').kernel()+';return hybridSurface')();

// A coarse body panel under two finer garments. The centre of the outer
// panel is directly over a triangle edge and far from any skin vertex.
function panels(labels,merge=false,scale=1,build=surface){
 const data=[],faces=[],mats=[],matrices=[],centres=[];
 const root={r:[0,1,0],radius:.065};
 for(const [layer,baseN] of [1,4,10].entries()){
  const n=baseN*scale;
  const start=faces.length,first=data.length/16;
  matrices.push(1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1);
  for(let y=0;y<=n;y++)for(let x=0;x<=n;x++){
   data.push((x/n-.5)*.26,1+(y/n-.5)*.26,[.10,.11,.116][layer],0,0,1,0,0,layer,0,0,0,1,0,0,0);
   if(x===n||y===n)continue;
   const a=first+y*(n+1)+x,b=a+n+1;
   faces.push(a,a+1,b,b,a+1,b+1)
  }
  centres.push(layer?first+n*(n+2)/2:null);
  mats.push({label:labels[layer],start,size:faces.length-start,tex:-1,color:[1,1,1,1]})
 }
 if(merge){mats.length=1;mats[0].size=faces.length}
 const model={data:new Float32Array(data),faces:new Uint32Array(faces),nv:data.length/16,mats};
 const rig={skin:()=>matrices,body:[root],capsules:[{a:root,b:root,r:root.radius}],limits:[],chains:[],tails:[],active:[],top:{}};
 const s=build(model,rig);
 const depths=()=>[(s.pt(1)[2]+s.pt(2)[2])/2,s.pt(centres[1])[2],s.pt(centres[2])[2]];
 return {s,depths,matrices,mats,centres}
}
test('cloth simulation welds duplicated render vertices along garment seams',()=>{
 const data=[],faces=[];
 function quad(x0,x1){
  const first=data.length/16;
  for(const [x,y] of [[x0,.9],[x1,.9],[x0,1.1],[x1,1.1]])
   data.push(x,y,.12,0,0,1,0,0,0,0,0,0,1,0,0,0);
  faces.push(first,first+1,first+2,first+2,first+1,first+3)
  return x0===0?[first,first+2]:[first+1,first+3]
 }
 const left=quad(-.1,0),right=quad(0,.1);
 const model={data:new Float32Array(data),faces:new Uint32Array(faces),nv:data.length/16,
  mats:[{label:'Jacket',start:0,size:faces.length,tex:-1,color:[1,1,1,1]}]};
 const point={r:[0,1,0],p:[0,1,0],old:[0,1,0],w:1,radius:.04};
 const matrices=[1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1];
 const rig={skin:()=>matrices,body:[point],capsules:[{a:point,b:point,r:point.radius}],
  limits:[],chains:[],tails:[],active:[{a:point,b:point}],pose:{fixed:new Set()},top:{}};
 const s=surface(model,rig);Object.assign(s.settings,{cloth:1});
 const hit=s.pick([-.05,1,.5],[0,0,-1]);assert.ok(hit);s.start(hit);
 for(let i=0;i<30;i++){s.advance(1/120,false);s.sync();s.display(false)}
 for(let i=0;i<2;i++)assert.deepEqual(s.pt(left[i]),s.pt(right[i]));
});
test('cloth proxy mass is stable when render tessellation is refined',()=>{
 const coarse=panels(['Skin','Inner','Sleeve'],false,1).s.clothMass;
 const fine=panels(['Skin','Inner','Sleeve'],false,2).s.clothMass;
 assert.ok(Math.abs(coarse-fine)<1e-9,`${coarse} vs ${fine}`)
});
test('registered material layers receive ordered render priority',()=>{
 const {s}=panels(['Skin','Inner','Jacket']);
 assert.deepEqual(s.renderLayers,[1,2,3])
});
for(const [name,labels,merged] of [
 ['numbered materials',['mat01','mat02','mat03']],
 ['shared material',['Material'],true],
 ['Japanese body and uniform',['素体','シャツ','制服']],
 ['VRM naming',['Body_SKIN','Inner','Tops_CLOTH']]
])test('pressure propagates through '+name,()=>{
 const {s,depths,centres}=panels(labels,merged);
 const rest=depths();
 const hit=s.pick([0,1,.6],[0,0,-1]);assert.ok(hit);
 Object.assign(s.settings,{radius:.055,pressure:1,stiffness:80});
 s.start(hit);
 for(let i=0;i<50;i++){
  s.advance(1/120,false);s.display(false);
  const [skin,inner,outer]=depths();
  assert.ok(outer>inner&&inner>skin,'lost layer order '+depths())
 }
 const pressed=depths();
 assert.ok(pressed.every((z,i)=>rest[i]-z>.01),'no shared compression '+pressed);
 // The surface normal changes during indentation. Recast through the
 // deformed centre, which can move laterally from the original ray.
 const [x,y,z]=s.pt(centres[2]);
 assert.ok(Math.abs(s.pick([x,y,.6],[0,0,-1]).p[2]-z)<.0001);
 s.end();
 for(let i=0;i<240;i++)s.advance(1/120,false);
 s.display(false);assert.ok(depths().every((z,i)=>Math.abs(z-rest[i])<.0001))
});
test('a sleeve with different bone weights pushes the inner surface, unless hidden',()=>{
 const {s,matrices,depths,mats}=panels(['Skin','Inner','Sleeve']);
 matrices[46]=-.028;s.sync();s.display(false);
 const [skin,inner,outer]=depths();
 assert.ok(outer>inner&&inner>skin&&skin<.09,'sleeve failed '+depths());
 mats[2].hidden=true;s.display(false);
 assert.ok(Math.abs(depths()[0]-.10)<.00001);
 assert.ok(Math.abs(depths()[1]-.11)<.00001)
});
for(const portable of [false,true])test('hidden middle layer reconnects skin and sleeve '+(portable?'portable':'native'),()=>{
 const [build,native]=new Function(require('../fixtures/kernel.cjs').kernel(portable)+';return [hybridSurface,createSurfaceKernel]')();
 let calls=0;
 if(native){
  const bind=native.bindLayers;
  native.bindLayers=(...args)=>{calls++;return bind(...args)}
 }
 const {s,matrices,depths,mats}=panels(['Skin','Inner','Sleeve'],false,1,(model,rig)=>{
  model.mats[1].hidden=true;
  return build(model,rig)
 });
 assert.equal(s.backend,portable?'portable':'wasm');
 matrices[46]=-.028;s.sync();s.display(false);
 const exposed=depths();
 assert.ok(exposed[2]-exposed[0]>.007,'sleeve penetrated skin '+exposed);
 assert.ok(Math.abs(exposed[1]-.11)<.00001);
 // Keep the pose fixed: new pairs must refresh normals even without sync().
 for(let i=0;i<2;i++){
  mats[1].hidden=false;
  assert.equal(s.needsDisplay(false),true);
  s.display(false);
  assert.equal(s.needsDisplay(false),false);
  const [skin,inner,outer]=depths();
  assert.ok(skin<inner&&inner<outer,'lost layer order '+depths());
  mats[1].hidden=mats[2].hidden=true;s.display(false);
  assert.ok(Math.abs(depths()[0]-.10)<.00001);
  mats[2].hidden=false;s.display(false);
  assert.deepEqual(depths(),exposed);
  assert.deepEqual(s.renderLayers,[1,2,3])
 }
 const before=calls;
 if(native)assert.ok(before>0);
 s.sync();s.display(false);s.display(false);
 assert.equal(calls,before,'rebuilt the bind pose without a visibility change')
});
test('compression follows a rotating joint during a sideways grab',()=>{
 const {s,matrices,depths,centres}=panels(['Body','Inner','Jacket']);
 const hit=s.pick([0,1,.6],[0,0,-1]),grip={target:[0,1,.116]};
 const contact=s.start(hit);
 s.bindGrab(grip,contact,grip.target);
 for(let i=0;i<=60;i++){
  const a=i/60*1.9,x=Math.sin(a),z=Math.cos(a);
  for(let n=0;n<3;n++){
   const m=n*16,shift=n===2?-.016*Math.sin(a):0;
   matrices[m]=z;matrices[m+2]=-x;matrices[m+8]=x;matrices[m+10]=z;
   matrices[m+12]=x*shift;matrices[m+14]=z*shift
  }
  grip.target=[.04*x,1,.116];s.sync();s.advance(1/120,false);s.display(false);
  const depth=i=>{const p=s.pt(i);return p[0]*x+p[2]*z};
  const skin=(depth(1)+depth(2))/2,inner=depth(centres[1]),outer=depth(centres[2]);
  assert.ok(skin<inner&&inner<outer,'layer order reversed at '+i);
  assert.ok(s.out.every(Number.isFinite))
 }
 assert.ok(depths().every(Number.isFinite))
});

for(const portable of [false,true])test('layer contact persists in cloth once per update '+(portable?'portable':'native'),()=>{
 const build=new Function(require('../fixtures/kernel.cjs').kernel(portable)+';return hybridSurface')();
 const {s,matrices}=panels(['Skin','Inner','Sleeve'],false,1,build);
 matrices[46]=-.028;s.sync();
 s.advance(1/120,false);
 const before=s.captureDynamics().cloth;
 s.display(false);
 const after=s.captureDynamics().cloth;
 assert.ok(after.some((v,i)=>i%9===8&&Math.abs(v-before[i])>.0001));
 s.display(false);
 assert.deepEqual(s.captureDynamics().cloth,after);
 matrices[46]=0;s.sync();
 for(let i=0;i<120;i++){s.advance(1/120,false);s.display(false)}
 assert.ok(s.captureDynamics().cloth.every((v,i)=>i%9!==8||Math.abs(v)<.0001))
});
