'use strict';
// Keep all control ownership per rig. Imported motion files are local to an editor.
function nerveLibrary(log,changed,dual=false){
 let files=new Map();
 const modes={live:'当前场景',desk:'桌面',vault:'跳马',bar:'单杠',small:'抓取球',large:'抱球',
  platform:'高台',wall:'墙面',...(dual?{hand:'双人牵手',partner:'双人拥抱'}:{})};
 const select=deskChoice(modes,()=>changed(snapshot()));
 function snapshot(){return {mode:select.value,assets:[...files]}}
 select.setAttribute('aria-label','运行环境');select.title='运行环境 · 双人模式同时控制当前角色和另一名角色';
 const open=deskButton('run','导入 VMD / FBX 动作',()=>{
  const target=files,input=document.createElement('input');input.type='file';input.accept='.vmd,.fbx';input.multiple=true;
  input.onchange=async()=>{
   try{
    for(const file of input.files){
     if(!/\.(fbx|vmd)$/i.test(file.name)||file.size>64*1024*1024)throw Error('请选择 64 MB 以内的 VMD 或 FBX');
     const alias={'Unarmed Run Forward.fbx':'run.fbx','Unarmed Jump Running.fbx':'jump.fbx','Sprinting Forward Roll.fbx':'roll.fbx'}[file.name];
     const data=new Uint8Array(await file.arrayBuffer());
     if(files!==target)return;
     files.set(file.name,data);if(alias)files.set(alias,data);
     log('动作库',alias?file.name+' → '+alias:file.name)
    }
    changed(snapshot());update()
   }catch(e){log('错误',e.message)}
  };input.click()
 },true);
 function update(){open.title='导入 VMD / FBX 动作'+(files.size?' · '+[...files.keys()].join('、'):'')}
 return {open,select,names:()=>[...new Set(['reach.vmd',...files.keys()])],
  restore({mode,assets}={}){files=new Map(assets);select.value=Object.hasOwn(modes,mode)?mode:'live';update()},
  bind:(a,scene,renderer)=>({a,scene,renderer,...snapshot()})}
}

function nerveBinding({a,scene,renderer,mode='live',assets=[]},stop,log){
 const actors=[a],dual=mode==='hand'||mode==='partner';
 if(dual){
  const peers=scene?.actors.filter(b=>b!==a&&!b.r.statue)||[];
  if(peers.length!==1)throw Error('双人模式需要同场两名可控角色');
  actors.push(peers[0])
 }
 const valid=()=>actors.every(b=>(!scene||scene.actors.includes(b))&&!b.r.pose.fixed.size&&!b.r.statue&&
  !b.r.action.clip&&!b.r.extensions.anchorMotion&&!b.r.extensions.bake);
 const props=[];
 if(scene&&mode==='live'){
  for(const p of scene.props)props.push({positions:p.surface.base,indices:p.model.faces});
  const base=scene.platform?.model;
  if(base)props.push({positions:Float32Array.from({length:base.nv*3},(_,j)=>base.data[Math.floor(j/3)*16+j%3]),indices:base.faces})
 }
 const snapshots=actors.map(({r})=>r.snapshot());
 const specs=actors.map(({r,model},i)=>{
  const {bones,data,nv,faces,mats,jaw,corners,upper,presets,expressionCatalog,manualParts}=model;
  const {points,frames}=snapshots[i];
  return {points,frames,channels:nerveMotion.available(actors[i]),model:{bones,data,nv,faces,mats,jaw,corners,upper,presets,expressionCatalog,manualParts,textures:[],nerveScale:r.scale}}
 });
 const faces=actors.map(b=>nerveMotion.face(b));
 const owner={stop,log},scenery=nerveScenery(renderer);
 let started=false,label='';
 function detach(){
  scenery.clear();
  for(const {r} of actors)if(r.extensions.nerveOwner===owner){
   delete r.extensions.nerveOwner;delete r.extensions.nerveState;delete r.extensions.nerveFace;
   scene?.pool?.invalidate(r);r.wake()
  }
  started=false;label=''
 }
 function check(){
  if(!valid())throw Error('脚本已让出控制权，请先结束外部动作、冻结或手动控制')
 }
 function input(initial=false){
  if(mode!=='live')return;
  const probes=[];
  for(const other of scene?.actors||[]){
   if(other===a)continue;
   const {r}=other,samples=[];
   for(const {a:u,b:v,r:radius} of r.capsules){
    for(const t of [0,.5,1])samples.push({a:{p:u.p},b:{p:v.p},t,radius})
   }
   probes.push({r:{ball:!!r.ball},position:r.origin(),samples})
  }
  if(started||initial)return {probes};
  const {points,frames}=a.r.snapshot();
  return {probes,pose:{points,frames}}
 }
 function frame({poses,scene:boxes,item}){
  check();
  if(poses?.length!==actors.length)throw Error('运行时角色数不一致');
  for(const [i,p] of poses.entries()){
   const {r}=actors[i],s=snapshots[i],face=faces[i];
   if(s.points.length!==p.points.length||s.frames.length!==p.frames.length||s.fingers.length!==p.fingers.length||
    !p.points.every(v=>v.slice(0,6).every(Number.isFinite))||!p.frames.every(v=>v.every(Number.isFinite)))
    throw Error('运行时骨架输出无效');
   if(!started)scene?.pool?.invalidate(r);
   r.extensions.nerveOwner=owner;
   r.restore({turn:s.turn,turnSpeed:s.turnSpeed,points:p.points,frames:p.frames,fingers:p.fingers,
    drive:{enabled:p.enabled,phase:p.phase}});
   if(p.face){face.active=true;Object.assign(face.weights,p.face);r.extensions.nerveFace=face}
   else if(r.extensions.nerveFace===face)delete r.extensions.nerveFace;
   const modes={walking:'行走',balance:'主动平衡',passive:'被动布偶',waking:'起身',waiting:'等待'};
   const name=p.layers.map(l=>l.id).join(' + ')||p.cue||p.motion||p.operation||modes[p.mode]||p.mode;
   const occupied=new Set(p.occupied);
   if(p.mode==='walking')occupied.add(2);
   r.extensions.nerveState={label:name,layers:p.layers,mode:p.mode,phase:p.phase,owner:p.owner,occupied};
   if(!i&&label!==name){label=name;log('接管',name)}
   r.surface.sync();r.wake()
  }
  started=true;scenery.draw(boxes,item)
 }
 return {data:{actors:specs,mode,assets,props,input:input(true)},input,detach,frame,check,get active(){return started}}
}

// Temporary scene references belong only to the current run, never to the asset.
function nerveScenery(renderer){
 let stage=[],ball;
 function clear(){
  for(const obj of stage)renderer?.remove(obj);
  stage=[];if(ball)renderer?.remove(ball);ball=null
 }
 function draw(boxes,item){
  if(!renderer)return;
  if(boxes){
   clear();
   for(const [x,y,z,w,h,d] of boxes){
    if(![x,y,z,w,h,d].every(Number.isFinite)||w<=0||h<=0||d<=0)continue;
    const block=makePlinth(0,0),m=block.model.data;
    for(let k=0;k<m.length;k+=16){
     m[k]=x+w*m[k]/1.36;m[k+1]=y+h*(m[k+1]/.52-.5);m[k+2]=z+d*m[k+2]/.8
    }
    stage.push(block);renderer.upload(block.model,block,[],true)
   }
  }
  if(item){
   if(!ball){
    const {model,sim}=makeBall();
    for(let i=0;i<model.data.length;i+=16)for(let j=0;j<3;j++)model.data[i+j]=(model.data[i+j]-sim.top.p[j])*item[3]/.64;
    ball=makePlinth(0,0);ball.model=model;ball.surface.out=new Float32Array(model.nv*4);
    renderer.upload(model,ball,[],true)
   }
   ball.surface.matrices.set(item.slice(0,3),12);ball.surface.poseVersion++
  }
 }
 return {clear,draw}
}

function nerveToolbar(library){
 const bar=deskElement('div','nvRuntime');
 bar.append(deskElement('span','','运行环境'),library.select,library.open);
 return bar
}
