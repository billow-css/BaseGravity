"use strict";
function installWork({scene,workspace,tree,region,nav,tools,sidebar}){
 const el=deskElement,btn=deskButton,body=document.body,main=stage.parentNode;
 const base=el('section','wkNerve'),nerve=region('joint','Nerve',base);
 const [sceneTab,surface,motion]=nav.children;
 sceneTab.lastElementChild.textContent='物理';surface.lastElementChild.textContent='外观';
 motion.lastElementChild.textContent='动作';nav.prepend(nerve);nerve.click();
 body.classList.add('workDesk');lvTool($('editCurrent'),'more','在 Liver 编辑');
 const light=el('label','row','Work 浅色背景'),switchLight=el('input');
 switchLight.type='checkbox';light.append(switchLight);$('grid').closest('section').append(light);
 switchLight.checked=true;
 try{switchLight.checked=localStorage.getItem('basegravity.work.light')!=='0'}catch{}
 function applyLight(){
  $('world').lightStage=!player&&switchLight.checked;
  $('emptyScene').classList.toggle('wkLight',switchLight.checked);dirty=true
 }
 switchLight.onchange=()=>{
  applyLight();
  try{localStorage.setItem('basegravity.work.light',switchLight.checked?'1':'0')}catch{}
 };
 applyLight();
 const emptyActions=el('div','wkEmptyActions');
 $('emptyScene').prepend(emptyActions);
 emptyActions.append($('openAssets'),btn('folder','打开场景',()=>$('readScene').click()));
 const actorName=a=>a.title||a.model.name||'角色';
 const live=()=>scene.actors.find(a=>a.r===sim);
 const text=(node,value)=>{if(node.textContent!==value)node.textContent=value};
 const timeline=el('div','wkTimeline'),tabs=el('div','wkTabs'),consoleView=deskConsole(()=>now,'事件记录');
 const {log}=consoleView,sendRow=el('form','wkSend'),target=el('select'),message=el('input');
 const world=$('worldControls'),clip=$('clipTransport'),shelf=$('transportShelf');
 const rangeLabel=el('span','wkRange'),status=el('span','wkStatus'),channels=el('div','wkChannels');
 const sourceKey='basegravity.work.script',template=nervePrograms.work();
 const viewHidden=new WeakSet();
 const scripts=new Map([['scene.js',template]]),pickFile=deskChoice({},name=>switchFile(name));
 let file='scene.js';
 pickFile.setAttribute('aria-label','场景脚本');
 try{
  const data=JSON.parse(localStorage.getItem(sourceKey));
  if(Array.isArray(data?.files)||typeof data?.source==='string'){
   scripts.clear();
   for(const {name,source} of data.files||[data]){
    const key=nerveName(name||'scene.js');
    if(key&&typeof source==='string'&&source.length<=65536)scripts.set(key,source)
   }
   file=scripts.has(data.name)?data.name:scripts.keys().next().value||''
  }
 }catch{}
 let instance=0,modeName='timeline',foldPreference=null,owner=null,cue=null,last=-1,refreshAt=0,wasPlayer=false;
 const library=nerveLibrary(log,()=>stop('运行环境已修改'),true);
 function restore(){
  if(editor.input.value===template||!confirm('用默认 scene.js 替换当前编辑内容？'))return;
  if(!file)return createScript('scene.js',template);
  stop('恢复默认源码');editor.load(file,'Work',template);scripts.set(file,template);assets()
 }
 const editor=nerveEditor({context:()=>({motions:library.names()}),change(source){if(host.active)stop('脚本已修改');if(file)scripts.set(file,source)},run,save,stop:()=>stop('手动停止'),close:()=>open('timeline')});
 const host=nerveScriptHost(log,command,on=>{
  editor.active(on);editor.status(on?'运行中':'未运行');status.textContent=on?'运行中':'未运行';
  if(!on)interrupt()
 });
 const sendButton=btn('send','发送',()=>{});sendButton.type='submit';sendButton.className='nvPrimary';
 target.setAttribute('aria-label','消息接收角色');message.type='text';message.maxLength=240;
 message.setAttribute('aria-label','脚本消息');message.placeholder='输入消息';message.value='wave';
 sendRow.append(target,message,sendButton);consoleView.root.append(sendRow);
 target.onchange=()=>{
  const next=scene.actors[+target.value];
  if(next){scene.activate(next);syncTargets();if(host.active)run()}
 };
 sendRow.onsubmit=e=>{
  e.preventDefault();const value=message.value.trim();
  if(!value)return;
  deliverMessage(value)
 };
 function reading(){return {...nerveMotion.state(owner.r,cue,drag,now),gravity:sim.noGravity?0:+$('grav').value}}
 function deliverMessage(value,arm){
  const deliver=()=>{if(host.send(value,'message',{...reading(),arm}))log('输入',value)};
  if(host.ready&&owner===live())deliver();else run(deliver)
 };
 function interrupt(){
  if(cue&&owner?.r.extensions.workMotion===cue.sample)delete owner.r.extensions.workMotion;
  cue?.clear?.();cue=null
 }
 function stop(reason){
  instance++;
  if(host.active)log('停止',reason);
  host.stop();owner=null
 }
 function command(op,kind,arm){
  if(player||window.studio?.editing||!owner||owner!==live())return;
  if(op!=='interrupt'&&op!=='gesture')return nerveControl(op,kind,{
   a:owner,grip:drag,cue,host,reading,interrupt,log,drive:()=>driveUI(),play:()=>{if(!running)mode(true)},
   install(move){cue=move;sim.extensions.workMotion=move.sample}
  });
  interrupt();
  if(op==='interrupt'){log('动作','中断');return}
  if(!window.worldKernel?.using(sim)||!exploreCanAnswer(sim,drag)){
   log('跳过','请开启主动驱动 2.0，结束外部控制并恢复站立');msg('请开启主动驱动 2.0 并恢复站立',1800);return
  }
  cue=exploreGesture(sim,kind,drag,cam?.eye||add(sim.trunk.chest.p,sim.trunk.torso()[2]),{arm});
  if(!cue){log('跳过','当前角色无法执行该动作');msg('当前角色无法执行该动作',1700);return}
  sim.extensions.workMotion=cue.sample;sim.wake();mode(true);
  log('动作',actorName(owner)+' · '+liverRules.actions[kind])
 }
 function run(after){
  if(player||window.studio?.editing)return;
  if(!file)return createScript();
  stop('重新装载');owner=live();
  if(!owner){log('提示','请先从资产库放入角色');return}
  editor.status('装载中');
  host.run(editor.input.value,()=>{
   if(live()!==owner||player)return stop('选中角色已变化');
   log('装载',actorName(owner)+' · '+file);
   if(!running)mode(true);
   if(typeof after==='function')after()
  },{state:reading(),channels:nerveMotion.available(owner),binding:library.bind(owner,scene,gpu)})
 }
 function refreshFiles(){
  pickFile.replaceChildren(...[...scripts.keys()].map(k=>new Option(k,k)));
  if(!scripts.size)pickFile.add(new Option('新建脚本…',''));
  pickFile.value=file;pickFile.hidden=scripts.size<2;
  editor.input.readOnly=!file;editor.input.placeholder=file?'':'请新建脚本或导入 JS';
  editor.load(file||'未命名','Work',scripts.get(file)||'')
 }
 function switchFile(name){
  if(name===file)return;
  stop('切换脚本');file=name;refreshFiles();assets()
 }
 function save(){
  try{
   const files=Array.from(scripts,([name,source])=>({name,source}));
   localStorage.setItem(sourceKey,JSON.stringify({name:file,files}));
   editor.status('已保存到本机');return true
  }catch{editor.status('本机存储不可用');return false}
 }
 function createScript(name='untitled.js',source="export default function setup(actor) {\n  \n}\n"){
  let suffix=1,base=name.replace(/\.m?js$/i,'');
  while(scripts.has(name))name=base+'-'+(++suffix)+'.js';
  nerveAsk('新建脚本',name,n=>scripts.has(n),n=>{
   scripts.set(n,source);switchFile(n);open('script');save()
  })
 }
 function fileActions(key=file){
  return [['新建脚本',()=>createScript()],['重命名',key&&(()=>nerveAsk('重命名脚本',key,
   name=>scripts.has(name)&&name!==key,name=>{
    if(name===key||!scripts.has(key))return;
    scripts.set(name,scripts.get(key));scripts.delete(key);
    if(file===key)file=name;refreshFiles();
    assets();save()
   }))],['删除脚本',key&&(()=>{
    if(!confirm('删除脚本「'+key+'」及其本机草稿？'))return;
    if(key===file)stop('删除脚本');
    scripts.delete(key);if(key===file)file=scripts.keys().next().value||'';
    refreshFiles();assets();save()
   })]]
 }
 function download(){
  if(!file)return;
  const url=URL.createObjectURL(new Blob([editor.input.value],{type:'text/javascript'}));
  const a=el('a');a.href=url;a.download=file;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)
 }
 function loadScript(){
  const input=el('input');input.type='file';input.accept='.js,.mjs';
  input.onchange=async()=>{
   const f=input.files[0];if(!f)return;
   if(f.size>65536){msg('脚本超过 64 KB');return}
   const data=await f.text();
   if(player)return;
   const name=nerveName(f.name);
   if(!name||scripts.has(name))return createScript(name||'import.js',data);
   scripts.set(name,data);switchFile(name);open('script')
  };input.click()
 }
 refreshFiles();
 nerveFileMenu(editor,()=>[...fileActions(),['导入脚本',loadScript],['导出脚本',file&&download],['恢复默认源码',restore]]);
 const runtimeBar=nerveToolbar(library);
 runtimeBar.prepend(pickFile,btn('plus','新建脚本',()=>createScript(),true));
 editor.root.querySelector('.nvCrumb').after(runtimeBar);
 editor.root.id='wkEditor';main.append(editor.root);
 const switchers={};
 for(const [key,label,icon] of [['timeline','时间轴','track'],['script','脚本','code'],['events','事件','terminal']]){
  const b=btn(icon,label,()=>open(key));switchers[key]=b;b.id='wk'+key;tabs.append(b)
 }
 const collapse=btn('down','收起时间轴',()=>{foldPreference=!body.classList.contains('wkFold');layout()},true);
 const zoom=el('input');zoom.type='range';zoom.min='3';zoom.max='30';zoom.value='10';
 zoom.setAttribute('aria-label','显示最近秒数');zoom.oninput=()=>drawTracks();
 const zoomBy=delta=>{zoom.value=+zoom.value+delta;drawTracks()};
 const playback=el('div','wkPlayback');
 playback.append(btn('import','导入 VMD',()=>$('vmdOpen').click(),true));
 const less=btn('minus','缩小时间轴',()=>zoomBy(1),true),more=btn('plus','放大时间轴',()=>zoomBy(-1),true);
 tabs.append(playback,rangeLabel,less,zoom,more,collapse);
 timeline.append(tabs,channels,consoleView.root);shelf.append(timeline);
 const saveScene=btn('save','导出场景',()=>$('writeScene').click());saveScene.id='wkExport';
 function showTree(){
  if(modeName!=='script')return workspace.open('scene');
  open('timeline');if(sidebar.hidden||sidebar.dataset.page!=='scene')workspace.open('scene')
 }
 const sceneButton=btn('left','场景树',showTree,true);sceneButton.id='wkScene';
 tools.append(sceneButton,saveScene);
 const viewTop=el('div','wkPreview');viewTop.append(lvIcon('cube'),el('strong','','运行预览'),
  btn('track','时间轴',()=>open('timeline')),btn('nodes','场景',showTree));
 main.append(viewTop);
 const left=el('div','wkAssets'),assetHead=el('div','nvHead'),filter=el('div','wkFilters'),assetList=el('div','wkAssetList');
 assetHead.append(el('strong','','资源库'),btn('import','打开资产库',()=>workspace.open('cast'),true),btn('plus','选择文件',()=>$('single').click(),true));
 left.append(assetHead,filter,assetList);tree.append(left);
 let category='全部';
 for(const name of ['全部','动作','脚本','模型'])filter.append(btn(null,name,()=>{category=name;assets()}));
 function assets(){
  assetList.replaceChildren();
  for(const b of filter.children)b.setAttribute('aria-pressed',b.textContent===category);
  function item(group,name,icon,action,subtitle=group){
   if(category!=='全部'&&category!==group)return;
   const b=btn(icon,name,action);
   b.lastChild.replaceWith(el('span','',name));
   if(group==='脚本')b.firstChild.replaceWith(el('i','nvBadge','JS'));
   b.append(el('small','',subtitle));assetList.append(b);return b
  }
  for(const key of scripts.keys()){
   const row=item('脚本',key,'edit',()=>{switchFile(key);open('script')},key===file?'当前脚本':'场景脚本');
   if(row)row.oncontextmenu=e=>nerveMenu(e,fileActions(key))
  }
  if(category==='脚本'||!scripts.size)item('脚本','新建脚本','plus',()=>createScript());
  if(sim.action){
   item('动作',sim.action.clip?$('vmdTitle').textContent:'导入 VMD','run',()=>{
    if(sim.action.clip){workspace.inspect(true);motion.click()}else $('vmdOpen').click()
   },'关键帧');
   item('动作','左手招呼','bone',()=>deliverMessage('wave','left'),'局部动作');
   item('动作','主动平衡','physics',()=>deliverMessage('stand'),'物理控制')
  }
  if(category==='脚本')item('脚本','导入 JavaScript','plus',loadScript);
  for(const a of scene.actors)item('模型',actorName(a),'part',()=>scene.activate(a));
  item('模型','打开资产库','folder',()=>workspace.open('cast'))
 }
 const overview=el('div','wkOverview'),editorLink=btn('code','编辑脚本',()=>open('script'));
 const scriptRow=el('div','wkScript');
 const scriptName=el('span','nvFile',file);
 scriptRow.append(scriptName,status);
 const edit=btn('part','在 Liver 中编辑角色',()=>$('editCurrent').click());
 const values=['躯干与双腿','右臂','左臂','头颈'].map((label,i)=>{
  const row=el('label','wkPart',label);
  const options=i===3?{nod:'点头'}:{wave:'挥手',reach:'伸手',hug:'双臂拥抱'};
  const out=!i?el('span'):deskChoice({'':'主动驱动',...options},value=>{
   if(!live())return;
   deliverMessage(value||'stop',i===1?'right':'left');
   updateParts(live())
  });
  if(i)out.setAttribute('aria-label',label+'动作');
  row.append(out);overview.append(row);return out
 });
 function currentCue(){return live()?.r.extensions.nerveState||cue}
 function updateParts(a){
  const cue=currentCue(),arms=a&&cue?nerveArms.arms(sim):[];
  values.forEach((out,i)=>{
   const controlled=cue?.occupied?cue.occupied.has([2,1,0,3][i]):cue&&(i===3?cue.kind==='nod':i>0&&cue.kind!=='nod'&&(cue.kind==='hug'||cue.arm===arms[2-i]));
   const title=controlled&&cue.label?cue.label:!a?'—':sim.action.clip?'VMD':!sim.drive.enabled?'被动':!i?
    (sim.drive.phase==='stand'?'主动平衡':'主动驱动'):'主动驱动';
   if(i){
    text(out.options[0],controlled?'主动驱动':title);
    out.disabled=!a||!!sim.action.clip||!sim.drive.enabled;
    const name=controlled&&cue.label;
    const kind=controlled?(name?Object.keys(liverRules.actions).find(k=>liverRules.actions[k]===name)||'script':cue.kind):'';
    if(kind==='script'){
     if(out.lastChild.value!=='script')out.add(new Option(name,'script'));
     text(out.lastChild,name);out.lastChild.disabled=true
    }else if(out.lastChild.value==='script')out.lastChild.remove();
    if(out.value!==kind)out.value=kind
   }else text(out,title);
   if(out.dataset.on!==String(!!controlled))out.dataset.on=!!controlled
  })
 }
 let sceneSig='',lastActor=null;
 function syncTargets(){
  sceneSig=scene.actors.map(actorName).join('\n')+'|'+$('vmdTitle').textContent;
  target.replaceChildren(...scene.actors.map((a,i)=>new Option(actorName(a),i)));
  target.selectedIndex=scene.actors.indexOf(live());lastActor=live();
  if(foldPreference===null)layout()
  text(scriptName,file);assets()
 }
 const cameraUI=installWorkView({main,tools,workspace,scene,live,actorName,open,collapse,download});
 const panels=installWorkPanels({scene,workspace,tree,actorName,live,base,values,overview,edit,editorLink,scriptRow,
  motion,nav,view:cameraUI,consoleView,message,sendRow,viewTop,getCue:currentCue});
 const history=new Map(),rows=new Map();
 const lane=el('div','wkLane'),ruler=el('div','wkRuler'),empty=el('div','wkEmpty','暂无角色轨道');
 lane.append(el('span','','控制轨道'),ruler);
 const playhead=el('output');
 for(let i=0;i<10;i++)ruler.append(el('span'));
 ruler.append(playhead);
 channels.append(lane,empty);
 function sample(a){
  const r=a.r,clip=r.action?.clip;
  if(clip)return ['VMD','clip'];
  if(a.r.extensions.nerveState)return [a.r.extensions.nerveState.label,'gesture'];
  if(cue&&owner===a)return [cue.label||liverRules.actions[cue.kind],'gesture'];
  if(r.pose.locks.size)return ['冻结','lock'];
  if(r.drive.enabled)return [r.drive.phase==='stand'?'自主平衡':'主动驱动','active'];
  return ['被动布娃娃','passive']
 }
 function capture(){
  if(now<last){
   history.clear();for(const row of rows.values())row.remove();rows.clear();stop('重置模拟')
  }
  for(const a of history.keys())if(!scene.actors.includes(a))history.delete(a);
  for(const a of scene.actors){
   const spans=history.get(a)||[],[label,type]=sample(a);
   const span=spans.at(-1);
   if(span&&span.label===label)span.end=now;
   else{if(span)span.end=now;spans.push({start:now,end:now,type,label})}
   while(spans[0]?.end<now-31)spans.shift().pill?.remove();
   history.set(a,spans)
  }
  last=now
 }
 function drawTracks(){
  const length=+zoom.value,start=Math.max(0,now-length*.94);
  text(rangeLabel,length+' 秒');zoom.title='显示 '+length+' 秒';text(playhead,now.toFixed(2));
  for(let i=0;i<10;i++)text(ruler.children[i],Number((start+i*length/10).toFixed(1))+'s');
  for(const [a,row] of rows)if(!history.has(a)){row.remove();rows.delete(a)}
  empty.hidden=!!history.size;
  for(const [a,spans] of history){
   let row=rows.get(a);
   if(!row){
    row=el('div','wkLane');
    const actor=btn(null,'',()=>scene.activate(a));
    actor.append(lvIcon('physics'),el('b'),el('small'));
    const name=el('div','wkTrackName');
    name.append(actor,workVisibility(a));row.append(name,el('div','wkTrack'));
    channels.append(row);rows.set(a,row)
   }
   const label=row.firstChild.firstChild;
   if(label.getAttribute('aria-pressed')!==String(a.r===sim))label.setAttribute('aria-pressed',a.r===sim);
   text(label.children[1],actorName(a));text(label.lastChild,spans.at(-1).label);
   const type=spans.at(-1).type;
   if(label.dataset.type!==type){
    label.dataset.type=type;label.firstChild.replaceWith(lvIcon(({clip:'diamond',gesture:'bone',lock:'lock'})[type]||'physics'))
   }
   for(const span of spans){
    if(span.end<start){span.pill?.remove();continue}
    if(!span.pill){
     span.pill=el('span','',span.label);span.pill.dataset.type=span.type;
     span.pill.title=span.label+' · '+deskClock(span.start)
    }
    const pill=span.pill;
    pill.style.left=Math.max(0,(span.start-start)*100/length)+'%';
    pill.style.width=(span.end-Math.max(start,span.start))*100/length+'%';
    if(!pill.parentNode)row.lastChild.append(pill)
   }
  }
  channels.style.setProperty('--at',(now-start)*100/length+'%')
 }
 function layout(){
  const split=modeName==='script',tracks=modeName==='timeline';
  const folded=foldPreference??!scene.actors.length;
  body.classList.toggle('wkSplit',split);body.classList.toggle('wkFold',folded);
  for(const [key,b] of Object.entries(switchers))b.setAttribute('aria-pressed',key===modeName);
  channels.hidden=!tracks||folded;consoleView.root.hidden=tracks||folded;
  for(const node of [playback,rangeLabel,less,more,zoom])node.hidden=!tracks||folded;collapse.setAttribute('aria-expanded',!folded);
  lvTool(collapse,folded?'up':'down',folded?'展开时间轴':'收起时间轴');
  if(!channels.hidden)drawTracks();dirty=true
 }
 function open(key){
  modeName=key;foldPreference=false;layout();syncTargets();
  if(key==='script')editor.input.focus()
 }
 function view(){
  if(wasPlayer===player)return;
  wasPlayer=player;cameraUI.viewMode();applyLight();
  if(player){
   for(const a of scene.actors)if(a.r.extensions.workHidden){viewHidden.add(a);a.r.extensions.workHidden=false}
   stop('进入 Explore');history.clear();for(const row of rows.values())row.remove();rows.clear();last=-1;
   shelf.prepend(world);shelf.append(clip)
  }else{
   for(const a of scene.actors)if(viewHidden.delete(a))a.r.extensions.workHidden=true;
   window.refreshCast();main.append(world);timeline.append(clip);layout()
  }
 }
 function tick(t){
  view();
  if(player){
   if(t>=refreshAt){cameraUI.tick(false);refreshAt=t+100}
   return
  }
  if(owner&&owner.r!==sim)stop('选中角色已变化');
  if(cue&&(cue.age>=cue.duration||cue.grip!==drag||!exploreCanAnswer(owner.r,drag))){interrupt();log('动作','归还控制权')}
  if(owner&&running)host.tick(now,reading);
  if(t<refreshAt)return;
  refreshAt=t+100;
  const a=live();
  if(a!==lastActor||sceneSig!==scene.actors.map(actorName).join('\n')+'|'+$('vmdTitle').textContent)syncTargets();
  if(edit.disabled===!!a)edit.disabled=!a;
  if(sendButton.disabled===!!a)sendButton.disabled=!a;
  cameraUI.tick(host.ready);panels.tick();
  text(scriptName,file);
  playback.lastChild.disabled=$('vmdOpen').disabled;
  text(status,host.ready?'运行中':'未运行');
  updateParts(a);
  if(now!==last||history.size!==scene.actors.length||scene.actors.some(a=>history.get(a)?.at(-1)?.label!==sample(a)[0])){
   capture();if(!channels.hidden)drawTracks()
  }
 }
 main.append(world);timeline.append(clip);
 if(!matchMedia('(max-width:940px)').matches)workspace.open('scene');
 else workspace.refreshScene();
 capture();syncTargets();tick(0);
 const mcp=installWorkMCP({
  scene,live,actorName,host,library,run,stop,scripts,get file(){return file},get instance(){return instance},
  selectFile:switchFile,write(name,source,persist){
   stop('MCP 编辑脚本');scripts.set(name,source);file=name;
   refreshFiles();assets();open('script');
   return {file:name,saved:persist&&save()}
  },
  send(value){
   if(owner!==live()||!host.ready||!host.send(value,'message',reading()))throw Error('请先装载当前角色的脚本');
   log('输入',value)
  }
 });
 return {view,tick,stop,open,mcp,paint:cameraUI.paint,get cue(){return cue}}
}
