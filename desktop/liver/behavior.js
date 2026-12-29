"use strict";
function installLiverBehavior(win,tabs,ui){
 const {events,actions,normalize,template}=liverRules;
 win.classList.add('lvWorkspace');
 let normalCamera,wideCamera;
 function framePreview(close){
  const view=ui.camera(),{az,el,d,target}=view,r=ui.session().r;
  const [x,,z]=r.origin(),height=r.height;
  Object.assign(view,close?{az:.04,el:0,d:height*.91,target:[x,height*.69,z]}:
   {az:.49,el:.16,d:height*1.62,target:[x,height*.50,z]});
  return {az,el,d,target}
 }
 const el=deskElement,btn=deskButton,body=win.querySelector('.lvBody'),tree=tabs.parentNode;
 const entry=btn('nodes','行为',()=>show(true)),modes=el('div','lvModes');
 entry.id='lvBehaviorTab';tabs.append(entry);
 const configure=btn('sliders','行为配置',()=>split(false)),debug=btn('code','脚本调试',()=>split(true));
 modes.append(configure,debug);win.querySelector('.lvHistory').before(modes);
 const side=el('div','bhSide'),list=el('div','bhList'),search=el('input'),props=el('div','bhProps');
 const master=el('input'),foot=el('div','bhFoot'),all=el('label','','Explore 行为');
 master.type='checkbox';master.id='bhMaster';all.append(master);
 master.onchange=()=>{profile().enabled=master.checked;stop();ui.record();renderList();reflect()};
 const head=el('div','nvHead'),newRule=btn('plus','新建行为',()=>create(),true),load=btn('import','导入 JS',importFile,true);
 head.append(el('strong','','行为'),load,newRule);search.type='search';search.placeholder='搜索行为或脚本';search.oninput=renderList;
 const finder=el('div','lvSearch');finder.append(lvIcon('search'),search);
 all.prepend(lvIcon('compass'));foot.append(all,el('small','','随角色资产保存\n仅在 Explore 中自动加载'));
 side.append(head,finder,list,foot);tree.append(side);body.append(props);
 const format=el('small','bhFormat'),person=lvIcon('character'),live=el('span','bhLive'),cap=el('strong','bhCap','角色预览');
 cap.prepend(lvIcon('cube'));cap.append(live);
 const caption=win.querySelector('.lvTitle>span');
 caption.before(person);caption.after(format);
 const footer=el('div','bhStatus'),path=el('span'),driver=btn(null,'',()=>{$('autoDrive').click();ownership()});
 driver.title='切换主动驱动';driver.setAttribute('aria-label','主动驱动');
 const grid=btn('grid','参考网格',()=>{
  $('lvGL').hideGrid=!$('lvGL').hideGrid;grid.setAttribute('aria-pressed',!$('lvGL').hideGrid);ui.redraw()
 },true);
 const menus=btn('more','行为操作',null,true),title=el('div','nvHead');
 title.append(el('strong','','行为属性'),menus);
 const menu=deskMenu(menus,[]);
 const controls=el('div','bhInputs'),bar=el('div','bhSim'),pad=el('div','bhPad'),distance=el('input'),amount=el('span');
 const logView=deskConsole(()=>ui.time(),'事件记录'),{log}=logView;
 const send=btn('send','发送事件',()=>simulate(choice.value)),choice=deskChoice(Object.fromEntries(
  Object.entries(events).map(([k,v])=>[k,v+'　　'+k])),()=>{});
 choice.setAttribute('aria-label','模拟玩家事件');send.className='nvPrimary';
 const grants=()=>ui.session().grants;
 const trust=el('input'),permit=el('label','bhAllow','本次允许 Explore 使用此脚本');
 trust.type='checkbox';permit.prepend(trust);
 trust.onchange=()=>{if(trust.checked)grants().add(activeSource());else grants().delete(activeSource())};
 const facing=el('input'),faceLabel=el('label','','正面');facing.type='checkbox';facing.checked=true;faceLabel.prepend(facing);
 distance.type='range';distance.min='.25';distance.max='6';distance.step='.01';distance.value='1.24';
 distance.setAttribute('aria-label','模拟距离（米）');distance.oninput=()=>amount.textContent=(+distance.value).toFixed(2)+' m';distance.oninput();
 const simTitle=btn('mouseDevice','模拟玩家',null),simName=el('strong','','模拟玩家');
 simTitle.append(lvIcon('down'));simTitle.title='模拟玩家 · 朝向与更多事件';
 const options=el('div','bhOptions');options.append(simTitle);
 const moreEvents=deskMenu(simTitle,[faceLabel]);
 bar.append(options,simName,el('small','','与角色距离'),distance,amount,choice,send);
 const icons={near:'stroll',linked:'chain',release:'unchain',leave:'arrow'};
 for(const [key,title] of Object.entries(events)){
  const button=btn(icons[key]||key,title,()=>simulate(key));button.dataset.event=key;
  (key==='hug'||key==='linked'?moreEvents:pad).append(button)
 }
 controls.append(bar,pad,logView.root);logView.head.insertBefore(permit,logView.head.lastChild);
 const brief=el('span','bhBrief'),engine=el('span','','Soma 120 Hz');footer.append(path,brief,engine,driver);
 const sectionName=el('strong','lvSectionTitle'),inspectorName=el('strong','lvInspectorTitle');
 tree.querySelector('.lvSearch').before(sectionName);
 $('liver').prepend(inspectorName);
 body.after(footer);
 win.querySelector('.lvViewportBar').prepend(cap);
 win.querySelector('.lvViewActions').firstChild.after(grid);
 grid.setAttribute('aria-pressed',true);
 $('lvGL').lightStage=true;
 let lastPath='';
 function assetStatus(r){
  const title=win.querySelector('.lvTabs [aria-pressed=true]')?.textContent||'部件';
  const label=$('assetTitle').value;
  const selection=$('lvSelected')?.textContent;
  const key=[label,title,selection,r.drive.enabled].join('/');
  if(lastPath===key)return;
  lastPath=key;sectionName.textContent=title;inspectorName.textContent=title+'属性';
  path.replaceChildren(lvIcon('cube'),label,lvIcon('next'),title);
  if(selection)path.append(lvIcon('next'),selection);
  driver.disabled=false;driver.textContent=r.drive.enabled?'主动驱动 2.0':'被动布偶 1.x';
  driver.setAttribute('aria-pressed',r.drive.enabled)
 }
 const table=el('div','bhOwners'),eventsTab=btn('terminal','事件记录',()=>showOwners(false)),ownersTab=btn(null,'控制权',()=>showOwners(true));
 logView.head.replaceChildren(eventsTab,ownersTab,permit,logView.head.lastChild);logView.root.append(table);
 function showOwners(on){
  table.hidden=!on;logView.root.querySelector('.nvLogs').hidden=on;
  ownersTab.setAttribute('aria-pressed',on);eventsTab.setAttribute('aria-pressed',!on)
 }
 showOwners(false);
 let index=0,active=false,debugging=false,cue=null,sharedName='',shown=null,near=false,held=null,extra=null,verified='',restoreView;
 const profile=()=>ui.session().behavior,current=()=>profile().rules[index];
 const activeSource=()=>sharedName?profile().shared[sharedName]||'':current()?.source||'';
 function restore(){
  if(!confirm('恢复当前文件的默认源码？'))return;
  if(sharedName){delete profile().shared[sharedName];openShared(sharedName)}
  else{current().source='';select(index)}
  ui.record()
 }
 const library=nerveLibrary(note,data=>{stop();ui.session().library=data});
 const editor=nerveEditor({restore,context:()=>({motions:library.names(),liver:true,file:sharedName,library:profile().shared['poses.js']||nervePrograms.shared['poses.js'],rules:profile().rules}),
  change(src){
  if(sharedName)profile().shared[sharedName]=src;else current().source=src;
  host.stop();verified='';reflect();ui.dirty()
 },run:()=>compile(),save:()=>{ui.record();editor.status('已保存至草稿')},close:()=>split(false),stop:()=>{host.stop();reset();note('停止','已停止脚本')}});
 editor.input.onchange=()=>ui.record();
 editor.root.querySelector('.nvCrumb').after(nerveToolbar(library));
 nerveFileMenu(editor,()=>fileActions(index,sharedName));
 body.append(editor.root);
 const host=nerveScriptHost(note,command,on=>{
  editor.active(on);if(!on)reset()
 });
 let fields=[];
 function note(type,text){
  log(type,text);brief.textContent=text;brief.title=text;
  if(type==='错误')editor.status(text)
 }
 function reset(){
  const r=ui.session()?.r;
  if(cue&&r?.extensions.workMotion===cue.sample)delete r.extensions.workMotion;
  cue?.clear?.();cue=null;ownership()
 }
 function stop(){
  host.stop();verified='';shown=held=null;near=false;
  if(active&&ui.session())reflect()
 }
 function reflect(){
  const source=activeSource();
  trust.checked=!!source&&grants().has(source);
  trust.disabled=!source||!trust.checked&&verified!==source;
  permit.title=trust.disabled?'请先修改并成功装载自定义脚本':'关闭窗口后需重新允许'
 }
 function reading(){
  return {...nerveMotion.state(ui.session().r,cue,null,ui.time()),distance:+distance.value,
   facing:facing.checked,visible:true,near,grip:held,seeking:false}
 }
 function compile(){
  ui.record();editor.status('装载中');
  const single=debugging&&sharedName!=='events.js'&&!!current();
  const file=debugging?sharedName||'rule'+index:'';
  shown=single?current():null;
  const {src,options}=nervePrograms.program(profile(),s=>grants().has(s),reading(),
   i=>{shown=profile().rules[i];note('触发',events[shown.event]+' · '+shown.name)},single?index:-1,file);
  options.channels=nerveMotion.available(ui.session());
  options.binding=library.bind(ui.session(),null,ui.renderer());
  host.run(src,()=>{
   if(debugging){verified=activeSource();reflect()}
   note('装载',file&&single&&!sharedName?shown.file:sharedTitle(sharedName||'events.js')||'内置调度');
   editor.status('已装载');ui.play()
  },options)
 }
 function command(op,kind){
  if(!active)return;
  if(op==='interrupt')return reset();
  const a=ui.session(),r=a.r;
  if(op!=='gesture'){
   nerveControl(op,kind,{a,cue,host,reading,interrupt:reset,play:ui.play,log:note,
    install(move){cue=move;r.extensions.workMotion=move.sample}});
   ownership();return
  }
  reset();ui.play();
  const eye=add(r.trunk.chest.p,mul(r.trunk.torso()[2],+distance.value));
  cue=exploreGesture(r,kind,null,eye,shown||{});
  if(!cue||!window.worldKernel?.using(r)){cue=null;return note('跳过','请启用主动驱动 2.0 并恢复站立')}
  r.extensions.workMotion=cue.sample;r.wake();note('接管',actions[kind]+' · '+(shown?.name||'events.js'));ownership()
 }
 function simulate(event){
  for(const b of controls.querySelectorAll('[data-event]'))b.setAttribute('aria-pressed',b.dataset.event===event);
  note('输入','玩家'+events[event]);
  if(!debugging&&!profile().enabled)return note('跳过','Explore 行为已关闭');
  near=event==='near';
  if(event==='linked')held='right';
  if(event==='release'||event==='leave')held=null;
  if(!host.active)compile();
  const single=debugging&&sharedName!=='events.js'&&!!current();
  host.send(event,single?'message':'input',reading());ui.play()
 }
 function tick(){
  if(!active)return;
  if(cue&&(cue.age>=cue.duration||!exploreCanAnswer(ui.session().r,null))){reset();note('结束','归还控制权')}
  host.tick(ui.time(),reading)
 }
 function ownership(){
  if(!extra||!active)return;
  const r=ui.session().r,arms=nerveArms.arms(r),move=r.extensions.nerveState||cue;
  driver.textContent=r.drive.enabled?'主动驱动 2.0':'被动布偶 1.x';driver.setAttribute('aria-pressed',r.drive.enabled);
  for(const [i,field] of fields.entries()){
   const controlled=move?.occupied?move.occupied.has(i):move&&move.kind!=='nod'&&(move.kind==='hug'||move.arm===arms[i]);
   field.textContent=controlled?move.label||shown?.name||actions[move.kind]:'空闲';field.dataset.busy=!!controlled
  }
  extra.textContent=!r.drive.enabled?'被动':move?.occupied?.has(2)||move?.occupied?.has(3)?move.label:move?.kind==='nod'?'点头':r.drive.phase==='stand'?'自主平衡':'主动驱动';
  table.replaceChildren(...[fields[1],fields[0],extra].map(out=>out.parentNode.cloneNode(true)))
 }
 function paint(ctx,c,w,h,status){
  const info=status.textContent.split(' · ').slice(1).join(' · ');
  status.textContent=deskClock(ui.time());
  if(live.dataset.on!==String(ui.playing())){
   live.dataset.on=ui.playing();live.textContent=ui.playing()?'运行中':'已暂停'
  }
  const r=ui.session().r;
  if(w>255&&h>175)deskAxes(ctx,c,w);
  if(format.textContent!==ui.session().format)format.textContent=ui.session().format;
  if(!active){
   assetStatus(r);
   if(brief.textContent!==info)brief.textContent=info;
   return
  }
  const native=r.extensions.nerveState,key=[r.drive.phase,native?.label,...(native?.occupied||[])].join('/');
  if(extra&&extra.dataset.phase!==key){extra.dataset.phase=key;ownership()}
  if(debugging||w<380||h<250)return;
  if(cue?.kind==='reach'||cue?.kind==='wave'){
   const right=cue.arm===nerveArms.arms(r)[1];
   deskMarker(ctx,c,cue.arm.d.p,right?'右手':'左手',w,h,right,'palm')
  }
 }
 function sharedTitle(key){return Object.hasOwn(profile().names,key)?profile().names[key]:key}
 function taken(name,except,shared){
  return profile().rules.some((r,i)=>i!==except&&r.file===name)||
   Object.keys(nervePrograms.shared).some(k=>k!==shared&&(k===name||sharedTitle(k)===name))
 }
 function newScript(){
  let n=profile().rules.length+1;
  while(taken('rule-'+n+'.js'))n++;
  nerveAsk('新建脚本','rule-'+n+'.js',name=>taken(name),name=>{create(name,'',true);split(true)})
 }
 function rename(i,key,name){
  const r=profile().rules[i],old=key?sharedTitle(key):r.file;
  if(old===name)return;
  if(key){profile().names[key]=name;openShared(key)}
  else{
   if(r.name===r.file||r.name===r.file.replace(/\.m?js$/i,''))r.name=name.replace(/\.m?js$/i,'').slice(0,36);
   r.file=name;select(i);
   if(profile().shared['events.js']?.includes(old))note('提示','请同步修改事件脚本中引用的 '+old)
  }
  ui.record()
 }
 function remove(i,key){
  const name=key?sharedTitle(key):profile().rules[i].file;
  if(!confirm('删除脚本「'+name+'」？'+(key?'此模块将使用内置实现。':'关联的行为也会删除。')))return;
  stop();
  if(key){profile().names[key]=null;delete profile().shared[key]}
  else profile().rules.splice(i,1);
  select(!key&&i<index?index-1:index);ui.record()
 }
 function fileActions(i,key){
  const name=key?sharedTitle(key):profile().rules[i]?.file;
  return [['新建脚本',profile().rules.length<24&&newScript],
   ['重命名',name&&(()=>nerveAsk('重命名脚本',name,n=>taken(n,key?-1:i,key),n=>rename(i,key,n)))],
   ['删除脚本',name&&(()=>remove(i,key))]]
 }
 function fileRow(row,i,key=''){
  const get=()=>fileActions(i,key);
  row.oncontextmenu=e=>nerveMenu(e,get());
  row.onkeydown=e=>{
   if(e.key==='F2'){e.preventDefault();e.stopPropagation();get()[1][1]()}
   if(e.key==='Delete'){e.preventDefault();e.stopPropagation();remove(i,key)}
  }
 }
 function renderList(){
  list.replaceChildren();master.checked=profile().enabled;
  const q=search.value.trim().toLowerCase();
  function folder(name,open){
   const box=el('details'),caption=el('summary','bhGroup',name);caption.prepend(lvIcon('down'));
   box.open=open;box.append(caption);list.append(box);return box
  }
  const group=folder('Explore',true);
  group.firstChild.append(el('span','',profile().rules.length));
  profile().rules.forEach((rule,i)=>{
   if(!(rule.name+rule.file).toLowerCase().includes(q))return;
   const row=btn(null,'',()=>select(i)),title=el('span','nvFile',rule.name);
   title.append(el('small','',rule.file));row.append(title,el('i'));row.dataset.on=master.checked&&rule.enabled;
   row.setAttribute('aria-pressed',!sharedName&&i===index);fileRow(row,i);group.append(row)
  });
  const shared=folder('共用文件',true);
  for(const name of Object.keys(nervePrograms.shared)){
   const label=sharedTitle(name);
   if(label===null){
    if(!q||name.includes(q))shared.append(btn('reset','恢复 '+name,()=>{
     delete profile().names[name];openShared(name);ui.record()
    }));
    continue
   }
   if(!label.toLowerCase().includes(q))continue;
   const file=btn(null,label,()=>openShared(name));fileRow(file,-1,name);
   file.className='nvFile';file.setAttribute('aria-pressed',sharedName===name);shared.append(file)
  }
  const add=btn('plus','新建脚本',newScript);
  list.append(add);add.disabled=newRule.disabled=load.disabled=profile().rules.length>=24
 }
 function renderProps(){
  props.replaceChildren();fields=[];extra=null;
  const r=current();debug.disabled=!r&&!sharedName;
  driver.disabled=!r;
  if(!r)driver.textContent=ui.session().r.drive.enabled?'主动驱动 2.0':'被动布偶 1.x';
  if(!r){props.append(btn('plus','新建行为',()=>create()));return}
  let section=el('div','bhSection');
  menu.hidden=true;menus.setAttribute('aria-expanded',false);
  function move(by){
   const list=profile().rules,next=index+by;
   if(!list[next])return;
   list.splice(index,1);list.splice(next,0,r);select(next);ui.record()
  }
  const up=btn('up','提高优先级',()=>move(-1)),down=btn('down','降低优先级',()=>move(1));
  up.disabled=index===0;down.disabled=index===profile().rules.length-1;
  menu.replaceChildren(up,down,btn(null,'重命名脚本',()=>fileActions(index)[1][1]()),btn('trash','删除行为',()=>remove(index)));props.append(title,section);
  function group(name,icon){
   const details=el('details'),summary=el('summary','',name);summary.prepend(lvIcon(icon));summary.append(lvIcon('down'));
   details.open=true;section=el('div','bhSection');details.append(summary,section);props.append(details)
  }
  function field(name,key,type,options){
   const label=el('label','',name),input=type==='select'?deskChoice(options,()=>{}):el('input');
   if(type!=='select')input.type=type;
   if(type==='checkbox')input.checked=r[key];
   else input.value=r[key];
   if(type==='number'){
    [input.min,input.max,input.step]=options;input.value=r[key].toFixed(2)
   }
   if(type==='text')input.maxLength=key==='file'?64:36;
   input.dataset.field=key;
   input.onchange=()=>{
    if(type==='number'&&(!input.value||!input.checkValidity())){input.value=r[key];return}
    if(key==='file'){
     const file=nerveName(input.value);
     if(!file||taken(file,index)){input.value=r.file;note('错误','脚本名无效或已被使用');return}
     input.value=file;return rename(index,'',file)
    }
    r[key]=type==='number'?+input.value:type==='checkbox'?input.checked:input.value.trim()||r[key];
    if(key==='action')r.duration=liverRules.lengths[r.action];
    ui.record();select(index)
   };
   input.setAttribute('aria-label',name);
   if(type==='number'){
    const box=el('span','bhValue');box.append(input,el('small','',key==='range'?'m':'s'));label.append(box)
   }else label.append(input);
   section.append(label);return input
  }
  const name=field('名称','name','text'),enabled=field('启用行为','enabled','checkbox');
  const tile=el('div','bhTile'),badge=el('div'),file=el('small','',r.file);
  badge.append(lvIcon(r.action==='script'?'code':r.action));tile.append(badge,name,file,enabled);
  section.replaceChildren(tile,btn('code','编辑脚本',()=>split(true)));
  field('脚本名','file','text');
  group('触发条件','focus');field('玩家事件','event','select',{...events,near:'进入范围'});
  if(!['leave','release'].includes(r.event))field('距离上限','range','number',[.25,6,.01]);
  field('停留时间','delay','number',[0,10,.01]);field('角色朝向玩家','facing','checkbox');
  group('动作响应','palm');field(r.source?'默认模板':'动作','action','select',actions);
  if(['wave','reach'].includes(r.action))field('使用手臂','arm','select',{auto:'自动',right:'右臂',left:'左臂'});
  if(r.action!=='script')field('保持时间','duration','number',[.6,15,.01]);
  field('动作占用时','busy','select',{replace:'替换动作',skip:'跳过本次'});
  group('当前控制权','nodes');
  for(const name of ['左臂','右臂','躯干与双腿']){
   const label=el('label','',name),out=el('span');label.append(out);section.append(label);
   if(fields.length<2)fields.push(out);else extra=out
  }
  section.classList.add('bhOwners');section.prepend(fields[1].parentNode);ownership()
 }
 function openShared(name){
  if(sharedTitle(name)===null)return select(index);
  sharedName=name;split(true);renderList();
  editor.load(sharedTitle(name),'共用文件',activeSource()||nervePrograms.shared[name],name);
  path.replaceChildren(lvIcon('cube'),$('assetTitle').value,lvIcon('next'),'共用文件',lvIcon('next'),sharedTitle(name));
  debug.disabled=false;reflect()
 }
 function select(i){
  stop();sharedName='';index=Math.max(0,Math.min(i,profile().rules.length-1));renderList();renderProps();
  const r=current();
  path.replaceChildren(lvIcon('cube'),$('assetTitle').value,lvIcon('next'),'行为',lvIcon('next'),r?.file||'');
  brief.textContent='';ui.redraw();
  if(!r){split(false);return}
  choice.value=r.event;editor.load(r.file,$('assetTitle').value+'　›　行为',r.source||template(r));reflect()
 }
 function create(file,source='',named=false){
  const n=profile().rules.length+1;if(n>24)return;
  let key=nerveName(file||'')||'rule-'+n+'.js',i=n;
  while(taken(key))key='rule-'+(++i)+'.js';
  const rule=normalize({rules:[{name:file?key.replace(/\.m?js$/i,''):'新行为 '+n,file:key,event:'wave',action:'script',enabled:named||!file,source}]}).rules[0];
  profile().rules.unshift(rule);search.value='';select(0);ui.record();if(source)split(true)
 }
 function importFile(){
  const input=el('input'),owner=ui.session();input.type='file';input.accept='.js,.mjs';
  input.onchange=async()=>{
   const f=input.files[0];if(!f)return;
   if(f.size>65536)return note('错误','文件超过 64 KB');
   const src=await f.text();if(owner===ui.session()&&active)create(f.name,src)
  };
  input.click()
 }
 function split(on){
  if(on&&!current()&&!sharedName)return;
  if(on&&!debugging)wideCamera=framePreview(true);
  if(!on&&wideCamera){Object.assign(ui.camera(),wideCamera);wideCamera=null}
  moreEvents.hidden=true;simTitle.setAttribute('aria-expanded',false);
  if(on){options.remove();if(!simName.querySelector('svg'))simName.prepend(lvIcon('mouseDevice'))}
  else{simName.querySelector('svg')?.remove();bar.prepend(options)}
  $('lvGL').ring=active&&!on?ui.session().r:null;
  stop();debugging=on;win.classList.toggle('lvDebug',on);
  configure.setAttribute('aria-pressed',!on);debug.setAttribute('aria-pressed',on);
  ui.redraw();
  if(on){reflect();editor.input.focus()}
  else if(sharedName&&active)select(index)
 }
 function show(on){
  if(on===active)return;
  if(on){
   if(tabs.hidden)return;
   library.restore(ui.session().library);
   tabs.firstElementChild.click();win.classList.remove('lvNoPanel');
   win.querySelector('.lvSides').lastElementChild.setAttribute('aria-pressed',true);
   const tools=win.querySelector('.lvTools').querySelectorAll('button');
   const previous=[...tools].find(b=>b.getAttribute('aria-pressed')==='true'),bones=tools[tools.length-2];
   const visible=bones.getAttribute('aria-pressed')==='true';
   if(visible)bones.click();tools[2]?.click();
   normalCamera=framePreview(false);
   restoreView=()=>{Object.assign(ui.camera(),normalCamera);wideCamera=null;
    previous?.click();if(visible!==(bones.getAttribute('aria-pressed')==='true'))bones.click()};
   win.querySelector('.lvCenter').append(controls);
   search.value='';showOwners(false);logView.clear();brief.textContent='';for(const b of controls.querySelectorAll('[data-event]'))b.removeAttribute('aria-pressed');
  }else{stop();restoreView?.();ui.pause()}
  lastPath='';engine.textContent=on?'Nerve JS':'Soma 120 Hz';active=on;win.classList.toggle('lvBehavior',on);entry.setAttribute('aria-pressed',on);tabs.firstElementChild.setAttribute('aria-pressed',!on);
  split(false);
  if(on)select(index);else{sharedName='';library.restore()}
 }
 tabs.addEventListener('click',e=>{if(e.target.closest('button')!==entry)show(false)},true);
 return {tick,paint,reset:stop,refresh(){if(active)sharedName?openShared(sharedName):select(index)},close(){show(false);lastPath='';index=0}}
}
