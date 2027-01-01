'use strict';
// One paired window. Resolve its active workspace afresh for every request.
function installWorkMCP(work){
 const {scene,host,library,scripts,live}=work;
 const worldState=()=>({workspace:player?'explore':'work',time:now,running,selected:scene.actors.findIndex(a=>a.r===sim)});
 const state=()=>({...worldState(),
  file:work.file,loaded:host.ready,environment:library.select.value});
 const logs=limit=>Array.from(document.querySelectorAll('.wkTimeline .nvLogs .nvRow')).slice(-limit).map(row=>({
  time:row.firstChild.textContent,kind:row.dataset.kind,text:row.lastChild.textContent.slice(0,2048)
 }));
 const point=q=>q?.p?Array.from(q.p,x=>+x.toFixed(5)):null;
 function actorAt(index,preview){
  if(preview&&index!=null&&index!==0)throw Error('Liver 仅有 0 号预览角色');
  const a=preview?preview.actor:index==null?live():scene.actors[index];
  if(!a)throw Error('当前工作区没有此角色，请先用 scene_read 查看角色序号');
  return a
 }
 function describe(a,actor){
  const r=a.r;
  return {actor,name:work.actorName(a),active:!!r.drive?.enabled,phase:r.drive?.phase,
   hidden:!!r.extensions.workHidden,height:r.height,head:point(r.top),fixed:r.pose.fixed.size}
 }
 function lookup(file){
  const name=file==null?work.file:nerveName(file);
  if(!scripts.has(name))throw Error('没有此 Work 脚本，请先用 scene_read 查看列表');
  return name
 }
 function capture(width,preview,info){
  const source=preview?preview.canvas:world;
  if((!preview&&!cam)||!source?.width||!source.height)throw Error('视口尚未准备好');
  const frame=document.createElement('canvas');
  const scale=Math.min(1,width/source.width,1280/source.height);
  frame.width=Math.max(1,Math.round(source.width*scale));frame.height=Math.max(1,Math.round(source.height*scale));
  try{
   if(preview)preview.draw();
   else gpu.draw(cam,$('grid').checked,true);
   frame.getContext('2d').drawImage(source,0,0,frame.width,frame.height);
   return {data:frame.toDataURL('image/jpeg',.9).split(',')[1],frame:{...info,width:frame.width,height:frame.height}}
  }finally{if(!preview)dirty=true}
 }
 let stepRequest=null;
 function step(count){
  if(document.hidden)throw Error('请将 Work 置于前台再单步模拟');
  return new Promise((resolve,reject)=>{
   const start=now;
   function finish(error){
    if(stepRequest!==request)return;
    clearInterval(watch);stepRequest=null;
    if(running)mode(false);
    if(error)reject(Error(error));else resolve({...state(),steps:count,start})
   }
   const request=stepRequest={remaining:count,advance(n){
    if(stepRequest!==request)return;
    if(!inWork())return request.cancel();
    request.remaining-=n;
    if(!request.remaining)finish()
   },cancel:()=>finish('单步模拟已中断')};
   const deadline=performance.now()+10000;
   const watch=setInterval(()=>{
    if(!running||!inWork()||document.hidden||performance.now()>deadline)request.cancel()
   },50);
   mode(true)
  })
 }
 const inWork=()=>!player&&!window.studio?.busy&&!window.anchorEditor?.active&&!loading;
 const inspect={
  scene_read(args,{preview,info,tools}){
   if(preview)return {...info,tools,actors:[describe(preview.actor,0)]};
   const result={...info,tools,actors:scene.actors.map(describe),props:scene.props.length,platform:!!scene.platform};
   if(!player)Object.assign(result,{files:[...scripts.keys()],motions:library.names()});
   return result
  },
  actor_read({actor},{preview,info}){
   const a=actorAt(actor,preview),r=a.r;
   const arms=nerveArms.arms(r),legs=r.limits.filter(l=>l.isLeg);
   return {...describe(a,preview?0:scene.actors.indexOf(a)),workspace:info.workspace,time:info.time,position:r.origin(),chest:point(r.trunk.chest),
    limbs:r.limits.map(l=>({kind:l.isLeg?'leg':'arm',side:(l.isLeg?legs:arms).indexOf(l)?'right':'left',
     points:[l.a,l.b,l.c,l.d].map(point)})),
    faces:nerveMotion.available(a),action:r.extensions.nerveState?.label}
  },
  expression_list({actor,offset,limit},{preview,info}){
   const a=actorAt(actor,preview);
   const entries=expressionList(a.model).filter(m=>m.key&&a.model.presets?.has(m.key));
   const items=entries.slice(offset,offset+limit).map(({id,name,label,slot,key})=>({
    id,name:name.slice(0,256),label:label.slice(0,256),slot,selected:preview?
     preview.expression?.id===id:(a.shapes||[]).includes(key)
   }));
   return {workspace:info.workspace,actor:preview?0:scene.actors.indexOf(a),total:entries.length,offset,items,preview:preview?.expression}
  },
  viewport_capture:({width},{preview,info})=>capture(width,preview,info)
 };
 const read={
  nerve_api({prefix}){
   const items=nerveSuggestions(prefix,{motions:library.names()})?.items||[];
   return {entry:'export default function setup(actor) { actor.on("message", value => actor.cue(value)) }',
    items:items.map(({name,hint,code})=>({name,hint,example:code.replaceAll('¦','')})),
    axes:nerveMotion.axes,events:nerveSuggestions("actor.on('").items.map(x=>x.name),
    units:'时间为秒，关节角度为度，手指和表情 0 到 1。物理回调用 actor.on("physics", fn)。'}
  },
  script_read({file}){const name=lookup(file);return {file:name,source:scripts.get(name)}},
  event_log:({limit})=>logs(limit)
 };
 let launched=null;
 function release(){
  stepRequest?.cancel();
  if(launched===work.instance&&host.active)work.stop('MCP 已归还控制');
  launched=null
 }
 const write={
  actor_select({actor}){
   const a=actorAt(actor);
   if(a!==live()){work.stop('切换角色');scene.activate(a)}
   return state()
  },
  script_write({file,source,replace,save}){
   const name=nerveName(file);
   if(!name||typeof source!=='string'||source.length>65536)throw Error('请使用有效的 JS 文件名和 64K 字符以内的源码');
   if(scripts.has(name)&&!replace)throw Error('同名草稿已存在，请先读取内容，确认后指定 replace');
   return work.write(name,source,save)
  },
  async script_run({file,environment}){
   actorAt();
   const name=lookup(file);
   if(environment&&!Array.from(library.select.options).some(o=>o.value===environment))throw Error('未知运行环境');
   work.selectFile(name);
   if(environment)library.select.value=environment;
   work.run();const id=launched=work.instance;
   const deadline=performance.now()+4500;
   while(id===work.instance&&host.active&&!host.ready&&performance.now()<deadline)await new Promise(ok=>setTimeout(ok,20));
   if(id!==work.instance)throw Error('脚本已切换或中断');
   if(!inWork()){release();throw Error('工作区已切换，脚本装载已中断')}
   if(!host.ready){
    if(host.active)work.stop('MCP 装载超时');
    throw Error(logs(1)[0]?.text||'脚本未装载，请查阅事件记录')
   }
   return state()
  },
  script_message({message}){work.send(message);return state()},
  script_stop(){work.stop('MCP 停止脚本');return state()},
  simulation({action,steps,confirmReset}){
   if(action==='step'&&Number.isInteger(steps)&&steps>=1&&steps<=120)return step(steps);
   if(action==='reset'){
    if(!confirmReset)throw Error('重置会清除抓取和当前姿态，请先确认');
    work.stop('重置模拟');runAppAction('reset')
   }else if(action==='play'||action==='pause')mode(action==='play');
   else throw Error('无效模拟指令');
   return state()
  }
 };
 async function dispatch(tool,args,{control,shared,expressions}){
  const studio=window.studio;
  if(loading||window.anchorEditor?.active||(studio?.busy&&!studio.editing))throw Error('请等待工作区载入完成');
  const liver=!!studio?.editing;
  if((liver||player)&&!shared)throw Error('请先在 MCP 面板允许读取 Liver 和 Explore，或回到 Work');
  const preview=liver?studio.preview:null;
  if(liver&&!preview)throw Error('Liver 预览尚未准备好');
  const info=preview?{workspace:'liver',time:preview.time,running:preview.running,selected:0,
   tab:preview.tab,preview:preview.expression}:player?worldState():state();
  const manual=!liver&&!player&&(drag||pointer||fingerDrag||jawDrag||carry);
  const tools=Object.keys(inspect);
  if(preview?.setExpression&&expressions)tools.push('expression_preview');
  if(!liver&&!player){
   tools.push(...Object.keys(read));
   if(control&&!manual)tools.push(...Object.keys(write))
  }
  if(Object.hasOwn(inspect,tool))return inspect[tool](args,{preview,info,tools});
  if(tool==='expression_preview'){
   if(!preview)throw Error('请先打开 Liver 并用 expression_list 查询当前角色');
   if(!expressions)throw Error('请先在 MCP 面板允许 Liver 临时表情预览');
   if(!preview.setExpression)throw Error('请先结束行为调试、编辑或手动操作');
   return preview.setExpression(args.id,args.intensity)
  }
  if(liver||player)throw Error('此工具仅适用于 Work，请用 scene_read 查看当前可用工具');
  if(Object.hasOwn(read,tool))return read[tool](args);
  if(!control)throw Error('当前仅允许读取。如需操作，请在 Work 的 MCP 面板开启控制权限');
  if(!Object.hasOwn(write,tool))throw Error('未知工具');
  if(manual)throw Error('请先结束手动操作');
  return write[tool](args)
 }
 mountMCP(dispatch,release);
 return {get budget(){return stepRequest?.remaining},get stepRequest(){return stepRequest}}
}

function mountMCP(dispatch,release){
 const el=deskElement,box=el('dialog','bgMCP'),button=el('button','','MCP');
 const native=window.bgNativeMCP&&window.webkit?.messageHandlers?.baseGravity;
 const launch=document.querySelector('meta[name=bg-mcp]')?.content;
 button.type='button';button.id='bgMCP';button.title='MCP 服务';
 document.querySelector('.wkFooter button').before(button);
 box.innerHTML='<h2 class="mcpTitle"><strong>MCP 服务</strong><button type="button" aria-label="关闭"></button></h2>'+
  '<p>仅连接本机 Agent。连接后可读取 Work 角色、脚本、事件和三维视口。请只向信任的客户端提供令牌。</p>'+
  '<label class="mcpAccess"><input type="checkbox">允许在 Work 编辑和运行脚本、控制模拟</label>'+
  '<label class="mcpAccess"><input type="checkbox">允许读取 Liver 和 Explore 的角色与视口</label>'+
  '<label class="mcpAccess"><input type="checkbox">允许在 Liver 临时预览表情</label>'+
  '<section><label>配对码<input type="password" autocomplete="off" placeholder="来自 npm run mcp 的终端"></label></section>'+
  '<div hidden></div><footer><span role="status"></span><button type="button"></button></footer>';
 document.body.append(box);
 const close=box.querySelector('h2 button'),action=box.querySelector('footer button');
 const [access,shared,expressions]=box.querySelectorAll('input[type=checkbox]');
 const liver=el('button','mcpStatus'),explore=el('button','mcpStatus');
 const status=box.querySelector('[role=status]'),pair=box.querySelector('section input'),details=box.querySelector('div');
 close.append(lvIcon('close'));close.onclick=()=>box.close();
 button.onclick=liver.onclick=explore.onclick=()=>box.showModal();
 box.addEventListener('keydown',e=>e.stopPropagation());
 let socket=null,online=false,busy=false;
 const call=op=>native.postMessage({op});
 function show(message){
  button.dataset.live=String(online);button.textContent=online?'MCP · '+(access.checked?'控制':'只读'):'MCP';
  if(online&&!liver.isConnected){
   document.querySelector('.bhStatus')?.append(liver);
   $('exploreKeys').append(explore)
  }
  liver.hidden=explore.hidden=!online;
  explore.textContent=shared.checked?'MCP · 只读':'MCP · 暂停';
  liver.textContent=expressions.checked?'MCP · 预览':explore.textContent;
  status.textContent=message;action.textContent=socket?'停止服务':native||launch?'启动服务':'连接服务';
  action.disabled=access.disabled=shared.disabled=busy;expressions.disabled=busy||!shared.checked;details.hidden=!online;
  pair.closest('section').hidden=!!(native||launch||socket);
  if(!socket)details.replaceChildren()
 }
 function field(label,value,masked=false){
  const row=el('label','',label),input=el('input'),copy=deskButton('copy','复制'+label,async()=>{
   try{await navigator.clipboard.writeText(value);status.textContent='已复制'+label}
   catch{input.focus();input.select();status.textContent='请使用系统复制快捷键'}
  },true);
  input.readOnly=true;input.value=value;if(masked)input.type='password';
  row.append(input,copy);details.append(row)
 }
 function disconnect(reason){
  const old=socket;socket=null;online=false;busy=false;
  old?.close();release();access.checked=shared.checked=expressions.checked=false;
  if(native)call('mcp_stop').catch(()=>{});
  show(reason)
 }
 access.onchange=shared.onchange=expressions.onchange=event=>{
  if(event.target===access&&!access.checked)release();
  if(!shared.checked)expressions.checked=false;
  show(online?'已连接 · 仅限本机':'未启动')
 };
 action.onclick=async()=>{
  if(socket)return disconnect('已停止');
  busy=true;show('启动中…');
  try{
   const code=native?await call('mcp_start'):launch?
    await (await fetch('/pair',{headers:{'X-BaseGravity':'Work'}})).text():pair.value.trim();
   if(!/^\d{1,5}:[\w-]{32}$/.test(code))throw Error('请先在项目目录运行 npm run mcp，再填写配对码');
   const [port,key]=code.split(':'),host='127.0.0.1:'+port;
   const peer=socket=new WebSocket('ws://'+host+'/workspace','bg.'+key);
   pair.value='';
   const timer=setTimeout(()=>{if(peer===socket&&!online)disconnect('连接超时')},6000);
   peer.onclose=()=>{
    clearTimeout(timer);
    if(socket===peer)disconnect(online?'连接已断开':'连接失败，请检查配对码或端口')
   };
   peer.onmessage=async event=>{
    if(peer!==socket)return;
    const packet=JSON.parse(event.data);
    if(!online){
     if(!packet.token)return disconnect('服务未能认证');
     clearTimeout(timer);busy=false;online=true;
     field('服务地址','http://'+host+'/mcp');field('Bearer 令牌',packet.token,true);
     show('已连接 · 仅限本机');return
    }
    const reply={id:packet.id};
    try{reply.result=await dispatch(packet.tool,packet.args,{
     control:access.checked,shared:shared.checked,expressions:expressions.checked
    })}
    catch(e){reply.error=String(e.message||e).slice(0,2048)}
    if(socket===peer&&peer.readyState===WebSocket.OPEN)peer.send(JSON.stringify(reply))
   }
  }catch(e){disconnect(e.message||String(e))}
 };
 window.addEventListener('pagehide',()=>{if(socket)disconnect('已停止')});
 show('未启动')
}
