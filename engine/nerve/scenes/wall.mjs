// Adapt only the forward contact radii of a frontal wall scene. Read the
// last solved skin, never correct vertices or advance the character here.
import {access} from '../../../dist/nerve/native/host.mjs';
export class Wall {
 constructor(world,body,z){
  if(!Number.isFinite(z)||z<6||z>21)throw RangeError('墙距须在 6 至 21 米之间');
  this.remove=world.addStaticMesh([-3,0,z,3,0,z,3,3,z,-3,3,z],[0,1,2,0,2,3]);
  this.body=body;this.z=z;
  const {r,model,samples}=access(body);
  const nodes=[r.top,...r.limits.filter(l=>!l.isLeg).map(l=>l.d)];
  this.pads=nodes.map(node=>{
   const sample=samples.find(s=>s.b===node&&(s.a===node||s.t===1));
   return {node,sample,base:sample.radius,ids:[]}
  });
  const group=model.bones.map(({label})=>/^(頭|首)/.test(label)?0:
   /^[左右](手首|親指|人指|中指|小指|薬指)/.test(label)?(label.startsWith('左')?1:2):-1);
  for(const i of new Set(body.mesh.indices)){
   const id=group[model.data[16*i+8]];
   if(id>=0)this.pads[id].ids.push(i*3+2)
  }
  this.xyz=body.writePositions()
 }
 install(){}
 ready(){}
 after(){
  if(this.z-this.body.position[2]>1.45)return;
  this.body.writePositions(this.xyz);
  for(const {ids,node,sample,base} of this.pads){
   let front=node.p[2]+base;
   for(const i of ids)front=Math.max(front,this.xyz[i]);
   sample.radius=Math.min(2.6*base,front-node.p[2]+.009)
  }
 }
 dispose(){
  for(const {sample,base} of this.pads)sample.radius=base;
  this.remove()
 }
}
