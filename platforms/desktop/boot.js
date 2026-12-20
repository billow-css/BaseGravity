'use strict';
(async()=>{
 const base=window.BGBundle;
 const native=window.webkit?.messageHandlers?.baseGravity;
 const call=async(op,asset=null)=>{
  if(native)return native.postMessage({op,asset});
  if(window.__TAURI__)return window.__TAURI__.core.invoke(op,{asset});
  throw Error('请在桌面应用中检查更新')
 };
 const save=BGUpdates.store();
 let launch;
 try{
  launch=await Promise.race([BGUpdates.launch(base,save),
   new Promise((_,no)=>setTimeout(()=>no(Error('缓存超时')),2500))])
 }catch{launch={installed:base,cache:{},offline:true}}
 const {installed}=launch;
 const failures=[];
 const onError=e=>failures.push(e.message);
 window.addEventListener('error',onError);
 try{
  const page=new DOMParser().parseFromString(installed.html,'text/html');
  for(const el of page.querySelectorAll('style'))document.head.append(el.cloneNode(true));
  const css=document.createElement('link');css.rel='stylesheet';css.href='desktop.css';document.head.append(css);
  document.body.replaceChildren();
  for(const el of page.querySelectorAll('script')){
   if(el.src)throw Error('工作台包含外部脚本');
   const script=document.createElement('script');script.textContent=el.textContent;document.body.append(script);
   script.remove()
  }
  if(!window.studio||!window.worldKernel||typeof gpu==='undefined'||!gpu||failures.length)
   throw Error(failures[0]||'请检查 WebGL 2 和 WebAssembly 支持');
  window.BGDesktop=window.mountDesktop({base,launch,save,call,native});
  await new Promise(ok=>setTimeout(ok,250));
  if(failures.length)throw Error(failures[0]);
  if(launch.confirm)await launch.confirm();
  window.BGDesktop.ready();
 }catch(error){
  if(launch.trial){location.reload();return}
  if(launch.cache.current){
   try{await save({})}catch{}
   if(!sessionStorage.getItem('bg.recovery')){
    sessionStorage.setItem('bg.recovery','1');location.reload();return
   }
  }
  const report=document.createElement('div');report.id='starting';
  report.textContent='BaseGravity 启动失败 · '+error.message;
  document.body.className='';document.body.replaceChildren(report);
  console.error(error)
 }finally{window.removeEventListener('error',onError)}
})();
