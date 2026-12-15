"use strict";
function liverSettings(profile={}){
 const values={...jointPresets.natural,softness:80,spring:480,dragF:50,cloth:72,musclePower:100,autoRise:true};
 for(const key of Object.keys(values)){
  const x=profile.physics?.[key],input=$(key);
  if(key==='autoRise')values[key]=x!==false;
  else if(Number.isFinite(x))values[key]=clamp(x,+input.min,+input.max)
 }
 return values
}
function tuneActor(r,v){
 r.tune(v);
 r.drive.strength=v.musclePower/100;r.drive.autoRise=v.autoRise;
 Object.assign(r.surface.settings,{stiffness:v.spring,friction:v.dragF/100,cloth:v.cloth/100})
}
function liverPreview(win,panel){
 const layout=win.querySelector('.lvBody'),tree=document.createElement('div'),viewport=document.createElement('div');
 tree.className='lvTree';viewport.className='lvViewport';
 tree.innerHTML='<strong>骨骼层级</strong><input type="search" placeholder="搜索骨骼" aria-label="搜索骨骼"><div class="lvList"></div>';
 viewport.innerHTML='<canvas id="lvGL"></canvas><canvas id="lvOverlay" tabindex="0" aria-label="角色预览"></canvas><div class="lvTransport"><button title="播放或暂停 · 空格">▶</button><button title="单步模拟">▷│</button><button title="重置姿态">↺</button><span></span></div>';
 layout.prepend(tree,viewport);
 const canvas=$('lvGL'),overlay=$('lvOverlay'),ctx=overlay.getContext('2d'),list=tree.lastElementChild;
 const [play,step,reset]=viewport.querySelectorAll('button'),status=viewport.querySelector('span');
 const inspector=$('boneRoles').parentElement;
 inspector.open=true;
 const params=document.createElement('div');inspector.after(params);
 const controls={};
 for(const [name,items] of [['关节与驱动',['stiffness','friction','range','musclePower','autoRise']],['表面与衣物',['spring','dragF','cloth','softness']]]){
  const group=document.createElement('details');group.open=false;group.innerHTML='<summary>'+name+'</summary>';params.append(group);
  for(const key of items){
   const src=$(key),row=document.createElement('label'),input=src.cloneNode(false),out=document.createElement('output');
   input.id='lv-'+key;input.disabled=false;input.hidden=false;
   row.append(({musclePower:'肌肉力量',autoRise:'自动起身'})[key]||src.getAttribute('aria-label'),out,input);group.append(row);controls[key]=input;
   input.oninput=()=>{
    const value=input.type==='checkbox'?input.checked:+input.value;
    session.values[key]=value;out.textContent=input.type==='checkbox'?'':value+(key==='spring'?' N/m':'%');
    tuneActor(session.r,session.values);redraw=true
   }
  }
 }
 let gpu,session,raf,redraw,playing,selected,rows,projected,view,grab,pointer,previous,accum,steps;
 const flags=[true,true];
 const historyBar=document.createElement('div');historyBar.className='lvHistory';
 historyBar.innerHTML='<button title="撤销 · ⌘Z">↶</button><button title="重做 · ⇧⌘Z">↷</button>';
 win.querySelector('.lvTools').before(historyBar);
 const [undo,redo]=historyBar.children;
 let history=[],cursor=0;
 function rebind(entries){
  const next=rebuildBinding(session.model,session.r,entries,session.images);
  const r=next.r;r.surface.settings.g=session.r.surface.settings.g;
  applyChainSettings(r,session.chainConfig);tuneActor(r,session.values);
  r.drive.enabled=$('autoDrive').checked;
  gpu.upload(next.model,r,session.images);
  Object.assign(session,next,{manualParts:entries});run(false);steps=0;
  projected=[];redraw=true
 }
 function record(){
  const entry=JSON.stringify({manualParts:session.manualParts,chainConfig:session.chainConfig,custom:session.custom,values:session.values,active:$('autoDrive').checked});
  if(history[cursor]===entry)return;
  history.splice(cursor+1);history.push(entry);
  if(history.length>60)history.shift();cursor=history.length-1;historyUI()
 }
 function historyUI(){undo.disabled=cursor===0;redo.disabled=cursor===history.length-1}
 function seek(index){
  if(!history[index])return;
  const item=JSON.parse(history[cursor=index]);
  if(JSON.stringify(item.manualParts)!==JSON.stringify(session.manualParts))rebind(item.manualParts);
  session.chainConfig=item.chainConfig;session.custom=item.custom;scope=null;
  applyChainSettings(session.r,session.chainConfig);renderParts();
  $('autoDrive').checked=session.r.drive.enabled=item.active;
  for(const [key,input] of Object.entries(controls)){
   if(input.type==='checkbox')input.checked=item.values[key];else input.value=item.values[key];
   input.oninput()
  }
  inspect();historyUI()
 }
 undo.onclick=()=>seek(cursor-1);redo.onclick=()=>seek(cursor+1);
 panel.addEventListener('change',e=>{
  if(e.target===$('autoDrive')||Object.values(controls).includes(e.target))record()
 });
 const tabs=document.createElement('div');tabs.className='lvTabs';
 tree.firstElementChild.replaceWith(tabs);
 const search=tree.querySelector('input');search.placeholder='搜索部件或骨骼';
 const labels=['部件','骨骼','物理'];
 let tab=0,partData,scope=null;
 const tabButtons=labels.map((label,i)=>{
  const b=document.createElement('button');b.textContent=label;tabs.append(b);
  b.onclick=()=>{tab=i;search.value='';renderParts();inspect()};return b
 });
 const settings=document.createElement('div');settings.id='lvParts';
 inspector.replaceWith(settings);
 function button(label,fn){
  const b=document.createElement('button');b.type='button';b.textContent=label;b.onclick=fn;return b
 }
 function choose(ids,multi=false,parent=null){
  if(!multi)selected.clear();
  const remove=multi&&ids.every(i=>selected.has(i));
  for(const i of ids)if(remove)selected.delete(i);else selected.add(i);
  scope=multi?null:parent;
  inspect();redraw=true
 }
 function select(i,multi=false){
  choose(tab===1?[i]:partData.byBone[i].ids,multi);
  const row=list.querySelector('[aria-selected=true]');
  if(row)row.scrollIntoView({block:'nearest'})
 }
 function renderParts(){
  partData=physicalGroups(session.model,session.r,session.custom);
  const {groups}=partData,bones=session.model.bones;
  const query=search.value.trim().toLowerCase();
  redraw=true;tabButtons.forEach((b,i)=>b.setAttribute('aria-pressed',i===tab));
  list.replaceChildren();rows=[];
  function addRow(title,ids,type='',parent=null,child=false){
   const row=button(title,e=>choose(ids,e.shiftKey,parent));
   row.className=child?'lvChild':'lvPart';
   if(type){const tag=document.createElement('span');tag.textContent=type;tag.dataset.kind=type;row.append(tag)}
   row.title=title+' · '+ids.length+' 根骨骼';rows.push({row,ids});list.append(row)
  }
  addRow('整个角色',[]);
  const matches=i=>(bones[i].label+' '+bones[i].english).toLowerCase().includes(query);
  if(tab===1){
   const children=new Map(),seen=new Set();
   bones.forEach((b,i)=>{if(!children.has(b.parent))children.set(b.parent,[]);children.get(b.parent).push(i)});
   const stack=bones.map((b,i)=>[i,0]).reverse();
   bones.forEach((b,i)=>{if(!bones[b.parent])stack.push([i,0])});
   while(stack.length){
    const [i,d]=stack.pop();if(seen.has(i))continue;seen.add(i);
    if(matches(i)){addRow(bones[i].label||'#'+i,[i]);list.lastChild.style.paddingLeft=(8+Math.min(d,10)*9)+'px'}
    for(const j of [...(children.get(i)||[])].reverse())stack.push([j,d+1])
   }
  }else{
   const sections=new Map();
   for(const g of groups){
    if(query&&!(g.family+g.title+g.type).toLowerCase().includes(query)&&!g.ids.some(matches))continue;
    const heading=tab===2?g.type:g.family;
    if(!sections.has(heading))sections.set(heading,[]);
    sections.get(heading).push(g)
   }
   for(const [label,parts] of sections){
    const nested=parts.length>1||tab===2;
    if(nested)addRow(label,parts.flatMap(p=>p.ids),String(parts.length),tab===0&&!query&&label!=='自定义'?label:null);
    for(const g of parts)addRow(g.title,g.ids,tab===2?'':g.type,null,nested)
   }
  }
  reflect()
 }
 function reflect(){
  for(const {row,ids} of rows)row.setAttribute('aria-selected',ids.length===selected.size&&ids.every(i=>selected.has(i)))
 }
 function inspect(){
  reflect();settings.replaceChildren();params.hidden=selected.size>0;
  for(const el of panel.querySelectorAll(':scope > label,:scope > details'))el.hidden=selected.size>0;
  const groups=[...new Set([...selected].map(i=>partData.byBone[i]))];
  const chains=[...new Set([...selected].map(i=>session.r.chains.find(c=>c.ids.includes(i))).filter(Boolean))];
  const title=document.createElement('strong');title.id='lvSelected';
  title.textContent=!selected.size?'角色默认值':scope||(tab===1&&selected.size===1?session.model.bones[[...selected][0]].label:groups.map(g=>g.title).join('、'));
  settings.append(title);
  if(!selected.size){
   settings.append(button('＋ 新建物理组',()=>{tab=1;search.value='';renderParts();const tip=document.createElement('small');tip.textContent='点选骨骼，按住 Shift 可多选。然后展开「新建物理组」。';settings.append(tip)}));
   return
  }
  const info=document.createElement('small');
  info.textContent=[...new Set(groups.map(g=>g.type))].join(' / ')+' · '+selected.size+' 根骨骼';settings.append(info);
  const joints=[...new Set([...selected].map(i=>partData.jointOf[i]).filter(Boolean))];
  if(joints.length){
   const config=session.chainConfig.joints??={};
   const note=document.createElement('small');
   note.textContent='作用于 '+joints.join('、')+' · 未修改的属性继承角色默认值';settings.append(note);
   for(const [key,label,min] of [['stiffness','关节硬度',0],['friction','关节阻尼',0],['range','活动范围',10]]){
    const row=document.createElement('label'),slider=document.createElement('input'),out=document.createElement('output');
    slider.type='range';slider.min=min;slider.max=100;slider.id='part-'+key;
    const vals=joints.map(name=>config[name]?.[key]??session.values[key]);
    slider.value=vals[0];
    const inherited=joints.every(name=>config[name]?.[key]==null);
    out.textContent=vals.every(v=>v===vals[0])?(inherited?'继承 · ':'')+vals[0]+'%':'混合';
    slider.oninput=()=>{
     for(const name of joints){config[name]??={};config[name][key]=+slider.value}
     out.textContent=slider.value+'%';session.r.configureParts(config);redraw=true
    };
    slider.onchange=record;row.append(label,out,slider);settings.append(row)
   }
   settings.append(button('恢复关节继承',()=>{
    for(const name of joints)delete config[name];
    session.r.configureParts(config);record();inspect()
   }))
  }
  if(chains.length){
   const config=session.chainConfig;
   const keys=scope&&chains.every(c=>c.kind===scope)?['family:'+scope]:chains.map(c=>'chain:'+c.ids[0]);
   const help=document.createElement('small');help.textContent=scope?'组默认值，单独设置优先':'调整整条物理链，未设置时继承组默认值';settings.append(help);
   for(const [key,label,min,max] of [['softness','柔软度',0,100],['damping','阻尼倍率',20,200]]){
    const row=document.createElement('label'),slider=document.createElement('input'),out=document.createElement('output');
    slider.type='range';slider.min=min;slider.max=max;slider.id='part-'+key;
    const vals=chains.map(c=>Math.round((scope?config[keys[0]]?.[key]:Number.isFinite(c[key])?c[key]*100:undefined)??(key==='softness'?session.values.softness:100)));
    slider.value=vals[0];out.textContent=vals.every(v=>v===vals[0])?vals[0]+'%':'混合';
    slider.oninput=()=>{
     for(const id of keys){config[id]??={};config[id][key]=+slider.value}
     out.textContent=slider.value+'%';applyChainSettings(session.r,config);redraw=true
    };
    slider.onchange=record;row.append(label,out,slider);settings.append(row)
   }
   settings.append(button('恢复继承',()=>{for(const id of keys)delete config[id];applyChainSettings(session.r,config);record();inspect()}))
  }else if(!joints.length){
   const note=document.createElement('small');note.textContent=groups.some(g=>g.type==='待绑定')?'仅识别到部位，未找到物理链。':'未找到可独立调节的关节，请选择已绑定部件。';settings.append(note)
  }
  const binding=document.createElement('div');binding.className='lvBinding';
  const name=document.createElement('input'),kind=document.createElement('select'),anchor=document.createElement('select');
  const members=new Set(selected);
  if(selected.size>1){
   const picker=document.createElement('details'),caption=document.createElement('summary'),items=document.createElement('div');
   const count=()=>caption.textContent='组成员 · '+members.size+' / '+selected.size;
   items.className='lvMembers';count();
   for(const id of selected){
    const label=document.createElement('label'),check=document.createElement('input');
    check.type='checkbox';check.checked=true;
    check.onchange=()=>{if(check.checked)members.add(id);else members.delete(id);count()};
    label.append(check,session.model.bones[id].label||'#'+id);items.append(label)
   }
   function markAll(value){
    members.clear();if(value)for(const id of selected)members.add(id);
    for(const box of items.querySelectorAll('input'))box.checked=value;
    count()
   }
   picker.append(caption,button('全选',()=>markAll(true)),button('清空',()=>markAll(false)),items);
   binding.append(picker)
  }
  const assigned=session.manualParts.filter(p=>p.ids.some(id=>selected.has(id)));
  const current=assigned[0];
  name.id='lvGroupName';name.maxLength=32;name.placeholder='组名，例如左耳';
  name.value=groups.length===1&&groups[0].family==='自定义'?groups[0].title:'';
  for(const value of ['软体','链条','刚性跟随','仅分组'])kind.add(new Option(value,value));
  for(const value of ['自动','头部','胸部','骨盆'])anchor.add(new Option(value,value));
  kind.id='lvGroupType';anchor.id='lvGroupAnchor';
  kind.value=current?.kind||(chains.length||joints.length?'仅分组':'软体');
  anchor.value=current?.anchor||'自动';
  const description=document.createElement('small'),error=document.createElement('small');
  error.setAttribute('role','alert');
  const field=(label,input)=>{const row=document.createElement('label');row.append(label,input);binding.append(row)};
  function explain(){
   anchor.parentElement.hidden=kind.value==='仅分组';
   description.textContent=playing?'暂停后可修改分组和绑定。':({'软体':'弹性归位，适合耳朵等短附属结构。','链条':'随重力摆动，适合发束、衣带。','刚性跟随':'固定在挂接位置，随对应身体部位运动。','仅分组':'仅整理骨骼，保留当前物理行为。'})[kind.value]
  }
  function change(clear){
   if(playing)return;
   try{
    const label=name.value.trim();
    if(!clear&&!label)throw Error('请填写组名');
    if(!members.size)throw Error('请至少勾选一根骨骼');
    const affected=assigned.filter(p=>p.ids.some(id=>members.has(id)));
    const custom={...session.custom};
    for(const id of members)if(clear)delete custom[id];else custom[id]=label;
    const update=clear||kind.value!=='仅分组';
    if(update){
     if(affected.some(p=>p.ids.some(id=>!members.has(id))))throw Error('请选中整条已绑定的链，再修改或解除绑定');
     const entries=session.manualParts.filter(p=>!affected.includes(p));
     if(!clear)entries.push(...manualRuns(session.model.bones,members,kind.value,anchor.value));
     if(JSON.stringify(entries)!==JSON.stringify(session.manualParts))rebind(entries)
    }
    selected=new Set(members);session.custom=custom;scope=null;tab=0;search.value='';record();renderParts();inspect();redraw=true;
    settings.scrollIntoView({block:'nearest'})
   }catch(e){error.textContent=e.message||'无法建立绑定，请检查骨骼选择'}
  }
  const summary=document.createElement('summary'),box=document.createElement('details');
  summary.textContent=current?'编辑物理组':'＋ 新建物理组';
  box.open=!current&&!chains.length&&!joints.length;
  box.append(summary,binding);
  field('名称',name);field('物理行为',kind);field('挂接位置',anchor);
  kind.onchange=explain;explain();
  const create=button(current?'应用修改':'创建组',()=>change(false));create.id='lvCreateGroup';
  binding.append(description,create);
  if(current||[...selected].some(i=>session.custom[i]))binding.append(button('恢复自动识别',()=>change(true)));
  binding.append(error);
  binding.querySelectorAll('input,select,button').forEach(el=>el.disabled=playing);
  settings.append(box);
  const details=document.createElement('details'),heading=document.createElement('summary');
  heading.textContent='组内骨骼 · '+selected.size;details.append(heading);
  for(const i of selected)details.append(button(session.model.bones[i].label||'#'+i,()=>{tab=1;search.value='';renderParts();select(i)}));
  settings.append(details);
  settings.append(button('返回角色参数',()=>choose([])))
 }
 search.oninput=renderParts;
 function cameraFor(w,h){
  const {az,el,d,target}=view;
  const forwardV=[-Math.sin(az)*Math.cos(el),-Math.sin(el),-Math.cos(az)*Math.cos(el)];
  const rightV=[Math.cos(az),0,-Math.sin(az)],upV=cross(rightV,forwardV),eye=sub(target,mul(forwardV,d));
  return {forwardV,rightV,upV,eye,scaleV:[2.5*h/w,2.5],project(p){
   const v=sub(p,eye),z=dot(v,forwardV),f=h*1.25/Math.max(.01,z);
   return [w/2+dot(v,rightV)*f,h/2-dot(v,upV)*f,z,f]
  }}
 }
 function paint(){
  const w=viewport.clientWidth,h=viewport.clientHeight,dpr=Math.min(devicePixelRatio,2);
  if(!w||!h)return;
  for(const c of [canvas,overlay])if(c.width!==Math.round(w*dpr)||c.height!==Math.round(h*dpr)){c.width=Math.round(w*dpr);c.height=Math.round(h*dpr)}
  const c=view.cam=cameraFor(w,h),{model,r}=session;
  gpu.draw(c,true);ctx.setTransform(dpr,0,0,dpr,0,0);ctx.clearRect(0,0,w,h);ctx.lineCap='round';
  function line(a,b,color,width){
   if(!a||!b||Math.min(a[2],b[2])<.04)return;
   ctx.beginPath();ctx.moveTo(a[0],a[1]);ctx.lineTo(b[0]+.01,b[1]);ctx.strokeStyle=color;ctx.lineWidth=width;ctx.stroke()
  }
  if(flags[1])for(const cap of r.capsules){
   const a=c.project(cap.a.p),b=c.project(cap.b.p),width=cap.r*(a[3]+b[3]);
   line(a,b,'#30afc777',width+2);line(a,b,'#aecedf66',width)
  }
  const m=r.surface.matrices;
  projected=model.bones.map(({pos:[x,y,z]},i)=>{
   const j=i*16;return c.project([0,1,2].map(k=>m[j+k]*x+m[j+4+k]*y+m[j+8+k]*z+m[j+12+k]))
  });
  if(flags[0])for(const highlight of [false,true])projected.forEach((p,i)=>{
   if(selected.has(i)!==highlight||p[2]<.04)return;
   const group=partData.byBone[i];
   const color=highlight?'#ff962f':hover===group?'#fff':tab===2?({'软体':'#31dd9a','链条':'#bc89ff','刚体关联':'#57a3ff','待绑定':'#ff6464'}[group.type]||'#b7c2ce'):'#86e3f2',parent=projected[model.bones[i].parent];
   if(highlight&&!selected.has(model.bones[i].parent)){ctx.fillStyle=color;ctx.beginPath();ctx.arc(p[0],p[1],4,0,Math.PI*2);ctx.fill();return}
   line(parent,p,'#132a4166',highlight?6:3);line(parent,p,color,highlight?3:1);
   ctx.fillStyle=color;ctx.beginPath();ctx.arc(p[0],p[1],highlight?5:2,0,Math.PI*2);ctx.fill()
  });
  status.textContent=(playing?'模拟':'编辑')+' · '+(steps/120).toFixed(2)+' s · '+model.bones.length+' 骨骼';
  redraw=false
 }
 function advance(n){
  const {r}=session,s=r.surface;
  for(let i=0;i<n;i++){s.advance(1/120,true);r.step(1/120,s.settings.g,grab);steps++}
  s.sync();s.floorContacts(n/120);s.display(true);redraw=true
 }
 function frame(t){
  if(!session)return;
  if(playing){
   accum+=Math.min(60,t-previous)*.12;
   const n=Math.floor(accum);accum-=n;if(n)advance(n)
  }
  previous=t;if(redraw)paint();raf=requestAnimationFrame(frame)
 }
 function run(on){
  showHint(null);playing=on;play.textContent=on?'Ⅱ':'▶';play.setAttribute('aria-pressed',on);step.disabled=on;inspect();
  previous=performance.now();accum=0;grab=pointer=null;redraw=true;if(view?.cam)paint()
 }
 play.onclick=()=>run(!playing);step.onclick=()=>advance(1);
 reset.onclick=()=>{
  run(false);steps=0;const {r}=session;r.reset();r.surface.reset();r.drive.enabled=$('autoDrive').checked;tuneActor(r,session.values);
  view={az:.15,el:.08,d:Math.max(2.9,r.height*1.65),target:[r.origin()[0],Math.max(.8,r.height*.5),r.origin()[2]]};paint()
 };
 $('autoDrive').onchange=()=>{session.r.drive.enabled=$('autoDrive').checked;redraw=true};
 const hint=document.createElement('span');hint.className='lvHint';hint.hidden=true;viewport.append(hint);
 let hover=null;
 function pickPart(x,y,mesh){
  let index=-1;
  if(flags[0]){
   let best=11;
   projected.forEach((p,i)=>{
    if(p[2]<.04)return;
    const q=projected[session.model.bones[i].parent]||p,dx=q[0]-p[0],dy=q[1]-p[1];
    const t=clamp(((x-p[0])*dx+(y-p[1])*dy)/(dx*dx+dy*dy||1),0,.94);
    const d=Math.min(Math.hypot(x-p[0],y-p[1]),2+Math.hypot(x-p[0]-dx*t,y-p[1]-dy*t));
    if(d<best){index=i;best=d}
   });
  }
  if(index<0&&mesh&&tab!==1){
   const c=view.cam,w=viewport.clientWidth,h=viewport.clientHeight;
   const dir=unit(add(c.forwardV,add(mul(c.rightV,(x-w/2)/(h*1.25)),mul(c.upV,(h/2-y)/(h*1.25)))));
   const hit=session.r.surface.pick(c.eye,dir),weights=new Map(),data=session.model.data;
   let best=0;
   for(const v of hit?.ids||[])for(let k=0;k<4;k++){
    const j=v*16+k,id=data[j+8],sum=(weights.get(id)||0)+data[j+12];
    weights.set(id,sum);if(sum>best&&partData.byBone[id]){best=sum;index=id}
   }
  }
  return index
 }
 function showHint(g,x,y){
  if(hover!==g){hover=g;redraw=true}
  hint.hidden=!g;if(!g)return;
  hint.textContent=g.title+' · '+g.type+' · '+g.ids.length+' 根骨骼';
  hint.style.left=Math.max(0,Math.min(x+12,viewport.clientWidth-hint.offsetWidth))+'px';
  hint.style.top=Math.max(0,y-32)+'px'
 }
 overlay.onpointerleave=()=>showHint(null);
 overlay.oncontextmenu=e=>e.preventDefault();
 overlay.onpointerdown=e=>{
  if(!view.cam)return;
  const x=e.offsetX,y=e.offsetY,c=view.cam;
  showHint(null);overlay.setPointerCapture(e.pointerId);pointer={x,y,pan:e.button===1};
  if(e.button)return;
  const index=pickPart(x,y,true);
  if(index>=0){select(index,e.shiftKey);if(!playing){pointer=null;return}}
  else if(!playing&&!e.shiftKey)choose([]);
  if(playing){
   let best=28;
   for(const a of session.r.P){
    const [u,v,z,f]=c.project(a.p),distance=Math.hypot(x-u,y-v);
    if(z>.04&&distance<best){best=distance;grab={a,target:a.p.slice()};pointer.f=f}
   }
  }
 };
 overlay.onpointermove=e=>{
  if(!pointer){
   if(session&&!playing&&view.cam)showHint(partData.byBone[pickPart(e.offsetX,e.offsetY,false)],e.offsetX,e.offsetY);
   return
  }
  const x=e.offsetX,y=e.offsetY,dx=x-pointer.x,dy=y-pointer.y;pointer.x=x;pointer.y=y;
  if(grab||pointer.pan){
   const c=view.cam,delta=mul(sub(mul(c.rightV,dx),mul(c.upV,dy)),1/(pointer.f||viewport.clientHeight*1.25/view.d));
   if(grab)grab.target=add(grab.target,delta);else view.target=sub(view.target,delta)
  }else{view.az-=dx*.008;view.el=clamp(view.el+dy*.008,-1.5,1.5)}
  redraw=true
 };
 overlay.onlostpointercapture=overlay.onpointercancel=()=>{grab=pointer=null};
 overlay.onwheel=e=>{e.preventDefault();view.d=clamp(view.d*Math.exp(e.deltaY*.001),.25,30);redraw=true};
 new ResizeObserver(()=>redraw=true).observe(viewport);
 win.addEventListener('keydown',e=>{
  if((e.metaKey||e.ctrlKey)&&e.code==='KeyZ'&&!e.target.matches('input:not([type=range]):not([type=checkbox])')){
   e.preventDefault();(e.shiftKey?redo:undo).click()
  }
  if(e.code==='Space'&&!e.target.matches('input,select,button')){e.preventDefault();play.click()}
  e.stopPropagation()
 });
 return {canvas,flags,portrait(){try{return gpu.portrait(session.r)}catch{return null}},refresh(){redraw=true},open(a,roles){
  gpu??=renderer(canvas);
  const model={...a.model,bones:a.model.bones.map(b=>({...b})),data:a.model.data.slice(),mats:a.model.mats.map(m=>({...m,color:m.color.slice()}))};
  const r=rig(model,true);r.scale=a.r.scale;r.surface=hybridSurface(model,r,a.args[2]);
  r.surface.settings.g=a.r.noGravity?0:+$('grav').value;
  gpu.upload(model,r,a.args[2]);selected=new Set();
  session={r,model,roles,images:a.args[2],manualParts:model.manualParts||[],values:liverSettings(a.profile),custom:structuredClone(a.profile.customGroups||{}),chainConfig:structuredClone(a.profile.chainConfig||{})};
  applyChainSettings(r,session.chainConfig);
  for(const [key,input] of Object.entries(controls)){
   if(input.type==='checkbox')input.checked=session.values[key];else input.value=session.values[key];input.oninput()
  }
  history=[];cursor=0;record();tab=0;search.value="";scope=null;renderParts();reset.click();choose([]);overlay.focus();raf=requestAnimationFrame(frame);
  return session
 },close(){cancelAnimationFrame(raf);if(session)gpu.remove(session.r);session=pointer=grab=rows=projected=null;list.replaceChildren()}}
}
