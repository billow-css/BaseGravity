import {t as base,ground} from './terrain.mjs';
// Reference time and drive time are distinct. Never change the clock
// seen by the left viewport, even while previewing the next footfall.
export function runLoop(clip,scale,lead=5,course=false,track=base){
 if(!clip.fullBody)throw Error('前跑需要完整的躯干与腿部轨道');
 const {duration,sample}=clip;
 const direct=track===null;
 const advance=course||direct?0:sample(duration).センター.v[2]-sample(0).センター.v[2];
 const speed=advance*scale/duration;
 function continuous(t){
  if(course||direct)return sample(Math.max(0,Math.min(duration,t)));
  const lap=Math.floor(t/duration);
  const keys=sample(t-lap*duration);
  const c=keys.センター;
  keys.センター={q:c.q,v:[c.v[0],c.v[1],c.v[2]+lap*advance]};
  return keys
 }
 // Keep the native packet inside its finite 1 km validation range.
 clip.loop=false;clip.duration=course||direct?duration:duration*30;clip.sample=continuous;
 return {speed,duration,lead,
  armLead:4,rootLead:3.75,lift:.030,upLead:10,
  drive(s,c,dt,reader){
   if(!c.playing||!this.lead)return reader(s,c,dt);
   const offset=dt*this.lead*Math.min(1,c.time/.18);
   // Hips have a faster servo than the arms. Lead them separately
   // without advancing the playback clock. Avoid extra lift in support.
   c.sample=t=>{
    const weight=Math.min(1,c.time/.18);
    const keys=continuous(t+offset),arms=continuous(t+offset+dt*this.armLead*weight);
    for(const k in keys)if(/^[左右](腕|ひじ|手首)$/.test(k))keys[k]=arms[k];
    const ahead=continuous(t+dt*this.rootLead*weight);
    const shift=keys.センター.v.slice();
    keys.センター={...keys.センター,v:shift};
    shift[2]=ahead.センター.v[2];
    const acrobat=course?Math.max(0,Math.min(1,(t*30-track.jump)/5,(track.resume+6-t*30)/6)):0;
    const z=shift[2]*scale;
    const climb=course?Math.max(0,Math.min(1,(z-track.first+.7)/.48,(track.first+track.width*track.steps+.46-z)/.4)):0;
    shift[1]=continuous(t+dt*(this.upLead-5*acrobat-4*climb)*weight).センター.v[1];
    shift[1]+=weight*(1-acrobat-.58*climb)*this.lift/scale*Math.max(0,Math.min(1,(shift[1]*scale+.05)/.065));
    if(course&&track.push){
     // The extended shoe rolls past the toe of the collision proxy.
     const toe=(t*30-track.push+.7)/2.1;
     shift[1]+=.019*Math.exp(-toe*toe)/scale
    }else if(course){
     // Account for the toe projecting beyond the contact sphere on push-off.
     const phase=t*30-track.jump;
     const pulse=(at,width)=>Math.exp(-(((phase-at)/width)**2));
     shift[1]+=(.022*pulse(3.6,2.3)+.060*pulse(9,3.2))/scale
    }
    return keys
   };
   try{return reader(s,c,dt)}finally{c.sample=continuous}
  }}
}

export function shoeProbe(model,body,course=false,level=ground){
 const ids=[[],[]];
 for(const i of new Set(body.mesh.indices)){
  const j=16*i;
  if(model.data[j+1]>.19)continue;
  const label=model.bones[model.data[j+8]]?.label;
  if(/^[左右](足|ひざ)/.test(label))ids[+(label[0]==='右')].push(3*i+1)
 }
 if(ids.some(a=>!a.length))throw Error('未找到双脚鞋底');
 function floor(p){
  return ids.map(part=>{
   let j=part[0];
   const gap=n=>p[n]-(course?level(p[n+1],p[n-1]):0);
   for(const n of part)if(gap(n)<gap(j))j=n;
   return {y:gap(j),z:p[j+1],id:j}
  })
 }
 function report(p){
  const [a,b]=floor(p).map(q=>q.y);
  const left=a<=.008,right=b<=.008;
  return left&&right?'双脚近地':left?'左脚近地':right?'右脚近地':'双脚离地'
 }
 return {floor,report,ids}
}
