"use strict";
function liverSettings(profile={}){
 const values={...jointPresets.natural,softness:80,spring:480,dragF:50,cloth:72,musclePower:100,autoRise:true};
 for(const key of Object.keys(values)){
  const x=profile.physics?.[key],input=$(key);
  if(key==='autoRise')values[key]=x!==false;
  else if(Number.isFinite(x))values[key]=clamp(x,+input.min,+input.max)
 }
 const stage=profile.physics?.driveStage;values.driveStage=Number.isInteger(stage)&&stage>=0&&stage<=5?stage:0;
 return values
}
function tuneDrive(r,v){
 Object.assign(r.drive,{armTrial:v.driveStage>=1,predictSteps:v.driveStage>=2,legTrial:v.driveStage>=3,coordinate:v.driveStage>=4,adaptive:v.driveStage>=5});
 r.drive.strength=v.musclePower/100;r.drive.autoRise=v.autoRise;
}
function tuneActor(r,v){
 r.tune(v);tuneDrive(r,v);
 Object.assign(r.surface.settings,{stiffness:v.spring,friction:v.dragF/100,cloth:v.cloth/100})
}
// Interpolate skin weights at the hit point, then combine bones of the same part.
function liverSurfaceBone(hit,data,byBone){
 if(!hit)return -1;
 const bones=new Map(),groups=new Map();
 for(const [corner,v] of hit.ids.entries())for(let k=0;k<4;k++){
  const j=v*16+k,id=data[j+8],weight=hit.w[corner]*data[j+12],group=byBone[id];
  if(!group||!(weight>0))continue;
  bones.set(id,(bones.get(id)||0)+weight);
  groups.set(group,(groups.get(group)||0)+weight)
 }
 let best=-1,total=0,local=0;
 for(const [id,weight] of bones){
  const sum=groups.get(byBone[id]);
  if(sum>total||(sum===total&&weight>local)){best=id;total=sum;local=weight}
 }
 return best
}
// Material face ranges are independent even when they use the same bones.
function liverRegions({mats,faces,data,bones}){
 const regions=new Map(),byMaterial=new Map(),byBone=bones.map(()=>new Set());
 mats.forEach((m,id)=>{
  if(!m.size||m.expressionLayer)return;
  const ids=new Set();
  for(let f=m.start;f<m.start+m.size;f++){
   const v=faces[f]*16;
   for(let k=0;k<4;k++)if(data[v+12+k]>0&&bones[data[v+8+k]])ids.add(data[v+8+k])
  }
  for(const i of ids)byBone[i].add(id);
  const region={id,title:m.label||m.english||'区域 '+(id+1),material:m,ids:[...ids]};
  regions.set(id,region);byMaterial.set(m,region)
 });
 return {regions,byBone,byMaterial}
}
function liverNamedParts(parts,bones){
 if(!Array.isArray(parts))return [];
 return parts.flatMap(part=>{
  if(typeof part?.name!=='string'||!part.name.trim()||!Array.isArray(part.ids))return [];
  const ids=[...new Set(part.ids.filter(id=>Number.isInteger(id)&&bones[id]))];
  return ids.length?[{name:part.name.trim(),ids}]:[]
 })
}
function liverFrame(points,w,h,height){
 const lo=[Infinity,Infinity,Infinity],hi=[-Infinity,-Infinity,-Infinity];
 for(const p of points)for(let i=0;i<3;i++){lo[i]=Math.min(lo[i],p[i]);hi[i]=Math.max(hi[i],p[i])}
 if(!lo.every(Number.isFinite)||!w||!h)return null;
 const target=lo.map((v,i)=>(v+hi[i])/2),radius=Math.hypot(...hi.map((v,i)=>v-target[i]));
 return {target,d:Math.max(.25,height*.15,radius*3.15*Math.max(1,h/w))}
}
function liverPreview(win,panel){
 const {startPart,finishPart,partEditor,draftChanged,startAccessory,exitDraft,finishDraft,deleteAccessoryButton,accessoryEditor,accessoryListPanel,navigate}=createLiverParts({
  get button(){return button},get choose(){return choose},
  get draft(){return draft},get inspect(){return inspect},
  get list(){return list},get meshSelection(){return meshSelection},
  get meshTab(){return meshTab},get partData(){return partData},
  get playing(){return playing},get record(){return record},
  get redraw(){return redraw},get renderParts(){return renderParts},
  get reveal(){return reveal},
  get run(){return run},
  get scope(){return scope},get search(){return search},
  get selected(){return selected},get session(){return session},
  get settings(){return settings},
  get showHint(){return showHint},
  get tab(){return tab},
  get updateCaption(){return updateCaption},
  set draft(value){draft=value},
  set redraw(value){redraw=value},
  set tab(value){
   if(tab===4&&value!==4){session.r.surface.setPreset('');view=session.prevView}
   tab=value
  },
  set scope(value){scope=value}
 });
 const {button,choose,select,reveal,renderParts,reflect,related,inspectMesh,previewExpression}=createLiverTree({
  get accessoryListPanel(){return accessoryListPanel},
  get activePart(){return activePart},get collapsed(){return collapsed},
  get deleteAccessoryButton(){return deleteAccessoryButton},
  get draft(){return draft},get inspect(){return inspect},
  get list(){return list},get meshSelection(){return meshSelection},
  get meshTab(){return meshTab},get record(){return record},
  get navigate(){return navigate},get panel(){return panel},
  get partData(){return partData},get redraw(){return redraw},
  get rows(){return rows},
  get scope(){return scope},get search(){return search},
  get selected(){return selected},get session(){return session},
  get settings(){return settings},get startAccessory(){return startAccessory},
  get tab(){return tab},get tabButtons(){return tabButtons},
  get updateCaption(){return updateCaption},
  set activePart(value){activePart=value},
  set scope(value){scope=value},
  set redraw(value){redraw=value},
  set partData(value){partData=value},
  set rows(value){rows=value}
 });
 const {inspect}=createLiverInspector({
  get accessoryEditor(){return accessoryEditor},
  get accessoryListPanel(){return accessoryListPanel},
  get activePart(){return activePart},
  get button(){return button},get choose(){return choose},
  get createBar(){return createBar},get demoBox(){return demoBox},
  get draft(){return draft},get historyUI(){return historyUI},
  get inspectMesh(){return inspectMesh},get meshTab(){return meshTab},
  get navigate(){return navigate},get panel(){return panel},
  get params(){return params},
  get partData(){return partData},
  get partEditor(){return partEditor},
  get play(){return play},get playing(){return playing},
  get rebind(){return rebind},
  get record(){return record},
  get redraw(){return redraw},
  get reflect(){return reflect},
  get related(){return related},
  get renderParts(){return renderParts},
  get scope(){return scope},get search(){return search},
  get select(){return select},
  get selected(){return selected},get session(){return session},
  get settings(){return settings},
  get startPart(){return startPart},
  get step(){return step},
  get tab(){return tab},get tabs(){return tabs},
  get win(){return win},
  set redraw(value){redraw=value},
  set activePart(value){activePart=value},
  set selected(value){selected=value},
  set scope(value){scope=value},
  set tab(value){tab=value}
 });
 const layout=win.querySelector('.lvBody'),tree=document.createElement('div'),viewport=document.createElement('div');
 tree.className='lvTree';viewport.className='lvViewport';
 tree.innerHTML='<strong>骨骼层级</strong><input type="search" placeholder="搜索骨骼" aria-label="搜索骨骼"><div class="lvList"></div>';
 viewport.innerHTML='<canvas id="lvGL"></canvas><canvas id="lvOverlay" tabindex="0" aria-label="角色预览"></canvas><div class="lvTransport"><button title="播放或暂停 · 空格">▶</button><button title="单步模拟">▷│</button><button title="重置姿态">↺</button><span></span></div>';
 layout.prepend(tree,viewport);
 const canvas=$('lvGL'),overlay=$('lvOverlay'),ctx=overlay.getContext('2d'),list=tree.lastElementChild;
 const [play,step,reset]=viewport.querySelectorAll('button'),status=viewport.querySelector('span');
 const fps=viewportFPS(viewport);
 const inspector=$('boneRoles').parentElement;
 inspector.open=true;
 const params=document.createElement('div');inspector.after(params);
 const controls={};
 for(const [name,items] of [['关节与驱动',['stiffness','friction','musclePower','autoRise']],['三段式限位',['freeRange','compliance','range']],['表面与衣物',['spring','dragF','cloth','softness']]]){
  const group=document.createElement('details');group.open=items[0]!=='spring';group.innerHTML='<summary>'+name+'</summary>';group.firstChild.prepend(lvIcon(items[0]==='spring'?'mesh':'physics'));params.append(group);
  const band=items.includes('range')?liverBand(group,()=>session.values):null;
  for(const key of items){
   const src=$(key),row=document.createElement('label'),input=src.cloneNode(false),out=document.createElement('output');
   input.id='lv-'+key;input.disabled=false;input.hidden=false;
   row.append(({musclePower:'驱动力度',autoRise:'自动起身'})[key]||src.getAttribute('aria-label'),out,input);group.append(row);controls[key]=input;
   input.oninput=()=>{
    const value=input.type==='checkbox'?input.checked:+input.value;
    session.values[key]=value;out.textContent=input.type==='checkbox'?'':value+(key==='spring'?' N/m':'%');
    band?.();tuneActor(session.r,session.values);redraw=true
   }
  }
 }
 let gpu,session,raf,redraw,playing,selected,rows,projected,view,grab,pointer,previous,accum,steps;
 const flags=[true,false];
 const density=document.createElement('select');density.className='lvDensity';density.setAttribute('aria-label','骨骼显示范围');
 density.add(new Option('简化骨架','simple'));density.add(new Option('全部骨骼','all'));
 density.onchange=()=>{showHint(null);redraw=true};viewport.append(density);
 function visibleBone(i){
  const g=partData.byBone[i];
  return selected.has(i)||density.value==='all'||tab===1||
   (g.family!=='手指'&&(!!session.r.active[i]||g.type==='链条'||g.type==='软体'||g.type==='待绑定'))
 }
 const historyBar=document.createElement('div');historyBar.className='lvHistory';
 historyBar.innerHTML='<button title="撤销 · ⌘Z">↶</button><button title="重做 · ⇧⌘Z">↷</button>';
 win.querySelector('.lvTools').before(historyBar);
 const [undo,redo]=historyBar.children;
 for(const [b,key] of [[undo,'undo'],[redo,'redo'],[step,'step'],[reset,'reset']])lvTool(b,key,b.title);
 const transport=play.parentNode;transport.prepend(reset);status.before(lvIcon('clock'));
 let history=[],cursor=0;
 function rebind(entries){
  const next=rebuildBinding(session.model,session.r,entries,session.images);
  const r=next.r;r.surface.settings.g=session.r.surface.settings.g;
  applyChainSettings(r,session.chainConfig);tuneActor(r,session.values);
  r.drive.enabled=$('autoDrive').checked;
  window.worldKernel?.dispose(session.r);window.worldKernel?.bind(next);
  gpu.upload(next.model,r,session.images);
  Object.assign(session,next,{manualParts:entries,surfaces:liverRegions(next.model)});run(false);steps=0;
  projected=[];redraw=true
 }
 let baseline='';
 const caption=win.querySelector('.lvTitle span');
 function snapshot(){
  const chainConfig={...session.chainConfig};
  if(!Object.keys(chainConfig.joints||{}).length)delete chainConfig.joints;
  return JSON.stringify({behavior:session.behavior,...meshVisibility(session.model.mats),favorites:session.favorites,faceBindings:session.faceBindings,title:$('assetTitle').value,accessories:session.accessories,namedParts:session.namedParts,manualParts:session.manualParts,chainConfig,custom:session.custom,values:session.values,active:$('autoDrive').checked})
 }
 function modified(){return !!session&&(snapshot()!==baseline||draftChanged())}
 function updateCaption(){
  const label=$('assetTitle').value.trim()||'未命名角色';
  caption.textContent=label;caption.title=label;win.classList.toggle('lvDirty',modified())
 }
 panel.addEventListener('input',()=>{if(session)updateCaption()});
 function record(){
  const entry=snapshot();
  updateCaption();
  if(history[cursor]===entry)return;
  history.splice(cursor+1);history.push(entry);
  if(history.length>60)history.shift();cursor=history.length-1;historyUI()
 }
 function historyUI(){undo.disabled=!!draft||cursor===0;redo.disabled=!!draft||cursor===history.length-1}
 function seek(index){
  if(draft||!history[index])return;
  const item=JSON.parse(history[cursor=index]);
  $('assetTitle').value=item.title;
  session.faceBindings=item.faceBindings;session.favorites=item.favorites;session.accessories=item.accessories;applyMeshVisibility(session.model.mats,item);session.namedParts=item.namedParts;activePart=null;
  if(JSON.stringify(item.manualParts)!==JSON.stringify(session.manualParts))rebind(item.manualParts);
  session.chainConfig=item.chainConfig;session.custom=item.custom;
  applyChainSettings(session.r,session.chainConfig);renderParts();
  if(scope&&![...selected].every(i=>partData.byBone[i]?.family===scope))scope=null;
  $('autoDrive').checked=session.r.drive.enabled=item.active;
  for(const [key,input] of Object.entries(controls)){
   if(input.type==='checkbox')input.checked=item.values[key];else input.value=item.values[key];
   input.oninput()
  }
  experiments.setStage(session.values.driveStage=item.values.driveStage);tuneActor(session.r,session.values);
  session.behavior=item.behavior;behavior.refresh();inspect();historyUI();updateCaption()
 }
 undo.onclick=()=>seek(cursor-1);redo.onclick=()=>seek(cursor+1);
 panel.addEventListener('change',e=>{
  if(e.target===$('autoDrive')||e.target===$('assetTitle')||Object.values(controls).includes(e.target))record()
 });
 const tabs=document.createElement('div');tabs.className='lvTabs';
 tree.firstElementChild.replaceWith(tabs);
 const search=tree.querySelector('input');search.placeholder='搜索部件或骨骼';
 const labels=['部件','骨骼','物理','网格','表情'],meshTab=3;
 const meshSelection=new Set(),collapsed=new Set();
 let draft=null,activePart=null;
 const addPart=button('＋ 添加部件',()=>startPart());addPart.id='lvAddPart';
 const addAccessory=button('＋ 添加配件',()=>startAccessory());
 addAccessory.id='lvAddAccessory';
 const createBar=document.createElement('div');createBar.className='lvCreate';
 lvTool(addPart,'plus','添加部件','部件');lvTool(addAccessory,'plus','添加配件','配件');
 createBar.append(addPart,addAccessory);tree.prepend(createBar);
 const searchBar=document.createElement('div');searchBar.className='lvSearch';search.before(searchBar);searchBar.append(lvIcon('search'),search);
 let tab=0,partData,scope=null;
 const tabButtons=labels.map((label,i)=>{
  const b=lvTool(document.createElement('button'),['part','bone','physics','mesh','expression'][i],label,label);tabs.append(b);
  b.onclick=()=>{if(tab===i)return;
   if(i===4){session.prevView=view;view={az:0,el:0,d:Math.max(.85,session.r.top.radius*6),target:session.r.top.p.slice()}}
   navigate(i,tab>=meshTab||i>=meshTab?[]:[...selected])};return b
 });
 const settings=document.createElement('div');settings.id='lvParts';
 inspector.replaceWith(settings);
 search.oninput=renderParts;
 const actions=document.createElement('div');actions.className='lvViewActions';
 const focus=button('聚焦',()=>frameView(false)),home=button('全身',()=>frameView(true));
 lvTool(focus,'focus','聚焦选区 · F');lvTool(home,'home','查看全身 · Home');
 const bar=document.createElement('div');bar.className='lvViewportBar';actions.append(density,focus,home);bar.append(actions);viewport.append(bar);
 const behavior=window.pad?.direct?{tick(){},reset(){},refresh(){},close(){}}:installLiverBehavior(win,tabs,{
  session:()=>session,record,dirty:updateCaption,time:()=>steps/120,playing:()=>playing,redraw(){redraw=true},
  camera:()=>view,renderer:()=>gpu,
  play(){if(!playing)run(true)},pause(){if(playing)run(false)}
 });
 function bonePoint(i){
  const [x,y,z]=session.model.bones[i].pos,m=session.r.surface.matrices,j=i*16;
  return [0,1,2].map(k=>m[j+k]*x+m[j+4+k]*y+m[j+8+k]*z+m[j+12+k])
 }
 function* framePoints(all){
  const {r,model}=session;
  if(all){for(const q of r.P)yield q.p;return}
  if(!meshSelection.size){for(const id of selected)yield bonePoint(id);return}
  const seen=new Uint8Array(model.nv);
  for(const id of meshSelection){
   const m=model.mats[id];
   for(let j=m.start;j<m.start+m.size;j++){
    const v=model.faces[j];if(seen[v])continue;seen[v]=1;yield r.surface.pt(v)
   }
  }
 }
 function frameView(all){
  const fit=liverFrame(framePoints(all),viewport.clientWidth,viewport.clientHeight,session.r.height);
  if(fit){Object.assign(view,fit);showHint(null);redraw=true;overlay.focus()}
 }
 function cameraFor(w,h){
  const {az,el,d,target}=view;
  const forwardV=[-Math.sin(az)*Math.cos(el),-Math.sin(el),-Math.cos(az)*Math.cos(el)];
  const rightV=[Math.cos(az),0,-Math.sin(az)],upV=cross(rightV,forwardV),eye=sub(target,mul(forwardV,d));
  return {forwardV,rightV,upV,eye,scaleV:[2.5*h/w,2.5],project(p){
   const v=sub(p,eye),z=dot(v,forwardV),f=h*1.25/Math.max(.01,z);
   return [w/2+dot(v,rightV)*f,h/2-dot(v,upV)*f,z,f]
  }}
 }
 let painted=false;
 function paint(){
  const w=viewport.clientWidth,h=viewport.clientHeight,dpr=Math.min(devicePixelRatio,2);
  if(!w||!h)return;
  for(const c of [canvas,overlay])if(c.width!==Math.round(w*dpr)||c.height!==Math.round(h*dpr)){c.width=Math.round(w*dpr);c.height=Math.round(h*dpr)}
  const c=view.cam=cameraFor(w,h),{model,r}=session;
  canvas.liverHighlight=tab===meshTab?{selected:new Set([...meshSelection].map(id=>model.mats[id])),hover:hover?.material}:null;
  gpu.draw(c,!canvas.hideGrid);ctx.setTransform(dpr,0,0,dpr,0,0);ctx.clearRect(0,0,w,h);ctx.lineCap='round';
  function line(a,b,color,width){
   if(!a||!b||Math.min(a[2],b[2])<.04)return;
   ctx.beginPath();ctx.moveTo(a[0],a[1]);ctx.lineTo(b[0]+.01,b[1]);ctx.strokeStyle=color;ctx.lineWidth=width;ctx.stroke()
  }
  density.hidden=!flags[0]||tab===1||tab>=meshTab;
  if(flags[1]&&tab!==4)for(const cap of r.capsules){
   const a=c.project(cap.a.p),b=c.project(cap.b.p),width=cap.r*(a[3]+b[3]);
   line(a,b,'#30afc777',width+2);line(a,b,'#aecedf66',width)
  }
  projected=model.bones.map((_,i)=>c.project(bonePoint(i)));
  focus.disabled=!selected.size&&!meshSelection.size;
  if(flags[0]&&tab<meshTab)for(const highlight of [false,true])projected.forEach((p,i)=>{
   if(selected.has(i)!==highlight||p[2]<.04||!visibleBone(i))return;
   const group=partData.byBone[i];
   const color=highlight?'#ff962f':hover===group?'#fff':tab===2?({'软体':'#31dd9a','链条':'#bc89ff','刚体关联':'#57a3ff','待绑定':'#ff6464'}[group.type]||'#b7c2ce'):'#86e3f2aa',parentId=model.bones[i].parent,parent=projected[parentId]&&visibleBone(parentId)?projected[parentId]:null;
   if(highlight&&!selected.has(model.bones[i].parent)){ctx.fillStyle=color;ctx.beginPath();ctx.arc(p[0],p[1],4,0,Math.PI*2);ctx.fill();return}
   line(parent,p,'#132a4166',highlight?6:3);line(parent,p,color,highlight?3:1);
   ctx.fillStyle=color;ctx.beginPath();ctx.arc(p[0],p[1],highlight?5:2,0,Math.PI*2);ctx.fill()
  });
  status.textContent=(steps/120).toFixed(2)+' s';status.title=model.bones.length+' 根骨骼';
  const sample=session.r.drive.armSample;
  const recoveryName=({rising:'起身中',fallen:'已倒地'})[session.r.drive.phase];
  if(recoveryName)status.textContent+=' · '+recoveryName;
  if(sample)status.textContent+=' · F '+Math.hypot(...sample.force).toFixed(1)+' · τ '+sample.torque.toFixed(2);
  const feet=session.r.drive.footing;
  if(feet?.pace&&session.r.drive.plan?.stage)status.textContent+=' · '+(session.r.drive.plan?.stage||feet.pace.name);
  else if(feet?.pace&&feet.count&&session.r.drive.armSample&&!session.r.drive.armSample.release)status.textContent+=' · 对抗';
  if(feet)status.title+=' · 左 / 右支撑估计 '+feet.left.toFixed(1)+' / '+feet.right.toFixed(1)+' · 落脚误差 '+(feet.error?.toFixed(3)??'—');
  if(session.r.drive.legs)status.title+=' · 垂直辅助降低 '+Math.round(session.r.drive.legs.relief*100)+'%';
  behavior.paint?.(ctx,c,w,h,status);painted=true;redraw=false
 }
 const previewGrip=activeGripResponse();
 let demo=null;
 const trial=button('抬腕演示',()=>{
  if(demo){run(false);return}
  const {r}=session,arm=r.limits.find(l=>!l.isLeg);
  if(!arm)return;
  reset.click();r.drive.enabled=true;demo=wristDemo(arm);run(true)
 });
 trial.id='lvWristDemo';trial.title='重置预览后站稳、抬腕、释放。仅在演示中临时启用主动驱动。';
 const experiments=liverDriveControls(previewGrip,trial),{demoBox,assist}=experiments;
 experiments.onStage((stage,enabled)=>{
  session.values.driveStage=stage;
  if(enabled)$('autoDrive').checked=session.r.drive.enabled=true;
  tuneActor(session.r,session.values);record()
 });
 function advance(n){
  const {r}=session,s=r.surface;
  for(let i=0;i<n;i++){
   behavior.tick();const grip=demo?demo():grab;
   if(grip===false){run(false);break}
   if(window.worldKernel)window.worldKernel.preview(r,grip,previewGrip,assist.checked);
   else{s.advance(1/120,true);previewGrip.step(r,1/120,s.settings.g,grip,assist.checked)}
   steps++
  }
  s.sync();s.floorContacts(n/120);s.display(true);redraw=true
 }
 function frame(t){
  if(!session)return;
  if(playing){
   accum+=Math.min(60,t-previous)*.12;
   const n=Math.floor(accum);accum-=n;if(n)advance(n)
  }
  previous=t;if(redraw)paint();
  fps.sample(painted);painted=false;
  if(pendingHover){
   const [x,y]=pendingHover,id=pickPart(x,y);showHint(tab===meshTab?session.surfaces.regions.get(id):partData.byBone[id],x,y)
  }
  raf=requestAnimationFrame(frame)
 }
 function run(on){
  previewGrip.reset();
  if(!on&&demo){demo=null;session.r.drive.enabled=$('autoDrive').checked}
  trial.textContent=demo?'停止演示':'抬腕演示';
  $('autoDrive').disabled=!!demo;
  showHint(null);playing=on;lvTool(play,on?'pause':'play',on?'暂停 · 空格':'播放 · 空格');play.setAttribute('aria-pressed',on);step.disabled=on;inspect();
  previous=performance.now();accum=0;grab=pointer=null;redraw=true;if(view?.cam)paint()
 }
 play.onclick=()=>run(!playing);step.onclick=()=>advance(1);
 reset.onclick=()=>{
  behavior.reset();run(false);steps=0;const {r}=session;r.reset();r.surface.reset();r.drive.enabled=$('autoDrive').checked;tuneActor(r,session.values);
  view={az:.15,el:.08,d:Math.max(2.9,r.height*1.65),target:[r.origin()[0],Math.max(.8,r.height*.5),r.origin()[2]]};paint()
 };
 $('autoDrive').onchange=()=>{session.r.drive.enabled=$('autoDrive').checked;redraw=true};
 const hint=document.createElement('span');hint.className='lvHint';hint.hidden=true;viewport.append(hint);
 let hover=null,pendingHover=null;
 function pickPart(x,y){
  if(tab===4)return -1;
  if(tab!==1){
   const c=view.cam,w=viewport.clientWidth,h=viewport.clientHeight;
   const dir=unit(add(c.forwardV,add(mul(c.rightV,(x-w/2)/(h*1.25)),mul(c.upV,(h/2-y)/(h*1.25)))));
   const hit=session.r.surface.pick(c.eye,dir);
   if(tab===meshTab)return session.surfaces.byMaterial.get(hit?.m)?.id??-1;
   if(hit)return liverSurfaceBone(hit,session.model.data,partData.byBone)
  }
  if(!flags[0])return -1;
  let index=-1,best=8,depth=Infinity;
  projected.forEach((p,i)=>{
   if(p[2]<.04||!visibleBone(i))return;
   const parent=session.model.bones[i].parent;
   const q=projected[parent]&&visibleBone(parent)&&(!selected.has(i)||selected.has(parent))?projected[parent]:p;
   const dx=q[0]-p[0],dy=q[1]-p[1];
   const t=clamp(((x-p[0])*dx+(y-p[1])*dy)/(dx*dx+dy*dy||1),0,.94);
   const d=Math.min(Math.hypot(x-p[0],y-p[1]),2+Math.hypot(x-p[0]-dx*t,y-p[1]-dy*t));
   if(d<best||(d===best&&p[2]<depth)){index=i;best=d;depth=p[2]}
  });
  return index
 }
 function showHint(g,x,y){
  pendingHover=null;
  if(hover!==g){hover=g;redraw=true}
  hint.hidden=!g;if(!g)return;
  hint.textContent=g.material?g.title+' · 区域 #'+(g.id+1):g.title+' · '+g.type+' · '+g.ids.length+' 根骨骼';
  hint.style.left=Math.max(0,Math.min(x+12,viewport.clientWidth-hint.offsetWidth))+'px';
  hint.style.top=Math.max(0,y-32)+'px'
 }
 overlay.onpointerleave=()=>showHint(null);
 overlay.oncontextmenu=e=>e.preventDefault();
 overlay.onpointerdown=e=>{
  if(!view.cam)return;
  const x=e.offsetX,y=e.offsetY,c=view.cam;
  showHint(null);overlay.setPointerCapture(e.pointerId);pointer={x,y,pan:e.button===1};
  if(e.button||demo)return;
  const index=pickPart(x,y);
  if(index>=0){select(index,e.shiftKey);if(!playing){pointer=null;return}}
  else if(!draft&&!playing&&!e.shiftKey)choose([]);
  if(playing){
   let best=28;
   for(const a of session.r.P){
    const [u,v,z,f]=c.project(a.p),distance=Math.hypot(x-u,y-v);
    if(z>.04&&distance<best){best=distance;grab={a,target:a.p.slice()};pointer.f=f}
   }
  }
 };
 overlay.onpointermove=e=>{
  if(!pointer){
   if(session&&!playing&&view.cam)pendingHover=[e.offsetX,e.offsetY];
   return
  }
  const x=e.offsetX,y=e.offsetY,dx=x-pointer.x,dy=y-pointer.y;pointer.x=x;pointer.y=y;
  if(grab||pointer.pan){
   const c=view.cam,delta=mul(sub(mul(c.rightV,dx),mul(c.upV,dy)),1/(pointer.f||viewport.clientHeight*1.25/view.d));
   if(grab)grab.target=add(grab.target,delta);else view.target=sub(view.target,delta)
  }else{view.az-=dx*.008;view.el=clamp(view.el+dy*.008,-1.5,1.5)}
  redraw=true
 };
 overlay.onlostpointercapture=overlay.onpointercancel=()=>{grab=pointer=null};
 overlay.onwheel=e=>{e.preventDefault();view.d=clamp(view.d*Math.exp(e.deltaY*.001),.25,30);redraw=true};
 new ResizeObserver(()=>redraw=true).observe(viewport);
 win.addEventListener('keydown',e=>{
  if((e.metaKey||e.ctrlKey)&&e.code==='KeyZ'&&!e.target.matches('input:not([type=range]):not([type=checkbox])')){
   e.preventDefault();(e.shiftKey?redo:undo).click()
  }
  if(!e.metaKey&&!e.ctrlKey&&!e.altKey&&!e.target.matches('input,select,textarea')&&['KeyF','Home'].includes(e.code)){
   e.preventDefault();frameView(e.code==='Home')
  }
  if(e.code==='Space'&&!e.target.matches('input,select,button,summary')){e.preventDefault();play.click()}
  e.stopPropagation()
 });
 function inspection(){
  if(!session||!win.open||$('saveEdit').disabled)return null;
  const {model,r,expression,intensity}=session,behaviorPage=win.classList.contains('lvBehavior');
  return {actor:{model,r,title:$('assetTitle').value},time:steps/120,running:playing,canvas,
   tab:behaviorPage?'行为':labels[tab],
   expression:tab===4&&expression?.key?{id:expression.id,intensity:r.surface.presetName?intensity:0}:null,
   draw(){redraw=true;gpu.draw(cameraFor(canvas.width,canvas.height),!canvas.hideGrid,true)},
   setExpression(id,value){
    if(behaviorPage||draft||demo||pointer||grab||win.querySelector(':active'))throw Error('请先结束行为调试、编辑或手动操作');
    return previewExpression(id,value)
   }}
 }
 return {canvas,flags,modified,finishDraft,inspection,portrait(){try{return gpu.portrait(session.r)}catch{return null}},refresh(){redraw=true},open(a,roles,parts){
  fps.reset();painted=false;demo=null;assist.checked=false;
  gpu??=renderer(canvas);
  const model={...a.model,bones:a.model.bones.map(b=>({...b})),data:a.model.data.slice(),mats:a.model.mats.map(m=>({...m,color:m.color.slice()}))};
  const r=rig(model,true);r.scale=a.r.scale;r.surface=hybridSurface(model,r,a.args[2]);
  r.surface.settings.g=a.r.noGravity?0:+$('grav').value;
  gpu.upload(model,r,a.args[2]);selected=new Set();meshSelection.clear();
  draft=null;activePart=null;session={r,model,format:window.pad?.direct?'':workFormat(a),library:liverRules.resources(a.r.assetId),grants:liverRules.permissions(a.r.assetId),behavior:liverRules.normalize(a.profile.behavior),
   faceBindings:Array.isArray(a.profile.faceBindings)?a.profile.faceBindings.slice(0,24):[],favorites:Array.isArray(a.profile.favorites)?a.profile.favorites.filter(k=>model.presets?.has(k)):[],namedParts:liverNamedParts(a.profile.namedParts,model.bones),accessories:accessoryList(model.mats,parts,a.profile.accessoryGroups),surfaces:liverRegions(model),roles,images:a.args[2],manualParts:model.manualParts||[],values:liverSettings(a.profile),custom:structuredClone(a.profile.customGroups||{}),chainConfig:structuredClone(a.profile.chainConfig||{})};
  window.worldKernel?.bind({r,model});experiments.setStage(session.values.driveStage);
  applyChainSettings(r,session.chainConfig);
  for(const [key,input] of Object.entries(controls)){
   if(input.type==='checkbox')input.checked=session.values[key];else input.value=session.values[key];input.oninput()
  }
  history=[];cursor=0;baseline=snapshot();record();tab=0;search.value="";scope=null;renderParts();reset.click();choose([]);overlay.focus();raf=requestAnimationFrame(frame);
  return session
 },close(){behavior.close();draft=null;canvas.liverHighlight=null;showHint(null);cancelAnimationFrame(raf);if(session){window.worldKernel?.dispose(session.r);gpu.remove(session.r)}session=pointer=grab=rows=projected=null;list.replaceChildren()}}
}
