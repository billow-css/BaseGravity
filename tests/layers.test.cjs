const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const surface=new Function(['rig','surface'].map(f=>fs.readFileSync(__dirname+'/../hybrid/'+f+'.js','utf8')).join('\n')+';return hybridSurface')();

// A coarse body panel under two finer garments. The centre of the outer
// panel is directly over a triangle edge and far from any skin vertex.
function panels(labels,merge=false){
 const data=[],faces=[],mats=[],matrices=[],centres=[];
 const root={r:[0,1,0],radius:.065};
 for(const [layer,n] of [1,4,10].entries()){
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
 const s=surface(model,rig);
 const depths=()=>[(s.pt(1)[2]+s.pt(2)[2])/2,s.pt(centres[1])[2],s.pt(centres[2])[2]];
 return {s,depths,matrices,mats,centres}
}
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
