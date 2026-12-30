// Synthetic PMX mesh with several bone naming conventions and optional morphs.
function fixture(enc,width,style,version,extra=[],alpha=1){
 const parts=[],write=(...n)=>parts.push(Buffer.from(n));
 function int(i,w=4){const b=Buffer.alloc(w);b.writeIntLE(i,0,w);parts.push(b)}
 function floats(...values){for(const x of values){const b=Buffer.alloc(4);b.writeFloatLE(x);parts.push(b)}}
 function text(s){const b=Buffer.from(s,enc?'utf8':'utf16le');int(b.length);parts.push(b)}
 const index=i=>int(i,width),other=width===4?1:2;
 write(80,77,88,32);floats(version);write(8,enc,1,width,other,other,width,width,other);
 text('独立测试');text('Independent');text('');text('');
 const names=[
 ['頭','足','ひざ','足首','腕','ひじ','手首'],
 ['头','大腿','小腿','脚','上臂','小臂','手'],
 ['Head','UpLeg','Leg','Foot','Arm','ForeArm','Hand'],
 ['Head','UpperLeg','LowerLeg','Foot','UpperArm','LowerArm','Hand'],
 ['head','thigh','shin','foot','upper_arm','forearm','hand']
 ][style];
 const bones=[[names[0],[0,1.62,0],-1]];
 for(let i=0;i<2;i++){
  const sign=i?-1:1,base=bones.length;
  for(const [j,[x,y,z]] of [[.12,.94,0],[.12,.51,.04],[.12,.09,0],[.22,1.44,0],[.48,1.3,0],[.76,1.15,0]].entries()){
   const key=names[j+1],label=style<2?(i?'右':'左')+key:style===4?key+(i?'.R':'.L'):(style===2?'mixamorig:':'')+(i?'Right':'Left')+key;
   bones.push([label,[sign*x,y,z],j%3===0?-1:base+j-1])
  }
 }
 int(bones.length*3);
 for(const [bone,[,pos]] of bones.entries())for(let j=0;j<3;j++){
  floats(pos[0]+(j-1)*.04,pos[1]+(j===1?.06:-.03),pos[2],0,0,-1,0,0,0,0,0,0);
  const type=(bone+j)%(version===2?4:5);write(type);index(bone);
  if(type===1||type===3){index(-1);floats(1);if(type===3)floats(...Array(9).fill(0))}
  if(type===2||type===4){index(-1);index(-1);index(-1);floats(1,0,0,0)}
  floats(1)
 }
 int(bones.length*3);for(let i=0;i<bones.length*3;i++)index(i);
 int(0);int(1);text('装饰');text('Goggles');floats(1,1,1,alpha);write(...Array(49).fill(0));
 int(-1,other);int(-1,other);write(0,1,0);text('');int(bones.length*3);
 int(bones.length);
 for(const [name,pos,parent] of bones){
  text(style===2?'':name);text(style===2?name:'');floats(...pos);index(parent);int(0);write(0,0);floats(0,.1,0)
 }
 int(4+extra.length);
 function morph(name,panel,type,id,values){text(name);text('');write(panel,type);int(1);index(id);floats(...values)}
 morph('OO',2,0,1,[.5]);morph('special',0,1,0,[.04,0,0]);
 morph('自定义微笑',3,1,1,[0,.022,0]);morph('cycle',2,0,3,[1]);
 for(const entry of extra)morph(...entry);
 int(0);int(0);int(0);if(version>2)int(0);
 return Uint8Array.from(Buffer.concat(parts)).buffer
}
module.exports=fixture;
