'use strict';
// One explicitly connected Work window. The remote end receives values, never DOM handles.
function installWorkMCP(work){
 const {scene,host,library,scripts,live}=work;
 const state=()=>({time:now,running,selected:scene.actors.findIndex(a=>a.r===sim),
  file:work.file,loaded:host.ready,environment:library.select.value});
 const logs=limit=>Array.from(document.querySelectorAll('.wkTimeline .nvLogs .nvRow')).slice(-limit).map(row=>({
  time:row.firstChild.textContent,kind:row.dataset.kind,text:row.lastChild.textContent.slice(0,2048)
 }));
 const point=q=>q?.p?Array.from(q.p,x=>+x.toFixed(5)):null;
 function actorAt(index){
  const a=index==null?live():scene.actors[index];
  if(!a)throw Error('请先在 Work 资产库放入并选中角色');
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
 function capture(width){
  if(!cam||!world.width||!world.height)throw Error('视口尚未准备好');
  const frame=document.createElement('canvas');
  const scale=Math.min(1,width/world.width,1280/world.height);
  frame.width=Math.max(1,Math.round(world.width*scale));frame.height=Math.max(1,Math.round(world.height*scale));
  try{
   gpu.draw(cam,$('grid').checked,true);
   frame.getContext('2d').drawImage(world,0,0,frame.width,frame.height);
   return {data:frame.toDataURL('image/jpeg',.9).split(',')[1],frame:{...state(),width:frame.width,height:frame.height}}
  }finally{dirty=true}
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
 const inWork=()=>!player&&!window.studio?.editing&&!window.anchorEditor?.active&&!loading;
 const read={
  scene_read:()=>({...state(),actors:scene.actors.map(describe),props:scene.props.length,platform:!!scene.platform,
   files:[...scripts.keys()],motions:library.names()}),
  actor_read({actor}){
   const a=actorAt(actor),r=a.r;
   const arms=nerveArms.arms(r),legs=r.limits.filter(l=>l.isLeg);
   return {...describe(a,scene.actors.indexOf(a)),time:now,position:r.origin(),chest:point(r.trunk.chest),
    limbs:r.limits.map(l=>({kind:l.isLeg?'leg':'arm',side:(l.isLeg?legs:arms).indexOf(l)?'right':'left',
     points:[l.a,l.b,l.c,l.d].map(point)})),
    faces:nerveMotion.available(a),action:r.extensions.nerveState?.label}
  },
  nerve_api({prefix}){
   const items=nerveSuggestions(prefix,{motions:library.names()})?.items||[];
   return {entry:'export default function setup(actor) { actor.on("message", value => actor.cue(value)) }',
    items:items.map(({name,hint,code})=>({name,hint,example:code.replaceAll('¦','')})),
    axes:nerveMotion.axes,events:nerveSuggestions("actor.on('").items.map(x=>x.name),
    units:'时间为秒，关节角度为度，手指和表情 0 到 1。物理回调用 actor.on("physics", fn)。'}
  },
  script_read({file}){const name=lookup(file);return {file:name,source:scripts.get(name)}},
  event_log:({limit})=>logs(limit),
  viewport_capture:({width})=>capture(width)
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
 async function dispatch(tool,args,allowed){
  if(!inWork())throw Error('请先回到 Work 并等待载入完成');
  if(Object.hasOwn(read,tool))return read[tool](args);
  if(!allowed)throw Error('当前仅允许读取。如需操作，请在 Work 的 MCP 面板开启控制权限');
  if(!Object.hasOwn(write,tool))throw Error('未知工具');
  if(drag||pointer||fingerDrag||jawDrag||carry)throw Error('请先结束手动操作');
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
  '<p>仅连接本机 Agent。连接后可读取角色、Work 脚本、事件和三维视口。请只向信任的客户端提供令牌。</p>'+
  '<label class="mcpAccess"><input type="checkbox">允许编辑和运行脚本、控制模拟</label>'+
  '<section><label>配对码<input type="password" autocomplete="off" placeholder="来自 npm run mcp 的终端"></label></section>'+
  '<div hidden></div><footer><span role="status"></span><button type="button"></button></footer>';
 document.body.append(box);
 const close=box.querySelector('h2 button'),action=box.querySelector('footer button'),access=box.querySelector('input');
 const status=box.querySelector('[role=status]'),pair=box.querySelector('section input'),details=box.querySelector('div');
 close.append(lvIcon('close'));close.onclick=()=>box.close();
 button.onclick=()=>box.showModal();
 box.addEventListener('keydown',e=>e.stopPropagation());
 let socket=null,online=false,busy=false;
 const call=op=>native.postMessage({op});
 function show(message){
  button.dataset.live=String(online);button.textContent=online?'MCP · '+(access.checked?'控制':'只读'):'MCP';
  status.textContent=message;action.textContent=socket?'停止服务':native||launch?'启动服务':'连接服务';
  action.disabled=busy;access.disabled=busy;details.hidden=!online;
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
  old?.close();release();access.checked=false;
  if(native)call('mcp_stop').catch(()=>{});
  show(reason)
 }
 access.onchange=()=>{
  if(!access.checked)release();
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
    try{reply.result=await dispatch(packet.tool,packet.args,access.checked)}
    catch(e){reply.error=String(e.message||e).slice(0,2048)}
    if(socket===peer&&peer.readyState===WebSocket.OPEN)peer.send(JSON.stringify(reply))
   }
  }catch(e){disconnect(e.message||String(e))}
 };
 window.addEventListener('pagehide',()=>{if(socket)disconnect('已停止')});
 show('未启动')
}
