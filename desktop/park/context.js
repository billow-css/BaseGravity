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

function installActorMenu(scene,closePanel){
 const menu=document.createElement('div');
 menu.id='actorMenu';menu.hidden=true;menu.setAttribute('role','dialog');
 menu.setAttribute('aria-label','角色操作');document.body.append(menu);
 let option=false;
 function close(){menu.hidden=true;menu.replaceChildren()}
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
  closePanel();close();
  menu.setAttribute('aria-label','编辑静态网格');
  const top=label('div',''),exit=action('×',close);top.className='contextHead';
  exit.setAttribute('aria-label','关闭');
  top.append(label('strong',prop.model.name),exit);
  const del=action('从场景移除',()=>{close();scene.removeProp(prop)});
  del.className='deleteProp';
  menu.append(top,propEditor(prop),del);place(x,y,exit)
 }
 function open(a,x,y){
  closePanel();close();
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
  tools.append(edit,copy,gravity,remove);menu.append(tools);
  const items=a.profile?.parts?accessoryList(model.mats,a.profile.parts,a.profile.accessoryGroups):model.mats.flatMap((m,id)=>{
   const key=m.label.toLowerCase();
   if(!m.size||m.color[3]<.12||m.expressionLayer||!(Object.hasOwn(names,key)||accessory.test(m.label)||accessory.test(m.english||'')))return [];
   return [{ids:[id],name:Object.hasOwn(names,key)?names[key]:m.label}]
  });
  const keys=[...(model.presets?.keys()||[])].filter(k=>!k.startsWith('BG:'));
  const extras=['OO 眼','>< 眼','一字眼','星星眼','爱心眼','缩瞳','哭泣','脸红','生气','吐舌','鼓腮','眯眼笑'];
  const titles={'OO 眼':'圆形眼','>< 眼':'紧闭双眼','一字眼':'水平闭眼','星星眼':'星形瞳孔','爱心眼':'心形瞳孔','眯眼笑':'微笑眯眼',eyesnone:'隐藏眼睛',mouthdepress:'嘴角下压',mouthFunnel:'唇部收拢',mouthPucker:'唇部前突',mouthLeft:'向左偏',mouthRight:'向右偏',
   mouthRollUpper:'抿上唇',mouthRollLower:'抿下唇',mouthShrugUpper:'抬上唇',mouthShrugLower:'抬下唇',mouthClose:'闭合双唇',
   L_eyesmile:'左眼眯起',R_eyesmile:'右眼眯起',eyeSmile_L:'左眼眯起',eyeSmile_R:'右眼眯起',eyeBlinkLeft_bu:'左眼闭合',eyeBlinkRight_bu:'右眼闭合',
   'ウィンク2':'左眨眼 2','ウィンク2右':'右眨眼 2','い':'口型 I','う':'口型 U','え':'口型 E','お':'口型 O'};
  for(const [side,prefix] of [['Left','左'],['Right','右']])
   for(const [key,name] of Object.entries({Dimple:'酒窝',UpperUp:'提上唇',LowerDown:'降下唇',Press:'压唇'}))
    titles['mouth'+key+side]=prefix+name;
  const caption=k=>Object.hasOwn(titles,k.normalize('NFKC'))?titles[k.normalize('NFKC')]:k;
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
   b.dataset.shape=key;b.title=key;buttons.push(b);return b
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
  if(keys.length){
   const state=label('div','');state.className='contextState';
   state.append(current,preset(''));menu.append(state);
   page('特殊表情','expressions special',extras.filter(k=>keys.includes(k)).map(preset));
   page('表情','expressions',keys.filter(k=>!extras.includes(k)).map(preset));
   highlight()
  }
  page('配件','accessories',items.map(({ids,name})=>{
   const b=action(name,()=>{
    b.setAttribute('aria-pressed',toggleAccessory(model.mats,ids));
    a.query=null;dirty=true
   });
   b.title=ids.map(id=>model.mats[id].label).join('、');
   b.setAttribute('aria-pressed',ids.every(id=>!model.mats[id].hidden));return b
  }));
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
 return {close}
}
