"use strict";
function workSection(icon,label,...items){
 const group=deskElement('details','wkGroup'),head=deskElement('summary','',label);
 head.prepend(lvIcon(icon));head.append(lvIcon('down'));group.open=true;group.append(head,...items);
 return group
}
function workVisibility(a){
 const b=deskButton('eye','隐藏角色',()=>{
  a.r.extensions.workHidden=!a.r.extensions.workHidden;dirty=true;
  for(const eye of document.querySelectorAll('.wkEye'))if(eye.actor===a)eye.refresh()
 },true);
 function refresh(){
  const hide=!!a.r.extensions.workHidden;
  lvTool(b,hide?'eyeOff':'eye',hide?'显示角色':'隐藏角色');b.setAttribute('aria-pressed',!hide)
 }
 b.className='wkEye';b.actor=a;b.refresh=refresh;refresh();return b
}
function workActorRow(a,button){
 const row=deskElement('div','wkTreeRow');
 lvTool(button,'cube',a.title||a.model.name||'角色');
 button.append(deskElement('span','',button.title),deskElement('small','',workFormat(a)));
 row.append(button,workVisibility(a));return row
}

function installWorkPanels({scene,workspace,tree,actorName,live,base,values,overview,edit,editorLink,scriptRow,
 motion,nav,view,consoleView,message,sendRow,viewTop,getCue}){
 const el=deskElement,btn=deskButton;
 const objectPage=$('motionPanel').parentElement;
 // Existing VMD and scene operations stay reachable from the object page.
 const actions=el('section','wkObject');
 actions.append($('do-activeRag'),edit,$('sceneTools').querySelector('.sceneActions'),$('undoPlacement'),$('thawAll'));
 objectPage.prepend(actions);motion.disabled=false;
 lvTool(motion,'cube','对象','对象');nav.prepend(motion);
 const query=el('input');query.type='search';query.placeholder='搜索角色或物件';query.hidden=true;
 const search=btn('search','搜索场景',()=>{
  query.hidden=!query.hidden;
  if(query.hidden){query.value='';filter()}else query.focus()
 },true);
 const top=el('div','nvHead wkTreeHead');top.append(el('strong','','场景'),search,btn('plus','添加资产',()=>workspace.open('cast'),true));
 const body=el('div','wkBranches');
 const people=workSection('character','角色',$('sceneTools')),locks=workSection('chain','约束'),environment=workSection('sun','环境');
 locks.open=environment.open=false;
 const branches=[people,locks,environment];
 for(const group of branches)group.firstChild.append(el('small'));
 const stageRow=(icon,name,action)=>btn(icon,name,action);
 const floor=stageRow('floor','地面网格',()=>$('view-grid').click());
 const camera=stageRow('film','主相机',()=>view.fit('全景'));
 const platform=stageRow('cube','放置平台',()=>$('platform').click());
 environment.append(floor,camera,platform,$('scenery'));
 body.append(people,locks,environment);tree.prepend(top,query,body);
 let beforeSearch=null,hasLocks=false;
 function filter(){
  const q=query.value.trim().toLowerCase();
  if(q&&!beforeSearch)beforeSearch=branches.map(group=>group.open);
  for(const [i,group] of branches.entries()){
   let matched=false;
   for(const row of group.querySelectorAll('.wkTreeRow,.propBox,:scope>button')){
    row.hidden=!row.textContent.toLowerCase().includes(q);
    if(!row.hidden)matched=true
   }
   if(q)group.open=matched;
   else if(beforeSearch)group.open=beforeSearch[i]
  }
  if(!q)beforeSearch=null
 }
 query.oninput=filter;
 const subject=$('inspector').querySelector('.subjectBar'),avatar=el('div','wkAvatar'),identity=el('div','wkIdentity');
 avatar.append(lvIcon('cube'));
 const caption=el('b'),meta=el('small'),lamp=el('span','wkLamp');
 identity.append(caption,meta);subject.prepend(avatar,identity,lamp);
 const controller=deskChoice({passive:'被动布娃娃 1.x',active:'主动布娃娃 2.0'},v=>{
  if(sim.drive&&sim.drive.enabled!==(v==='active'))$('do-activeRag').click()
 });
 controller.setAttribute('aria-label','控制器');
 const driver=el('label','wkPart','控制器');driver.append(controller);
 const pose=el('div','wkPart','目标姿势'),poses=el('div','wkPoses');
 for(const [i,name] of ['站立','坐下','跪下'].entries())poses.append(btn(null,name,()=>$('worldPoses').children[i].click()));
 pose.append(poses);
 const parts=workSection('nodes','分区控制',overview);
 const detail=btn('plus','头颈控制',()=>{
  const row=values[3].parentElement;row.hidden=!row.hidden;
  lvTool(detail,row.hidden?'plus':'minus',row.hidden?'展开头颈控制':'收起头颈控制',row.hidden?'头颈控制':'收起头颈')
 });
 values[3].parentElement.hidden=true;parts.append(detail);
 const graph=el('canvas'),stat=el('div','wkMeasure','双手间距'),distance=el('output');
 stat.append(distance);graph.width=540;graph.height=184;
 graph.setAttribute('aria-label','最近五秒的左右手距离变化');
 const hands=el('div','wkHands');hands.append(el('span','','左手'),lvIcon('chain'),el('span','','右手'));
 const readout=workSection('chain','手部监测',hands,stat,graph);
 const script=workSection('code','场景脚本',scriptRow,editorLink);
 const drive=workSection('sliders','角色驱动',driver,pose);
 readout.open=false;
 base.replaceChildren(drive,parts,readout,script);
 let previous=null,history=[],last=-1,names='',frozen='',lastScene='';
 function sample(a){
  if(previous!==a||now<last){history=[];last=-1;previous=a}
  if(!a||now===last||!readout.open||base.parentElement.hidden||$('inspector').hidden)return;
  const limbs=nerveArms.arms(a.r);
  last=now;
  const amount=limbs.length===2?len(sub(limbs[0].d.p,limbs[1].d.p)):null;
  distance.textContent=amount==null?'—':amount.toFixed(2)+' m';
  if(amount!=null)history.push([now,amount]);
  while(history[0]?.[0]<now-5)history.shift();
  const ctx=graph.getContext('2d');ctx.clearRect(0,0,540,184);
  ctx.lineWidth=1;ctx.strokeStyle='#8792a436';ctx.fillStyle='#929cb1';ctx.font='20px monospace';
  const peak=Math.max(.5,Math.ceil(Math.max(0,...history.map(s=>s[1]))*2)/2);
  for(let i=0;i<3;i++){
   const y=24+54*i;ctx.fillText((peak*(1-i/2)).toFixed(1),12,y+6);
   ctx.beginPath();ctx.moveTo(58,y);ctx.lineTo(524,y);ctx.stroke()
  }
  ctx.fillText('−5 s',15,171);ctx.fillText('现在',472,171);
  if(history.length<2)return;
  ctx.lineWidth=3;ctx.strokeStyle='#f4c477';ctx.beginPath();
  for(const [t,d] of history)ctx.lineTo(524-(now-t)*93,132-108*d/peak);
  ctx.stroke();ctx.lineTo(524,132);ctx.lineTo(524-(now-history[0][0])*93,132);
  ctx.fillStyle='#f5b64a1a';ctx.fill()
 }
 const breakdown=el('div','wkBreakdown'),status=el('span','wkStatusCount');
 viewTop.append(status,btn('aim','切换全屏',()=>$('full').click(),true));
 const {head,root}=consoleView;
 const logs=btn('terminal','控制台',()=>filterLog(false)),messages=btn(null,'消息记录',()=>filterLog(true));
 const close=btn('down','折叠或展开控制台',()=>root.classList.toggle('wkCollapsed'),true);
 head.replaceChildren(logs,messages,head.lastElementChild,close);
 function filterLog(only){
  logs.setAttribute('aria-pressed',!only);messages.setAttribute('aria-pressed',only);root.classList.toggle('wkMessages',only)
 }
 filterLog(false);sendRow.before(breakdown);
 const recall=btn('clock','历史记录',()=>{});recall.type='button';sendRow.append(recall);
 const entries=deskMenu(recall,[el('small','','暂无消息')]);
 const sent=[];
 sendRow.addEventListener('submit',()=>{
  const value=message.value.trim();if(!value)return;
  if(!sent.includes(value))sent.unshift(value);sent.length=Math.min(sent.length,10);
  entries.replaceChildren(...sent.map(s=>btn(null,s,()=>{message.value=s;message.focus()})))
 });
 function tick(){
  const a=live(),active=!!a?.r.drive.enabled;
  const name=a?actorName(a):'空场景',cue=getCue();
  const state=$('worldStatus');
  const label=state?.textContent||(a?(active?'主动':'被动'):'待机');
  if(state&&lamp.title!==state.title)lamp.title=state.title;
  if(caption.textContent!==name)caption.textContent=name;
  const format=a?'角色　/　'+workFormat(a):'未选择角色';
  if(meta.textContent!==format)meta.textContent=format;
  if(lamp.textContent!==label){lamp.textContent=label;lamp.dataset.active=active;lamp.dataset.state=state?.dataset.state||''}
  if(drive.hidden===!!a)drive.hidden=parts.hidden=readout.hidden=!a;
  if(controller.disabled===!!a)controller.disabled=!a;
  controller.value=active?'active':'passive';
  [...poses.children].forEach((b,i)=>{
   const original=$('worldPoses')?.children[i];
   b.disabled=!a||!!original?.disabled;b.setAttribute('aria-pressed',original?.getAttribute('aria-pressed')==='true')
  });
  if(cue?.kind==='nod'&&values[3].parentElement.hidden)detail.click();
  sample(a);
  const rows=scene.actors.map(x=>[actorName(x),x.r.drive.enabled?'主动':'被动',x===a&&cue?cue.label||liverRules.actions[cue.kind]:
   x.r.extensions.nerveState?.label||(x.r.action?.clip?'VMD':x.r.drive.enabled?x.r.drive.phase==='stand'?'主动平衡':'主动驱动':'被动')]);
  const key=JSON.stringify(rows);
  if(key!==names){
   names=key;breakdown.replaceChildren();
   const buttons=body.querySelectorAll('.wkTreeRow button:first-child');
   scene.actors.forEach((x,i)=>{
    if(buttons[i])buttons[i].querySelector('span').textContent=buttons[i].title=actorName(x)
   });
   for(const row of [['角色状态','驱动','行为'],...rows]){
    const line=el('div');line.append(...row.map(s=>el('span','',s)));
    if(breakdown.childElementCount)line.firstChild.prepend(lvIcon('cube'));
    breakdown.append(line)
   }
  }
  const count=scene.actors.length+' 个角色'+(running?'运行中':'已暂停');
  if(status.textContent!==count)status.textContent=count;
  const info=scene.actors.map(x=>x.r.pose.locks.size),total=info.reduce((a,b)=>a+b,0);
  const summary=info.join('/')+names;
  if(summary!==frozen){
   if(hasLocks!==!!total){
    hasLocks=!!total;
    if(beforeSearch)beforeSearch[branches.indexOf(locks)]=hasLocks;
    else locks.open=hasLocks
   }
   frozen=summary;locks.replaceChildren(locks.firstChild);
   scene.actors.forEach((x,i)=>{if(info[i])locks.append(btn('lock',actorName(x)+' · 冻结 '+info[i],()=>scene.activate(x)))});
   if(total)locks.append(btn('reset','全部解冻',()=>$('thawAll').click()));
   else locks.append(el('small','','暂无约束'))
  }
  const sig=[summary,scene.props.length,!!scene.platform,$('grid').checked].join('|');
  if(sig!==lastScene){
   lastScene=sig;
   branches.forEach((group,i)=>group.firstChild.lastChild.textContent=[scene.actors.length,total,2+scene.props.length+Number(!!scene.platform)][i]);
   lvTool(platform,scene.platform?'cube':'plus',scene.platform?'移除平台':'放置平台',scene.platform?'平台':'放置平台');
   lvTool(floor,'floor','地面网格','地面网格');floor.append(lvIcon($('grid').checked?'eye':'eyeOff'));
   filter()
  }
 }
 return {tick}
}
