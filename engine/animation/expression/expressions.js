"use strict";
// The catalog is per asset. Scene saves continue to use the original
// preset keys so a localized label never becomes a track identifier.
function expressionList(model){
 if(model.expressionCatalog)return model.expressionCatalog;
 return [...(model.presets?.keys()||[])].map((key,id)=>({
  id,key,name:key,label:key,group:'模型表情',primary:true,mode:'quick'
 }))
}
function expressionMenu(model,favorites=[],selected=[]){
 const items=expressionList(model).filter(m=>m.key);
 const byKey=new Map(items.map(m=>[m.key,m]));
 const pinned=Array.isArray(favorites)?favorites.filter(key=>byKey.has(key)):[];
 const special=items.filter(m=>m.mode==='special'&&(m.primary||m.slot==='mask'));
 const quick=items.filter(m=>m.mode==='quick'&&m.primary);
 const others=new Set(special.map(m=>m.key));
 const common=[...new Set([...pinned,...quick.map(m=>m.key),...selected])]
  .filter(k=>byKey.has(k)&&(!others.has(k)||pinned.includes(k)));
 return {byKey,common,special:special.filter(m=>!pinned.includes(m.key)).map(m=>m.key)}
}
function expressionSelection(model,keys){
 const byKey=new Map(expressionList(model).map(m=>[m.key,m]));
 const used=new Set(),out=[];
 for(let i=keys.length-1;i>=0;i--){
  const key=keys[i],entry=byKey.get(key);
  if(!entry||!key||!model.presets?.has(key))continue;
  const group=entry.exclusive||entry.slot;
  if(group&&used.has(group))continue;
  if(group)used.add(group);
  if(!out.includes(key))out.push(key)
 }
 return out.reverse()
}
function liverExpressionList(state,button,query){
 const s=state.session,items=expressionList(s.model),groups=new Map();
 // GLB and VRM rebuild the entries when the search changes.
 const selected=m=>m.id===s.expression?.id;
 state.list.classList.remove('lvEmpty');
 const norm=x=>x.normalize('NFKC').toLowerCase();
 for(const m of items){
  if(query&&!norm([m.name,m.english,m.label,m.group,m.slot,'#'+m.id].join(' ')).includes(norm(query)))continue;
  const group=m.key?m.group:'未接入';
  if(!groups.has(group))groups.set(group,[]);
  groups.get(group).push(m)
 }
 for(const [name,entries] of groups){
  const section=document.createElement('details'),title=document.createElement('summary');
  title.textContent=name+' · '+entries.length;
  section.open=!!query||entries.some(selected)||name==='特殊';
  section.append(title);state.list.append(section);
  for(const m of entries){
   const b=button('',()=>{
    s.expression=m;s.intensity=m.slot==='mask'?100:75;
    state.inspect();state.panel.scrollTop=0
   });
   b.title=m.name+' · #'+m.id;
   const text=document.createElement('span');text.className='lvRowName';text.textContent=m.label;
   const badge=document.createElement('span');badge.dataset.kind='shape';
   badge.textContent=(s.faceBindings.includes(m.key)?'拖动 ':'')+(s.favorites.includes(m.key)?'★ ':'')+'#'+m.id;
   b.append(text,badge);b.className='lvChild';
   b.setAttribute('aria-selected',selected(m));
   state.rows.push({row:b,expression:m,ids:[]});section.append(b)
  }
 }
 if(!groups.size){
  const note=document.createElement('small');note.textContent=query?'没有匹配项':'此模型没有可浏览的形态键';
  state.list.append(note)
 }
}
function clearLiverExpression(session){
 session.r.surface.setPreset('');
 session.intensity=0
}
function inspectExpression(state,inspect){
 const s=state.session,m=s.expression,surf=s.r.surface,box=state.settings;
 function line(tag,text){
  const el=document.createElement(tag);el.textContent=text;box.append(el);return el
 }
 line('strong',m?.label||'表情控制器 2.0').id='lvSelected';
 if(!m){
  line('small','在左侧按区域浏览，或搜索原名、编号和基准通道。选中后可预览，并将常用项收进角色菜单。');
  const all=expressionList(s.model);
  line('small',all.filter(e=>e.key).length+' 个可解析项 · '+s.favorites.length+' 个收藏');
  return
 }
 line('small',[...new Set([m.name,m.english].filter(Boolean))].join(' / ')+' · #'+m.id);
 if(!m.key){
  clearLiverExpression(s);state.redraw=true;
  line('small','当前仅预览顶点变形及可展开的顶点组。此项可能是内部项、空项、其他类型或超出解析预算。');return
 }
 line('small',m.group+' · '+(m.slot||'自定义')+(m.slot&&!m.primary&&m.slot!=='mask'?' · 变体':''));
 const row=line('label','预览强度'),slider=document.createElement('input'),value=document.createElement('output');
 Object.assign(slider,{type:'range',min:0,max:100,step:1,value:s.intensity});
 row.append(value,slider);
 const note=line('small','');
 slider.oninput=()=>{
  const requested=+slider.value;
  // Clearing always succeeds. Validate the selected key even at zero so
  // rebuilding the inspector cannot enable a favorite that failed to load.
  const ok=surf.setPreset(m.key,requested/100);
  if(!ok||!requested)clearLiverExpression(s);
  else s.intensity=requested;
  slider.value=s.intensity;value.textContent=s.intensity+'%';
  note.textContent=ok?'强度只用于当前预览。保存后，收藏会显示在角色右键菜单。':'此项的位移不在预览范围内。';
  pin.disabled=!ok;state.redraw=true
 };
 const pin=state.button(s.favorites.includes(m.key)?'移出收藏':'收藏到右键菜单',()=>{
  s.favorites=s.favorites.includes(m.key)?s.favorites.filter(k=>k!==m.key):[...s.favorites,m.key];
  state.record();state.renderParts();inspect()
 });
 box.append(pin,state.button('清除预览',()=>{slider.value=0;slider.oninput()}));slider.oninput();
 const field=surf.inspectField(m.key);
 if(field){
  const enabled=s.faceBindings.includes(m.key);
  const toggle=state.button(enabled?'移除自定义拖动区域':'添加自定义拖动区域',()=>{
   s.faceBindings=enabled?s.faceBindings.filter(k=>k!==m.key):[...s.faceBindings,m.key];
   state.record();state.renderParts();inspect()
  });
  toggle.disabled=!enabled&&s.faceBindings.length>=24;
  box.append(toggle);
  const [x,y,z]=field.delta;
  const direction=Math.abs(z)>Math.max(Math.abs(x),Math.abs(y))?'从侧面拖动':
   Math.abs(x)>Math.abs(y)?(x>0?'正面向右拖':'正面向左拖'):(y>0?'向上拖':'向下拖');
  line('small','主场景 · '+direction+' · 在形变区域拖动 · 已添加 '+s.faceBindings.length+'/24')
 }
}
