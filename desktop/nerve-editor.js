"use strict";
// A disposable, opaque-origin worker gets values and commands only.
function nerveScriptHost(log,command,changed=()=>{}){
 let frame,port,deadline,ready=false,pending=0,last=-Infinity,queued=[];
 let binding;
 function relay(){
  addEventListener('message',({source,data,ports})=>{
   if(source!==parent||!ports.length)return;
   const url=URL.createObjectURL(new Blob([data.worker],{type:'text/javascript'}));
   const worker=new Worker(url),pipe=ports[0];
   worker.postMessage(data.program,[pipe]);URL.revokeObjectURL(url)
  },{once:true})
 }
 function stop(){
  binding?.detach();binding=null;
  clearTimeout(deadline);port?.close();frame?.remove();
  frame=port=null;pending=0;ready=false;last=-Infinity;queued=[];changed(false)
 }
 function error(text){stop();log('错误',text)}
 function guard(){deadline=setTimeout(()=>error('脚本响应超时，已停止'),3500)}
 function run(src,onReady,options={}){
  stop();
  if(src.length>65536)return error('脚本超过 64K 字符');
  try{binding=nerveBinding(options.binding,()=>error('手动控制已接管'),log)}
  catch(e){return error(e.message)}
  frame=document.createElement('iframe');frame.hidden=true;frame.sandbox='allow-scripts';
  frame.srcdoc='<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'unsafe-inline\' \'wasm-unsafe-eval\' blob:; worker-src blob:"><scr'+'ipt>('+relay+')()</'+'script>';
  const target=frame,channel=new MessageChannel();
  let budget=160,epoch=performance.now();
  port=channel.port1;
  port.onmessage=({data})=>{
   if(frame!==target||!Array.isArray(data))return;
   if(performance.now()-epoch>1000){epoch=performance.now();budget=160}
   const [key,value]=data;
   if(key!=='done'&&--budget<0)return error('输出过于频繁，已停止');
   try{
    if(key==='error')error(value);
    else if(key==='frame')binding.frame(value);
    else if(key==='unmount')binding.detach();
    else if(key==='ready'){
     clearTimeout(deadline);ready=true;changed(true);onReady?.();
     const messages=queued;queued=[];for(const item of messages)send(...item)
    }else if(key==='done'){if(pending&&!--pending)clearTimeout(deadline)}
    else if(key==='log')log('脚本',value);
    else if(key==='rule')options.onRule?.(value);
    else if(key==='interrupt'||key==='gesture'&&['reach','wave','nod','hug'].includes(value))command(key,value);
    else if(['compose','face','layerWeight','removeLayer','pose','impulse','drive'].includes(key))command(key,value);
    else if(key==='gesture')throw Error('未知手势 '+value+'，请用 actor.compose 编写动作')
   }catch(e){error(e.message)}
  };
  const {onRule,binding:context,...data}=options;
  target.onload=()=>{
   try{if(frame===target)target.contentWindow.postMessage({worker:nerveRuntimeSource,program:{...binding.data,...data,src}},'*',[channel.port2])}
   catch(e){error(e.message)}
  };
  guard();document.body.append(target)
 }
 function send(value,key='message',reading){
  if(!ready){
   if(frame&&queued.length<32)queued.push([value,key,reading]);
   return false
  }
  if(pending>=64)return false;
  if(!pending++)guard();
  port.postMessage([key,value,reading,binding.input()]);return true
 }
 function tick(time,read){
  if(!ready||pending||time>=last&&time-last<(binding?.active?1/120:1/30)-1e-8)return;
  last=time;send(null,'tick',read())
 }
 return {run,stop,send,tick,get native(){return !!binding?.active},get ready(){return ready},get active(){return !!frame}}
}

function deskElement(tag,cls,text){
 const el=document.createElement(tag);
 if(cls)el.className=cls;
 if(text!=null)el.textContent=text;
 return el
}
function deskButton(icon,label,action,short=false){
 const b=deskElement('button');b.type='button';b.onclick=action;
 if(icon)lvTool(b,icon,label,short?'':label);else b.textContent=label;
 return b
}
function deskChoice(items,select){
 const el=deskElement('select');
 for(const [id,label] of Object.entries(items))el.add(new Option(label,id));
 el.onchange=()=>select(el.value);return el
}
function deskClock(t){
 const cs=Math.floor(t*100),pad=n=>String(n).padStart(2,'0');
 return pad(Math.floor(cs/6000))+':'+pad(Math.floor(cs/100)%60)+'.'+pad(cs%100)
}
function deskConsole(clock,title){
 const root=deskElement('div','nvConsole'),head=deskElement('div','nvHead'),rows=deskElement('div','nvLogs');
 const clear=()=>rows.replaceChildren();
 head.append(lvIcon('sliders'),deskElement('strong','',title),deskButton('trash','清空记录',clear,true));
 rows.setAttribute('role','log');root.append(head,rows);
 function log(tag,text){
  const row=deskElement('div','nvRow');row.dataset.kind=tag;
  row.append(deskElement('time','',deskClock(clock())),deskElement('b','',tag),deskElement('span','',text));
  rows.append(row);if(rows.childElementCount>120)rows.firstChild.remove();
  rows.scrollTop=rows.scrollHeight
 }
 return {root,log,head,clear}
}

function nerveEditor({change,run,save,close,stop,context,restore}){
 const root=deskElement('div','nvEditor');
 const top=deskElement('div','nvTop'),file=deskElement('b','nvFile'),crumb=deskElement('div','nvCrumb');
 const code=deskElement('div','nvCode'),input=deskElement('textarea'),mirror=deskElement('pre'),lines=deskElement('pre','nvLines');
 const foot=deskElement('div','nvFoot'),pos=deskElement('span'),state=deskElement('span');
 const reload=deskButton('reset','装载',run),halt=deskButton('stop','停止',stop,true);
 const finder=deskElement('div','nvFind'),query=deskElement('input'),hit=deskElement('small');
 let line=0;
 query.type='search';query.placeholder='在文件中查找';query.setAttribute('aria-label',query.placeholder);
 function find(back=false){
  if(!query.value){hit.textContent='';return}
  const text=input.value,q=query.value;
  let i=back?text.lastIndexOf(q,input.selectionStart-1):text.indexOf(q,input.selectionEnd);
  if(back&&!input.selectionStart||i<0)i=back?text.lastIndexOf(q):text.indexOf(q);
  hit.textContent=i<0?'未找到':'';
  if(i<0)return;
  input.focus({preventScroll:true});input.setSelectionRange(i,i+q.length);cursor();
  input.scrollTop=line*parseFloat(getComputedStyle(input).lineHeight)-input.clientHeight*.36;
  query.focus({preventScroll:true})
 }
 function search(){finder.hidden=false;query.focus();query.select()}
 function hide(){finder.hidden=true;input.focus()}
 finder.hidden=true;finder.append(query,hit,deskButton('down','查找下一处',()=>find(),true),deskButton('close','结束查找',hide,true));
 finder.onkeydown=e=>{
  e.stopPropagation();
  if(e.key==='Escape'){e.preventDefault();hide()}
  if(e.key==='Enter'){e.preventDefault();find(e.shiftKey)}
 };
 reload.className='nvPrimary';halt.disabled=true;
 top.append(file,deskButton('close','关闭编辑器',close,true),deskButton('search','查找脚本',search,true));
 if(restore)top.append(deskButton('reset','恢复默认源码',restore,true));
 if(save)top.append(deskButton('save','保存脚本',save,true));
 top.append(reload,halt);
 input.setAttribute('aria-label','JavaScript 脚本');input.autocapitalize='off';input.spellcheck=false;
 input.maxLength=65536;input.wrap='off';lines.ariaHidden=mirror.ariaHidden='true';
 code.append(lines,mirror,input,finder);foot.append(state,pos,deskElement('span','','UTF-8　 JavaScript'));
 root.append(top,crumb,code,foot);
 function cursor(){
  const before=input.value.slice(0,input.selectionStart);
  line=before.split('\n').length-1;mark();
  pos.textContent='Ln '+(line+1)+', Col '+(before.length-before.lastIndexOf('\n'))
 }
 function mark(){
  code.style.setProperty('--row',line);
  code.style.setProperty('--off',input.scrollTop+'px')
 }
 function scroll(){
  mirror.scrollTop=lines.scrollTop=input.scrollTop;mirror.scrollLeft=input.scrollLeft;mark()
 }
 function highlight(){
  const text=input.value;
  lines.textContent=text.split('\n').map((_,i)=>i+1).join('\n')+'\n ';
  const tokens=/\/\/[^\n]*|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|\b(?:function|export|default|if|else|const|let|return|true|false|async|await|for|of|new)\b|\bactor\b|[\w$]+(?=\()|\b\d+(?:\.\d+)?\b/g;
  const frag=document.createDocumentFragment();
  let end=0;
  for(const match of text.matchAll(tokens)){
   const t=match[0];
   const type=t[0]==='/'?'note':/^['"]/.test(t)?'str':t==='actor'||/^\d/.test(t)?'arg':text[match.index+t.length]==='('?'fn':'key';
   frag.append(text.slice(end,match.index),deskElement('span',type,t));end=match.index+t.length
  }
  frag.append(text.slice(end)+'\n ');mirror.replaceChildren(frag);cursor();scroll()
 }
 input.oninput=()=>{highlight();state.textContent='已修改';change(input.value)};
 input.onkeyup=input.onclick=input.onselect=cursor;input.onscroll=scroll;
 input.onkeydown=e=>{
  e.stopPropagation();
  if(e.metaKey||e.ctrlKey){
   if(e.key==='Enter'){e.preventDefault();run()}
   if(e.code==='KeyF'){e.preventDefault();search()}
   if(e.code==='KeyS'&&save){e.preventDefault();if(!input.readOnly)save()}
  }
 };
 const closeCompletion=nerveComplete(input,context);
 nerveEditing(input,()=>[['查找',search],['装载',run],...(api.fileActions?.()||[])]);
 const api={root,input,load(name,folder,source,role=name){
  closeCompletion();finder.hidden=true;file.textContent=name;
  crumb.replaceChildren(lvIcon('folder'),folder,lvIcon('next'),deskElement('span','nvFile',name),lvIcon('next'),role==='poses.js'?'exports':'setup(actor)');
  input.value=source;input.setSelectionRange(0,0);input.scrollTop=input.scrollLeft=0;
  highlight();state.textContent='就绪'
 },status(text){state.textContent=text},active(on){
  halt.disabled=!on;lvTool(reload,'reset',on?'重新装载':'装载',on?'重新装载':'装载')
 }};
 return api
}
