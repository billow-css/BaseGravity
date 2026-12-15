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
// Interpolate skin weights at the hit point, then combine bones of the same part.
function liverSurfaceBone(hit,data,byBone){
 if(!hit)return -1;
 const bones=new Map(),groups=new Map();
 for(const [corner,v] of hit.ids.entries())for(let k=0;k<4;k++){
  const j=v*16+k,id=data[j+8],weight=hit.w[corner]*data[j+12],group=byBone[id];
  if(!group||!(weight>0))continue;
  bones.set(id,(bones.get(id)||0)+weight);
  groups.set(group,(groups.get(group)||0)+weight)
 }
 let best=-1,total=0,local=0;
 for(const [id,weight] of bones){
  const sum=groups.get(byBone[id]);
  if(sum>total||(sum===total&&weight>local)){best=id;total=sum;local=weight}
 }
 return best
}
// Material face ranges are independent even when they use the same bones.
function liverRegions({mats,faces,data,bones}){
 const regions=new Map(),byMaterial=new Map(),byBone=bones.map(()=>new Set());
 mats.forEach((m,id)=>{
  if(!m.size||m.expressionLayer)return;
  const ids=new Set();
  for(let f=m.start;f<m.start+m.size;f++){
   const v=faces[f]*16;
   for(let k=0;k<4;k++)if(data[v+12+k]>0&&bones[data[v+8+k]])ids.add(data[v+8+k])
  }
  for(const i of ids)byBone[i].add(id);
  const region={id,title:m.label||m.english||'区域 '+(id+1),material:m,ids:[...ids]};
  regions.set(id,region);byMaterial.set(m,region)
 });
 return {regions,byBone,byMaterial}
}
function liverNamedParts(parts,bones){
 if(!Array.isArray(parts))return [];
 return parts.flatMap(part=>{
  if(typeof part?.name!=='string'||!part.name.trim()||!Array.isArray(part.ids))return [];
  const ids=[...new Set(part.ids.filter(id=>Number.isInteger(id)&&bones[id]))];
  return ids.length?[{name:part.name.trim(),ids}]:[]
 })
}
function liverFrame(points,w,h,height){
 const lo=[Infinity,Infinity,Infinity],hi=[-Infinity,-Infinity,-Infinity];
 for(const p of points)for(let i=0;i<3;i++){lo[i]=Math.min(lo[i],p[i]);hi[i]=Math.max(hi[i],p[i])}
 if(!lo.every(Number.isFinite)||!w||!h)return null;
 const target=lo.map((v,i)=>(v+hi[i])/2),radius=Math.hypot(...hi.map((v,i)=>v-target[i]));
 return {target,d:Math.max(.25,height*.15,radius*3.15*Math.max(1,h/w))}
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
  const group=document.createElement('details');group.open=items[0]==='stiffness';group.innerHTML='<summary>'+name+'</summary>';group.firstChild.prepend(lvIcon(items[0]==='stiffness'?'physics':'mesh'));params.append(group);
  for(const key of items){
   const src=$(key),row=document.createElement('label'),input=src.cloneNode(false),out=document.createElement('output');
   input.id='lv-'+key;input.disabled=false;input.hidden=false;
   row.append(({musclePower:'驱动力度',autoRise:'自动起身'})[key]||src.getAttribute('aria-label'),out,input);group.append(row);controls[key]=input;
   input.oninput=()=>{
    const value=input.type==='checkbox'?input.checked:+input.value;
    session.values[key]=value;out.textContent=input.type==='checkbox'?'':value+(key==='spring'?' N/m':'%');
    tuneActor(session.r,session.values);redraw=true
   }
  }
 }
 let gpu,session,raf,redraw,playing,selected,rows,projected,view,grab,pointer,previous,accum,steps;
 const flags=[true,false];
 const density=document.createElement('select');density.className='lvDensity';density.setAttribute('aria-label','骨骼显示范围');
 density.add(new Option('简化骨架','simple'));density.add(new Option('全部骨骼','all'));
 density.onchange=()=>{showHint(null);redraw=true};viewport.append(density);
 function visibleBone(i){
  const g=partData.byBone[i];
  return selected.has(i)||density.value==='all'||tab===1||
   (g.family!=='手指'&&(!!session.r.active[i]||g.type==='链条'||g.type==='软体'||g.type==='待绑定'))
 }
 const historyBar=document.createElement('div');historyBar.className='lvHistory';
 historyBar.innerHTML='<button title="撤销 · ⌘Z">↶</button><button title="重做 · ⇧⌘Z">↷</button>';
 win.querySelector('.lvTools').before(historyBar);
 const [undo,redo]=historyBar.children;
 for(const [b,key] of [[undo,'undo'],[redo,'redo'],[step,'step'],[reset,'reset']])lvTool(b,key,b.title);
 const transport=play.parentNode;transport.prepend(reset);status.before(lvIcon('clock'));
 let history=[],cursor=0;
 function rebind(entries){
  const next=rebuildBinding(session.model,session.r,entries,session.images);
  const r=next.r;r.surface.settings.g=session.r.surface.settings.g;
  applyChainSettings(r,session.chainConfig);tuneActor(r,session.values);
  r.drive.enabled=$('autoDrive').checked;
  gpu.upload(next.model,r,session.images);
  Object.assign(session,next,{manualParts:entries,surfaces:liverRegions(next.model)});run(false);steps=0;
  projected=[];redraw=true
 }
 let baseline='';
 const caption=win.querySelector('.lvTitle span');
 function snapshot(){
  const chainConfig={...session.chainConfig};
  if(!Object.keys(chainConfig.joints||{}).length)delete chainConfig.joints;
  return JSON.stringify({title:$('assetTitle').value,accessories:session.accessories,namedParts:session.namedParts,manualParts:session.manualParts,chainConfig,custom:session.custom,values:session.values,active:$('autoDrive').checked})
 }
 function modified(){return !!session&&(snapshot()!==baseline||draftChanged())}
 function updateCaption(){
  const label=$('assetTitle').value.trim()||'未命名角色';
  caption.textContent=label;caption.title=label;win.classList.toggle('lvDirty',modified())
 }
 panel.addEventListener('input',()=>{if(session)updateCaption()});
 function record(){
  const entry=snapshot();
  updateCaption();
  if(history[cursor]===entry)return;
  history.splice(cursor+1);history.push(entry);
  if(history.length>60)history.shift();cursor=history.length-1;historyUI()
 }
 function historyUI(){undo.disabled=!!draft||cursor===0;redo.disabled=!!draft||cursor===history.length-1}
 function seek(index){
  if(draft||!history[index])return;
  const item=JSON.parse(history[cursor=index]);
  $('assetTitle').value=item.title;
  session.accessories=item.accessories;syncAccessoryVisibility();session.namedParts=item.namedParts;activePart=null;
  if(JSON.stringify(item.manualParts)!==JSON.stringify(session.manualParts))rebind(item.manualParts);
  session.chainConfig=item.chainConfig;session.custom=item.custom;
  applyChainSettings(session.r,session.chainConfig);renderParts();
  if(scope&&![...selected].every(i=>partData.byBone[i]?.family===scope))scope=null;
  $('autoDrive').checked=session.r.drive.enabled=item.active;
  for(const [key,input] of Object.entries(controls)){
   if(input.type==='checkbox')input.checked=item.values[key];else input.value=item.values[key];
   input.oninput()
  }
  inspect();historyUI();updateCaption()
 }
 undo.onclick=()=>seek(cursor-1);redo.onclick=()=>seek(cursor+1);
 panel.addEventListener('change',e=>{
  if(e.target===$('autoDrive')||e.target===$('assetTitle')||Object.values(controls).includes(e.target))record()
 });
 const tabs=document.createElement('div');tabs.className='lvTabs';
 tree.firstElementChild.replaceWith(tabs);
 const search=tree.querySelector('input');search.placeholder='搜索部件或骨骼';
 const labels=['部件','骨骼','物理','网格'],meshTab=3;
 const meshSelection=new Set(),collapsed=new Set();
 let draft=null,activePart=null;
 const addPart=button('＋ 添加部件',()=>startPart());addPart.id='lvAddPart';
 function startPart(original=null){
  if(playing)run(false);
  draft={part:true,original,name:original?.name||''};
  navigate(tab===1?1:0,original?.ids||[...selected]);updateCaption()
 }
 function finishPart(){
  const name=draft.name.trim(),tip=$('lvPartHint');
  if(!selected.size||!name){tip.textContent=selected.size?'请给部件起个名字。':'请先点选部位。';$('lvPartName').focus();return false}
  if(session.namedParts.some(p=>p!==draft.original&&p.name===name)){tip.textContent='已有同名部件，请换个名字。';return false}
  const part={name,ids:[...selected]};
  if(draft.original)session.namedParts[session.namedParts.indexOf(draft.original)]=part;
  else session.namedParts.push(part);
  draft=null;record();navigate(0,part.ids,part);return true
 }
 function partEditor(){
  const title=document.createElement('strong'),tip=document.createElement('small'),name=document.createElement('input');
  title.id='lvSelected';title.textContent=draft.original?'编辑部件':'添加部件';
  tip.id='lvPartHint';tip.textContent='选择部位，再次点击可取消。';
  name.id='lvPartName';name.placeholder='部件名称，如双耳';name.maxLength=40;name.value=draft.name;name.setAttribute('aria-label','部件名称');
  name.oninput=()=>{draft.name=name.value;updateCaption()};
  name.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing){e.preventDefault();finishPart()}};
  const chips=document.createElement('div');chips.className='lvAccessories';chips.append(`已选 ${selected.size} 根骨骼`);
  const groups=new Map();
  for(const id of selected){const g=partData.byBone[id];if(!groups.has(g))groups.set(g,[]);groups.get(g).push(id)}
  for(const [g,ids] of groups)chips.append(button(`${g.title} · ${ids.length} ×`,()=>choose(ids,true)));
  const done=button(draft.original?'完成修改':'确认添加',finishPart);done.id='lvPartDone';done.disabled=!selected.size;
  settings.append(title,tip,name,chips,done,button('取消本次编辑',exitDraft),button(tab===1?'按部位选取':'按单根骨骼选取',()=>navigate(tab===1?0:1,[...selected])))
 }
 const addAccessory=button('＋ 添加配件',()=>startAccessory());
 addAccessory.id='lvAddAccessory';
 const createBar=document.createElement('div');createBar.className='lvCreate';
 lvTool(addPart,'plus','添加部件','部件');lvTool(addAccessory,'plus','添加配件','配件');
 createBar.append(addPart,addAccessory);tree.prepend(createBar);
 const searchBar=document.createElement('div');searchBar.className='lvSearch';search.before(searchBar);searchBar.append(lvIcon('search'),search);
 function draftChanged(){
  if(!draft)return false;
  const initial=draft.original,target=draft.part?selected:meshSelection;
  return draft.name!==(initial?.name||'')||target.size!==(initial?.ids.length||0)||!!initial?.ids.some(id=>!target.has(id))
 }
 function startAccessory(original=null,ids=[]){
  if(playing)run(false);
  draft={original,name:original?.name||''};
  navigate(meshTab,original?.ids||ids);updateCaption()
 }
 function exitDraft(){draft=null;navigate(0);updateCaption()}
 function finishDraft(){
  if(!draft)return true;
  if(!draftChanged()){exitDraft();return true}
  if(draft.part)return finishPart();
  if(!meshSelection.size){$('lvAccessoryHint').textContent='请先点选配件所在的位置。';return false}
  const name=draft.name.trim()||session.surfaces.regions.get([...meshSelection][0]).title;
  const others=session.accessories.filter(item=>item!==draft.original);
  const conflicts=others.filter(item=>item.ids.some(id=>meshSelection.has(id)));
  if(conflicts.length&&!window.confirm('这些区域已属于「'+conflicts.map(item=>item.name).join('、')+'」。移入「'+name+'」并移除空配件？'))return false;
  const item={name,ids:[...meshSelection]};
  session.accessories=session.accessories.map(old=>old===draft.original?item:{name:old.name,ids:old.ids.filter(id=>!meshSelection.has(id))}).filter(entry=>entry.ids.length);
  if(!draft.original)session.accessories.push(item);
  draft=null;syncAccessoryVisibility();record();exitDraft();return true
 }
 function syncAccessoryVisibility(){
  const registered=new Set(session.accessories.flatMap(item=>item.ids));
  for(const id of session.hiddenAccessories)session.model.mats[id].hidden=registered.has(id);
  session.r.chainMesh?.refresh();redraw=true
 }
 function deleteAccessoryButton(item,compact=false){
  const remove=button('',()=>{
   session.accessories=session.accessories.filter(entry=>entry!==item);
   draft=null;syncAccessoryVisibility();record();
   if(tab===meshTab){renderParts();inspect()}else inspect();
   updateCaption()
  });
  remove.className='lvDeleteAccessory';
  return lvTool(remove,'trash',`删除配件「${item.name}」，保留模型网格`,compact?'删除':'删除配件')
 }
 function accessoryEditor(){
  const title=document.createElement('strong'),hint=document.createElement('small'),name=document.createElement('input');
  title.id='lvSelected';title.textContent=draft.original?'编辑配件':'添加配件';
  hint.id='lvAccessoryHint';hint.textContent='选择区域，再次点击可取消。所选区域共用一个开关。';
  name.id='lvAccessoryName';name.maxLength=48;name.value=draft.name;name.setAttribute('aria-label','配件名称');
  name.placeholder=meshSelection.size?session.surfaces.regions.get([...meshSelection][0]).title:'配件名称，如眼镜';
  name.oninput=()=>{draft.name=name.value;updateCaption()};
  name.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing){e.preventDefault();finishDraft()}};
  const chips=document.createElement('div');chips.className='lvAccessories';
  chips.append('已选 '+meshSelection.size+' 个区域');
  for(const id of meshSelection){const region=session.surfaces.regions.get(id);chips.append(button(region.title+' ×',()=>choose([id],true)))}
  const done=button(draft.original?'完成修改':'确认添加',finishDraft);done.id='lvAccessoryDone';done.disabled=!meshSelection.size;
  settings.append(title,hint,name,chips,done,button('取消本次编辑',exitDraft));
  if(draft.original)settings.append(deleteAccessoryButton(draft.original))
 }
 function accessoryListPanel(){
  const box=document.createElement('section'),label=document.createElement('strong');box.className='lvAccessoryList';
  if(!session.accessories.length)return;
  label.textContent='配件 · '+session.accessories.length;label.prepend(lvIcon('accessory'));box.append(label);
  for(const item of session.accessories){
   const row=document.createElement('div'),edit=button(item.name,()=>startAccessory(item));edit.title='编辑 '+item.name;
    row.append(edit,deleteAccessoryButton(item,true));box.append(row)
  }
  settings.append(box)
 }
 function navigate(next,ids=[],part=null){
  showHint(null);tab=next;search.value='';scope=null;selected.clear();meshSelection.clear();
  renderParts();choose(ids,null,null,part);
  reveal(list.querySelector('[aria-selected=true]'))
 }
 let tab=0,partData,scope=null;
 const tabButtons=labels.map((label,i)=>{
  const b=lvTool(document.createElement('button'),['part','bone','physics','mesh'][i],label,label);tabs.append(b);
  b.onclick=()=>{if(tab!==i)navigate(i,tab===meshTab||i===meshTab?[]:[...selected])};return b
 });
 const settings=document.createElement('div');settings.id='lvParts';
 inspector.replaceWith(settings);
 function button(label,fn){
  const b=document.createElement('button');b.type='button';b.textContent=label;b.onclick=fn;return b
 }
 function choose(ids,multi=false,parent=null,part=null){
  activePart=part;
  const target=tab===meshTab?meshSelection:selected;
  if(draft&&ids.length&&multi!==null)multi=true;
  if(!multi)target.clear();
  const remove=multi&&ids.every(i=>target.has(i));
  for(const i of ids)if(remove)target.delete(i);else target.add(i);
  scope=multi?null:parent;
  inspect();panel.scrollTop=0;redraw=true;if(draft)updateCaption()
 }
 function select(i,multi=false){
  choose(tab===1||tab===meshTab?[i]:partData.byBone[i].ids,multi);
  if(search.value&&!rows.some(row=>row.ids.includes(i))){search.value='';renderParts()}
  reveal(rows.findLast(({ids})=>ids.includes(i))?.row)
 }
 function reveal(row){
  const section=row?.closest('details');if(section)section.open=true;
  row?.scrollIntoView({block:'nearest'})
 }
 function renderParts(){
  partData=physicalGroups(session.model,session.r,session.custom);
  const {groups}=partData,bones=session.model.bones;
  search.placeholder=['搜索部件或骨骼','搜索骨骼','搜索物理类型','搜索材质区域'][tab];
  search.setAttribute('aria-label',search.placeholder);
  const query=search.value.trim().toLowerCase();
  redraw=true;tabButtons.forEach((b,i)=>b.setAttribute('aria-pressed',i===tab));
  list.replaceChildren();rows=[];
  function addRow(title,ids,type='',parent=null,child=false){
   const row=button(title,e=>choose(ids,e.shiftKey,parent));
   const glyph=tab===meshTab?'mesh':!ids.length?'character':tab===1?'bone':({'链条':'chain','软体':'soft','刚体关联':'bone','待绑定':'info','跟随':'link','我的部件':'part','刚性跟随':'lock'}[type]||'part');
   const text=document.createElement('span');text.className='lvRowName';text.textContent=title;
   row.replaceChildren(lvIcon(glyph==='link'?'chain':glyph),text);
   row.className=child?'lvChild':'lvPart';
   if(type){const tag=document.createElement('span');tag.textContent=type;tag.dataset.kind=type;row.append(tag)}
   row.title=[title,type,tab===meshTab?'':ids.length+' 根骨骼'].filter(Boolean).join(' · ');rows.push({row,ids});list.append(row)
  }
  if(tab===meshTab){
   addRow('清空选择',[]);
   for(const {id,title,material:m} of session.surfaces.regions.values()){
    if(!`${title} ${m.english||''} #${id+1}`.toLowerCase().includes(query))continue;
    addRow(title,[id],m.hidden?'已隐藏':'#'+(id+1))
   }
   reflect();return
  }
  addRow(draft?'清空选择':'整个角色',[]);
  if(tab===0&&!draft)for(const part of session.namedParts){
   if(!part.name.toLowerCase().includes(query))continue;
   addRow(part.name,part.ids,'我的部件');
   const entry=rows.at(-1);entry.part=part;
   entry.row.onclick=()=>choose(part.ids,false,null,part)
  }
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
    if(!nested){addRow(parts[0].title,parts[0].ids,parts[0].type);continue}
    const section=document.createElement('details'),head=document.createElement('summary'),key=tab+':'+label;
    section.className='lvSection';section.open=!!query||!collapsed.has(key);
    head.textContent=label+' · '+parts.length;
    section.ontoggle=()=>{
     if(!section.isConnected||query)return;
     if(section.open)collapsed.delete(key);else collapsed.add(key)
    };
    section.append(head);list.append(section);
    addRow(query?'调节匹配项':'整组调节',parts.flatMap(p=>p.ids),'',tab===0&&!query&&label!=='自定义'?label:null,true);
    section.append(list.lastElementChild);
    for(const g of parts){addRow(g.title,g.ids,tab===2?'':g.type,null,true);section.append(list.lastElementChild)}
   }
  }
  reflect()
 }
 function reflect(){
  list.classList.toggle('lvEmpty',rows.length===1&&!!search.value.trim());
  const target=tab===meshTab?meshSelection:selected;
  for(const {row,ids,part} of rows)row.setAttribute('aria-selected',part||activePart?part===activePart:ids.length?(ids.length===1||ids.length===target.size)&&ids.every(i=>target.has(i)):!target.size)
 }
 function related(label,ids,mode,getLabel){
  if(!ids.size)return;
  const box=document.createElement('details'),summary=document.createElement('summary');
  summary.textContent=label+' · '+ids.size;box.append(summary);
  for(const id of ids)box.append(button(getLabel(id),()=>navigate(mode,[id])));
  settings.append(box)
 }
 function inspectMesh(){
  const items=[...meshSelection].map(id=>session.surfaces.regions.get(id));
  const title=document.createElement('strong'),info=document.createElement('small');
  title.id='lvSelected';title.textContent=items.length===1?items[0].title:items.length?`已选 ${items.length} 个区域`:'网格区域';
  settings.append(title,info);
  if(!items.length){
   info.textContent='点击模型表面或左侧材质区域。按住 Shift 可多选，选区不会改变骨骼绑定。';
   accessoryListPanel();settings.append(button('返回角色参数',()=>navigate(0)));return
  }
  const bones=new Set(items.flatMap(item=>item.ids));
  info.textContent=items.reduce((n,item)=>n+item.material.size/3,0).toLocaleString()+' 个三角面 · '+bones.size+' 根关联骨骼';
  const current=session.accessories.find(item=>items.every(region=>item.ids.includes(region.id)));
  if(current){
   settings.append(button('编辑配件 · '+current.name,()=>startAccessory(current)),deleteAccessoryButton(current));
   if(current.ids.length!==items.length){
    const note=document.createElement('small');note.textContent=`删除将解除整个配件的注册（共 ${current.ids.length} 个区域），保留网格。`;
    settings.append(note,button('将选区另设为配件',()=>startAccessory(null,[...meshSelection])))
   }
  }else settings.append(button('＋ 将选区设为配件',()=>startAccessory(null,[...meshSelection])));
  related('影响此区域的骨骼',bones,1,i=>session.model.bones[i].label||'#'+i);
  settings.append(button('返回角色参数',()=>navigate(0)))
 }
 function inspect(){
  reflect();settings.replaceChildren();params.hidden=tab===meshTab||selected.size>0;
  for(const el of panel.querySelectorAll(':scope > label,:scope > details'))el.hidden=params.hidden;
  createBar.hidden=!!draft;tabs.hidden=!!draft;play.disabled=!!draft;step.disabled=!!draft||playing;historyUI();
  if(draft){win.classList.remove('lvNoPanel');win.querySelector('.lvSides')?.lastElementChild.setAttribute('aria-pressed',true);return draft.part?partEditor():accessoryEditor()}
  if(tab===meshTab)return inspectMesh();
  const groups=[...new Set([...selected].map(i=>partData.byBone[i]))];
  const chains=[...new Set([...selected].map(i=>session.r.chains.find(c=>c.ids.includes(i))).filter(Boolean))];
  const title=document.createElement('strong');title.id='lvSelected';
  title.textContent=!selected.size?'角色默认值':activePart?.name||scope||(tab===1&&selected.size===1?session.model.bones[[...selected][0]].label:groups.map(g=>g.title).join('、'));
  settings.append(title);
  if(!selected.size){
   title.prepend(lvIcon('character'));accessoryListPanel();
   return
  }
  if(activePart){
   settings.append(button('编辑部件',()=>startPart(activePart)),button('移除部件',()=>{
    session.namedParts=session.namedParts.filter(p=>p!==activePart);record();navigate(0)
   }))
  }
  const info=document.createElement('small');info.className='lvMeta';
  info.textContent=[...new Set(groups.map(g=>g.type))].join(' / ')+' · '+selected.size+' 根骨骼';settings.append(info);
  const joints=[...new Set([...selected].map(i=>partData.jointOf[i]).filter(Boolean))];
  if(joints.length){
   const config=session.chainConfig.joints??={};
   const note=document.createElement('small');
   note.textContent=joints.join('、');note.title='未修改的属性继承角色默认值';settings.append(note);
   for(const [key,label,min] of [['stiffness','关节刚度',0],['friction','关节阻尼',0],['range','活动范围',10]]){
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
   const family=!!scope&&chains.every(c=>c.kind===scope);
   const keys=family?['family:'+scope]:chains.map(c=>'chain:'+c.ids[0]);
   const help=document.createElement('small');help.textContent=family?'组默认值':`${chains.length} 条物理链`;help.title='单链设置优先，未修改的参数沿用分组设置';settings.append(help);
   for(const [key,label,min,max] of [['softness','柔软度',0,100],['damping','阻尼倍率',20,200]]){
    const row=document.createElement('label'),slider=document.createElement('input'),out=document.createElement('output');
    slider.type='range';slider.min=min;slider.max=max;slider.id='part-'+key;
    const values=chains.map(c=>chainParameter(config,c,key,session.values,family)),first=values[0];
    const origin=values.every(v=>v.source===first.source)?first.source:'多来源';
    slider.value=first.value;out.textContent=values.every(v=>v.value===first.value)?origin+' · '+Math.round(first.value)+'%':'混合';
    const inherit=button('恢复'+label+'继承',()=>{
     for(const id of keys)if(config[id]){
      delete config[id][key];if(!Object.keys(config[id]).length)delete config[id]
     }
     applyChainSettings(session.r,config);record();inspect();redraw=true
    });
    lvTool(inherit,'reset','恢复'+label+'继承');inherit.className='lvRevert';
    inherit.hidden=!keys.some(id=>config[id]?.[key]!=null);
    slider.oninput=()=>{
     for(const id of keys){config[id]??={};config[id][key]=+slider.value}
     inherit.hidden=false;out.textContent=(family?'分组':'单链')+' · '+slider.value+'%';applyChainSettings(session.r,config);redraw=true
    };
    slider.onchange=record;row.append(label,out,slider);const field=document.createElement('div');field.className='lvParameter';field.append(row,inherit);settings.append(field)
   }

   const rootBox=document.createElement('div'),toggle=document.createElement('input'),label=document.createElement('label');
   const count=document.createElement('output'),stepper=document.createElement('div');
   toggle.type='checkbox';toggle.id='lvIgnoreRoot';label.append('忽略根部碰撞',toggle);
   rootBox.title='从挂接处起，跳过与自身网格的碰撞。场景碰撞仍生效。';
   stepper.className='lvRootSteps';count.id='lvRootCount';count.setAttribute('aria-live','polite');
   const readRoots=()=>chains.map(c=>chainRootSettings(config,c,family));
   function setRoot(key,value){
    for(const id of keys){config[id]??={};config[id][key]=value}
    applyChainSettings(session.r,config);record();refreshRoot();redraw=true
   }
   function stepLength(delta){
    const roots=readRoots();
    if(family){
     const longest=roots.reduce((a,b)=>a.max>=b.max?a:b);
     setRoot('rootSegments',clamp(longest.length+delta,1,longest.max));return
    }
    keys.forEach((id,i)=>{
     const {length,max}=roots[i];
     const next=clamp(length+delta,1,max);
     if(next!==length){config[id]??={};config[id].rootSegments=next}
    });
    applyChainSettings(session.r,config);record();refreshRoot();redraw=true
   }
   const minus=button('−',()=>stepLength(-1)),plus=button('+',()=>stepLength(1));
   const revert=lvTool(button('',()=>{
    for(const id of keys)if(config[id]){
     delete config[id].rootSegments;delete config[id].ignoreRoot;
     if(!Object.keys(config[id]).length)delete config[id]
    }
    applyChainSettings(session.r,config);record();refreshRoot();redraw=true
   }),'reset','恢复根部碰撞继承');
   minus.id='lvRootLess';plus.id='lvRootMore';
   minus.setAttribute('aria-label','减少一节');plus.setAttribute('aria-label','增加一节');
   toggle.onchange=()=>setRoot('ignoreRoot',toggle.checked);
   function refreshRoot(){
    const roots=readRoots(),first=roots[0],mixed=roots.some(r=>r.length!==first.length);
    toggle.checked=roots.every(r=>r.enabled);toggle.indeterminate=!toggle.checked&&roots.some(r=>r.enabled);
    count.textContent=mixed?'混合':first.length+' 节';
    minus.disabled=!toggle.checked||roots.every(r=>r.length===1);
    plus.disabled=!toggle.checked||roots.every(r=>r.length>=r.max);
    revert.hidden=!keys.some(id=>config[id]?.rootSegments!=null||config[id]?.ignoreRoot!=null)
   }
   stepper.append('忽略长度',minus,count,plus,revert);rootBox.append(label,stepper);settings.append(rootBox);refreshRoot();
  }else if(!joints.length){
   const note=document.createElement('small');note.textContent=groups.some(g=>g.type==='待绑定')?'仅识别到部位，未找到物理链。':'未找到可独立调节的关节，请选择已绑定部件。';settings.append(note)
  }
  const binding=document.createElement('div');binding.className='lvBinding';
  const name=document.createElement('input'),kind=document.createElement('select'),anchor=document.createElement('select');
  const members=new Set(selected);
  const protection=bindingProtection(session.model,selected,partData.jointOf);
  if(protection.bodies.size){
   const box=document.createElement('details'),caption=document.createElement('summary');
   caption.textContent=`PMX 原始数据 · ${protection.bodies.size} 刚体 / ${protection.joints.length} 关节`;box.append(caption);
   for(const index of protection.bodies){
    const body=session.model.pmxPhysics.bodies[index],line=document.createElement('small');
    line.textContent=[body.label||'#'+index,['球体','盒体','胶囊体'][body.shape],['骨骼跟随','物理模拟','物理与骨骼'][body.mode]].join(' · ');box.append(line)
   }
   const note=document.createElement('small');note.textContent='仅用于检查绑定，预览使用游戏求解器。';box.append(note);settings.append(box)
  }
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
  for(const value of (protection.reason?['仅分组']:['软体','链条','刚性跟随','仅分组']))kind.add(new Option(value,value));
  for(const value of ['自动','头部','胸部','骨盆'])anchor.add(new Option(value,value));
  kind.id='lvGroupType';anchor.id='lvGroupAnchor';
  kind.value=protection.reason?'仅分组':current?.kind||(chains.length||joints.length?'仅分组':'软体');
  anchor.value=current?.anchor||'自动';
  const description=document.createElement('small'),error=document.createElement('small');
  error.setAttribute('role','alert');
  const field=(label,input)=>{const row=document.createElement('label');row.append(label,input);binding.append(row)};
  function explain(){
   anchor.parentElement.hidden=kind.value==='仅分组';
   description.textContent=playing?'暂停后可修改分组和绑定。':protection.reason||({'软体':'弹性归位，适合耳朵等短附属结构。','链条':'随重力摆动，适合发束、衣带。','刚性跟随':'固定在挂接位置，随对应身体部位运动。','仅分组':'仅整理骨骼，保留当前物理行为。'})[kind.value]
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
     if(!clear&&protection.reason)throw Error(protection.reason);
     if(affected.some(p=>p.ids.some(id=>!members.has(id))))throw Error('请选中整条已绑定的链，再修改或解除绑定');
     const entries=session.manualParts.filter(p=>!affected.includes(p));
     if(!clear)entries.push(...manualRuns(session.model.bones,members,kind.value,anchor.value));
     if(JSON.stringify(entries)!==JSON.stringify(session.manualParts))rebind(entries)
    }
    activePart=null;selected=new Set(members);session.custom=custom;scope=null;tab=0;search.value='';record();renderParts();inspect();redraw=true;
    settings.scrollIntoView({block:'nearest'})
   }catch(e){error.textContent=e.message||'无法建立绑定，请检查骨骼选择'}
  }
  const summary=document.createElement('summary'),box=document.createElement('details');
  summary.textContent='物理绑定';summary.prepend(lvIcon('sliders'));
  box.append(summary,binding);
  field('名称',name);field('物理行为',kind);field('挂接位置',anchor);
  kind.onchange=explain;explain();
  const create=button(current?'应用修改':'应用绑定',()=>change(false));create.id='lvCreateGroup';
  binding.append(description,create);
  if(current||[...selected].some(i=>session.custom[i]))binding.append(button('恢复自动识别',()=>change(true)));
  binding.append(error);
  binding.querySelectorAll('input,select,button').forEach(el=>el.disabled=playing);
  settings.append(box);
  const details=document.createElement('details'),heading=document.createElement('summary');
  heading.textContent='组内骨骼 · '+selected.size;details.append(heading);
  for(const i of selected)details.append(button(session.model.bones[i].label||'#'+i,()=>{tab=1;search.value='';renderParts();select(i)}));
  settings.append(details);
  const surfaces=new Set([...selected].flatMap(i=>[...session.surfaces.byBone[i]]));
  related('关联的网格区域',surfaces,meshTab,id=>session.surfaces.regions.get(id).title+' #'+(id+1));
  settings.append(lvTool(button('',()=>choose([])),'character','返回角色参数','角色'))
 }
 search.oninput=renderParts;
 const actions=document.createElement('div');actions.className='lvViewActions';
 const focus=button('聚焦',()=>frameView(false)),home=button('全身',()=>frameView(true));
 lvTool(focus,'focus','聚焦选区 · F');lvTool(home,'home','查看全身 · Home');
 const bar=document.createElement('div');bar.className='lvViewportBar';actions.append(density,focus,home);bar.append(actions);viewport.append(bar);
 function bonePoint(i){
  const [x,y,z]=session.model.bones[i].pos,m=session.r.surface.matrices,j=i*16;
  return [0,1,2].map(k=>m[j+k]*x+m[j+4+k]*y+m[j+8+k]*z+m[j+12+k])
 }
 function* framePoints(all){
  const {r,model}=session;
  if(all){for(const q of r.P)yield q.p;return}
  if(!meshSelection.size){for(const id of selected)yield bonePoint(id);return}
  const seen=new Uint8Array(model.nv);
  for(const id of meshSelection){
   const m=model.mats[id];
   for(let j=m.start;j<m.start+m.size;j++){
    const v=model.faces[j];if(seen[v])continue;seen[v]=1;yield r.surface.pt(v)
   }
  }
 }
 function frameView(all){
  const fit=liverFrame(framePoints(all),viewport.clientWidth,viewport.clientHeight,session.r.height);
  if(fit){Object.assign(view,fit);showHint(null);redraw=true;overlay.focus()}
 }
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
  canvas.liverHighlight=tab===meshTab?{selected:new Set([...meshSelection].map(id=>model.mats[id])),hover:hover?.material}:null;
  gpu.draw(c,true);ctx.setTransform(dpr,0,0,dpr,0,0);ctx.clearRect(0,0,w,h);ctx.lineCap='round';
  function line(a,b,color,width){
   if(!a||!b||Math.min(a[2],b[2])<.04)return;
   ctx.beginPath();ctx.moveTo(a[0],a[1]);ctx.lineTo(b[0]+.01,b[1]);ctx.strokeStyle=color;ctx.lineWidth=width;ctx.stroke()
  }
  density.hidden=!flags[0]||tab===1||tab===meshTab;
  if(flags[1])for(const cap of r.capsules){
   const a=c.project(cap.a.p),b=c.project(cap.b.p),width=cap.r*(a[3]+b[3]);
   line(a,b,'#30afc777',width+2);line(a,b,'#aecedf66',width)
  }
  projected=model.bones.map((_,i)=>c.project(bonePoint(i)));
  focus.disabled=!selected.size&&!meshSelection.size;
  if(flags[0]&&tab!==meshTab)for(const highlight of [false,true])projected.forEach((p,i)=>{
   if(selected.has(i)!==highlight||p[2]<.04||!visibleBone(i))return;
   const group=partData.byBone[i];
   const color=highlight?'#ff962f':hover===group?'#fff':tab===2?({'软体':'#31dd9a','链条':'#bc89ff','刚体关联':'#57a3ff','待绑定':'#ff6464'}[group.type]||'#b7c2ce'):'#86e3f2aa',parentId=model.bones[i].parent,parent=projected[parentId]&&visibleBone(parentId)?projected[parentId]:null;
   if(highlight&&!selected.has(model.bones[i].parent)){ctx.fillStyle=color;ctx.beginPath();ctx.arc(p[0],p[1],4,0,Math.PI*2);ctx.fill();return}
   line(parent,p,'#132a4166',highlight?6:3);line(parent,p,color,highlight?3:1);
   ctx.fillStyle=color;ctx.beginPath();ctx.arc(p[0],p[1],highlight?5:2,0,Math.PI*2);ctx.fill()
  });
  status.textContent=(steps/120).toFixed(2)+' s';status.title=model.bones.length+' 根骨骼';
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
  previous=t;if(redraw)paint();
  if(pendingHover){
   const [x,y]=pendingHover,id=pickPart(x,y);showHint(tab===meshTab?session.surfaces.regions.get(id):partData.byBone[id],x,y)
  }
  raf=requestAnimationFrame(frame)
 }
 function endPreviewGrab(){
  if(grab?.tail)session.r.surface.end();
  grab=pointer=null
 }
 function run(on){
  endPreviewGrab();
  showHint(null);playing=on;lvTool(play,on?'pause':'play',on?'暂停 · 空格':'播放 · 空格');play.setAttribute('aria-pressed',on);step.disabled=on;inspect();
  previous=performance.now();accum=0;grab=pointer=null;redraw=true;if(view?.cam)paint()
 }
 play.onclick=()=>run(!playing);step.onclick=()=>advance(1);
 reset.onclick=()=>{
  run(false);steps=0;const {r}=session;r.reset();r.surface.reset();r.drive.enabled=$('autoDrive').checked;tuneActor(r,session.values);
  view={az:.15,el:.08,d:Math.max(2.9,r.height*1.65),target:[r.origin()[0],Math.max(.8,r.height*.5),r.origin()[2]]};paint()
 };
 $('autoDrive').onchange=()=>{session.r.drive.enabled=$('autoDrive').checked;redraw=true};
 const hint=document.createElement('span');hint.className='lvHint';hint.hidden=true;viewport.append(hint);
 let hover=null,pendingHover=null;
 function pickPart(x,y){
  if(tab!==1){
   const c=view.cam,w=viewport.clientWidth,h=viewport.clientHeight;
   const dir=unit(add(c.forwardV,add(mul(c.rightV,(x-w/2)/(h*1.25)),mul(c.upV,(h/2-y)/(h*1.25)))));
   const hit=session.r.surface.pick(c.eye,dir);
   if(tab===meshTab)return session.surfaces.byMaterial.get(hit?.m)?.id??-1;
   if(hit)return liverSurfaceBone(hit,session.model.data,partData.byBone)
  }
  if(!flags[0])return -1;
  let index=-1,best=8,depth=Infinity;
  projected.forEach((p,i)=>{
   if(p[2]<.04||!visibleBone(i))return;
   const parent=session.model.bones[i].parent;
   const q=projected[parent]&&visibleBone(parent)&&(!selected.has(i)||selected.has(parent))?projected[parent]:p;
   const dx=q[0]-p[0],dy=q[1]-p[1];
   const t=clamp(((x-p[0])*dx+(y-p[1])*dy)/(dx*dx+dy*dy||1),0,.94);
   const d=Math.min(Math.hypot(x-p[0],y-p[1]),2+Math.hypot(x-p[0]-dx*t,y-p[1]-dy*t));
   if(d<best||(d===best&&p[2]<depth)){index=i;best=d;depth=p[2]}
  });
  return index
 }
 function showHint(g,x,y){
  pendingHover=null;
  if(hover!==g){hover=g;redraw=true}
  hint.hidden=!g;if(!g)return;
  hint.textContent=g.material?g.title+' · 区域 #'+(g.id+1):g.title+' · '+g.type+' · '+g.ids.length+' 根骨骼';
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
  const index=pickPart(x,y);
  if(index>=0){select(index,e.shiftKey);if(!playing){pointer=null;return}}
  else if(!draft&&!playing&&!e.shiftKey)choose([]);
  if(playing){
   const {r}=session;
   if(r.tailMesh){
    const h=viewport.clientHeight,w=viewport.clientWidth;
    const dir=unit(add(c.forwardV,add(mul(c.rightV,(x-w/2)/(h*1.25)),mul(c.upV,(h/2-y)/(h*1.25)))));
    const hit=r.surface.pick(c.eye,dir),a=r.tailMesh.pick(hit);
    if(a){
     const contact=r.surface.start(hit);
     grab={a,target:a.p.slice(),tail:true};pointer.f=c.project(hit.p)[3];
     r.surface.bindGrab(grab,contact,grab.target);return
    }
   }
   let best=28;
   for(const a of session.r.P){
    const [u,v,z,f]=c.project(a.p),distance=Math.hypot(x-u,y-v);
    if(z>.04&&distance<best){best=distance;grab={a,target:a.p.slice()};pointer.f=f}
   }
  }
 };
 overlay.onpointermove=e=>{
  if(!pointer){
   if(session&&!playing&&view.cam)pendingHover=[e.offsetX,e.offsetY];
   return
  }
  const x=e.offsetX,y=e.offsetY,dx=x-pointer.x,dy=y-pointer.y;pointer.x=x;pointer.y=y;
  if(grab||pointer.pan){
   const c=view.cam,delta=mul(sub(mul(c.rightV,dx),mul(c.upV,dy)),1/(pointer.f||viewport.clientHeight*1.25/view.d));
   if(grab)grab.target=add(grab.target,delta);else view.target=sub(view.target,delta)
  }else{view.az-=dx*.008;view.el=clamp(view.el+dy*.008,-1.5,1.5)}
  redraw=true
 };
 overlay.onlostpointercapture=overlay.onpointercancel=endPreviewGrab;
 overlay.onwheel=e=>{e.preventDefault();view.d=clamp(view.d*Math.exp(e.deltaY*.001),.25,30);redraw=true};
 new ResizeObserver(()=>redraw=true).observe(viewport);
 win.addEventListener('keydown',e=>{
  if((e.metaKey||e.ctrlKey)&&e.code==='KeyZ'&&!e.target.matches('input:not([type=range]):not([type=checkbox])')){
   e.preventDefault();(e.shiftKey?redo:undo).click()
  }
  if(!e.metaKey&&!e.ctrlKey&&!e.altKey&&!e.target.matches('input,select,textarea')&&['KeyF','Home'].includes(e.code)){
   e.preventDefault();frameView(e.code==='Home')
  }
  if(e.code==='Space'&&!e.target.matches('input,select,button,summary')){e.preventDefault();play.click()}
  e.stopPropagation()
 });
 return {canvas,flags,modified,finishDraft,portrait(){try{return gpu.portrait(session.r)}catch{return null}},refresh(){redraw=true},open(a,roles,parts){
  gpu??=renderer(canvas);
  const model={...a.model,bones:a.model.bones.map(b=>({...b})),data:a.model.data.slice(),mats:a.model.mats.map(m=>({...m,color:m.color.slice()}))};
  const r=rig(model,true);r.scale=a.r.scale;r.surface=hybridSurface(model,r,a.args[2]);
  r.surface.settings.g=a.r.noGravity?0:+$('grav').value;
  gpu.upload(model,r,a.args[2]);selected=new Set();meshSelection.clear();
  draft=null;activePart=null;session={r,model,namedParts:liverNamedParts(a.profile.namedParts,model.bones),accessories:accessoryList(model.mats,parts,a.profile.accessoryGroups),surfaces:liverRegions(model),roles,images:a.args[2],manualParts:model.manualParts||[],values:liverSettings(a.profile),custom:structuredClone(a.profile.customGroups||{}),chainConfig:structuredClone(a.profile.chainConfig||{})};
  session.hiddenAccessories=new Set(session.accessories.flatMap(item=>item.ids).filter(id=>model.mats[id].hidden));
  applyChainSettings(r,session.chainConfig);
  for(const [key,input] of Object.entries(controls)){
   if(input.type==='checkbox')input.checked=session.values[key];else input.value=session.values[key];input.oninput()
  }
  history=[];cursor=0;baseline=snapshot();record();tab=0;search.value="";scope=null;renderParts();reset.click();choose([]);overlay.focus();raf=requestAnimationFrame(frame);
  return session
 },close(){draft=null;canvas.liverHighlight=null;showHint(null);cancelAnimationFrame(raf);if(session)gpu.remove(session.r);session=pointer=grab=rows=projected=null;list.replaceChildren()}}
}
