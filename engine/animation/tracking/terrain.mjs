import t from './course.json' with {type:'json'};
export {t};
const defaultTrack=t;
export const height=t.steps*t.rise;
export function ground(z,x=0){
 if(z<t.first||z>=t.edge||Math.abs(x)>t.half)return 0;
 return Math.min(t.steps,1+Math.floor((z-t.first)/t.width))*t.rise
}

// One terrain instance per world. Completed treads cannot move under a foot.
export function liveTerrain(config=defaultTrack){
 const t={...config};
 const levels=Array.from({length:t.steps},(_,i)=>(i+1)*t.rise);
 let revision=0,locked=0,native;
 // Use the current drop, not a constant fraction of the jump take.
 function timing(){
  if(!t.push)return;
  const lift=1.22,drop=levels.at(-1)+.07;
  const flight=(lift+Math.sqrt(lift*lift+19.62*drop))/9.81;
  t.land=t.push+Math.round(30*flight);
  t.roll=t.land+4;t.resume=t.land+39
 }
 timing();
 function floor(z,x=0){
  if(z<t.first||z>=t.edge||Math.abs(x)>t.half)return 0;
  return levels[Math.min(t.steps-1,Math.floor((z-t.first)/t.width))]
 }
 function restore(profile){
  if(locked||profile.length!==t.steps)throw Error('仅可在起点载入完整地形');
  for(let i=0;i<t.steps;i++){
   const rise=profile[i]-(profile[i-1]??0);
   if(!(rise>=.0799&&rise<=.1401))throw Error('台阶高度超出范围')
  }
  levels.splice(0,t.steps,...profile);
  timing();native?.setTreads(...levels);revision++
 }
 function setRise(cm){
  if(!Number.isInteger(cm)||cm<8||cm>14)throw Error('台阶高度范围为 8–14 cm');
  if(locked===t.steps)return false;
  let h=locked?levels[locked-1]:0;
  for(let i=locked;i<t.steps;i++)levels[i]=h+=cm/100;
  timing();native?.setTreads(...levels);revision++;return true
 }
 return {track:t,floor,levels,setRise,restore,
  get revision(){return revision}, get locked(){return locked},
  get height(){return levels[t.steps-1]},
  bind(api){
   if(api.setTreads?.length!==t.steps)throw Error('请重新构建台阶碰撞模块');
   native=api;native.setTreads(...levels)
  },
  guard(body){
   const p=body.joints;
   const lead=Math.max(body.position[2]+.35,p[14].position[2]+.14,p[20].position[2]+.14);
   locked=Math.max(locked,Math.min(t.steps,1+Math.floor((lead-t.first)/t.width)))
  }
 }
}
