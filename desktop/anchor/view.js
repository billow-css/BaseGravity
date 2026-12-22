"use strict";
// Bind capture before the Work and Explore shortcut handlers.
for(const name of ['keydown','keyup','pointerdown','pointermove','pointerup','pointerleave','pointercancel','wheel','gesturestart','gesturechange','gestureend','contextmenu','dblclick']){
 window.addEventListener(name,e=>{
  const a=window.anchorEditor;
  if(a?.active)a.event(e)
 },{capture:true,passive:false})
}
function anchorViewport(a){
 const p=a.p,P=AnchorPhysics,S=AnchorSheet;
 let gesture,targets,rotating=false,cam,ctx;
 const panes=[{targets:[]},{targets:[]}];
 const colors={body:'#ff982e',digit:'#46acff',face:'#42d695',end:'#ff5b61',plane:'#bb97ff'};
 function line(x,y,color,width=1.6,dash=[]){
  const u=cam.project(x),v=cam.project(y);
  if(u[2]<.01||v[2]<.01)return;
  ctx.strokeStyle=color;ctx.lineWidth=width;ctx.setLineDash(dash);
  ctx.beginPath();ctx.moveTo(u[0],u[1]);ctx.lineTo(v[0],v[1]);ctx.stroke();ctx.setLineDash([])
 }
 function dotAt(pt,t,color,label,size=6,part='',gap=12){
  const [x,y,d]=cam.project(pt);
  if(d<.01)return;
  if(t)targets.push({x,y,pt,t,part});
  ctx.fillStyle=color;ctx.strokeStyle='#17202e';ctx.lineWidth=1.8;
  ctx.beginPath();ctx.arc(x,y,size,0,Math.PI*2);ctx.fill();ctx.stroke();
  if(t&&t===a.item&&typeof part!=='object'){
   ctx.strokeStyle='white';ctx.beginPath();ctx.arc(x,y,size+3,0,Math.PI*2);ctx.stroke()
  }
  if(!label)return;
  ctx.font='bold 11px system-ui';ctx.fillStyle='#171e2cea';
  ctx.beginPath();ctx.roundRect(x+gap,y-10,ctx.measureText(label).width+16,21,5);ctx.fill();
  ctx.fillStyle=color;ctx.fillText(label,x+gap+8,y+4)
 }
 function trajectory(t){
  const world=k=>P.worldKey(p.actors[t.actor].r,t,k,a.viewFrames);
  for(let i=0;i<t.keys.length-1;i++){
   const k=t.keys[i],next=t.keys[i+1];
   if(k.type==='R'||S.holds(k))continue;
   const x=world(k),y=world(next);
   let prev=x.v.slice(0,3);
   for(let n=1;n<=28;n++){
    const q=S.curve(x,y,n/28).slice(0,3);
    line(prev,q,'#ffae49',2);prev=q
   }
   for(const [key,dir] of [[k,'out'],[next,'in']]){
    const w=world(key),origin=w.v.slice(0,3);
    dotAt(origin,null,'#ffcf83','',3);
    if(a.key!==key)continue;
    const target=add(origin,w[dir]||[0,0,0]);
    if(len(sub(target,origin))>.003){
     line(origin,target,'#ffdb93',1,[4,3]);dotAt(target,t,'#ffdb93','',4,dir)
    }
   }
  }
 }
 function draw(c,surface,detail=false){
  const pane=panes[+detail];
  cam=c;ctx=surface;targets=pane.targets=[];pane.ik=a.ik;pane.frames=a.viewFrames;
  if(!detail)ctx.clearRect(0,0,cam.w,cam.h);
  ctx.save();
  if(!detail&&a.proxies)for(const {r} of p.actors)for(const c of r.capsules){
   const px=cam.project(c.a.p)[3];
   ctx.lineCap='round';
   line(c.a.p,c.b.p,'#43a5ff25',Math.min(280,px*c.r*2));
   line(c.a.p,c.b.p,'#45afffc0',1.3)
  }
  if(!detail||a.tool==='plane')for(const b of p.sheet.planes){
   AnchorGizmo.draw(cam,ctx,b,b===a.item,dotAt,line)
  }
  if(!detail||a.tool==='end'||a.tool==='body')for(const e of p.sheet.ends)dotAt(p.point(e),e,colors.end,e.name,7);
  if(!detail){
   const el=$('anPoseError'),err=a.ik?.get(a.item);
   if(el){
    el.hidden=!err||err.gap<.012&&err.angle<.085;
    if(!el.hidden)el.textContent='IK 偏差　'+(err.gap*100).toFixed(1)+' cm'+(a.turn?'　'+Math.round(err.angle*180/Math.PI)+'°':'')
   }
  }
  const tracks=p.sheet.tracks.slice();
  if(a.item?.kind&&!tracks.includes(a.item))tracks.push(a.item);
  for(const t of tracks){
   if(t.kind==='actor'||detail&&t.kind!==a.tool)continue;
   const r=p.actors[t.actor].r,c=colors[t.kind],selected=t===a.item;
   const seg=p.sample(t);
   const ik=a.ik?.get(t);
   if(!selected&&!seg&&!ik||!seg&&p.playing)continue;
   const trial=p.drag?.t===t&&p.drag.v?P.trial(r,p.drag):null;
   const v=trial?.v||(selected&&!p.playing&&a.draft?a.draft:seg?.v||p.values(t));
   if(t.kind==='body'){
    const pin=seg?.pin||!p.playing&&S.pinAt(t,p.frame,true);
    if(selected&&!seg?.endpoint&&!pin)trajectory(t);
    const x=p.point(t),free=selected&&a.visibleDraft||v.slice(0,3);
    const goal=ik?.target||(seg?.endpoint&&!pin?seg.v.slice(0,3):free),dir=v.slice(3,6);
    line(x,goal,c,1.7,[5,4]);dotAt(x,null,'#fff','',4);
    const edit=selected&&!p.playing;
    if(edit&&!pin){
     const active=gesture?.t===t&&gesture.part;
     AnchorGizmo.rotation(cam,ctx,t,goal,trial?.turn||a.turn,targets,rotating||active||pane.hot,ik?.frame)
    }
    if(len(dir)>.01&&!seg?.turn)line(goal,add(goal,mul(unit(dir),.13)),c,4);
    const part=gesture?.t===t?gesture.part:pane.hot;
    const hint={yaw:'横转 ↔',pitch:'俯仰 ↕',roll:'侧倾 ↻'}[part];
    const label=pin?t.name+' · 钉固':hint||(rotating?'E · 自由转':t.name+'  '+Math.round(v[6]*100)+'%');
    dotAt(goal,t,pin?'#65dec9':c,!pin&&p.stops.has(t.id)?'中断':selected?label:'',!pin&&seg?.endpoint?4:7,'',edit&&!pin?48:12)
   }else if(t.kind==='digit'&&a.tool!=='digit'){
    const finger=r.hands.digits[t.slot];
    for(const part of finger.parts)line(part.p,part.q,c,2);
    const tip=finger.parts.at(-1).q;
    dotAt(tip,t,c,selected?Math.round(v[0]*100)+'%':'',5)
   }else if(t.kind==='face'&&a.tool!=='face'){
    const f=a.field(t.actor,t.slot);
    if(f){
     const o=r.surface.pt(f.anchor);
     dotAt(o,t,c,selected?Math.round(v[0]*100)+'%':'',5)
    }
   }
  }
  if(a.tool==='digit')a.handles.digitOverlay(cam,ctx,detail,pane.digit);
  if(a.tool==='face')a.handles.highlight(cam,ctx,pane.face);
  ctx.restore()
 }
 function down(e,x,y,host,c,detail){
  const start={id:e.pointerId,x,y,cam:c,host,detail};
  host.focus({preventScroll:true});host.setPointerCapture(e.pointerId);
  if(e.button!==0||e.altKey){
   gesture={...start,look:true,pan:e.shiftKey,dolly:e.ctrlKey||e.metaKey};return
  }
  p.endDrag();p.transport.hold();a.sync();
  const dist=o=>Math.hypot(x-o.x,y-o.y);
  const selected=rotating&&!a.pin&&a.item?.kind==='body';
  const match=selected?{t:a.item,pt:a.draft.slice(0,3)}:panes[+detail].targets.filter(o=>
   dist(o)<11&&(a.tool===a.kind(o.t)||o.t===a.item)).sort((u,v)=>dist(u)-dist(v))[0];
  const [eye,dir]=anchorRay(c,x,y);
  // Hit-test the rendered pose, not the physical frame restored after draw.
  const traced=match&&a.tool==='body'?{}:a.poses.render(()=>{
   const result=detail?{owner:p.actors[a.actor],hit:p.actors[a.actor].r.surface.pick(eye,dir)}:window.castScene.trace(eye,dir);
   if(a.tool==='digit')result.digit=a.handles.digitAt(c,x,y,detail);
   else if(a.tool==='face')result.face=a.handles.faceAt(c,x,y,detail,result);
   else if(result.hit&&result.owner)result.attachment=P.attach(result.owner.r,result.hit.p);
   return result
  });
  const {owner,hit}=traced;
  const actor=hit?p.actors.indexOf(owner):-1;
  let t,pt,options,part,frames;
  if(a.tool==='digit'){
   let pick=traced.digit;
   if(!pick&&actor>=0){
    const f=owner.r.hands.pick(hit);
    if(f)pick={actor,slot:owner.r.hands.digits.indexOf(f),part:-1,pt:hit.p}
   }
   if(!pick)return a.note('点蓝色指节单独调，拖指尖调整根手指。⌘ 或 Ctrl 点选多指。');
   pt=pick.pt;t=a.channel('digit',pick.actor,pick.slot);
   a.select(t,pick.part,e.ctrlKey||e.metaKey);t=a.item
  }else if(a.tool==='face'){
   const pick=traced.face;
   if(!pick)return a.note('当前区域没有可拖动的局部表情，可在控制器中选择模型形态键');
   pt=pick.pos;options=pick.options;
   t=a.channel('face',pick.actor,options[0].key);a.select(t)
  }else if(match){
   ({t,pt,part}=match);
   if(t!==a.item)a.select(t)
  }else if(a.tool==='plane'){
   pt=hit?.p||add(eye,mul(dir,Math.max(.2,c.project(p.actors[a.actor].r.origin())[2])));
   a.remember();
   t={id:S.id(p.sheet),p:pt,n:mul(c.forwardV,-1),width:1,height:1,depth:0,force:38,name:'场力 '+(p.sheet.planes.length+1)};
   p.sheet.planes.push(t);a.select(t)
  }else if(actor>=0){
   pt=hit.p;const r=owner.r;
   if(a.tool==='end'){
    a.remember();
    t={...traced.attachment,actor,id:S.id(p.sheet)};
    t.name+=' · '+t.id;p.sheet.ends.push(t)
   }else t=a.poses.existing(actor,traced.attachment.slot)||P.modelTrack(r,traced.attachment,actor);
   a.select(t);
   if(t.kind==='body'&&!a.staged){
    if(!t.id)frames=a.poses.seed(t,pt);
    else if(!a.key&&!p.sample(t)){
     a.turn=null;frames=a.poses.seed(t)
    }
   }
  }else{gesture={...start,look:true};return}
  const v=a.draft?.slice(),initial=t.p||t.offset;
  const pane=panes[+detail],rel=pane.ik?.get(t)?.relative;
  const r=p.actors[a.actor].r,ref=frames||pane.frames,refR=ref?.[a.space]?.R;
  const local=q=>rel?rel.map(v=>dot(q,v)):refR&&t.kind==='body'?a.poses.project(r,a.space,ref,q,true,true):q;
  const turnAxes={upV:local(c.upV),rightV:local(c.rightV),forwardV:local(c.forwardV)};
  gesture={...start,t,part,pt,options,v,initial,depth:c.project(pt)[2],turn:a.turn,turnAxes,local,
   group:t.kind==='digit'?a.handles.groupValues():null,plane:t.p?AnchorGizmo.begin(t):null}
 }
 function move(x,y,fine){
  const g=gesture,rawX=x-g.x,rawY=y-g.y;
  const sx=rawX-(g.lastX||0),sy=rawY-(g.lastY||0);
  g.lastX=rawX;g.lastY=rawY;
  if(g.look){
   if(g.dolly)(g.detail?a.detail:a.nav).zoom(sy*.012);
   else if(g.detail)a.detail.turn(sx,sy,g.pan);
   else if(g.pan)a.nav.pan(sx,sy);
   else a.nav.rotate(sx,sy);
   return
  }
  const dx=g.dx=(g.dx||0)+sx*(fine?.16:1),dy=g.dy=(g.dy||0)+sy*(fine?.16:1);
  if(!g.moved&&Math.hypot(rawX,rawY)<2)return;
  if(!g.moved){
   a.remember();g.moved=true;
   if(g.t.kind==='body')a.preview=true
  }
  const d=g.cam.move(dx,dy,g.depth),t=g.t;
  if(t.p)AnchorGizmo.move(g,d,dx,dy,rotating,p.actors[a.actor].r);
  else if(!t.kind){
   const r=p.actors[t.actor].r,base=P.point(r,{...t,offset:[0,0,0]});
   t.offset=axes.map(v=>dot(d,sub(P.point(r,{...t,offset:v}),base)));
   t.offset=add(t.offset,g.initial)
  }else if(t.kind==='body'){
   const delta=sub(d,g.last||[0,0,0]);g.last=d;
   if((g.part==='in'||g.part==='out')&&a.key){
    a.key[g.part]=add(a.key[g.part]||[0,0,0],P.space(p.actors[t.actor].r,a.key.space?a.key:t,g.local(delta),true,true))
   }else if(g.part==='roll'){
    const [cx,cy]=g.cam.project(g.pt),u=x-cx,v=y-cy;
    const prev=g.prevAngle??Math.atan2(g.y-cy,g.x-cx),angle=Math.atan2(v,u);
    if(Math.hypot(u,v)>9&&g.prevAngle!==null){
     const diff=Math.atan2(Math.sin(angle-prev),Math.cos(angle-prev));
     g.arc=(g.arc||0)+diff*(fine?.16:1);
     a.orient(S.turnRoll(g.turn,g.turnAxes,g.arc))
    }
    g.prevAngle=Math.hypot(u,v)>9?angle:null
   }else if(!a.pin&&(rotating||g.part==='yaw'||g.part==='pitch')){
    const u=g.part==='pitch'?0:sx*(fine?.16:1),v=g.part==='yaw'?0:sy*(fine?.16:1);
    if(u||v)a.orient(S.turnView(a.turn,g.turnAxes,u,v))
   }else{
    if(!a.pin&&p.sample(t)?.endpoint)return a.note('这个锚正在跟随红色终点。请拖动终点，或先解除绑定。');
    a.update([...add(a.draft.slice(0,3),g.local(delta)),...a.draft.slice(3)])
   }
  }else if(t.kind==='digit'){
   a.handles.bend(g.group,dy/110,dx/115,a.handles.joint)
  }else if(g.options?.length){
   const score=o=>dot(unit(d),o.dir)-o.d*12;
   const best=g.morph??=g.options.reduce((l,r)=>score(l)>score(r)?l:r);
   if(best.key!==a.item.slot)a.select(a.channel('face',t.actor,best.key));
   const amount=Math.max(len(d)/.065,Math.hypot(dx,dy)/100);
   a.update([clamp(amount,0,1)],true)
  }
  a.sync()
 }
 function pointer(e,host,c,detail=false){
  if(!host.contains(e.target)&&gesture?.host!==host)return;
  if(e.type==='pointerleave'&&e.target!==host)return;
  e.stopImmediatePropagation();e.preventDefault();
  if(e.type==='wheel'||e.type.startsWith('gesture')){
   if(detail)a.detail.wheel(e);else a.nav.wheel(e);
   return
  }
  if(!c)return;
  const b=host.getBoundingClientRect(),x=(e.clientX-b.left)*c.w/b.width,y=(e.clientY-b.top)*c.h/b.height;
  const pane=panes[+detail];
  if(e.type==='pointerdown')down(e,x,y,host,c,detail);
  else if(gesture?.id===e.pointerId&&gesture.host===host){
   if(e.type==='pointermove')move(x,y,e.shiftKey);
   if(e.type==='pointerup'||e.type==='pointercancel'){
    if(gesture.moved&&gesture.t.kind==='body'&&e.type==='pointerup'&&!a.frozen){
     a.commitPose()
    }
    if(gesture.moved)a.render();
    gesture=null
   }
  }else if(e.type==='pointermove'){
   if(a.tool==='body'){
    const hit=pane.targets.find(o=>['yaw','pitch','roll'].includes(o.part)&&Math.hypot(x-o.x,y-o.y)<11);
    if(pane.hot!==hit?.part){
     pane.hot=hit?.part;host.style.cursor=hit?(hit.part==='roll'?'grab':hit.part==='yaw'?'ew-resize':'ns-resize'):'crosshair';a.invalidate()
    }
   }
   if(a.tool==='digit'){pane.digit=a.poses.render(()=>a.handles.digitAt(c,x,y,detail));a.invalidate()}
   if(a.tool==='face'){pane.face=a.poses.render(()=>a.handles.faceAt(c,x,y,detail));a.invalidate()}
  }
  if(e.type==='pointerleave'){pane.face=pane.digit=null;pane.hot=null;host.style.cursor='crosshair';a.invalidate()}
 }
 return {draw,pointer,rotate(on){rotating=on;a.invalidate()},cancel(){p.endDrag();gesture=null;rotating=false}}
}
