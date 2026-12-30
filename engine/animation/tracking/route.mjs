// Nerve samples animation intent against the current treads. No scene-wide timeline.
import {Vector3 as V,Quaternion as Q} from 'three';
import {surfaces} from './surface.mjs';
import {shoeProbe} from './running.mjs';

import {bindTake} from './fbx.mjs';

export function route(actor,sources,terrain){
const t=terrain.track;
const skin=surfaces(actor);
const [run,jump,roll]=sources.map((bytes,i)=>bindTake(actor,bytes,[24,42,35][i],skin));
const {scale}=run;
const stride=(run.frame(24).センター.v[2]-run.frame(0).センター.v[2])*scale;
const ground=terrain.floor;
const feet=shoeProbe(actor.model,actor.body).ids,soles=feet.flat();
const legs=actor.binding.layout.meta.limbs.filter(l=>l.isLeg);
const solid=[];
for(const i of new Set(actor.body.mesh.indices)){
 const j=16*i,label=actor.model.bones[actor.model.data[j+8]].label;
 if(!/Tail|Wings|Ears|しっぽ|尻尾/i.test(label))solid.push(3*i+1)
}
const unit=x=>Math.max(0,Math.min(1,x));
function fade(x){x=unit(x);return x*x*(3-2*x)}
function blend(a,b,w){
 const out={};
 for(const k of Object.keys(a))out[k]={
  q:new Q(...a[k].q).slerp(new Q(...b[k].q),w).normalize().toArray(),
  v:new V(...a[k].v).lerp(new V(...b[k].v),w).toArray()
 };
 return out
}
function sample(list,n){
 n=Math.max(0,Math.min(list.count,n));
 return blend(list.frame(Math.floor(n)),list.frame(Math.ceil(n)),n%1)
}
function move(keys,y,z=0){
 keys.センター.v[1]+=y/scale;keys.センター.v[2]+=z/scale;
 return keys
}
function flat(f){
 return move(sample(run,f%24),0,Math.floor(f/24)*stride)
}
function pose(keys){
 return actor.binding.evaluate(keys).points.map(p=>new V(...p).add(new V(...actor.origin)))
}
// Solve for an ankle above the tread, preserving the foot's world rotation.
function knee(keys,p,i,dy,dz){
 const [a,b,c]=legs[i].ids.map(id=>p[id]),s=i?'右':'左';
 const u=b.clone().sub(a),v=c.clone().sub(b);
 const target=c.clone().sub(a);target.y+=dy;target.z+=dz;
 const l=u.length(),r=v.length(),d=Math.min(l+r-.0001,target.length());
 const axis=target.normalize(),pole=new V(0,0,1).projectOnPlane(axis).normalize();
 const along=(l*l-r*r+d*d)/(2*d);
 const thigh=axis.clone().multiplyScalar(along).addScaledVector(pole,Math.sqrt(Math.max(0,l*l-along*along)));
 const shin=axis.clone().multiplyScalar(d).sub(thigh);
 const local=k=>new Q(...keys[k].q);
 const hip=local('下半身'),upper=hip.clone().multiply(local(s+'足'));
 const lower=upper.clone().multiply(local(s+'ひざ')),shoe=lower.clone().multiply(local(s+'足首'));
 upper.premultiply(new Q().setFromUnitVectors(u.normalize(),thigh.normalize()));
 lower.premultiply(new Q().setFromUnitVectors(v.normalize(),shin.normalize()));
 keys[s+'足'].q=hip.invert().multiply(upper).toArray();
 keys[s+'ひざ'].q=upper.invert().multiply(lower).toArray();
 keys[s+'足首'].q=lower.invert().multiply(shoe).toArray()
}
// Separate physical treads from alternating support beats.
const skip=t.skip??1,pitch=t.width*skip,entryZ=t.first+(skip-1)*t.width;
const firstBeat=56,lastBeat=t.jump-4,period=(lastBeat-firstBeat)/(t.steps/skip-1);
const atJump=skip===1?stride*4:t.edge-1.10;
const high=skip>1;
function stair(f){
 if(f<=44)return flat(f);
 const beat=(f-firstBeat)/period;
 const phase=f<firstBeat?f:f<lastBeat?firstBeat+12*beat:116+f-lastBeat;
 const keys=flat(phase);
 const p=pose(keys),hip=(p[0].z+p[2].z)*.5;
 const w=fade((f-44)/13)*fade((t.jump-f)/8);
 const z=entryZ+.11+beat*pitch;
 const dz=f<firstBeat?(z-hip)*fade((f-44)/12):f>lastBeat?
   (z-hip)*(1-fade((f-lastBeat)/4))+(atJump-stride*5)*fade((f-lastBeat)/4):z-hip;
 const altitude=k=>k<0?0:terrain.levels[Math.min(t.steps-1,(k+1)*skip-1)];
 const n0=Math.floor(beat),u=beat-n0;
 const up=altitude(n0)+(altitude(n0+1)-altitude(n0))*u-(high?.086:.038)*w;
 skin.positions(keys,soles);
 for(let i=0;i<2;i++){
  const ankle=p[legs[i].ids[2]];
  const n=Math.floor((beat-i+.3)/2)*2+i;
  const since=(beat-n)*10;
  const step=k=>entryZ+(high?.06:.186)+k*pitch;
  const travel=fade((since-3)/14);
  // Lift the knee early, pass the stair nosing, then lower onto a fixed
  // location. The ankle can roll forward during push-off.
  const advance=step(n)+2*pitch*travel+.028*fade((since-1)/3)*(1-travel);
  const base=altitude(n),next=altitude(n+2);
  const swing=fade((since-3)/8)*fade((17-since)/5);
  let low=Infinity;
  for(const j of feet[i])low=Math.min(low,skin.original[j]);
  const lift=base+(next-base)*fade((since-4)/(high?9:7))+swing*(high?.035:.083)-low*(1-fade((since-2)/3))*.75;
  const k=fade((f-(i?48:44))/8)*fade((t.jump-f)/(i?4:9));
  const entry=step(0)-(high?.042:.112)-1.9*fade((54-f)/18);
  const path=i?advance:entry+(advance-entry)*fade((f-54)/8);
  const dx=(path-ankle.z-dz)*k;
  let required=-Infinity;
  for(const j of feet[i])required=Math.max(required,ground(skin.original[j+1]+dx+dz+.025)-skin.original[j]);
  const approach=i?0:.035*fade((f-47)/3)*fade((56-f)/5);
  const dy=Math.max(required,up+(lift-up)*k+approach)-up;
  if(Math.abs(dy)+Math.abs(dx)>1e-5)knee(keys,p,i,dy,dx)
 }
 for(const [bone,angle] of [['上半身',high?.24:.17],['首',high?-.16:-.10]]){
  const tilt=new Q().setFromAxisAngle(new V(1,0,0),angle*w);
  keys[bone].q=tilt.multiply(new Q(...keys[bone].q)).toArray()
 }
 return move(keys,up,dz)
}
// Running exit. The hips continue the incoming run, independent of the
// slower root track in the jumping take. Keep its airborne articulation.
const speed=stride/24;
function launch(f){
 const k=f-t.jump,dt=f-t.push,air=t.land-t.push;
 const u=unit(dt/air);
 const take=sample(jump,dt<0?Math.max(0,14+dt):14+u*18+Math.max(0,f-t.land));
 const running=move(flat(k),terrain.height,atJump);
 const w=fade((dt+1)/6);
 const keys=blend(running,take,w);
 const tilt=.17*fade(k/9)+.18*fade((u-.52)/.48);
 for(const [bone,angle] of [['上半身',tilt],['首',-.34*tilt]]){
  const q=new Q().setFromAxisAngle(new V(1,0,0),angle);
  keys[bone].q=q.multiply(new Q(...keys[bone].q)).toArray()
 }
 const p=pose(keys),hip=p[0].lerp(p[2],.5);
 // Integrate a short acceleration during the approach. Horizontal
 // velocity is continuous across release and through first contact.
 const drive=.012,steps=t.push-t.jump;
 const travel=k*speed+drive*(k<=steps?k*k/(2*steps):k-steps/2);
 const z=atJump+actor.origin[2]+travel;
 const seconds=air/30,v=(4.905*seconds*seconds-terrain.height-.07)/seconds;
 const time=dt/30;
 const y=dt<0
  ?terrain.height+.83+.08*unit((dt+4)/4)**2
  :terrain.height+.91+v*time-4.905*time*time;
 return move(keys,(Math.max(.62,y)-hip.y)*fade((dt+6)/2),(z-hip.z)*fade(k/4))
}
function leap(f){
 if(t.push)return launch(f);
 const stretch=t.land-t.jump-32;
 const k=f-t.jump;
 const flight=unit((k-20)/(12+stretch));

 return move(sample(jump,k-stretch*flight),terrain.height*(1-flight*flight),atJump)
}
let z0,rz,finishZ;
const rollAt=f=>sample(roll,35*(f-t.roll+6)/(t.resume-t.roll+6));

function tumble(f){
 z0??=leap(t.land).センター.v[2]*scale;
 rz??=rollAt(t.land).センター.v[2]*scale;
 const keys=rollAt(f);
 const z=keys.センター.v[2]*scale;
 return move(keys,0,z0+.88*(z-rz)-z)
}

function sequence(f){
 if(f<t.jump)return stair(f);
 if(t.push&&f<t.roll+2){
  if(f<t.land-1)return leap(f);
  const a=leap(f),b=tumble(f),u=fade((f-t.land+1)/7);
  const keys=blend(a,b,u);
  // Start pitching into the roll at impact; keep the incoming
  // path until contact, then hand travel to the shoulder roll.
  const transfer=fade((f-t.land)/6);
  keys.センター.v[2]=a.センター.v[2]+(b.センター.v[2]-a.センター.v[2])*transfer;
  keys.センター.v[1]=a.センター.v[1]+(b.センター.v[1]-a.センター.v[1])*transfer;
  return keys
 }
 if(f<t.land)return leap(f);
 if(f<t.roll+2)return blend(leap(f),tumble(f),fade((f-t.land)/(t.roll+2-t.land)));
 if(f<t.resume-5)return tumble(f);
 finishZ??=tumble(t.resume).センター.v[2]*scale;
 const next=move(flat(24+f-t.resume),0,finishZ-stride);
 return f<t.resume?blend(tumble(f),next,fade((f-t.resume+5)/5)):next
}

// Short local window for clearance during impact. An edit invalidates
// every pending pose, including positions sampled by the predictive drive.
const window=new Map();
let revision=-1,maxFrame=0;
function row(f){
 if(window.has(f))return window.get(f);
 maxFrame=Math.max(f,maxFrame);
 const keys=sequence(f);
 let correction=0;
 if(f>=t.jump&&f<t.resume){
  skin.positions(keys,solid);
  let low=Infinity;
  for(const j of solid){
   const floor=t.push?ground(skin.original[j+1],skin.original[j-1]):(f<t.jump+16?terrain.height:0);
   low=Math.min(low,skin.original[j]-floor)
  }
  correction=Math.max(0,-low)
 }
 const v={keys,correction};
 window.set(f,v);
 if(window.size>32)window.delete(window.keys().next().value);
 return v
}
function at(f){
 if(revision!==terrain.revision){window.clear();revision=terrain.revision}
 const r=row(f);
 if(r.final)return r.final;
 if(f<t.jump||f>=t.resume)return r.keys;
 let lift=0;
 for(let d=-8;d<=8;d++){
  if(f+d>=t.jump&&f+d<t.resume)lift=Math.max(lift,row(f+d).correction-.009*d*d)
 }
 return r.final=move({...r.keys,センター:{...r.keys.センター,v:r.keys.センター.v.slice()}},lift)
}
function read(sec){
 const f=Math.min(t.end,Math.max(0,sec*30));
 return blend(at(Math.floor(f)),at(Math.ceil(f)),f%1)
}
return {at,read,get size(){return window.size},get maxFrame(){return maxFrame}}
}
