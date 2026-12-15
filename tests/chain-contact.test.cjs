const {test}=require('node:test'),assert=require('node:assert/strict');
const {kernel}=require('./kernel.cjs');
// A narrow strip of body mesh between two adjacent chain nodes. Both endpoints
// are outside the contact radius. Geometry uses a single shared material.
function fixture(portable,side,strip=true){
 const {attachChainMesh,collisionMesh}=new Function(kernel(portable)+';return {attachChainMesh,collisionMesh}')();
 const node=(x,y,prev,w)=>({r:[x,.02,0],p:[x,y,0],old:[x,prev,0],w,l:.08,floor:0});
 const nodes=[node(-.08,.02,.02,0),node(0,side,.02,1),node(.08,side,.02,1)];
 const r={chains:[{kind:'链条',ids:[0,1,2],nodes}],pose:{fixed:new Set()},step(){}};
 const data=[],faces=[],xyz=[];
 function vertex(x,y,z,id){xyz.push(x,y,z);data.push(x,y,z,0,1,0,0,0,id,0,0,0,1,0,0,0)}
 for(let i=0;i<3;i++){
  const x=nodes[i].r[0];vertex(x,.02,.012,i);vertex(x,.02,-.012,i);vertex(x,.032,0,i);
  faces.push(i*3,i*3+1,i*3+2)
 }
 if(strip){vertex(.034,0,-.1,3);vertex(.034,0,.1,3);vertex(.046,0,0,3);faces.push(9,10,11)}
 const nv=data.length/16,mats=[{start:0,size:faces.length,color:[1,1,1,1]}];
 const surface={base:new Float32Array(xyz),out:new Float32Array(nv*4),outputVersion:1};
 attachChainMesh({nv,mats,data,faces:new Uint32Array(faces)},r,surface,collisionMesh);
 return {r,nodes,surface}
}
for(const portable of [false,true]){
 test('root filtering is adjustable and preserves external samples '+portable,()=>{
  const {r,nodes,surface}=fixture(portable,.006);
  const chain=r.chains[0];
  nodes[0].p[1]=nodes[0].old[1]=nodes[1].old[1]=.006;
  for(const v of [9,10,11])surface.base[v*3]-=.08;
  const external=r.chainMesh.samples.length;
  r.step(1/120,0);assert.equal(nodes[1].p[1],.006);
  chain.skipRoot=0;r.step(1/120,0);assert.ok(nodes[1].p[1]>.006);
  assert.equal(r.chainMesh.samples.length,external);
  const other=fixture(portable,.006);other.r.chains[0].skipRoot=2;
  other.r.step(1/120,0);assert.equal(other.nodes[2].p[1],.006);
  other.r.chains[0].skipRoot=1;other.r.step(1/120,0);assert.ok(other.nodes[2].p[1]>.009)
 });
 test('a single segment keeps its free tip in contact '+portable,()=>{
  const {r,nodes,surface}=fixture(portable,.006);
  // Restrict this fixture to its first segment and place the obstacle at its tip.
  r.chains[0].nodes.pop();r.chainMesh.samples.splice(0,r.chainMesh.samples.length,...r.chainMesh.samples.filter(s=>s.b===nodes[1]));
  for(const v of [9,10,11])surface.base[v*3]-=.04;
  r.step(1/120,0);assert.ok(nodes[1].p[1]>.009)
 });
 test('body mesh stops an inter-node contact '+portable,()=>{
  const {r,nodes}=fixture(portable,.006);r.step(1/120,0);
  assert.ok(nodes[1].p[1]>.009&&nodes[2].p[1]>.009);
  assert.deepEqual(nodes[0].p,[-.08,.02,0]);
 });
 test('thin mesh crossings resolve to the approach side '+portable,()=>{
  const {r,nodes}=fixture(portable,-.004);r.step(1/120,0);
  assert.ok(nodes[1].p[1]>0&&nodes[2].p[1]>0,JSON.stringify(nodes))
 });
 test('self skin and locked nodes are excluded '+portable,()=>{
  const {r,nodes}=fixture(portable,.02,false);r.step(1/120,0);
  assert.equal(nodes[1].p[1],.02);
  const locked=fixture(portable,.006);locked.r.pose.fixed.add(locked.nodes[1]);locked.r.step(1/120,0);
  assert.equal(locked.nodes[1].p[1],.006)
 });
}
