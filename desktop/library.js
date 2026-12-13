"use strict";
// Only read small card records when opening Q. Raw files live in a second
// store so browsing the library never decodes a model or all its textures.
function libraryStorage(){
 let opening;
 function open(){
  if(!opening)opening=new Promise((resolve,reject)=>{
   const req=indexedDB.open('pmx-studio-models',1);
   req.onupgradeneeded=()=>{
    req.result.createObjectStore('cards');
    req.result.createObjectStore('files')
   };
   req.onsuccess=()=>{
    const db=req.result;
    db.onversionchange=()=>{db.close();opening=null};
    resolve(db)
   };
   req.onerror=()=>reject(req.error)
  });
  return opening
 }
 async function run(stores,fn){
  const db=await open();
  return new Promise((resolve,reject)=>{
   const tx=db.transaction(stores,stores.length===1?'readonly':'readwrite');
   let request;
   tx.oncomplete=()=>resolve(request?.result);
   tx.onabort=()=>reject(tx.error||Error('模型库写入中断'));
   try{request=fn(...stores.map(name=>tx.objectStore(name)))}
   catch(e){tx.abort();reject(e)}
  })
 }
 return {
  list:()=>run(['cards'],cards=>cards.getAll()),
  read:id=>run(['files'],files=>files.get(id)),
  put:(card,parts)=>run(['cards','files'],(cards,files)=>{
   files.put(parts,card.id);cards.put(card,card.id)
  }),
  remove:id=>run(['cards','files'],(cards,files)=>{cards.delete(id);files.delete(id)})
 }
}
async function librarySnapshot(files){
 const parts=[],hashes=[];
 for(const f of files){
  // Copy the bytes. A browser File from a folder can still depend on
  // its original path after a structured clone.
  const bytes=await f.arrayBuffer();
  parts.push({name:f.name,path:f.webkitRelativePath||f.name,type:f.type,bytes});
  const hash=await crypto.subtle.digest('SHA-256',bytes);
  hashes.push(Array.from(new Uint8Array(hash),n=>n.toString(16).padStart(2,'0')).join(''))
 }
 // A different texture set on the same geometry is a distinct skin.
 const [model,...maps]=hashes;
 return {id:files[0].name.split('.').pop().toLowerCase()+':'+model+':'+maps.join(':'),parts}
}
function mountLibrary(cast,imports){
 const store=libraryStorage(),temporary=new Map();
 const root=document.createElement('div');root.id='modelLibrary';
 root.innerHTML='<div class="shelfHead"><strong>我的模型</strong><span></span><button type="button" id="pixelView">像素</button><button type="button" id="editModels">管理</button></div>'+
  '<div id="modelCards"></div><div class="shelfNote" role="status"></div>';
 cast.querySelector('#sceneTools').after(root,imports);
 const grid=$('modelCards'),pixel=$('pixelView'),edit=$('editModels');
 const count=root.querySelector('.shelfHead span'),note=root.querySelector('.shelfNote');
 let cards=[],editing=false,armed=null,pixelated=false,pending=0,revision=0,unavailable=false;
 try{pixelated=localStorage.getItem('pmx-studio-pixel')==='1'}catch{}
 function status(){
  count.textContent=cards.length||'';
  note.textContent=pending?'正在保存到本机…':unavailable?'浏览器未开放本地存储，模型仅本次可用':
   temporary.size?'本地存储不足或不可用，标有「临时」的模型仅本次可用':
   editing?'移除只清理浏览器副本，原文件和场景不变':
   cards.length?'已保存在当前浏览器，点击卡片放入场景':'导入后自动保存在当前浏览器，下次直接点选'
 }
 function render(){
  pixel.setAttribute('aria-pressed',pixelated);edit.textContent=editing?'完成':'管理';
  edit.hidden=pixel.hidden=!cards.length;
  root.classList.toggle('editing',editing);root.classList.toggle('pixel',pixelated);
  grid.replaceChildren();
  for(const card of cards){
   const b=document.createElement('button'),art=document.createElement('span'),name=document.createElement('span');
   b.type='button';b.className='modelCard';art.className='modelArt';name.className='modelCaption';
   const avatar=['PMX','VRM'].includes(card.format);
   art.classList.toggle('prop',!avatar);
   const src=pixelated?card.pixel:card.photo;
   if(src){
    const img=new Image();img.alt='';img.src=src;img.loading='lazy';art.append(img)
   }
   const mark=document.createElement('span');mark.className='modelType';
   const path=avatar?'M3 1h6v1h1v5H9v1H3V7H2V2h1zM2 9h8v1h1v2H1v-2h1z':'M5 0h2v1h2v1h2v2H9V3H7V2H5v1H3v1H1V2h2V1h2zM1 5h2v1h2v5H3v-1H1zm10 0H9v1H7v5h2v-1h2z';
   mark.innerHTML='<svg viewBox="0 0 12 12" aria-hidden="true"><path d="'+path+'"/></svg>';
   mark.append(temporary.has(card.id)?'临时':card.format);art.append(mark);
   const confirm=armed===card.id;
   name.textContent=confirm?'确认移除':card.title;
   b.title=(editing?'移出模型库 · ':'放入场景 · ')+card.filename;
   b.setAttribute('aria-label',(confirm?'确认移除 ':editing?'移除 ':'放入 ')+card.title);
   b.classList.toggle('armed',confirm);
   b.onclick=async()=>{
    if(!editing){if(!loading)await loadModel(card.id);return}
    if(!confirm){armed=card.id;render();grid.children[cards.indexOf(card)]?.focus({preventScroll:true});return}
    b.disabled=true;
    try{
     if(!temporary.delete(card.id))await store.remove(card.id);
     armed=null;await refresh()
    }catch{b.disabled=false;msg('无法从模型库移除，请重试',3500)}
   };
   b.append(art,name);grid.append(b)
  }
  status()
 }
 function finishEditing(){
  if(editing){editing=false;armed=null;render()}
 }
 edit.onclick=()=>{editing=!editing;armed=null;render()};
 pixel.onclick=()=>{
  pixelated=!pixelated;
  try{localStorage.setItem('pmx-studio-pixel',pixelated?'1':'0')}catch{}
  render()
 };
 async function refresh(){
  const token=++revision;
  let saved=[];
  try{saved=await store.list();unavailable=false}catch{unavailable=true}
  if(token!==revision)return;
  cards=saved.filter(c=>!temporary.has(c.id)).concat([...temporary.values()].map(e=>e.card));
  cards.sort((a,b)=>b.time-a.time);
  if(!cards.length)editing=false;
  render()
 }
 async function remember(file,dependencies,r){
  finishEditing();
  const files=[file,...new Set(dependencies)];
  const card={time:Date.now(),filename:file.name,title:file.name.replace(/\.[^.]+$/,'')||file.name,
   format:file.name.split('.').pop().toUpperCase()};
  try{Object.assign(card,gpu.portrait(r))}catch{/* Keep the format icon on devices without readback. */}
  pending++;status();
  try{
   const {id,parts}=await librarySnapshot(files);
   card.id=id;
   await store.put(card,parts);
   temporary.delete(id)
  }catch{
   card.id??='session-'+(++revision);
   temporary.set(card.id,{card,files})
  }finally{
   pending--;await refresh()
  }
 }
 async function retrieve(id){
  const local=temporary.get(id);
  if(local)return local.files;
  const parts=await store.read(id);
  if(!parts?.length){refresh();throw Error('本地副本已被移除，请重新导入')}
  return parts.map(({bytes,name,path,type})=>{
   const f=new File([bytes],name,{type});f.libraryPath=path;return f
  })
 }
 render();refresh();
 return {remember,retrieve,refresh,finishEditing}
}
