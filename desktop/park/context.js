"use strict";
function propEditor(prop){
 const box=document.createElement('div'),sliders=[];
 box.className='propEditor';
 for(const [key,caption,min,max,step] of [['x','位置 X',-8,8,.01],['y','位置 Y',-3,8,.01],['z','位置 Z',-8,8,.01],['angle','偏航',-180,180,1],['pitch','俯仰',-180,180,1],['roll','侧倾',-180,180,1],['size','缩放',.05,8,.01]]){
  const row=document.createElement('label'),slider=document.createElement('input'),value=document.createElement('output');
  Object.assign(slider,{type:'range',min,max,step,name:key});
  const show=()=>{
   slider.value=prop[key];
   value.textContent=prop[key]+(key==='size'?'×':step===1?'°':' m')
  };
  slider.oninput=()=>{prop[key]=+slider.value;prop.update();show()};
  sliders.push(show);show();row.append(caption,slider,value);box.append(row)
 }
 const reset=document.createElement('button');reset.textContent='重置变换';
 reset.onclick=()=>{prop.reset();sliders.forEach(show=>show())};
 box.append(reset);return box
}

function installActorMenu(scene){
 const menu=document.createElement('div');
 menu.id='actorMenu';menu.hidden=true;menu.setAttribute('role','dialog');
 menu.setAttribute('aria-label','角色操作');document.body.append(menu);
 let option=false;
 function close(){
  if(menu.contains(document.activeElement))stage.focus({preventScroll:true});
  menu.hidden=true;menu.replaceChildren()
 }
 function label(tag,text){
  const el=document.createElement(tag);el.textContent=text;return el
 }
 function action(text,fn){
  const b=label('button',text);b.type='button';b.onclick=fn;if(text==='×')lvTool(b,'close','关闭');return b
 }
 const names={goggles:'护目镜',glasses:'眼镜',scarfa:'围巾',mask:'面罩',horns:'角',wings:'翅膀',
  glove:'手套',shoes:'鞋子','pants-metal':'裤装金属件','pants-leather':'裤装皮饰',
  'vest-metal':'背心金属件','vest-leather':'背心皮饰','topzip-metal':'拉链'};
 const accessory=/帽|眼鏡|眼镜|飾|饰|围巾|手套|护目|面具|リボン|アクセ|メガネ|髪留|帽子|マフラー|goggles|glasses|scarf|ribbon|bracelet|necklace|earring|hairpin|accessor|backpack|belt|glove|pendant|ヘッドホン|headphone|choker|\bhat\b/i;
 function openProp(prop,x,y){
  close();
  menu.setAttribute('aria-label','编辑静态网格');
  const top=label('div',''),exit=action('×',close);top.className='contextHead';
  exit.setAttribute('aria-label','关闭');
  top.append(label('strong',prop.model.name),exit);
  const del=action('从场景移除',()=>{close();scene.removeProp(prop)});
  del.className='deleteProp';
  menu.append(top,propEditor(prop),del);place(x,y,exit)
 }
 function open(a,x,y){
  close();
  menu.setAttribute('aria-label','角色操作');
  const {r,model}=a;
  const title=label('strong',(scene.actors.indexOf(a)+1)+'　'+(model.name||'PMX'));
  const top=document.createElement('div');top.className='contextHead';
  const exit=action('×',close);exit.setAttribute('aria-label','关闭');
  top.append(title,exit);menu.append(top);
  const tools=document.createElement('div');tools.className='contextGrid';
  const gravity=action('角色重力',()=>{
   r.noGravity=!r.noGravity;scene.pool?.invalidate(r);gravity.setAttribute('aria-pressed',!r.noGravity);dirty=true
  });gravity.setAttribute('aria-pressed',!r.noGravity);
  const remove=action('移除角色',()=>{close();scene.remove(a)});remove.id='deleteActor';
  const edit=action('Liver',()=>{close();studio.edit(a)}),copy=action('另存副本',()=>{close();studio.edit(a,true)});
  for(const [b,key] of [[gravity,'gravity'],[remove,'trash'],[edit,'edit'],[copy,'copy']])b.prepend(lvIcon(key));
  const drive=action('主动驱动',()=>{
   if(!scene.actors.includes(a))return;
   scene.activate(a);driveUI();runAppAction('activeRag');close()
  });
  drive.disabled=!r.drive||!!r.statue;drive.setAttribute('aria-pressed',!!r.drive?.enabled);
  drive.prepend(lvIcon('physics'));drive.className='contextDrive';
  tools.append(drive,edit,copy,gravity,remove);menu.append(tools);
  const items=a.profile?.parts?accessoryList(model.mats,a.profile.parts,a.profile.accessoryGroups):model.mats.flatMap((m,id)=>{
   const key=m.label.toLowerCase();
   if(!m.size||m.defaultHidden||m.color[3]<.12||m.expressionLayer||!(Object.hasOwn(names,key)||accessory.test(m.label)||accessory.test(m.english||'')))return [];
   return [{ids:[id],name:Object.hasOwn(names,key)?names[key]:m.label}]
  });
  const {byKey,common,special}=expressionMenu(model,a.profile?.favorites,a.shapes);
  const caption=k=>byKey.get(k)?.label||k;
  const tabs=label('div',''),pages=label('div',''),current=label('span','');
  tabs.className='contextTabs';pages.className='contextPages';
  const buttons=[];
  function highlight(){
   const selected=a.shapes||[];
   current.textContent=selected.map(caption).join(' + ')||'默认表情';current.title=current.textContent;
   for(const el of buttons)el.setAttribute('aria-pressed',selected.includes(el.dataset.shape))
  }
  function preset(key){
   const b=action(key?caption(key):'还原',()=>{
    if(!studio.expressions(a,key?(a.shapes||[]).includes(key)?a.shapes.filter(k=>k!==key):[...(a.shapes||[]),key]:[])){msg('此表情的顶点位移超出范围',1800);return}
    highlight();dirty=true
   });
   b.dataset.shape=key;b.title=byKey.get(key)?.name||key;buttons.push(b);return b
  }
  function page(title,kind,entries){
   if(!entries.length)return;
   const grid=label('div','');grid.className='contextGrid '+kind;grid.append(...entries);
   const tab=action(title,()=>{
    for(const el of tabs.children)el.setAttribute('aria-pressed',el===tab);
    for(const el of pages.children)el.hidden=el!==grid;
    pages.scrollTop=0
   });
   tabs.append(tab);pages.append(grid)
  }
  if(common.length||special.length){
   const state=label('div','');state.className='contextState';
   state.append(current,preset(''));menu.append(state);
   page('常用','expressions',common.map(preset));
   page('特殊','expressions special',special.map(preset));
   highlight()
  }
  const {regular,alternate}=accessoryPages(model.mats,items);
  function accessoryButton({ids,name}){
   const b=action(name,()=>{
    b.setAttribute('aria-pressed',toggleAccessory(model.mats,ids));
    a.query=null;scene.pool?.invalidate(r);dirty=true
   });
   b.title=ids.map(id=>model.mats[id].label).join('、');
   b.setAttribute('aria-pressed',ids.every(id=>!model.mats[id].hidden));return b
  }
  page('配件','accessories',regular.map(accessoryButton));
  page('备用','accessories',alternate.map(accessoryButton));
  if(tabs.children.length){
   menu.append(tabs,pages);tabs.firstChild.click()
  }
  place(x,y,exit)
 }
 function place(x,y,exit){
  menu.hidden=false;menu.scrollTop=0;
  function position(at,size,limit){
   return clamp(at+size+14<=limit?at+6:at-size-6,8,Math.max(8,limit-size-8))+'px'
  }
  menu.style.left=position(x,menu.offsetWidth,innerWidth);
  menu.style.top=position(y,menu.offsetHeight,innerHeight);
  exit.focus({preventScroll:true})
 }
 window.addEventListener('keydown',e=>{
  if(e.code==='AltLeft'||e.code==='AltRight'){
   option=true;return
  }
  if(menu.hidden)return;
  if(e.code==='Escape'){
   e.stopImmediatePropagation();e.preventDefault();close();return
  }
  if(menu.contains(e.target)&&e.target.type==='range'&&/^(Arrow|Home|End|Page)/.test(e.code)){
   e.stopImmediatePropagation();return
  }
  if(!['Tab','Space','Enter'].includes(e.code))close();
  else e.stopImmediatePropagation()
 },true);
 document.addEventListener('pointerdown',e=>{
  if(menu.contains(e.target))return;
  close();
  const available=option||e.altKey;
  if(e.button!==2){option=false;return}
  if(!available||!stage.contains(e.target)||drag||pointer||carry||!cam||(!scene.actors.length&&!scene.props.length))return;
  e.preventDefault();e.stopImmediatePropagation();
  const [x,y]=xy(e),{owner,prop}=scene.trace(cam.eye,ray(x,y));
  if(prop)openProp(prop,e.clientX,e.clientY);
  else if(owner)open(owner,e.clientX,e.clientY)
 },true);
 window.addEventListener('keyup',e=>{if(e.code==='AltLeft'||e.code==='AltRight')option=false},true);
 menu.oncontextmenu=e=>e.preventDefault();
 window.addEventListener('resize',close);
 window.addEventListener('blur',()=>{option=false;close()});
 return {close,open,openProp}
}
