"use strict";
// A score stores intent only. The clock and interrupted intervals belong to the player.
function createAnchorSheet(){
 const copy=x=>JSON.parse(JSON.stringify(x));
 const check=ok=>{if(!ok)throw Error('摄影表数据无效，或当前角色与文件不匹配')};
 const order=(a,b)=>a.f-b.f;
 const fresh=cast=>({format:'BG-Anchor/1',cast,end:300,fps:30,next:1,tracks:[],ends:[],planes:[]});
 const id=s=>s.next++;
 const between=(a,b,t)=>a.map((v,i)=>v+(b[i]-v)*t);
 function curve(a,b,u){
  const t=1-u,n=Math.max(a.v.length,b.v.length);
  const v=Array.from({length:n},(_,i)=>{
   const x=a.v[i]??0;return x+((b.v[i]??0)-x)*u*u*(3-2*u)
  });
  // Handles are offsets relative to each end, in world units.
  for(let i=0;i<3&&i<v.length;i++)
   v[i]+=3*u*t*(t*(a.out?.[i]||0)+u*(b.in?.[i]||0));
  return v
 }
 // Old H keys and extended releases are stationary. A newly authored spatial
 // waypoint can explicitly carry its position, orientation and load onward.
 const holds=k=>k.type==='H'&&k.mode!=='move';
 const identity=[0,0,0,1];
 const norm=q=>q.map(v=>v/Math.hypot(...q));
 function multiply(a,b){
  const [x,y,z,w]=a,[i,j,k,l]=b;
  return norm([w*i+x*l+y*k-z*j,w*j+y*l+z*i-x*k,w*k+z*l+x*j-y*i,w*l-x*i-y*j-z*k])
 }
 function spin(axis,radians){
  return [...axis.map(x=>x*Math.sin(radians/2)),Math.cos(radians/2)]
 }
 // The camera's world axes are sampled at mouse-down, never at playback.
 function turnView(q,c,dx,dy){
  const arc=Math.hypot(dx,dy);
  if(!arc)return q;
  const axis=c.upV.map((x,i)=>(x*dx+c.rightV[i]*dy)/arc);
  return multiply(spin(axis,arc*Math.PI/240),q||identity)
 }
 function turnRoll(q,c,angle){
  return multiply(spin(c.forwardV,angle),q||identity)
 }
 function angles(q){
  const [x,y,z,w]=q||identity;
  const pitch=2*(w*y-x*z);
  if(Math.abs(pitch)>1-1e-10)return [2*Math.atan2(x,w)*180/Math.PI,Math.sign(pitch)*90,0];
  return [Math.atan2(2*(w*x+y*z),1-2*(x*x+y*y)),
   Math.asin(Math.max(-1,Math.min(1,2*(w*y-x*z)))),Math.atan2(2*(w*z+x*y),1-2*(y*y+z*z))]
   .map(v=>v*180/Math.PI)
 }
 function turnXYZ(degrees){
  return degrees.reduce((q,d,i)=>multiply(spin([0,1,2].map(j=>+(j===i)),d*Math.PI/180),q),identity)
 }
 function blend(a,b,u,limit=Infinity){
  if(!a&&!b)return null;
  a=a||identity;b=b||identity;
  let cosine=a.reduce((s,x,i)=>s+x*b[i],0);
  if(cosine<0){cosine=-cosine;b=b.map(x=>-x)}
  const angle=Math.acos(Math.min(1,cosine));
  if(angle<1e-7)return a.slice();
  const step=Math.min(u*angle,limit/2);
  const x=Math.sin(angle-step),y=Math.sin(step);
  return norm(a.map((v,i)=>x*v+y*b[i]))
 }
 // Per-anchor pin intervals override the authored trajectory without
 // removing its keys. Only the time handles differ between the two ends.
 function pinAt(t,f,inclusive=false){
  return t?.pins?.find(([c,r])=>c.f<=f&&(f<r.f||inclusive&&f===r.f))
 }
 function events(t){
  return t.pins?.length?[...t.keys,...t.pins.flat()].sort(order):t.keys
 }
 function setPin(pair,point){
  for(const k of pair)k.v=[...point.slice(0,3),0,0,0,1]
 }
 function pin(s,t,f,point){
  check(Number.isInteger(f)&&f>=0&&f<s.end&&point?.length>=3&&point.slice(0,3).every(Number.isFinite));
  if(t.kind!=='body'||pinAt(t,f,true))throw Error('请选择未钉固的空间锚');
  const next=t.pins?.find(([c])=>c.f>f)?.[0].f??s.end+1;
  const end=Math.min(f+s.fps,next-1,s.end);
  if(end<=f)throw Error('请为钉固留出至少一帧');
  const pair=[{type:'C',pin:true,space:'world',f},{type:'R',pin:true,space:'world',f:end}];
  setPin(pair,point);
  (t.pins??=[]).push(pair);t.pins.sort((x,y)=>x[0].f-y[0].f);
  return pair
 }
 function sample(track,f,project){
  const pin=pinAt(track,f);
  if(pin){
   const [a,b]=pin;
   return {v:a.v.slice(),c:a,a,b,pin:true,space:'world',progress:0}
  }
  const k=track.keys;
  let i=k.findLastIndex(p=>p.f<=f);
  if(i<0)return null;
  const a=k[i],b=k[i+1];
  if(track.kind==='actor'){
   const v=b?between(a.v,b.v,(f-a.f)/(b.f-a.f)):a.v.slice();
   v[0]=a.v[0];return {v,a}
  }
  if(a.type==='R'||!b)return null;
  const c=k.findLast((p,j)=>j<=i&&p.type==='C');
  const endpoint=track.binds?.findLast(p=>p.f<=f)?.id;
  const u=(f-a.f)/(b.f-a.f),flat=holds(a);
  const x=project?project(a):a,y=project?project(b):b;
  const turn=flat?x.turn:blend(x.turn,y.turn,u*u*(3-2*u));
  return {a,b,c,endpoint,turn,progress:flat?0:u*u*(3-2*u),v:flat?x.v.slice():curve(x,y,u)}
 }
 function pair(t,p){
  const c=t.keys.findLast(k=>k.f<=p.f&&k.type==='C');
  return [c,t.keys.find(k=>k.f>=p.f&&k.type==='R')]
 }
 // Split the cubic at its current sample. Inserting a waypoint for just
 // rotation or strength must not kink or retime the existing spatial path.
 function split(a,b,p){
  const u=(p.f-a.f)/(b.f-a.f),t=1-u,out=a.out||[0,0,0],into=b.in||[0,0,0];
  const tangent=out.map((x,i)=>t*t*x+2*t*u*(b.v[i]+into[i]-a.v[i]-x)-u*u*into[i]);
  if(a.out)a.out=out.map(x=>x*u);
  if(b.in)b.in=into.map(x=>x*t);
  p.in=tangent.map(x=>-u*x);p.out=tangent.map(x=>t*x)
 }
 function put(s,t,f,v,how='I'){
  f=Math.round(f);
  check(f>=0&&f<=s.end);
  if(pinAt(t,f,true))throw Error('请先取消此段钉固');
  const k=t.keys,at=k.find(p=>p.f===f);
  if(at){
   at.v=v.slice();
   if(how==='H'&&at.type==='R')return extend(s,t,at,f+s.fps);
   if(how==='R'&&at.type==='H'){
    const [,r]=pair(t,at);
    t.keys=k.filter(p=>p.f<=f||p.f>r.f);
    at.type='R';delete at.mode;delete at.out
   }
   return at
  }
  const seg=sample(t,f);
  let type='K';
  if(t.kind!=='actor'){
   if(seg){
    type=how==='H'?'H':'R';
    if(type==='R'){
     const [,r]=pair(t,seg.a);
     t.keys=k.filter(p=>p.f<f||p.f>r.f)
    }
   }else{
    if(how==='H')throw Error('请在抓取和释放之间插入中间帧');
    const end=Math.min(s.end,t.space?s.end:f+s.fps,(k.find(p=>p.f>f)?.f??s.end+1)-1);
    if(end<=f)throw Error('需要为释放帧留出至少一帧');
    type='C';k.push({type:'R',f:end,v:v.slice()})
   }
  }
  const p={type,f,v:v.slice()};
  if(t.kind==='body'&&seg){
   if(seg.turn)p.turn=seg.turn.slice();
   if(type==='H'){
    p.mode='move';
    if(!holds(seg.a))split(seg.a,seg.b,p)
   }
  }
  t.keys.push(p);t.keys.sort(order);return p
 }
 // Authoring is event based. A lone C carries no load until a later
 // edit supplies an actual duration. Only the trailing automatic R rolls.
 function record(s,t,f,v,action='edit'){
  f=Math.round(f);check(f>=0&&f<=s.end);
  if(pinAt(t,f,true))return null;
  if(t.kind==='actor')return put(s,t,f,v);
  const k=t.keys,at=k.find(p=>p.f===f),prev=k.findLast(p=>p.f<f);
  if(at){
   if(action==='R'&&at.type==='H')return put(s,t,f,v,'R');
   at.v=v.slice();return at
  }
  if(sample(t,f))return put(s,t,f,v,action==='R'?'I':'H');
  if(action==='I'){
   if(prev?.pending)throw Error('已有 C，拖动目标即可记录结束帧');
   if(k.some(p=>p.f>f))throw Error('请在已有动作之后开始下一次抓取');
   if(f>=s.end)throw Error('请先延长摄影表');
   if(prev?.auto)delete prev.auto;
   const c={type:'C',pending:true,f,v:v.slice()};
   k.push(c);k.sort(order);return c
  }
  if(!prev?.pending&&!prev?.auto)return null;
  if(prev.auto){
   delete prev.auto;prev.type='H';prev.mode='move'
  }else delete prev.pending;
  const r={type:'R',auto:true,f,v:v.slice()};
  k.push(r);k.sort(order);return r
 }
 function move(s,t,p,f){
  if(p.pin){
   const keys=t.pins.flat(),i=keys.indexOf(p);
   if(i>=0)p.f=Math.max((keys[i-1]?.f??-1)+1,Math.min(Math.round(f),(keys[i+1]?.f??s.end+1)-1));
   return
  }
  const i=t.keys.indexOf(p);
  if(i<0)return;
  p.f=Math.max(i?t.keys[i-1].f+1:0,Math.min(Math.round(f),(t.keys[i+1]?.f??s.end+(p.pending?0:1))-1))
 }
 function extend(s,t,p,f){
  if(p.pin)throw Error('直接拖动钉固的 R 调整时长');
  if(p.type!=='R')throw Error('只有释放帧可以复制延长');
  const to=Math.min(s.end,Math.round(f),(t.keys[t.keys.indexOf(p)+1]?.f??s.end+1)-1);
  if(to<=p.f)throw Error('释放帧右侧没有空间');
  const r={...copy(p),f:to};
  delete r.in;delete p.auto;
  p.type='H';t.keys.push(r);t.keys.sort(order);return r
 }
 function remove(t,p){
  if(p.pin){
   t.pins=t.pins.filter(pair=>!pair.includes(p));if(!t.pins.length)delete t.pins;
   return
  }
  if(p.pending||p.type==='H'||p.type==='K')t.keys=t.keys.filter(k=>k!==p);
  else{
   const [c,r]=pair(t,p);t.keys=t.keys.filter(k=>k.f<c.f||k.f>r.f)
  }
 }
 // A capsule is one channel per actor, even when the click lands on a
 // different triangle. Prefer the active span in pre-existing duplicate takes.
 function bodyTrack(tracks,actor,slot,f,current){
  const rows=tracks.filter(t=>t.kind==='body'&&t.actor===actor&&t.slot===slot);
  const active=rows.filter(t=>events(t).some(k=>k.f===f)||sample(t,f));
  if(active.length)return active.includes(current)?current:active[0];
  const prior=rows.filter(t=>events(t).at(-1)?.f<f);
  return prior.sort((a,b)=>events(b).at(-1).f-events(a).at(-1).f)[0]||
   (rows.includes(current)?current:rows[0])
 }
 // Preserve each old pick and its bindings. Non-overlapping duplicates
 // share a visual lane, while simultaneous anchors stay independently editable.
 function lanes(tracks){
  const rows=[];
  for(const t of tracks){
   const row=t.kind==='body'&&!t.pins?.length&&!t.binds?.length&&t.keys.length&&rows.find(group=>group.every(o=>
    o.kind===t.kind&&o.actor===t.actor&&o.slot===t.slot&&!o.pins?.length&&!o.binds?.length&&o.keys.length&&
    (o.keys.at(-1).f<t.keys[0].f||t.keys.at(-1).f<o.keys[0].f)));
   if(row)row.push(t);else rows.push([t])
  }
  return rows
 }
 function bind(t,f,id){
  t.binds=(t.binds||[]).filter(k=>k.f!==f);
  t.binds.push({f,id});t.binds.sort(order)
 }
 function validate(s,cast){
  check(s?.format==='BG-Anchor/1'&&JSON.stringify(s.cast)===JSON.stringify(cast));
  const int=(x,lo,hi)=>Number.isSafeInteger(x)&&x>=lo&&x<=hi;
  const val=(x,l=-10000,h=10000)=>Number.isFinite(x)&&x>=l&&x<=h;
  const vector=(v,n)=>Array.isArray(v)&&v.length===n&&v.every(x=>val(x));
  const ids=new Set(),unique=new Set();
  check(int(s.end,1,36000)&&[24,30,60].includes(s.fps)&&int(s.next,1,1e8));
  for(const list of [s.ends,s.planes,s.tracks]){
   check(Array.isArray(list)&&list.length<=512);
   for(const item of list){
    check(int(item.id,1,s.next-1)&&!ids.has(item.id)&&typeof item.name==='string');
    ids.add(item.id)
   }
  }
  const proxy=t=>check(int(t.slot,0,cast[t.actor].caps-1)&&val(t.t,0,1)&&vector(t.offset,3));
  for(const e of s.ends){check(int(e.actor,0,cast.length-1));proxy(e)}
  for(const p of s.planes)check(vector(p.p,3)&&vector(p.n,3)&&(!p.u||vector(p.u,3))&&Math.hypot(...p.n)>.99&&
   val(p.width,.01,100)&&val(p.height,.01,100)&&val(p.depth,0,10)&&val(p.force,0,100));
  for(const t of s.tracks){
   check(int(t.actor,0,cast.length-1));
   const m=cast[t.actor],tag=JSON.stringify([t.kind,t.actor,t.slot]);
   const n=new Map([['body',7],['digit',2],['face',1],['actor',4]]).get(t.kind);
   check(n&&Array.isArray(t.keys));
   if(t.contact!==undefined)check(t.kind==='body'&&t.contact===true&&t.space);
   if(t.space!==undefined||t.palm!==undefined){
    check(t.kind==='body'&&['world','root','chest','origin'].includes(t.space));
    if(!t.contact)check((t.t===1||t.t===0)&&!t.binds?.length&&vector(t.offset,3)&&t.offset.every(x=>x===0));
    check(Array.isArray(t.palm)&&t.palm.length===3&&t.palm.every(d=>vector(d,3)&&Math.abs(Math.hypot(...d)-1)<1e-4));
    const [a,b,c]=t.palm;
    check(Math.abs(dot(a,b))<1e-4&&dot(cross(a,b),c)>.9999);
    if(!t.contact){check(!unique.has(tag));unique.add(tag)}
   }
   if(t.kind==='body')proxy(t);
   else{
    check(!unique.has(tag));unique.add(tag);
    if(t.kind==='face')check(m.faces.includes(t.slot));
    if(t.kind==='digit')check(int(t.slot,0,m.digits.length-1));
    if(t.kind==='actor')check(t.slot===0)
   }
   if(t.pins!==undefined){
    check(t.kind==='body'&&Array.isArray(t.pins));
    let last=-1;
    for(const pair of t.pins){
     check(Array.isArray(pair)&&pair.length===2);
     for(const [i,k] of pair.entries()){
      check(k.pin===true&&k.type===(i?'R':'C')&&k.space==='world'&&int(k.f,last+1,s.end)&&
       vector(k.v,7)&&k.v.every((x,j)=>x===pair[0].v[j])&&k.v.slice(3,6).every(v=>v===0)&&k.v[6]===1);
      last=k.f
     }
    }
   }
   let last=-1,open=false;
   for(const k of t.keys){
    check(k.pin===undefined);
    check(int(k.f,last+1,s.end)&&(n===2?Array.isArray(k.v)&&k.v.length>=2&&k.v.length<=8&&vector(k.v,k.v.length):vector(k.v,n)));
    last=k.f;
    if(k.space!==undefined)check(t.space&&['root','world','chest','origin'].includes(k.space));
    if(k.palm!==undefined){
     check(k.space&&Array.isArray(k.palm)&&k.palm.length===3&&k.palm.every(d=>vector(d,3)&&Math.abs(Math.hypot(...d)-1)<1e-4));
     check(dot(cross(k.palm[0],k.palm[1]),k.palm[2])>.9999)
    }
    if(k.basis!==undefined){
     check(n===7&&(!t.space||t.contact)&&k.type==='C'&&Array.isArray(k.basis)&&k.basis.length===3&&
      k.basis.every(d=>vector(d,3)&&Math.abs(Math.hypot(...d)-1)<1e-4));
     check(dot(cross(k.basis[0],k.basis[1]),k.basis[2])>.9999)
    }
    if(k.arm!==undefined)check(n===7&&k.space&&Array.isArray(k.arm)&&k.arm.length===3&&
     k.arm.every(v=>vector(v,3)&&Math.abs(Math.hypot(...v)-1)<1e-4));
    if(k.localTurn!==undefined)check(k.localTurn===true&&k.space&&k.turn);
    if(k.pending!==undefined)check(k.pending===true&&k.type==='C'&&k===t.keys.at(-1)&&k.f<s.end);
    if(k.auto!==undefined)check(k.auto===true&&k.type==='R');
    if(k.mode!==undefined)check(k.type==='H'&&['move','hold'].includes(k.mode));
    if(k.turn!==undefined)check(n===7&&vector(k.turn,4)&&Math.abs(Math.hypot(...k.turn)-1)<1e-6);
    if(k.in)check(vector(k.in,3)&&n===7);
    if(k.out)check(vector(k.out,3)&&n===7);
    if(n===4)check(k.type==='K'&&[0,1].includes(k.v[0])&&k.v.slice(1).every(x=>val(x,0,2)));
    else{
     check(open?['H','R'].includes(k.type):k.type==='C');
     open=k.type!=='R';
     if(n===7)check(val(k.v[6],0,2));
     else check(k.v.every((x,i)=>i>1?val(x,-1.2,1.2):val(x,n===1?0:-1,1)))
    }
   }
   check(!open||t.keys.at(-1)?.pending);last=-1;
   for(const k of t.binds||[]){
    check(n===7&&int(k.f,last+1,s.end)&&(!k.id||s.ends.some(e=>e.id===k.id)));
    last=k.f
   }
  }
  return s
 }
 return {fresh,copy,id,curve,sample,events,pin,pinAt,setPin,bodyTrack,lanes,put,record,move,extend,remove,bind,validate,holds,angles,turnXYZ,turnView,turnRoll,blend}
}
const AnchorSheet=createAnchorSheet();
