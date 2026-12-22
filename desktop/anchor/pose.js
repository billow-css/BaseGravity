"use strict";
// Body poses share one source frame. Never integrate the editor's preview.
function anchorPoses(a){
 const {p}=a,P=AnchorPhysics,S=AnchorSheet;
 const rig=t=>p.actors[t.actor].r;
 function existing(actor,slot){
  return S.bodyTrack(p.sheet.tracks,actor,slot,p.frame,a.item)
 }
 function choose(name){
  p.transport.hold();
  if(!a.preview&&!a.staged){a.preview=true;p.transport.seek(p.frame)}
  const actor=a.actor,r=p.actors[actor].r;
  const slot=r.capsules.findIndex(c=>P.control(r,c)===name);
  if(slot<0)return a.note('此角色没有可用的'+name);
  let t=existing(actor,slot);
  if(!t)t=P.modelTrack(r,{slot,name:name+' · Pose',t:+(name!=='骨盆'),offset:[0,0,0]},actor,false);
  a.select(t);if(!t.id)seed(t);
  a.note(t.id?'已选 '+t.name+' · 在当前轨道编辑':'I 或双击登记 C · 移动播放头再拖橙点，自动记录 R')
 }
 // Transfer between the frozen source and its displayed pose. A second
 // pick on an already moved pelvis must not apply that parent's move twice.
 function project(r,space,frames,v,inverse=false,dir=false){
  const posed=frames?.[space];
  if(!posed||posed.unchanged)return v;
  const local=P.space(r,{space},v,true,dir,inverse?posed:null);
  return P.space(r,{space},local,false,dir,inverse?null:posed)
 }
 function seed(t,hit){
  const r=rig(t);
  const pick=render(()=>({pt:hit||P.point(r,t),basis:P.basis(r,r.capsules[t.slot]),frames:a.viewFrames}));
  const from=(v,dir)=>project(r,a.space,pick.frames,v,true,dir);
  a.draft.splice(0,3,...from(pick.pt,false));
  a.base=pick.basis.map(v=>from(v,true));
  if(!t.id)t.palm=a.base.map(v=>P.space(r,t,v,true,true));
  a.sync();
  return pick.frames
 }
 function change(t,space){
  p.endDrag();
  const r=rig(t),frames=render(()=>a.viewFrames);
  const rebase=(v,dir)=>project(r,space,frames,project(r,a.space,frames,v,false,dir),true,dir);
  a.draft=rebase(a.draft,false);
  a.base=a.base.map(v=>rebase(v,true));
  if(a.turn)a.turn=rebase(a.turn,true);
  const register=!a.frozen&&!a.staged;
  if(register)a.remember();
  a.space=space;a.stagePose();
  if(register)a.commitPose();
  a.render()
 }
 // Convert only the edited knot. Split a mixed-reference cubic in world
 // space, then put each offset back into its own endpoint frame.
 function store(t,v,how){
  const r=rig(t),f=p.frame,ref={space:a.space||t.space};
  if(!t.space&&a.space&&a.space!=='world'){
   // Migrate only after a successful registration. Untouched keys keep
   // their world-space default, including the incoming/outgoing tangents.
   const track={...t,space:'world',contact:true,palm:a.base.map(x=>x.slice())};
   const next=store(track,v,how);
   if(next)Object.assign(t,track);
   return next
  }
  if(!t.space){
   const k=S.record(p.sheet,t,f,v,how);
   if(!k)return null;
   if(k.type==='C'&&!k.basis)k.basis=P.basis(r,r.capsules[t.slot]).map(d=>d.slice());
   if(a.turn)k.turn=a.turn.slice();else delete k.turn;
   return k
  }
  const arm=ref.space!=='world'&&P.armFor(r,t);
  let guide;
  if(arm&&v[6]>0){
   const entries=p.sheet.tracks.filter(o=>o!==t&&o.kind==='body'&&o.actor===t.actor)
    .map(o=>[o,p.sample?.(o)||atKey(o,r)]);
   entries.push([t,{v,base:a.base,turn:a.turn,space:ref.space}]);
   guide=P.armGuide(r,arm,P.solveIK(r,entries))
  }
  const projected=t.keys.map(k=>P.worldKey(r,t,k));
  const proxy={...t,keys:projected};
  const k=S.record(p.sheet,proxy,f,v,how);
  if(!k)return null;
  const prior=new Map(t.keys.map(o=>[o.f,o]));
  const keys=proxy.keys.map(o=>{
   const old=prior.get(o.f),selected=o===k;
   const target=selected?ref:old.space?old:t;
   const next={...o,v:selected?P.space(r,target,o.v,true):old.v};
   if(selected){
    next.space=ref.space;
    if(guide)next.arm=guide;else delete next.arm;
    next.palm=a.base.map(v=>P.space(r,target,v,true,true));
    if(a.turn){
     next.turn=P.space(r,target,a.turn,true,true);
     next.localTurn=true
    }else{delete next.turn;delete next.localTurn}
   }else if(old.turn)next.turn=old.turn
   for(const d of ['in','out'])if(o[d]){
    const before=old?.[d]&&P.space(r,old.space?old:t,old[d],false,true);
    next[d]=!selected&&before&&before.every((x,i)=>x===o[d][i])?old[d]:P.space(r,target,o[d],true,true)
   }
   return next
  });
  t.keys=keys;
  return keys.find(o=>o.f===f)
 }
 function atKey(t,r){
  const k=t.keys.find(k=>k.f===p.frame);
  return k&&{...P.worldKey(r,t,k),a:k,c:t.keys.findLast(k=>k.type==='C'&&k.f<=p.frame)}
 }
 function render(draw){
  if(p.playing||p.drag||(!a.preview&&!a.frozen))return draw();
  const r=p.actors[a.actor].r,tracks=p.sheet.tracks.filter(t=>t.actor===a.actor&&t.kind==='body');
  if(a.item?.kind==='body'&&!tracks.includes(a.item))tracks.push(a.item);
  const body=tracks.map(t=>{
   const pin=S.pinAt(t,p.frame,true);
   if(pin)return [t,{pin:true,space:'world',v:t===a.item&&a.staged?a.draft:pin[0].v,a:pin[0],c:pin[0]}];
   const key=t.keys.find(k=>k.f===p.frame),seg=p.sample(t);
   const c=t.keys.findLast(k=>k.type==='C'&&k.f<=p.frame);
   if(t===a.item&&(a.staged||!seg)){
    if(!key&&!a.staged)return [t,null];
    if(key&&!a.staged)return [t,{...P.worldKey(r,t,key),a:key,c}];
    return [t,{v:seg?.endpoint?seg.v:a.draft,turn:a.turn,base:a.base,
     space:a.space,endpoint:seg?.endpoint,c}]
   }
   return [t,seg||(key&&{...P.worldKey(r,t,key),a:key,c})]
  }).filter(([,s])=>s);
  const plan=P.solveIK(r,body);
  if(!plan)return draw();
  const undo=[],dynamics=r.surface.captureDynamics();
  function set(obj,k,v){
   undo.push([obj,k,obj[k],Object.hasOwn(obj,k)]);obj[k]=v
  }
  function refresh(){
   for(const f of r.hands.digits)r.hands.pose(f);
   r.surface.sync();r.surface.display(true)
  }
  try{
   a.ik=new Map(plan.errors.map(e=>[e.t,e]));a.viewFrames=plan.viewFrames;
   if(a.item?.kind==='body'&&a.draft)
    a.visibleDraft=project(r,a.space,a.viewFrames,a.draft).slice(0,3);
   for(const [q,v] of plan.points)set(q,'p',v);
   for(const [s,R] of plan.frames)set(s,'rotation',R);
   for(const [tip,angle] of plan.rolls)set(tip,'twist',angle);
   set(r.trunk.waist,'chestAxis',plan.chestAxis);
   refresh();return draw()
  }finally{
   a.ik=null;a.viewFrames=null;a.visibleDraft=null;
   for(const [object,key,value,had] of undo.reverse()){
    if(had)object[key]=value;else delete object[key]
   }
   r.surface.applyDynamics(dynamics);refresh()
  }
 }
 return {choose,change,render,store,seed,project,existing}
}
