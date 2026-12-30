"use strict";
// Dependencies stay live through accessors owned by this preview session.
function createLiverTree(state){
function button(label,fn){
  const b=document.createElement('button');b.type='button';b.textContent=label;b.onclick=fn;return b
 }

function choose(ids,multi=false,parent=null,part=null){
  state.activePart=part;
  const target=state.tab===state.meshTab?state.meshSelection:state.selected;
  if(state.draft&&ids.length&&multi!==null)multi=true;
  if(!multi)target.clear();
  const remove=multi&&ids.every(i=>target.has(i));
  for(const i of ids)if(remove)target.delete(i);else target.add(i);
  state.scope=multi?null:parent;
  state.inspect();state.panel.scrollTop=0;state.redraw=true;if(state.draft)state.updateCaption()
 }

function select(i,multi=false){
  choose(state.tab===1||state.tab===state.meshTab?[i]:state.partData.byBone[i].ids,multi);
  if(state.search.value&&!state.rows.some(row=>row.ids.includes(i))){state.search.value='';renderParts()}
  reveal(state.rows.findLast(({ids})=>ids.includes(i))?.row)
 }

function reveal(row){
  const section=row?.closest('details');if(section)section.open=true;
  row?.scrollIntoView({block:'nearest'})
 }

function previewExpression(id,intensity){
  const s=state.session;
  if(!Number.isInteger(intensity)||intensity<0||intensity>100)throw Error('预览强度应为 0 至 100 的整数');
  const entry=expressionList(s.model).find(m=>m.id===id);
  if(!entry?.key||!s.model.presets?.has(entry.key))throw Error('没有此表情，请重新查询 expression_list');
  if(state.tab!==4)state.tabButtons[4].click();
  if(state.tab!==4)throw Error('无法切换到表情页');
  // GLB and VRM rebuild the catalog on each search. Use the displayed row
  // so the tree, inspector and slider all refer to the same entry.
  const find=()=>state.rows.find(item=>item.expression?.id===id);
  if(!find()&&state.search.value){state.search.value='';renderParts()}
  const item=find();
  if(!item)throw Error('表情列表尚未准备好');
  s.expression=item.expression;s.intensity=intensity;
  state.inspect();state.panel.scrollTop=0;reveal(item.row);
  if(intensity&&s.r.surface.presetName!==entry.key)throw Error('此项的位移不在预览范围内，预览已清除');
  return {workspace:'liver',id,intensity}
 }

function renderParts(){
  state.partData=physicalGroups(state.session.model,state.session.r,state.session.custom);
  const {groups}=state.partData,bones=state.session.model.bones;
  state.search.placeholder=['搜索部件或骨骼','搜索骨骼','搜索物理类型','搜索材质区域','搜索表情、通道或编号'][state.tab];
  state.search.setAttribute('aria-label',state.search.placeholder);
  const query=state.search.value.trim().toLowerCase();
  state.redraw=true;state.tabButtons.forEach((b,i)=>b.setAttribute('aria-pressed',i===state.tab));
  state.list.replaceChildren();state.rows=[];
  if(state.tab===4)return liverExpressionList(state,button,query);
  function addRow(title,ids,type='',parent=null,child=false){
   const row=button(title,e=>choose(ids,e.shiftKey,parent));
   const glyph=state.tab===state.meshTab?'mesh':!ids.length?'character':state.tab===1?'bone':({'链条':'chain','软体':'soft','刚体关联':'bone','待绑定':'info','跟随':'link','我的部件':'part','刚性跟随':'lock'}[type]||'part');
   const text=document.createElement('span');text.className='lvRowName';text.textContent=title;
   row.replaceChildren(lvIcon(glyph==='link'?'chain':glyph),text);
   row.className=child?'lvChild':'lvPart';
   if(type){const tag=document.createElement('span');tag.textContent=type;tag.dataset.kind=type;row.append(tag)}
   row.title=[title,type,state.tab===state.meshTab?'':ids.length+' 根骨骼'].filter(Boolean).join(' · ');state.rows.push({row,ids});state.list.append(row)
  }
  if(state.tab===state.meshTab){
   addRow('清空选择',[]);
   for(const {id,title,material:m} of state.session.surfaces.regions.values()){
    const tag=m.defaultHidden?(m.hidden?'透明 · 隐藏':'透明 · 显示'):m.hidden?'已隐藏':'#'+(id+1);
    if(!`${title} ${m.english||''} #${id+1} ${tag}`.toLowerCase().includes(query))continue;
    addRow(title,[id],tag)
   }
   reflect();return
  }
  addRow(state.draft?'清空选择':'整个角色',[]);
  if(state.tab===0&&!state.draft)for(const part of state.session.namedParts){
   if(!part.name.toLowerCase().includes(query))continue;
   addRow(part.name,part.ids,'我的部件');
   const entry=state.rows.at(-1);entry.part=part;
   entry.row.onclick=()=>choose(part.ids,false,null,part)
  }
  const matches=i=>(bones[i].label+' '+bones[i].english).toLowerCase().includes(query);
  if(state.tab===1){
   const children=new Map(),seen=new Set();
   bones.forEach((b,i)=>{if(!children.has(b.parent))children.set(b.parent,[]);children.get(b.parent).push(i)});
   const stack=bones.map((b,i)=>[i,0]).reverse();
   bones.forEach((b,i)=>{if(!bones[b.parent])stack.push([i,0])});
   while(stack.length){
    const [i,d]=stack.pop();if(seen.has(i))continue;seen.add(i);
    if(matches(i)){addRow(bones[i].label||'#'+i,[i]);state.list.lastChild.style.paddingLeft=(8+Math.min(d,10)*9)+'px'}
    for(const j of [...(children.get(i)||[])].reverse())stack.push([j,d+1])
   }
  }else{
   const sections=new Map();
   for(const g of groups){
    if(query&&!(g.family+g.title+g.type).toLowerCase().includes(query)&&!g.ids.some(matches))continue;
    const heading=state.tab===2?g.type:g.family;
    if(!sections.has(heading))sections.set(heading,[]);
    sections.get(heading).push(g)
   }
   for(const [label,parts] of sections){
    const nested=parts.length>1||state.tab===2;
    if(!nested){addRow(parts[0].title,parts[0].ids,parts[0].type);continue}
    const section=document.createElement('details'),head=document.createElement('summary'),key=state.tab+':'+label;
    section.className='lvSection';section.open=!!query||!state.collapsed.has(key);
    head.textContent=label+' · '+parts.length;
    section.ontoggle=()=>{
     if(!section.isConnected||query)return;
     if(section.open)state.collapsed.delete(key);else state.collapsed.add(key)
    };
    section.append(head);state.list.append(section);
    addRow(query?'调节匹配项':'整组调节',parts.flatMap(p=>p.ids),'',state.tab===0&&!query&&label!=='自定义'?label:null,true);
    section.append(state.list.lastElementChild);
    for(const g of parts){addRow(g.title,g.ids,state.tab===2?'':g.type,null,true);section.append(state.list.lastElementChild)}
   }
  }
  reflect()
 }

function reflect(){
  if(state.tab===4){
   for(const {row,expression} of state.rows)row.setAttribute('aria-selected',expression===state.session.expression);
   return
  }
  state.list.classList.toggle('lvEmpty',state.rows.length===1&&!!state.search.value.trim());
  const target=state.tab===state.meshTab?state.meshSelection:state.selected;
  for(const {row,ids,part} of state.rows)row.setAttribute('aria-selected',part||state.activePart?part===state.activePart:ids.length?(ids.length===1||ids.length===target.size)&&ids.every(i=>target.has(i)):!target.size)
 }

function related(label,ids,mode,getLabel){
  if(!ids.size)return;
  const box=document.createElement('details'),summary=document.createElement('summary');
  summary.textContent=label+' · '+ids.size;box.append(summary);
  for(const id of ids)box.append(button(getLabel(id),()=>state.navigate(mode,[id])));
  state.settings.append(box)
 }

function inspectMesh(){
  const items=[...state.meshSelection].map(id=>state.session.surfaces.regions.get(id));
  const title=document.createElement('strong'),info=document.createElement('small');
  title.id='lvSelected';title.textContent=items.length===1?items[0].title:items.length?`已选 ${items.length} 个区域`:'网格区域';
  state.settings.append(title,info);
  if(!items.length){
   info.textContent='点击表面或材质名称，按住 Shift 多选。搜索「透明」可找到默认隐藏的网格。';
   state.accessoryListPanel();state.settings.append(button('返回角色参数',()=>state.navigate(0)));return
  }
  const bones=new Set(items.flatMap(item=>item.ids));
  info.textContent=items.reduce((n,item)=>n+item.material.size/3,0).toLocaleString()+' 个三角面 · '+bones.size+' 根关联骨骼';
  const hidden=items.some(r=>r.material.hidden);
  if(items.some(r=>r.material.defaultHidden)){
   const note=document.createElement('small');
   note.textContent='包含默认透明的网格。显示时保留贴图镂空，保存后记住显隐状态。';
   state.settings.append(note)
  }
  function visibility(restore){
   for(const {material:m} of items)m.hidden=restore?!!m.defaultHidden:!hidden;
   state.redraw=true;state.record();renderParts();state.inspect()
  }
  state.settings.append(button(hidden?'显示选区':'隐藏选区',()=>visibility(false)));
  if(items.some(({material:m})=>!!m.hidden!==!!m.defaultHidden))
   state.settings.append(button('恢复模型默认显隐',()=>visibility(true)));
  const current=state.session.accessories.find(item=>items.every(region=>item.ids.includes(region.id)));
  if(current){
   state.settings.append(button('编辑配件 · '+current.name,()=>state.startAccessory(current)),state.deleteAccessoryButton(current));
   if(current.ids.length!==items.length){
    const note=document.createElement('small');note.textContent=`删除将解除整个配件的注册（共 ${current.ids.length} 个区域），保留网格。`;
    state.settings.append(note,button('将选区另设为配件',()=>state.startAccessory(null,[...state.meshSelection])))
   }
  }else state.settings.append(button('＋ 将选区设为配件',()=>state.startAccessory(null,[...state.meshSelection])));
  related('影响此区域的骨骼',bones,1,i=>state.session.model.bones[i].label||'#'+i);
  state.settings.append(button('返回角色参数',()=>state.navigate(0)))
 }
 return {button,choose,select,reveal,renderParts,reflect,related,inspectMesh,previewExpression};
}
