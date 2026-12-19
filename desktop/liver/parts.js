"use strict";
// Dependencies stay live through accessors owned by this preview session.
function createLiverParts(state){
function startPart(original=null){
  if(state.playing)state.run(false);
  state.draft={part:true,original,name:original?.name||''};
  navigate(state.tab===1?1:0,original?.ids||[...state.selected]);state.updateCaption()
 }

function finishPart(){
  const name=state.draft.name.trim(),tip=$('lvPartHint');
  if(!state.selected.size||!name){tip.textContent=state.selected.size?'请给部件起个名字。':'请先点选部位。';$('lvPartName').focus();return false}
  if(state.session.namedParts.some(p=>p!==state.draft.original&&p.name===name)){tip.textContent='已有同名部件，请换个名字。';return false}
  const part={name,ids:[...state.selected]};
  if(state.draft.original)state.session.namedParts[state.session.namedParts.indexOf(state.draft.original)]=part;
  else state.session.namedParts.push(part);
  state.draft=null;state.record();navigate(0,part.ids,part);return true
 }

function partEditor(){
  const title=document.createElement('strong'),tip=document.createElement('small'),name=document.createElement('input');
  title.id='lvSelected';title.textContent=state.draft.original?'编辑部件':'添加部件';
  tip.id='lvPartHint';tip.textContent='选择部位，再次点击可取消。';
  name.id='lvPartName';name.placeholder='部件名称，如双耳';name.maxLength=40;name.value=state.draft.name;name.setAttribute('aria-label','部件名称');
  name.oninput=()=>{state.draft.name=name.value;state.updateCaption()};
  name.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing){e.preventDefault();finishPart()}};
  const chips=document.createElement('div');chips.className='lvAccessories';chips.append(`已选 ${state.selected.size} 根骨骼`);
  const groups=new Map();
  for(const id of state.selected){const g=state.partData.byBone[id];if(!groups.has(g))groups.set(g,[]);groups.get(g).push(id)}
  for(const [g,ids] of groups)chips.append(state.button(`${g.title} · ${ids.length} ×`,()=>state.choose(ids,true)));
  const done=state.button(state.draft.original?'完成修改':'确认添加',finishPart);done.id='lvPartDone';done.disabled=!state.selected.size;
  state.settings.append(title,tip,name,chips,done,state.button('取消本次编辑',exitDraft),state.button(state.tab===1?'按部位选取':'按单根骨骼选取',()=>navigate(state.tab===1?0:1,[...state.selected])))
 }

function draftChanged(){
  if(!state.draft)return false;
  const initial=state.draft.original,target=state.draft.part?state.selected:state.meshSelection;
  return state.draft.name!==(initial?.name||'')||target.size!==(initial?.ids.length||0)||!!initial?.ids.some(id=>!target.has(id))
 }

function startAccessory(original=null,ids=[]){
  if(state.playing)state.run(false);
  state.draft={original,name:original?.name||''};
  navigate(state.meshTab,original?.ids||ids);state.updateCaption()
 }

function exitDraft(){state.draft=null;navigate(0);state.updateCaption()}

function finishDraft(){
  if(!state.draft)return true;
  if(!draftChanged()){exitDraft();return true}
  if(state.draft.part)return finishPart();
  if(!state.meshSelection.size){$('lvAccessoryHint').textContent='请先点选配件所在的位置。';return false}
  const name=state.draft.name.trim()||state.session.surfaces.regions.get([...state.meshSelection][0]).title;
  const others=state.session.accessories.filter(item=>item!==state.draft.original);
  const conflicts=others.filter(item=>item.ids.some(id=>state.meshSelection.has(id)));
  if(conflicts.length&&!window.confirm('这些区域已属于「'+conflicts.map(item=>item.name).join('、')+'」。移入「'+name+'」并移除空配件？'))return false;
  const item={name,ids:[...state.meshSelection]};
  state.session.accessories=state.session.accessories.map(old=>old===state.draft.original?item:{name:old.name,ids:old.ids.filter(id=>!state.meshSelection.has(id))}).filter(entry=>entry.ids.length);
  if(!state.draft.original)state.session.accessories.push(item);
  restoreRemovedRegions(state.draft.original);state.draft=null;state.record();exitDraft();return true
 }

function restoreRemovedRegions(item){
  if(!item)return;
  const registered=new Set(state.session.accessories.flatMap(entry=>entry.ids));
  for(const id of item.ids)if(!registered.has(id)){
   const m=state.session.model.mats[id];
   m.hidden=!!m.defaultHidden
  }
  state.redraw=true
 }

function deleteAccessoryButton(item,compact=false){
  const remove=state.button('',()=>{
   state.session.accessories=state.session.accessories.filter(entry=>entry!==item);
   state.draft=null;restoreRemovedRegions(item);state.record();
   if(state.tab===state.meshTab){state.renderParts();state.inspect()}else state.inspect();
   state.updateCaption()
  });
  remove.className='lvDeleteAccessory';
  return lvTool(remove,'trash',`删除配件「${item.name}」，保留模型网格`,compact?'删除':'删除配件')
 }

function accessoryEditor(){
  const title=document.createElement('strong'),hint=document.createElement('small'),name=document.createElement('input');
  title.id='lvSelected';title.textContent=state.draft.original?'编辑配件':'添加配件';
  hint.id='lvAccessoryHint';hint.textContent='选择区域，再次点击可取消。所选区域共用一个开关。';
  name.id='lvAccessoryName';name.maxLength=48;name.value=state.draft.name;name.setAttribute('aria-label','配件名称');
  name.placeholder=state.meshSelection.size?state.session.surfaces.regions.get([...state.meshSelection][0]).title:'配件名称，如眼镜';
  name.oninput=()=>{state.draft.name=name.value;state.updateCaption()};
  name.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing){e.preventDefault();finishDraft()}};
  const chips=document.createElement('div');chips.className='lvAccessories';
  chips.append('已选 '+state.meshSelection.size+' 个区域');
  for(const id of state.meshSelection){const region=state.session.surfaces.regions.get(id);chips.append(state.button(region.title+' ×',()=>state.choose([id],true)))}
  const done=state.button(state.draft.original?'完成修改':'确认添加',finishDraft);done.id='lvAccessoryDone';done.disabled=!state.meshSelection.size;
  state.settings.append(title,hint,name,chips,done,state.button('取消本次编辑',exitDraft));
  if(state.draft.original)state.settings.append(deleteAccessoryButton(state.draft.original))
 }

function accessoryListPanel(){
  const box=document.createElement('section'),label=document.createElement('strong');box.className='lvAccessoryList';
  if(!state.session.accessories.length)return;
  label.textContent='配件 · '+state.session.accessories.length;label.prepend(lvIcon('accessory'));box.append(label);
  for(const item of state.session.accessories){
   const row=document.createElement('div'),edit=state.button(item.name,()=>startAccessory(item));edit.title='编辑 '+item.name;
    row.append(edit,deleteAccessoryButton(item,true));box.append(row)
  }
  state.settings.append(box)
 }

function navigate(next,ids=[],part=null){
  state.showHint(null);state.tab=next;state.search.value='';state.scope=null;state.selected.clear();state.meshSelection.clear();
  state.renderParts();state.choose(ids,null,null,part);
  state.reveal(state.list.querySelector('[aria-selected=true]'))
 }
 return {startPart,finishPart,partEditor,draftChanged,startAccessory,exitDraft,finishDraft,deleteAccessoryButton,accessoryEditor,accessoryListPanel,navigate};
}
