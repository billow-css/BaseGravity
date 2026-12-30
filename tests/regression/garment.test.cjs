const {test}=require('node:test'),assert=require('node:assert/strict');
const {kernel}=require('../fixtures/kernel.cjs');
function fixture(build,label='Skirt',normal=1,rest=.12,pocket=false){
 const data=[],faces=[];
 for(let y=0;y<5;y++)for(let x=0;x<9;x++){
  data.push((x-4)*.035,.6+y*.05,rest,0,0,normal,0,0,0,0,0,0,1,0,0,0);
  if(y<4&&x<8){const i=y*9+x;faces.push(i,i+1,i+9,i+9,i+1,i+10)}
 }
 const bodySize=faces.length;
 if(pocket){
  for(const i of [22,23,31]){
   const vertex=data.slice(16*i,16*i+16);
   vertex[2]+=.008;vertex[5]=-1;data.push(...vertex)
  }
  faces.push(45,46,47)
 }
 const model={data:new Float32Array(data),faces:new Uint32Array(faces),nv:data.length/16,
  mats:[{label,start:0,size:bodySize,tex:-1,color:[1,1,1,1]}]};
 if(pocket)model.mats.push({label:'Pocket',start:bodySize,size:3,tex:-1,color:[1,1,1,1]});
 const point=y=>({r:[0,y,0],p:[0,y,0],old:[0,y,0],w:1,radius:.08});
 const a=point(.55),b=point(.85),m=[1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1];
 const s=build(model,{skin:()=>m,body:[a,b],P:[a,b],capsules:[{a,b,r:.08,group:'左腿'}],
   limits:[],chains:[],tails:[],active:[],top:{},pose:{fixed:new Set()}});
 s.settings.g=0;
 function move(z,shift=0){
  s.advance(1/120,true);
  for(const q of [a,b]){q.old=q.p.slice();q.p[2]=z}
  m[14]=shift;s.sync();s.display(true);
  return s.pt(model.nv>22?22:0)[2]-shift
 }
 return {s,move,model}
}
for(const portable of [false,true]){
 const build=new Function(kernel(portable)+';return hybridSurface')();
 test('an oblique skirt normal must clear the new closest point on the shin '+portable,()=>{
  const {s,move}=fixture((model,rig)=>{
   for(let i=0;i<model.nv;i++)model.data.set([0,.8,.6],i*16+3);
   return build(model,rig)
  });
  move(0);
  const z=move(.11);
  assert.ok(s.pt(22)[1]>.73&&s.pt(22)[1]<.85);
  assert.ok(z>=.195-1e-5,'remaining overlap '+(.195-z))
 });
 test('moving a skirt also raises the visible panel over it '+portable,()=>{
  for(const outer of ['Uniform','Skirt']){
   const {s,move,model}=fixture((m,rig)=>{
    const count=m.nv;
    const panel=m.data.slice();
    for(let i=0;i<count;i++)panel[16*i+2]+=.012;
    m.data=new Float32Array([...m.data,...panel]);
    m.nv+=count;
    m.mats.push({...m.mats[0],label:outer,start:m.faces.length});
    m.faces=new Uint32Array([...m.faces,...m.faces.map(i=>i+count)]);
    return build(m,rig)
   });
   move(0);const inside=move(.07),outside=s.pt(67)[2];
   assert.ok(inside>=.155-1e-5&&outside>=inside+.0029,[inside,outside]);
   model.mats[1].hidden=true;
   s.display(true);
   assert.ok(s.pt(22)[2]>=.155-1e-5)
  }
 });
 test('large cloth triangles clear a limb even when their corners already do '+portable,()=>{
  const {s,move}=fixture((m,rig)=>{
   const v=m.data.slice(0,48);
   for(const [i,x] of [-.075,.05,.05].entries())v.set([x,.6+.05*i,.12],16*i);
   m.data=v;m.faces=new Uint32Array([0,1,2]);m.mats[0].size=3;m.nv=3;
   return build(m,rig)
  });
  move(0);move(.044);
  const z=(s.pt(0)[2]+s.pt(1)[2]+s.pt(2)[2])/3;
  assert.ok(z>.1235&&z<=.128001,'centroid '+z)
 });
 test('outerwear classification and shorts smoothing retain limb clearance '+portable,()=>{
  for(const label of ['外套','Shorts','短裤']){
   const {s,move}=fixture(build,label);
   assert.equal(s.renderLayers[0],3);
   move(0);
   for(let i=1;i<=48;i++){
    const target=.2*Math.min(i/32,1);
    const dz=move(target)-target;
    const gap=Math.hypot(s.pt(22)[0],dz);
    assert.ok(dz>0&&gap>=.085-1e-5,label+' gap '+gap)
   }
  }
 });
 test('shorts share motion with pocket trim on a separate sheet '+portable,()=>{
  const {s,move}=fixture(build,'Shorts',1,.12,true);
  assert.ok(Math.abs(move(0)-.12)<1e-6);
  for(let i=0;i<16;i++){
   const z=move(.14);
   assert.ok(z>.15,String(z));
   const gap=s.pt(45)[2]-z;
   assert.ok(gap>0&&gap<.017,'pocket gap '+gap);
   assert.ok(Math.abs(s.pt(23)[2]-z)<.017)
  }
 });
 test('fast thigh motion, sustained contact, release '+portable,()=>{
  const {s,move}=fixture(build);
  assert.equal(s.backend,portable?'portable':'wasm');
  assert.ok(Math.abs(move(0)-.12)<1e-6);
  assert.ok(move(.031)>.12,'anticipate contact');
  for(let i=0;i<35;i++){
   const z=move(.15);
   assert.ok(z>=.23499&&z<.30,'contact depth '+z)
  }
  assert.ok(s.pt(25)[2]>.1201,'load did not spread');
  for(let i=0;i<180;i++)move(0);
  assert.ok(Math.abs(s.pt(22)[2]-.12)<.001);
 });
 test('lining recovery preserves fitted rest clearance '+portable,()=>{
  const {move,s}=fixture(build,'Skirt',-1,.064);
  for(let i=0;i<12;i++)assert.ok(Math.abs(move(0)-.064)<1e-6);
  assert.ok(Math.abs(move(.03)-.094)<1e-5);
  const after=s.captureDynamics().cloth;
  s.display(true);
  assert.deepEqual(s.captureDynamics().cloth,after);
  s.settings.cloth=0;
  assert.ok(Math.abs(move(.05)-.064)<1e-6)
 });
 test('no prediction from common translation or hidden and tight clothing '+portable,()=>{
  const {move,model}=fixture(build);
  move(0);move(.034);for(let i=0;i<100;i++)move(.034);
  assert.ok(Math.abs(move(.044,.01)-.12)<1e-5);
  const hidden=fixture(build);hidden.model.mats[0].hidden=true;
  assert.ok(Math.abs(hidden.move(.12)-.12)<1e-6);
  assert.ok(Math.abs(fixture(build,'Tights').move(.12)-.12)<1e-6)
 })
}
