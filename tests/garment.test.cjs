const {test}=require('node:test'),assert=require('node:assert/strict');
const {kernel}=require('./kernel.cjs');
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
  return s.pt(22)[2]-shift
 }
 return {s,move,model}
}
for(const portable of [false,true]){
 const build=new Function(kernel(portable)+';return hybridSurface')();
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
