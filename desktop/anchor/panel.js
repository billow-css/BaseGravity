"use strict";
function anchorInspector(a,box){
 const S=AnchorSheet,p=a.p,live=[];
 let query='';
 function el(tag,label='',parent=box){
  const node=document.createElement(tag);node.textContent=label;parent.append(node);return node
 }
 function row(parent=box){const r=el('div','',parent);r.className='anRow';return r}
 function button(parent,text,action){
  const b=el('button',text,parent);b.onclick=action;return b
 }
 function select(parent,options,value,action){
  const input=el('select','',parent);
  for(const [id,text] of options)input.add(new Option(text,id));
  input.value=value;input.onchange=()=>action(input.value);return input
 }
 function section(text){
  const line=row();line.classList.add('anSection');el('strong',text,line);el('i','',line);return line
 }
 function numeric(parent,label,get,set,lo,hi,step){
  const b=el('label',label,parent),input=el('input','',b);
  Object.assign(input,{type:'number',min:lo,max:hi,step});
  input.onchange=()=>{a.remember();set(clamp(+input.value,lo,hi));if(!a.frozen)a.commitPose();a.render()};
  live.push(()=>{if(document.activeElement!==input)input.value=+get().toFixed(3)})
 }
 function vector(label,get,set,step=.01){
  if(label)el('small',label);
  const r=row();r.classList.add('anTriple');
  for(let i=0;i<3;i++)numeric(r,'XYZ'[i],()=>get()[i],v=>{const q=get().slice();q[i]=v;set(q)},-500,500,step)
 }
 function range(parent,name,get,set,min=0,max=200,unit='%'){
  const label=el('label',name,parent),output=el('output','',label),slider=el('input','',label);
  label.className='anRange';Object.assign(slider,{type:'range',min,max,step:1});
  slider.onpointerdown=()=>a.remember();
  slider.oninput=()=>{set(+slider.value);a.sync();a.timeline.draw()};
  slider.onchange=()=>{if(name==='牵引力度'&&!a.frozen)a.commitPose();a.render()};
  live.push(()=>{const value=Math.round(get());slider.value=value;output.textContent=value+unit})
 }
 function channel(kind,slot){return a.channel(kind,a.actor,slot)}
 function adjust(i,x,auto=true){
  const v=a.draft.slice();v[i]=x;a.update(v,auto)
 }
 function faceList(){
  section('表情控制器');
  const search=el('input');search.type='search';search.placeholder='搜索模型表情';search.value=query;
  const list=el('div');list.className='anList';
  const rank=m=>m.primary?0:m.group==='自定义'?2:1;
  const entries=expressionList(p.actors[a.actor].model).filter(m=>m.key)
   .sort((a,b)=>rank(a)-rank(b));
  function choices(){
   list.replaceChildren();
   for(const m of entries){
    if(query&&![m.label,m.key,m.name,m.english].join(' ').toLowerCase().includes(query.toLowerCase()))continue;
    const b=button(list,m.label||m.key,()=>{
     const scroll=list.scrollTop;a.select(channel('face',m.key));
     box.querySelector('.anList').scrollTop=scroll
    });
    b.title=[m.group,m.key].filter(Boolean).join(' / ');
    b.classList.toggle('chosen',a.item?.slot===m.key);
    if(p.sheet.tracks.some(t=>t.kind==='face'&&t.actor===a.actor&&t.slot===m.key))b.prepend('● ')
   }
   if(!list.children.length)el('small','没有可用表情',list)
  }
  search.oninput=()=>{query=search.value;choices()};choices();
  for(const t of p.sheet.tracks){
   if(t.actor!==a.actor||t.kind!=='face'||t===a.item||!p.sample(t))continue;
   range(box,t.name,()=>100*(p.sample(t)?.v[0]||0),x=>{
    a.write(t,[x/100],true);p.previewPose(a.actor)
   },0,100)
  }
 }
 function inspect(t){
  const kind=a.kind(t),h=section(t.name);
  h.dataset.kind=kind;
  button(h,t.id?'移除':'取消',()=>a.remove(t));
  if(kind==='body'){
   const b=button(h,a.pin?'取消钉固 F':'钉固 F',a.togglePin);
   b.id='anPin';b.title='F · 钉在当前世界位置一秒，拖 R 调时长';
   b.setAttribute('aria-pressed',!!a.pin);
   if(a.pin){
    el('small','世界钉固　C '+a.pin[0].f+' → R '+a.pin[1].f+' · 拖 R 调时长');
    vector('世界位置 · m',()=>a.draft.slice(0,3),v=>a.update([...v,...a.draft.slice(3)]));
    return
   }
  }
  if(t.kind){
   const key=a.key,seg=p.sample(t);
   const mid=t.space&&key&&!S.holds(key)?'姿态':kind==='body'?'中间帧':'保持';
   el('small',key?({C:'抓取',H:mid,R:'释放',K:'角色属性'})[key.type]+'  /  '+key.f+' 帧':
    seg?'调整自动插入 H':t.keys.at(-1)?.f<p.frame?'拖动自动记录结束帧':'按 I 或双击摄影表登记 C');
  }
  if(kind==='body'){
   const key=a.key,r=p.actors[t.actor].r,P=AnchorPhysics;
   const ref={space:a.space||t.space||'world'};
   const convert=(v,inverse,vector=false)=>P.space(r,ref,v,inverse,vector,p.drag?.reference);
   const label={world:'世界',root:'模型',origin:'初始模型',chest:'胸廓'}[ref.space];
   if(key?.type==='H'){
    const modes=row();modes.classList.add('anJoint');
    for(const [id,name] of [['move','移动'],['hold','保持']]){
     const b=button(modes,name,()=>{
      a.remember();key.mode=id;a.render()
     });
     b.dataset.mode=id;b.title=name+'到下一标记';
     b.setAttribute('aria-pressed',S.holds(key)===(id==='hold'))
    }
    const end=button(modes,'在此释放',()=>a.insert('R'));
    end.title='在此结束本次抓取，移除后续的中间帧和原释放帧'
   }
   range(box,'牵引力度',()=>a.draft[6]*100,x=>adjust(6,x/100,false));
   if(p.sample(t)?.endpoint)el('small','位置跟随红色终点 · 旋转和力度仍可编辑');
   else vector(label+'位置 · m',()=>convert(a.draft.slice(0,3),true),
    v=>a.update([...convert(v,false),...a.draft.slice(3)]));
   const rotation=row();rotation.classList.add('anJoint');
   el('small','旋转 · °　E 自由转',rotation);el('i','',rotation);
   button(rotation,'清除旋转',()=>{a.remember();a.orient(null);if(!a.frozen)a.commitPose();a.render()});
   vector('',()=>S.angles(a.turn&&convert(a.turn,true,true)),v=>a.orient(convert(S.turnXYZ(v),false,true)),1);
   if(!a.turn&&len(a.draft.slice(3,6))>.001)
    vector('旧版方向',()=>convert(a.draft.slice(3,6),true,true),
     v=>a.update([...a.draft.slice(0,3),...convert(unit(v),false,true),a.draft[6]]));
   if(key){
    const prev=t.keys[t.keys.indexOf(key)-1],saved=key.space?key:t;
    const tangent=(name,d)=>vector(name,
     ()=>convert(P.space(r,saved,key[d]||[0,0,0],false,true),true,true),
     v=>{key[d]=P.space(r,saved,convert(v,false,true),true,true)});
    if(prev&&key.type!=='C'&&!S.holds(prev))
     tangent('贝塞尔 · 入切线','in');
    if(key.type!=='R'&&!S.holds(key))
     tangent('贝塞尔 · 出切线','out')
   }
   if(P.isPose(t))return;
   section('相对绑定');
   const id=t.binds?.findLast(b=>b.f<=p.frame)?.id||0;
   if(!p.sheet.ends.length)el('small','先用红色终点工具指定被动部位。');
   else{
    select(box,[[0,'自由目标'],...p.sheet.ends.map(e=>[e.id,(e.actor+1)+' / '+e.name])],id,value=>{
     a.remember();a.register(t);S.bind(t,Math.round(p.frame),+value);a.select(t)
    });
    const at=t.binds?.find(b=>b.f===Math.round(p.frame));
    if(at)button(box,'删除此帧绑定标记',()=>{a.remember();t.binds=t.binds.filter(b=>b!==at);a.select(t)})
   }
  }else if(kind==='digit'){
   const group=a.handles,part=group.joint,parts=p.actors[t.actor].r.hands.digits[t.slot].parts;
   const buttons=row();buttons.classList.add('anJoint');
   for(let i=-1;i<parts.length;i++){
    const b=button(buttons,i<0?'整指':'第 '+(i+1)+' 节',()=>a.select(t,i));
    b.setAttribute('aria-pressed',i===part)
   }
   const value=()=>a.draft[0]+(part>=0?a.draft[part+2]||0:0);
   range(box,part<0?'屈伸':'指节屈伸',()=>clamp(value(),-.2,1)*100,x=>{
    group.bend(group.groupValues(),x/100,null,part,false)
   },-20,100);
   range(box,'侧展',()=>a.draft[1]*100,x=>{
    for(const {t,v} of group.groupValues()){v[1]=x/100;a.write(t,v,true)}
    p.previewPose(a.actor)
   },-100,100);
   el('small','已选 '+group.fingers().size+' 指 · ⌘ / Ctrl 点选多指，拖指尖调整整指')
  }else if(kind==='face'){
   range(box,'合成权重',()=>a.draft[0]*100,x=>adjust(0,x/100),0,100);
   const buttons=row();buttons.classList.add('anJoint');
   function preview(key){
    if(p.playing)return a.note('请暂停动画后试映');
    p.transport.hold();
    p.previewPose(a.actor,key);a.invalidate()
   }
   button(buttons,'独看',()=>preview(t.slot));
   button(buttons,'合成',()=>preview(null));
   button(buttons,'归零',()=>{a.remember();a.update([0],true);a.render()});
   button(buttons,'记帧',()=>a.insert('I'))
  }else if(kind==='end'){
   vector('局部偏移 · m',()=>t.offset,v=>{t.offset=v});
   el('small','跟随碰撞代理。选回橙锚，在「相对绑定」中指定这个终点。')
  }else if(kind==='plane'){
   el('small',t.depth?'阻力区 · 沿法向反方向加深':'屏障 · 双向阻挡');
   vector('中心 · m',()=>t.p,v=>{t.p=v});
   vector('法向',()=>t.n,v=>{if(len(v)>.001)t.n=unit(v)});
   const r=row();r.classList.add('anTriple');
   for(const [field,name] of [['width','宽'],['height','高'],['depth','厚']])
    numeric(r,name,()=>t[field],v=>{t[field]=v},field==='depth'?0:.01,field==='depth'?10:100,.05);
   if(t.depth)range(box,'阻力',()=>t.force,v=>{t.force=v},0,100,'')
  }
 }
 function render(){
  live.length=0;const top=box.scrollTop;box.replaceChildren();
  const actor=a.actor;
  const h=section('角色');
  select(h,p.actors.map((b,i)=>[i,(i+1)+'   '+(b.model.name||'角色 '+(i+1))]),actor,x=>{
   a.actor=+x;a.select(null)
  });
  const t=a.item;
  if(a.tool==='body'){
   section('全身摆姿');
   const mode=row();mode.classList.add('anPoseMode');
   for(const [show,label] of [[true,'摆姿 IK'],[false,'物理结果']]){
    const b=button(mode,label,()=>{
     p.endDrag();a.preview=show;
     p.transport.seek(p.frame);a.select(a.item)
    });
    b.dataset.ik=String(show);b.setAttribute('aria-pressed',a.preview===show);
    b.title=show?'从记帧基准显示可达姿势':'查看实际烘焙结果，不采用未登记的草稿'
   }
   const quick=el('div');quick.className='anPoseGrid';
   const r=p.actors[actor].r;
   for(const name of ['左手','头部','右手','左脚','骨盆','右脚']){
    const b=button(quick,name,()=>a.poses.choose(name));
    b.dataset.pose=name;
    if(name.endsWith('手'))b.dataset.hand=name[0];
    b.setAttribute('aria-pressed',t?.kind==='body'&&AnchorPhysics.control(r,r.capsules[t.slot])===name)
   }
   if(t?.kind==='body'&&!a.pin){
    const group=r.capsules[t.slot].group,space=a.space||t.space||'world';
    const refs=group==='pelvis'?[['origin','模型坐标 · 初始骨盆']]:[['root','模型坐标 · 跟随骨盆']];
    if(group!=='pelvis'&&group!=='thorax')refs.push(['chest','跟随胸廓']);
    refs.push(['world','世界坐标']);
    if(!refs.some(([id])=>id===space))refs.push([space,'原参考系']);
    select(row(),refs,space,id=>a.poses.change(t,id)).setAttribute('aria-label','锚点参考系');
    const legend=el('small');legend.className='anPoseLegend';
    for(const text of ['上弧 横转','左弧 俯仰','下弧 侧倾'])el('span',text,legend);
    const err=el('small');err.id='anPoseError';err.hidden=true
   }
  }
  if(t&&t.kind!=='actor')inspect(t);
  if(a.tool==='digit'){
   section('手指链');
   const r=row();r.classList.add('anWrap');
   p.cast[actor].digits.forEach((label,i)=>{
    const b=button(r,label,e=>a.select(channel('digit',i),-1,e.ctrlKey||e.metaKey));
    b.classList.toggle('chosen',a.handles.fingers().has(i))
   });
   if(!r.children.length)el('small','此角色未识别出手指链')
  }
  if(a.tool==='face')faceList();
  if(!t&&['body','end','plane'].includes(a.tool)){
   section({body:'空间锚',end:'绑定终点',plane:'屏障与阻力'}[a.tool]);
   el('small',{body:'选中部位，按 F 钉固一秒，或按 I / 双击摄影表登记 C。向后移帧并拖动，最后一帧自动记为 R。',end:'点选角色上的被动部位，在局部坐标下微调位置。',plane:'点击场景放置有限面。厚度为零是屏障，增大厚度则切换到阻力。'}[a.tool])
  }
  const props=section('角色动画属性');
  const track=channel('actor',0);
  button(props,'◆ 记帧',()=>{a.select(track);a.insert('I')});
  function prop(i,x){
   const v=p.actorValues(actor);v[i]=x;
   a.register(track);S.put(p.sheet,track,Math.round(p.frame),v);a.capture();
   if(a.item?.kind==='actor')a.draft=v
  }
  const on=button(box,'',()=>{a.remember();prop(0,1-p.actorValues(actor)[0]);a.render()});
  live.push(()=>{
   const enabled=!!p.actorValues(actor)[0];
   on.textContent='主动布娃娃　'+(enabled?'ON':'OFF');on.setAttribute('aria-pressed',enabled)
  });
  ['肌肉力量','关节阻尼','关节摩擦'].forEach((label,i)=>
   range(box,label,()=>p.actorValues(actor)[i+1]*100,x=>prop(i+1,x/100)));
  el('small','调整自动记帧 · 100% 沿用进入时的配置');
  const collection=[...p.sheet.ends,...p.sheet.planes];
  if(collection.length){
   section('场景标记');
   for(const item of collection)button(box,item.name,()=>a.select(item)).dataset.kind=a.kind(item)
  }
  box.scrollTop=top;sync()
 }
 function sync(){live.forEach(fn=>fn())}
 return {render,sync}
}
