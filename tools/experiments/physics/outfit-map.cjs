'use strict';
const {add,sub,len,check}=require('./assets.cjs');
const {trial,mapPose}=require('./active.cjs');
function extract(m){
 const groups={body:[],upper:[],lower:[]};
 m.mats.forEach((a,i)=>{
  const name=a.label+' '+(a.english||'');
  if(a.hidden||a.color[3]<.12||/metal|leather|trans?parent|金属|皮革/i.test(name))return;
  if(/jacket|shirt|vest|coat|blouse|sweater|上衣|シャツ|上着|外套|セーター/i.test(name))groups.upper.push(i);
  else if(/pants|shorts|trouser|裤|褲|ズボン|パンツ/i.test(name))groups.lower.push(i);
  else if(/bodyskin|^body\b|身体|肌|素体|胴体/i.test(name))groups.body.push(i);
 });
 if(!groups.body.length||!(groups.upper.length+groups.lower.length))return null;
 const sources=[],faces=[],ranges={};
 for(const [kind,materials] of Object.entries(groups)){
  const start=sources.length,first=faces.length;
  for(const index of materials){
   const mat=m.mats[index],weld=new Map();
   for(let j=mat.start;j<mat.start+mat.size;j+=3){
    const tri=[];
    for(let k=0;k<3;k++){
     const i=m.faces[j+k],v=i*16;
     // Weld only UV splits with identical skinning, never across layers.
     const key=m.data.subarray(v,v+3).join(',')+'/'+m.data.subarray(v+8,v+16).join(',');
     if(!weld.has(key)){weld.set(key,sources.length);sources.push(new Set())}
     const id=weld.get(key);
     sources[id].add(i);tri.push(id);
    }
    if(new Set(tri).size===3)faces.push(tri);
   }
  }
  ranges[kind]={start,count:sources.length-start,faces:faces.length-first,materials};
 }
 const split=ranges.body.count;
 check(split&&split<sources.length&&ranges.body.faces,'empty surface');
 return {sources:sources.map(s=>[...s]),faces,ranges,split};
}
function motions(bin,r,g){
 const width=Math.min(.20,Math.max(.10,len(sub(g.legs[0].a.r,g.legs[1].a.r))/2));
 const {track}=trial(bin,'step',width);
 const step=track.slice(0,80).map(s=>mapPose(r,g,s.p));
 const arc=(v,i,j,t)=>{
  const q=v.slice(),c=Math.cos(t),s=Math.sin(t);
  q[i]=v[i]*c-v[j]*s;q[j]=v[i]*s+v[j]*c;return q;
 };
 // The earlier walking proxy has no lateral arm motion. Give its hanging
 // arms clearance from the hips before testing garment contact on that pose.
 for(const f of step)for(const {a,b,c,d} of g.arms){
  const shoulder=f[g.id(a)-1],elbow=f[g.id(b)-1];
  const side=Math.sign(a.r[0]),angle=side*.43;
  for(const q of [c,d]){
   const v=arc(sub(f[g.id(q)-1],elbow),0,1,angle*.48);
   f[g.id(q)-1]=add(add(shoulder,arc(sub(elbow,shoulder),0,1,angle)),v);
  }
  f[g.id(b)-1]=add(shoulder,arc(sub(elbow,shoulder),0,1,angle));
 }
 // Prescribed joint sweeps on the original rest pose, with a short release.
 function sweep(raise){
  return Array.from({length:80},(_,k)=>{
   const u=Math.sin(Math.PI*Math.min(1,k/64))**2;
   const f=g.rest.map(p=>p.slice());
   function turn(a,b,i,j,t){
    f[g.id(b)-1]=add(f[g.id(a)-1],arc(sub(b.r,a.r),i,j,t*u));
   }
   if(raise){
    for(const {a,b,c,d} of g.arms){
     const side=Math.sign(b.r[0]-a.r[0]);
     turn(a,b,0,1,side*1.62);
     for(const q of [c,d])turn(b,q,0,1,side*2.02);
    }
   }else{
    const {a,b,c,d}=g.legs[0];
    turn(a,b,1,2,-1.36);turn(b,c,1,2,.72);turn(c,d,1,2,.72);
   }
   return f;
  });
 }
 return {raise:sweep(true),bend:sweep(false),step};
}
// Match engine/renderer/webgl/render.js linear blend skinning, including the normal matrix.
function samples(m,map,matrices){
 const data=m.data,n=map.sources.length,buf=new Float32Array(n*6*matrices.length);
 let t=0;
 for(const mat of matrices)for(const [i] of map.sources){
  const v=16*i;
  for(let k=0;k<4;k++){
   const w=data[v+12+k],b=data[v+8+k]*16;
   if(!w)continue;
   check(b>=0&&b<mat.length,'invalid binding');
   for(let a=0;a<3;a++){
    const j=b+a;
    buf[t+a]+=w*(data[v]*mat[j]+data[v+1]*mat[j+4]+data[v+2]*mat[j+8]+mat[j+12]);
    buf[t+a+3]+=w*(data[v+3]*mat[j]+data[v+4]*mat[j+4]+data[v+5]*mat[j+8]);
   }
  }
  t+=6;
 }
 return buf;
}
module.exports={extract,motions,samples};
