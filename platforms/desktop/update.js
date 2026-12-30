'use strict';
(() => {
 const encoder=new TextEncoder();
 const version=/^\d+\.\d+\.\d+$/;
 const installers=new Map([
  ['macOS-arm64.dmg','macos'],['Windows-x64-Setup.exe','windows'],['Fedora-x86_64.rpm','fedora'],
  ['macOS-arm64.zip','macos'],['Windows-x64.zip','windows']
 ]);
 function newer(a,b){
  if(!version.test(a)||!version.test(b))throw Error('无效的桌面版本号');
  const left=a.split('.').map(Number),right=b.split('.').map(Number);
  for(let i=0;i<3;i++)if(left[i]!==right[i])return left[i]>right[i];
  return false
 }
 // Atom lacks the prerelease flag and asset sizes. Only recognize our explicit tag convention.
 function fromFeed(xml){
  const doc=new DOMParser().parseFromString(xml,'application/xml');
  if(doc.documentElement.localName!=='feed')throw Error('无效订阅源');
  const releases=[];
  for(const entry of doc.querySelectorAll('entry')){
   const tag=entry.querySelector('link')?.getAttribute('href')?.split('/').pop()||'';
   const match=/^(?:workspace-b(\d+)|desktop-v(\d+\.\d+\.\d+))(-preview)?$/.exec(tag);
   if(!match)continue;
   const html=entry.querySelector('content')?.textContent||'';
   const listed=new Set(html.match(/[\w.-]+/g));
   const files=match[1]?['BaseGravity-Workspace-b'+match[1]+'.bgupdate']:
    [...installers.keys()].map(file=>'BaseGravity-Desktop-'+match[2]+'-'+file).filter(f=>listed.has(f));
   const body=html.replace(/<[^>]+>/g,'').replaceAll('&amp;','&').replaceAll('&gt;','>').replaceAll('&lt;','<');
   releases.push({tag_name:tag,name:entry.querySelector('title')?.textContent,prerelease:!!match[3],body,
    assets:files.map(name=>({name,state:'uploaded',fromFeed:true}))})
  }
  return releases
 }
 // Ignore kernel-only releases, portable ZIPs and lab pages.
 function find(releases,installed,channel){
  let workspace=null,shell=null;
  for(const release of releases){
   if(release.draft||(release.prerelease&&channel!=='preview'))continue;
   for(const asset of release.assets||[]){
    if(asset.state!=='uploaded'||!(/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,100}$/).test(release.tag_name||''))continue;
    const match=/^BaseGravity-Workspace-b(\d+)\.bgupdate$/.exec(asset.name);
    const native=/^BaseGravity-Desktop-(\d+\.\d+\.\d+)-([\w.-]+)$/.exec(asset.name);
    const entry={path:release.tag_name+'/'+asset.name,notes:(release.body||'').slice(0,5000),size:asset.size,
     channel:release.prerelease?'preview':'stable',title:release.name||release.tag_name};
    if(match&&+match[1]>(workspace?.build||installed.build)&&(asset.fromFeed||asset.size>0&&asset.size<=8388608))
     workspace={...entry,build:+match[1]};
    if(native&&installers.has(native[2])&&installers.get(native[2])===installed.platform&&newer(native[1],shell?.desktop||installed.desktop))
     shell={...entry,desktop:native[1]}
   }
  }
  return shell||workspace
 }
 async function verify(raw,base,expected){
  const {data,signature}=JSON.parse(raw);
  const key=await crypto.subtle.importKey('jwk',base.publicKey,{name:'ECDSA',namedCurve:'P-256'},false,['verify']);
  const bytes=Uint8Array.from(atob(signature),c=>c.charCodeAt(0));
  if(!await crypto.subtle.verify({name:'ECDSA',hash:'SHA-256'},key,bytes,encoder.encode(data)))
   throw Error('更新签名无效，已保留当前版本');
  const p=JSON.parse(data);
  if(p.schema!==1||!Number.isSafeInteger(p.build)||p.build<=base.build||!['stable','preview'].includes(p.channel)||
    typeof p.kernel!=='string'||!p.html?.startsWith('<!doctype html>')||typeof p.changes!=='string'||
    (expected&&(p.build!==expected.build||p.channel!==expected.channel)))throw Error('工作台版本或通道不匹配');
  if(newer(p.minShell,base.desktop))throw Error('请先在发布页升级桌面程序');
  return p
 }
 function store(){
  const opened=new Promise((resolve,reject)=>{
   const req=indexedDB.open('BaseGravity.Desktop',1);
   req.onupgradeneeded=()=>req.result.createObjectStore('versions');
   req.onsuccess=()=>resolve(req.result);
   req.onerror=req.onblocked=()=>reject(Error('无法打开更新缓存'))
  });
  return async function save(data){
   const db=await opened;
   return new Promise((resolve,reject)=>{
    const tx=db.transaction('versions',data?'readwrite':'readonly');
    const table=tx.objectStore('versions');
    const req=data?table.put(data,'workspace'):table.get('workspace');
    tx.oncomplete=()=>resolve(data||req.result||{});
    tx.onabort=()=>reject(tx.error||Error('无法写入更新缓存'))
   })
  }
 }
 // Consume a pending update first. A crash before confirmation boots the last good version.
 async function launch(base,save){
  const cache=await save();
  const read=raw=>raw?verify(raw,base):base;
  let active;
  try{active=await read(cache.current)}
  catch{delete cache.current;delete cache.previous;active=base;await save(cache)}
  const target=cache.pending;
  if(target!==undefined){
   delete cache.pending;
   await save(cache);
   try{
    const next=await read(target);
    return {installed:{...base,...next},cache,trial:true,confirm:async()=>{
     const state={previous:cache.current||null,current:target};
     await save(state);Object.assign(cache,state)
    }}
   }catch{/* A newer shell or a damaged cache invalidates the staged update. */}
  }
  return {installed:{...base,...active},cache,trial:false}
 }
 const api={fromFeed,find,verify,store,launch,newer};
 if(typeof module==='object'&&module.exports)module.exports=api;
 else window.BGUpdates=api
})();
