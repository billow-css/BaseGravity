'use strict';
// A procedural skin for the synthetic humanoid in tests/fixtures/fixtures.cjs.
// Each shell follows one bone. No external mesh, material or texture files.
module.exports=function mannequin(m){
 const data=[],faces=[],mats=[];
 const body=[.78,.84,.91,1],joint=[.18,.24,.32,1],accent=[.21,.78,.73,1];
 function shell(bone,offset,radius,color=body){
  const id=m.bones.findIndex(b=>b.label===bone);
  if(id<0)throw Error('Missing demo bone '+bone);
  const center=offset.map((x,k)=>x+m.bones[id].pos[k]);
  const base=data.length/16,start=faces.length,n=20,rings=12;
  for(let i=0;i<=rings;i++){
   const a=Math.PI*i/rings;
   for(let j=0;j<n;j++){
    const b=2*Math.PI*j/n;
    const dir=[Math.sin(a)*Math.cos(b),Math.cos(a),Math.sin(a)*Math.sin(b)];
    const normal=dir.map((d,k)=>d/radius[k]),length=Math.hypot(...normal);
    data.push(...dir.map((d,k)=>center[k]+radius[k]*d),...normal.map(x=>x/length),0,0,id,0,0,0,1,0,0,0);
    if(i===rings)continue;
    const p=base+i*n+j,q=base+i*n+(j+1)%n;
    if(i)faces.push(p,q,p+n);
    if(i+1<rings)faces.push(q,q+n,p+n)
   }
  }
  mats.push({label:bone,english:bone,tex:-1,start,size:faces.length-start,color:color.slice()})
 }
 shell('hips',[0,.012,0],[.184,.122,.12],joint);
 shell('spine',[0,.02,0],[.137,.159,.101],joint);
 shell('chest',[0,-.01,0],[.215,.207,.128]);
 shell('chest',[0,.035,.121],[.044,.016,.008],accent);
 shell('neck',[0,0,0],[.069,.098,.069],joint);
 shell('head',[0,.081,0],[.121,.146,.123]);
 shell('head',[0,.087,.078],[.109,.061,.056],joint);
 shell('head',[0,.086,.133],[.047,.007,.005],accent);
 for(const side of ['left','right']){
  const sign=side==='left'?1:-1;
  const limb=(part,x,y,z,rx,ry,rz,color)=>shell(side+part,[sign*x,y,z],[rx,ry,rz],color);
  limb('UpperArm',0,0,0,.073,.077,.078,accent);
  limb('UpperArm',.138,0,0,.133,.055,.058);
  limb('LowerArm',0,0,0,.052,.052,.052,joint);
  limb('LowerArm',.118,0,0,.112,.053,.052);
  limb('Hand',0,0,0,.04,.04,.04,joint);
  limb('Hand',.058,0,0,.076,.034,.056,accent);
  limb('UpperLeg',0,-.192,0,.083,.206,.089);
  limb('LowerLeg',0,0,0,.068,.069,.066,joint);
  limb('LowerLeg',0,-.195,0,.066,.181,.07);
  limb('Foot',0,0,0,.052,.059,.051,joint);
  limb('Foot',0,-.036,.054,.075,.053,.14,accent)
 }
 return {...m,name:'Mannequin',nv:data.length/16,data:Float32Array.from(data),
  faces:Uint32Array.from(faces),mats,presets:[],jaw:null}
};
