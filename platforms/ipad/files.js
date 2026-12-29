"use strict";
(() => {
  const host = window.webkit?.messageHandlers?.padHost;
  const targets = new Set(["files","dir","sceneFile","vmdFile","vmdGuideFiles"]);
  document.addEventListener("click",e=>{
    if (!host || e.target.type !== "file" || !targets.has(e.target.id)) return;
    e.preventDefault();
    host.postMessage({op:"open",target:e.target.id});
  },true);

  function bytes(value) {
    const raw=atob(value), out=new Uint8Array(raw.length);
    for(let i=0;i<raw.length;i++)out[i]=raw.charCodeAt(i);
    return out;
  }
  function makeFile(parts,path,type="") {
    const name=path.split("/").pop();
    const f=new File(parts,name,{type});
    return Object.defineProperty(f,"webkitRelativePath",{value:path});
  }
  let target=null,files=[],parts=[];
  window.padFiles={
    begin(id){
      if(!targets.has(id))throw Error("无效的文件目标");
      target=$(id); files=[];parts=[];msg("正在读取文件…");
    },
    chunk(data){parts.push(bytes(data))},
    file(path){files.push(makeFile(parts,path));parts=[]},
    cancel(){files=[];parts=[];target=null;msg()},
    finish(){
      const input=target,batch=files;
      this.cancel();
      if(!batch.length)return;
      if(["dir","files"].includes(input.id)){choose(batch);return}
      const transfer=new DataTransfer();
      for(const f of batch)transfer.items.add(f);
      input.files=transfer.files;
      input.dispatchEvent(new Event("change",{bubbles:true}));
    }
  };
  // Only load the selected pack. Imported models keep their own editable profiles.
  function pack(i){
    return new Promise((resolve,reject)=>{
      const script=document.createElement("script");
      script.src="preset"+i+".js";
      script.onload=()=>{
        const data=window.padSource;
        delete window.padSource;script.remove();resolve(data);
      };
      script.onerror=()=>{script.remove();reject(Error("内置资源不可用"))};
      document.head.append(script);
    });
  }
  let reading=false;
  async function loadPreset(i,append=window.castScene.append) {
    if(reading||loading||window.studio?.busy||!pad.presets[i])return;
    reading=true;
    const {key,title}=pad.presets[i], index="pad.preset."+key;
    msg("正在准备内置角色…");
    try {
      const store=libraryStorage();
      let cards=[],cached;
      try{cards=await store.list();cached=localStorage.getItem(index)}catch{}
      if(cached&&cards.some(c=>c.id===cached))return await loadModel(cached,[],{append});
      const data=await pack(i);
      const list=[makeFile([bytes(data.pmx)],title.replace(/[\\/]/g,"_")+".pmx")];
      delete data.pmx;
      for(const [path,url] of Object.entries(data)){
        const [mime,base64]=url.split(";base64,");
        list.push(makeFile([bytes(base64)],path,mime.slice(5)));
      }
      let savedId;
      try{
        const {id,parts}=await librarySnapshot(list);
        if(!cards.some(c=>c.id===id)){
          await store.put({id,time:Date.now(),title,filename:list[0].name,format:"PMX",avatar:true},parts);
          await window.modelLibrary.refresh();
        }
        savedId=id;localStorage.setItem(index,id);
      }catch{
        if(!savedId)return await loadModel(list[0],list,{append});
      }
      return await loadModel(savedId,[],{append});
    } catch(e){
      msg("内置角色读取失败 · "+e.message,3500);
      if(window.verifyPad)throw e;
    } finally {reading=false}
  }
  pad.loadPreset=loadPreset;
  if(!pad.presets.length)return;
  const box=document.createElement("div");
  box.id="padPresets";
  box.innerHTML="<small>内置角色</small>";
  pad.presets.forEach(({title},i)=>{
    const button=document.createElement("button");
    button.textContent=title;button.onclick=()=>loadPreset(i);
    box.append(button);
  });
  $("imports").after(box);
})();
