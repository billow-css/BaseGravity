'use strict';
// Plain textarea editing keeps the native undo stack, clipboard and IME.
function nerveInsert(el,value,start=el.selectionStart,end=el.selectionEnd){
 if(el.readOnly)return false;
 if(el.maxLength>0&&el.value.length-end+start+value.length>el.maxLength)return false;
 el.focus({preventScroll:true});el.setSelectionRange(start,end);
 if(!document.execCommand?.(value?'insertText':'delete',false,value)){
  el.setRangeText(value,start,end,'end');
  el.dispatchEvent(new Event('input',{bubbles:true}))
 }
 return true
}
function nerveIndent(el,e){
 if(el.readOnly||e.isComposing||e.altKey||e.ctrlKey||e.metaKey)return;
 const s=el.value,a=el.selectionStart,b=el.selectionEnd;
 const first=s.slice(0,a).lastIndexOf('\n')+1,prefix=s.slice(first,a),ws=prefix.match(/^[\t ]*/)[0];
 const unit='  ';
 if(e.key==='Enter'&&!e.shiftKey){
  e.preventDefault();e.stopImmediatePropagation();
  const open=/[({[]\s*$/.test(prefix),inner='\n'+ws+(open?unit:'');
  const close=open&&/^[\]})]/.test(s.slice(b));
  if(nerveInsert(el,inner+(close?'\n'+ws:''))&&close)el.setSelectionRange(a+inner.length,a+inner.length);
  return
 }
 if(e.key==='Backspace'&&a===b&&prefix===ws&&ws.endsWith(unit)){
  e.preventDefault();nerveInsert(el,'',a-unit.length,a);return
 }
 if(e.key!=='Tab')return;
 e.preventDefault();e.stopImmediatePropagation();
 if(a===b&&!e.shiftKey){nerveInsert(el,unit);return}
 const stop=b>a&&s[b-1]==='\n'?b-1:b,next=s.indexOf('\n',stop),end=next<0?s.length:next;
 const lines=s.slice(first,end).split('\n');
 const indented=lines.map(l=>e.shiftKey?l.replace(/^(?:\t| {1,2})/,''):unit+l);
 if(indented.join('\n')===lines.join('\n'))return;
 if(!nerveInsert(el,indented.join('\n'),first,end))return;
 const lo=Math.max(first,a+indented[0].length-lines[0].length);
 el.setSelectionRange(lo,Math.max(lo,b+indented.join('\n').length-(end-first)))
}

function nerveMenu(e,actions){
 e.preventDefault();e.stopPropagation();
 nerveMenu.close?.();nerveMenu.close=close;
 const menu=document.createElement('div');menu.className='nvContext';menu.setAttribute('role','menu');
 for(const [label,fn] of actions){
  if(!fn)continue;
  const b=document.createElement('button');b.type='button';b.textContent=label;b.setAttribute('role','menuitem');
  if(label.startsWith('删除'))b.dataset.remove='';
  b.onmousedown=ev=>ev.preventDefault();
  b.onclick=()=>{close();fn()};menu.append(b)
 }
 function close(){menu.remove();abort.abort();nerveMenu.close=null}
 const abort=new AbortController(),opts={signal:abort.signal,capture:true};
 const parent=e.currentTarget?.closest?.('dialog[open]')||document.body;
 parent.append(menu);
 if(parent!==document.body)parent.addEventListener('close',close,opts);
 const rect=e.currentTarget?.getBoundingClientRect();
 menu.style.left=Math.max(4,Math.min(e.clientX||rect?.left||4,innerWidth-menu.offsetWidth-6))+'px';
 menu.style.top=Math.max(4,Math.min(e.clientY||rect?.bottom||4,innerHeight-menu.offsetHeight-6))+'px';
 document.addEventListener('pointerdown',evt=>{if(!menu.contains(evt.target))close()},opts);
 document.addEventListener('keydown',evt=>{if(evt.key==='Escape'){evt.preventDefault();evt.stopImmediatePropagation();close()}},opts);
 window.addEventListener('blur',close,opts)
}
function nerveEditing(input,actions=()=>[]){
 input.addEventListener('keydown',e=>nerveIndent(input,e),true);
 input.addEventListener('contextmenu',e=>{
  const exec=cmd=>()=>{input.focus();document.execCommand(cmd)};
  nerveMenu(e,[['撤销',exec('undo')],['重做',exec('redo')],['剪切',exec('cut')],['复制',exec('copy')],
   ['粘贴',async()=>{
    const start=input.selectionStart,end=input.selectionEnd;
    try{nerveInsert(input,await navigator.clipboard.readText(),start,end)}
    catch{input.focus();input.setSelectionRange(start,end);input.title='请按 ⌘V 或 Ctrl+V 粘贴';
     const status=input.closest('.nvEditor')?.querySelector('.nvFoot span');
     if(status)status.textContent=input.title}
   }],['全选',()=>{input.focus();input.select()}],...actions()])
 })
}
function nerveName(raw){
 let name=raw.trim().normalize('NFC');
 if(!name||/[\\/:*?"<>|\x00-\x1f]/.test(name)||/^\.+$/.test(name))return '';
 if(!/\.m?js$/i.test(name))name+='.js';
 return name.length<=64&& !/^\.m?js$/i.test(name)?name:''
}
function nerveAsk(title,original,exists,done){
 const modal=deskElement('dialog','nvDialog'),form=deskElement('form'),input=deskElement('input'),
  error=deskElement('small'),cancel=deskButton(null,'取消',()=>modal.close()),ok=deskButton(null,'确定');
 ok.type='submit';input.value=original;input.maxLength=64;input.setAttribute('aria-label','脚本文件名');
 input.autocomplete='off';error.setAttribute('role','alert');
 form.append(deskElement('strong','',title),input,error,cancel,ok);modal.append(form);document.body.append(modal);
 modal.addEventListener('keydown',e=>e.stopPropagation());
 modal.onclose=()=>modal.remove();
 form.onsubmit=e=>{
  e.preventDefault();
  const name=nerveName(input.value);
  if(!name||exists(name)){
   error.textContent=name?'同名脚本已存在':'请填写有效文件名，含扩展名不超过 64 个字符';
   input.focus();return
  }
  modal.close();done(name)
 };
 modal.showModal();input.focus();input.setSelectionRange(0,original.replace(/\.m?js$/i,'').length)
}
function nerveFileMenu(editor,actions){
 const top=editor.root.querySelector('.nvTop'),name=top.querySelector('.nvFile');
 const btn=deskButton('more','脚本操作',e=>nerveMenu(e,actions()),true);
 name.title='双击或按 F2 重命名';name.ondblclick=()=>actions().find(([k])=>k==='重命名')?.[1]?.();
 top.oncontextmenu=e=>nerveMenu(e,actions());
 editor.root.addEventListener('keydown',e=>{
  if(e.key==='F2'){e.preventDefault();e.stopPropagation();name.ondblclick()}
 },true);
 top.children[1].after(btn);editor.fileActions=actions
}
if(typeof document!=='undefined')document.addEventListener('contextmenu',e=>{
 if(e.target.closest?.('.nvEditor,.wkAssets,#liverWindow,.nvContext,.nvDialog,#program .editor'))e.preventDefault()
},true);
