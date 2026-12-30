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
 async function run(stores,fn,write=false){
  const db=await open();
  return new Promise((resolve,reject)=>{
   const tx=db.transaction(stores,write||stores.length>1?'readwrite':'readonly');
   let request;
   tx.oncomplete=()=>resolve(request?.result);
   tx.onabort=()=>reject(tx.error||Error('资产库写入中断'));
   try{request=fn(...stores.map(name=>tx.objectStore(name)))}
   catch(e){tx.abort();reject(e)}
  })
 }
 return {
  list:()=>run(['cards'],cards=>cards.getAll()),
  read:id=>run(['files'],files=>files.get(id)),
  put:(card,parts)=>run(['cards','files'],(cards,files)=>{
   const previous=cards.get(card.id);
   previous.onsuccess=()=>{
    if(previous.result?.choice)card.choice=previous.result.choice;
    files.put(parts,card.id);cards.put(card,card.id)
   }
  }),
  preview:(id,changes)=>run(['cards'],cards=>{
   const req=cards.get(id);
   req.onsuccess=()=>{if(req.result)cards.put({...req.result,...changes},id)}
  },true),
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
// Quantize the isolated portrait, with separate votes for the crown,
// centre of the face and accents. Never sample the scene behind it.
function spritePalette(rgba,n,legacy=false){
 const bins=new Map(),white=[255,255,255],dark=[19,25,45];
 const mix=(a,b,t)=>a.map((x,i)=>Math.round(x+(b[i]-x)*t));
 const light=c=>c[0]*.21+c[1]*.72+c[2]*.07;
 const dist=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1],a[2]-b[2]);
 for(let y=0;y<n*.84;y+=2)for(let x=0;x<n;x+=2){
  const j=4*(y*n+x),r=rgba[j],g=rgba[j+1],b=rgba[j+2];
  if(rgba[j+3]<64||legacy&&Math.hypot(r-222,g-230,b-250)<23)continue;
  const key=((r>>5)<<6)|((g>>5)<<3)|(b>>5);
  let bin=bins.get(key);
  if(!bin){bin={rgb:[0,0,0],weight:0,crown:0,face:0};bins.set(key,bin)}
  bin.rgb[0]+=r;bin.rgb[1]+=g;bin.rgb[2]+=b;bin.weight++;
  if(y<n*.41||Math.abs(x/n-.5)>.25)bin.crown++;
  if(y>=n*.4&&y<n*.7&&Math.abs(x/n-.5)<.19)bin.face++
 }
 const colors=[...bins.values()];
 for(const bin of colors){
  bin.rgb=bin.rgb.map(v=>Math.round(v/bin.weight));
  bin.chroma=Math.max(...bin.rgb)-Math.min(...bin.rgb)
 }
 function best(score,fallback){
  let max=0,chosen=fallback;
  for(const b of colors){const s=score(b);if(s>max){max=s;chosen=b.rgb}}
  return chosen
 }
 const main=best(b=>(b.weight+3*b.crown)*(1+b.chroma/190),[89,107,194]);
 const face=best(b=>b.face*(light(b.rgb)<40 ? .25 : 1),mix(main,white,.45));
 const accent=best(b=>b.chroma*Math.sqrt(b.weight)*Math.min(1,dist(main,b.rgb)/85),main);
 const ink=mix(main,dark,.78);
 return {main,face,accent,ink,muzzle:mix(face,white,.65),shade:mix(main,ink,.34),shine:mix(main,white,.38),
  eye:light(face)>128?ink:white,back:mix(main,white,.84)}
}
function spriteKind(model){
 const names=[...model.bones,...model.mats].map(o=>o.label+' '+(o.english||'')).join(' ');
 return /horn|ツノ|角飾|paws?|肉球|尻尾|(?:^|[_. ])tail|獣耳|猫耳|兽耳|animalear|catear/i.test(names)?'beast':'human'
}
function pixelHeads(rgba,n,legacy=false){
 const palette=spritePalette(rgba,n,legacy);
 return {human:pixelHead(palette,false),beast:pixelHead(palette,true)}
}
function pixelHead(p,beast){
 const c=document.createElement('canvas');c.width=c.height=20;
 const g=c.getContext('2d');
 const box=(k,x,y,w,h)=>{g.fillStyle='rgb('+p[k].join(',')+')';g.fillRect(x,y,w,h)};
 const pair=(k,x,y,w,h)=>{box(k,x,y,w,h);box(k,20-x-w,y,w,h)};
 box('back',0,0,20,20);
 // Stepped silhouette and two-pixel eyes echo the original roster icons.
 box('shade',5,5,10,11);box('shade',4,6,12,9);box('shade',3,7,14,6);
 box('main',4,6,12,7);box('main',5,5,10,9);box('main',6,4,8,11);
 if(beast){
  pair('shade',2,2,2,6);pair('main',3,2,1,6);pair('main',4,3,1,5);
  pair('main',5,4,1,4);pair('accent',3,4,1,2);pair('shine',4,5,1,2);
  pair('main',2,10,3,3);pair('shade',3,13,2,1);
  box('face',5,9,10,4);box('face',6,12,8,2);box('face',7,14,6,1);
  box('shine',8,4,2,2);box('shine',9,6,2,1);
  pair('eye',6,9,2,2);box('muzzle',7,12,6,2);box('muzzle',8,11,4,4);
  box('ink',9,11,2,2);pair('ink',8,13,1,1)
 }else{
  box('main',7,3,6,2);box('main',11,2,2,2);
  pair('shade',3,12,2,3);pair('main',4,9,1,5);
  box('face',5,9,10,4);box('face',6,12,8,2);box('face',7,14,6,1);
  box('face',10,7,3,3);box('face',6,8,2,2);
  box('main',8,8,1,2);box('accent',13,6,2,1);
  box('shine',6,5,3,1);box('shine',5,6,1,1);
  pair('eye',6,10,2,2);pair('accent',5,12,2,1);box('ink',9,13,2,1)
 }
 return c.toDataURL()
}

function mountLibrary(cast,imports){
 const store=libraryStorage(),temporary=new Map();
 const root=document.createElement('div');root.id='modelLibrary';
 root.innerHTML='<div class="shelfHead"><strong>本地资产</strong><span></span><button type="button" id="pixelView">像素</button><button type="button" id="editModels">管理</button></div>'+
  '<label class="assetSearch"><input type="search" id="assetSearch" placeholder="搜索名称或格式" aria-label="搜索资产名称或格式"></label><div id="modelCards"></div><div class="shelfNote" role="status"></div>';
 const search=root.querySelector('input');search.before(lvIcon('search'));
 search.oninput=()=>{armed=null;render()};
 cast.querySelector('#sceneTools').after(root,imports);
 const grid=$('modelCards'),pixel=$('pixelView'),edit=$('editModels');
 const count=root.querySelector('.shelfHead span'),note=root.querySelector('.shelfNote');
 let cards=[],editing=false,armed=null,pixelated=true,pending=0,revision=0,unavailable=false;
 try{pixelated=localStorage.getItem('pmx-studio-pixel-heads')!=='0'}catch{}
 function status(){
  const filtering=search.value.trim()!=='';
  count.textContent=filtering?grid.childElementCount+' / '+cards.length:cards.length||'';
  note.textContent=pending?'正在保存到本机…':filtering&&!grid.childElementCount?'未找到匹配的资产':unavailable?'浏览器未开放本地存储，模型仅本次可用':
   cards.some(c=>temporary.has(c.id))?'本地存储不足或不可用，标有「临时」的模型仅本次可用':
   editing?'选择头像样式，连续点击同一张卡片可从资产库移除':
   cards.length?'已保存在当前浏览器，点击卡片放入场景':'首次导入角色后，在 Liver 中保存'
 }
 function render(){
  pixel.setAttribute('aria-pressed',pixelated);edit.textContent=editing?'完成':'管理';
  edit.hidden=pixel.hidden=!cards.length;
  root.classList.toggle('editing',editing);root.classList.toggle('pixel',pixelated);
  const query=search.value.trim().toLowerCase();
  search.parentElement.hidden=!cards.length&&!query;
  grid.replaceChildren();
  for(const card of cards){
   if(query&&![card.title,card.filename,card.format].some(value=>value?.toLowerCase().includes(query)))continue;
   const b=document.createElement('button'),art=document.createElement('span'),name=document.createElement('span');
   b.type='button';b.className='modelCard';art.className='modelArt';name.className='modelCaption';
   const avatar=card.avatar??['PMX','VRM'].includes(card.format);
   art.classList.toggle('prop',!avatar);
   const selected=card.choice||card.kind||'human';
   const src=pixelated?(card.heads?.[selected]||card.pixel):card.photo;
   // Previously saved portraits can be upgraded without reopening files.
   if(avatar&&!card.heads&&card.photo)upgrade(card,art);
   if(src){
    const img=new Image();img.alt='';img.src=src;img.loading='lazy';art.append(img)
   }
   const mark=document.createElement('span');mark.className='modelType';
   const path=avatar?'M3 1h6v1h1v5H9v1H3V7H2V2h1zM2 9h8v1h1v2H1v-2h1z':'M5 0h2v1h2v1h2v2H9V3H7V2H5v1H3v1H1V2h2V1h2zM1 5h2v1h2v5H3v-1H1zm10 0H9v1H7v5h2v-1h2z';
   mark.innerHTML='<svg viewBox="0 0 12 12" aria-hidden="true"><path d="'+path+'"/></svg>';
   mark.append(temporary.has(card.id)?'临时':card.format);art.append(mark);
   const confirm=armed===card.id;
   name.textContent=confirm?'确认移除':card.title;
   b.title=(editing?'移出资产库 · ':'放入场景 · ')+card.filename;
   b.setAttribute('aria-label',(confirm?'确认移除 ':editing?'移除 ':'放入 ')+card.title);
   b.classList.toggle('armed',confirm);
   b.onclick=async()=>{
    if(!editing){if(!loading)await loadModel(card.id,[],{append:true});return}
    if(!confirm){armed=card.id;render();grid.querySelector('.armed')?.focus({preventScroll:true});return}
    b.disabled=true;
    try{
     if(!temporary.delete(card.id))await store.remove(card.id);
     armed=null;await refresh()
    }catch{b.disabled=false;msg('无法从资产库移除，请重试',3500)}
   };
   b.append(art,name);
   if(avatar&&!editing){
    b.draggable=true;
    b.ondragstart=e=>{e.dataTransfer.setData('application/x-basegravity',card.id);e.dataTransfer.effectAllowed='copy';msg('以被动模式放置',2000)};
    const liver=document.createElement('button');liver.className='liverEdit';liver.title='在 Liver 编辑';liver.setAttribute('aria-label','编辑 '+card.title);
    liver.innerHTML='<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M4 16 16 4l4 4L8 20H4zM13 7l4 4"/></svg>';
    liver.onclick=()=>{if(!loading)loadModel(card.id,[],{edit:true})};
    const tile=document.createElement('div');tile.className='headTile';tile.append(b,liver);grid.append(tile);continue
   }
   if(!editing||!avatar){grid.append(b);continue}
   const tile=document.createElement('div'),choices=document.createElement('div');
   tile.className='headTile';choices.className='headChoice';
   choices.setAttribute('role','group');choices.setAttribute('aria-label',card.title+'的像素头像');
   for(const [kind,caption] of [['human','人'],['beast','兽']]){
    const option=document.createElement('button');option.type='button';option.textContent=caption;
    option.title=caption==='人'?'人形头像':'兽形头像';
    option.setAttribute('aria-pressed',kind===selected);
    option.onclick=async()=>{
     armed=null;card.choice=kind;
     if(!pixelated)setPixel(true);
     render();
     try{if(!temporary.has(card.id))await store.preview(card.id,{choice:kind})}
     catch{msg('头像偏好仅本次有效',2500)}
    };
    choices.append(option)
   }
   tile.append(b,choices);grid.append(tile)
  }
  status()
 }
 async function upgrade(card,art){
  try{
   const img=new Image();img.src=card.photo;await img.decode();
   const c=document.createElement('canvas');c.width=c.height=96;
   const g=c.getContext('2d');g.drawImage(img,0,0,96,96);
   const heads=pixelHeads(g.getImageData(0,0,96,96).data,96,true);
   const changes={heads,style:1,avatar:true};Object.assign(card,changes);
   if(pixelated&&art.querySelector('img'))art.querySelector('img').src=heads[card.choice||'human'];
   if(!temporary.has(card.id))await store.preview(card.id,changes)
  }catch{/* The next placement can regenerate a damaged preview. */}
 }
 async function updatePreview(id,r){
  const card=cards.find(c=>c.id===id);
  if(!card||card.style===3&&card.avatar===!!r.top)return;
  try{
   const preview=gpu.portrait(r);
   if(!preview)return;
   Object.assign(card,preview);
   if(!temporary.has(id))await store.preview(id,preview);
   render()
  }catch{/* Preview failure must not interrupt placement. */}
 }
 function finishEditing(){
  if(editing){editing=false;armed=null;render()}
 }
 edit.onclick=()=>{editing=!editing;armed=null;render()};
 function setPixel(enabled){
  pixelated=enabled;
  try{localStorage.setItem('pmx-studio-pixel-heads',pixelated?'1':'0')}catch{}
 }
 pixel.onclick=()=>{setPixel(!pixelated);render()};
 async function refresh(){
  const token=++revision;
  let saved=[];
  try{saved=await store.list();unavailable=false}catch{unavailable=true}
  if(token!==revision)return;
  cards=saved.filter(c=>!temporary.has(c.id)).concat([...temporary.values()].map(e=>e.card));
  cards=cards.filter(c=>!c.draft);cards.sort((a,b)=>b.time-a.time);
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
   const existing=(await store.list()).find(c=>c.id===id);
   if(existing)return existing;
   if(r.drive){card.draft=true;temporary.set(id,{card,files,parts});return card}
   await store.put(card,parts);
   temporary.delete(id)
  }catch{
   card.id??='session-'+(++revision);
   temporary.set(card.id,{card,files})
  }finally{
   pending--;await refresh()
  }
  return card
 }
 async function card(id){
  const result=temporary.get(id)?.card||(await store.list()).find(c=>c.id===id);
  if(!result)throw Error('资产库中找不到该模型');
  return result
 }
 async function saveProfile(id,changes,copy=false){
  const old=await card(id),draft=temporary.get(id);
  const next={...old,...changes,draft:false,time:Date.now()};
  if(copy)next.id='copy-'+crypto.randomUUID();
  if(copy||draft){
   const parts=draft?.parts||(draft?(await librarySnapshot(draft.files)).parts:await store.read(id));
   if(!parts)throw Error('缺少模型文件');
   await store.put(next,parts)
  }else await store.preview(id,changes);
  temporary.delete(next.id);await refresh();return next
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
 return {discard(id){if(temporary.get(id)?.card.draft)temporary.delete(id)},card,saveProfile,remember,retrieve,refresh,finishEditing,updatePreview}
}
