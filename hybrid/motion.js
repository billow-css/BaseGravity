"use strict";
// VMD 0002 bone block. Convert MMD's left-handed frame to the model
// coordinates used by parsePMX. The clip contains no executable data.
function readVMDBones(buffer,pmx=false){
 const d=new DataView(buffer),decoder=new TextDecoder('shift_jis');
 const text=(i,n)=>decoder.decode(new Uint8Array(buffer,i,n)).split('\0')[0].normalize('NFKC').trim();
 if(d.byteLength<54||text(0,30)!=='Vocaloid Motion Data 0002')throw Error('需要 VMD 2 动作文件');
 const count=d.getUint32(50,true);
 if(count>800000||count*111+54>d.byteLength)throw Error('VMD 骨骼数据不完整或过大');
 const tracks=new Map(),names=new Set(['全ての親','センター','グルーブ','上半身','上半身2','下半身','首','頭']);
 for(const side of ['左','右'])for(const name of ['肩','腕','ひじ','手首','足','ひざ','足首','足IK'])names.add(side+name);
 for(const side of ['左','右']){
  for(const name of ['腕捩','手捩','肩P'])names.add(side+name);
  names.add(side+'親指0');
  for(const name of ['親指','人指','中指','薬指','小指'])for(let j=1;j<=3;j++)names.add(side+name+j)
 }
 if(pmx){
  for(const name of ['腰','上半身3'])names.add(name);
  for(const s of ['左','右'])for(const k of ['足IK親','つま先IK','足D','ひざD','足首D','足先EX','肩C'])names.add(s+k)
 }
 const canonical=name=>name.replace('捻','捩').replace('膝','ひざ').replace('肘','ひじ').replace(/ik(?=親?$)/i,'IK');
 let end=0;
 for(let i=0,p=54;i<count;i++,p+=111){
  const name=canonical(text(p,15));
  if(!names.has(name))continue;
  const frame=d.getUint32(p+15,true);
  const f=k=>d.getFloat32(p+19+4*k,true);
  const v=[f(0),f(1),-f(2)],q=[-f(3),-f(4),f(5),f(6)],norm=Math.hypot(...q);
  if(frame>1080000||!v.every(x=>Number.isFinite(x)&&Math.abs(x)<100000)||!Number.isFinite(norm)||norm<1e-7)
   throw Error('VMD 包含无效关键帧');
  const curve=new Uint8Array(buffer,p+47,16).slice();
  if(!tracks.has(name))tracks.set(name,[]);
  tracks.get(name).push({frame,v,q:q.map(x=>x/norm),curve});
  end=Math.max(end,frame)
 }
 if(!tracks.size)throw Error('没有可识别的人形骨骼轨道');
 for(const keys of tracks.values())keys.sort((a,b)=>a.frame-b.frame);
 // Optional VMD display/IK keys follow the four fixed-size blocks.
 const toggles=new Map();
 function switches(){
  let p=54+count*111;
  const uint=()=>{const n=d.getUint32(p,true);p+=4;return n};
  for(const stride of [23,61,28,9]){
   if(p+4>d.byteLength)return;
   const n=uint();p+=stride*n
  }
  if(p+4>d.byteLength)return;
  const n=uint();if(n>800000)return;
  for(let i=0;i<n&&p+9<=d.byteLength;i++){
   const frame=uint();p++;
   const size=uint();if(p+size*21>d.byteLength)return;
   for(let j=0;j<size;j++,p+=21){
    const name=canonical(text(p,20));
    if(!/^[左右](足|つま先)IK$/.test(name))continue;
    if(!toggles.has(name))toggles.set(name,[]);
    toggles.get(name).push({frame,on:!!d.getUint8(p+20)})
   }
  }
 }
 if(pmx){switches();for(const keys of toggles.values())keys.sort((a,b)=>a.frame-b.frame)}
 function after(keys,frame){
  let l=0,h=keys.length;
  while(l<h){const m=(l+h)>>1;if(keys[m].frame<=frame)l=m+1;else h=m}
  return l
 }
 function ease(c,i,r){
  // VMD interleaves X/Y/Z/rotation across each row: x1, y1, x2, y2.
  const x1=c[i]/127,y1=c[i+4]/127,x2=c[i+8]/127,y2=c[i+12]/127;
  if(x1===y1&&x2===y2||r<=0||r>=1)return r;
  const cubic=(a,b,t)=>3*(1-t)*t*((1-t)*a+t*b)+t*t*t;
  let lo=0,hi=1;
  for(let k=0;k<12;k++){const t=(lo+hi)/2;if(cubic(x1,x2,t)<r)lo=t;else hi=t}
  return Math.max(0,Math.min(1,cubic(y1,y2,(lo+hi)/2)))
 }
 function sample(seconds){
  const frame=seconds*30,result={};
  if(toggles.size){
   result.ikEnabled={};
   for(const [name,list] of toggles)result.ikEnabled[name]=list[after(list,frame+1e-8)-1]?.on??true
  }
  for(const [key,keys] of tracks){
   const l=after(keys,frame);
   if(!l||l===keys.length){result[key]=keys[l?l-1:0];continue}
   const a=keys[l-1],b=keys[l],r=(frame-a.frame)/(b.frame-a.frame);
   const v=a.v.map((x,i)=>x+(b.v[i]-x)*ease(b.curve,i,r));
   const t=ease(b.curve,3,r);
   const dot=a.q.reduce((s,x,i)=>s+x*b.q[i],0),sign=dot<0?-1:1;
   const angle=Math.acos(Math.min(1,Math.abs(dot)));
   const weight=u=>angle<1e-6?u:Math.sin(angle*u)/Math.sin(angle);
   const q=a.q.map((x,i)=>weight(1-t)*x+sign*weight(t)*b.q[i]);
   result[key]={v,q}
  }
  return result
 }
 const fullBody=['全ての親','センター','グルーブ','腰','下半身','上半身'].some(k=>tracks.has(k))&&
  ['左','右'].every(s=>['足','足D','足IK','足IK親'].some(k=>tracks.has(s+k)));
 return {sample,fullBody,duration:end/30,channels:tracks.size,time:0,playing:true,loop:true,weight:.8}
}
function mountMotionPanel(){
 const by=id=>document.getElementById(id);
 const file=by('vmdFile'),load=by('vmdLoad'),play=by('vmdPlay'),clear=by('vmdClear');
 if(!file)return ()=>{};
 const guideFiles=by('vmdGuideFiles'),addGuide=by('vmdAddGuide'),resetGuide=by('vmdResetGuide');
 let pending=null,request=0;
 const toggle=by('vmdAdapt');
 if(toggle)toggle.onchange=()=>sim?.action?.clip?.layer?.toggle(toggle.checked);
 function pick(input){
  request++;pending={r:sim,clip:sim?.action?.clip};input.value='';input.click()
 }
 async function accept(files,target,edit=false){
  if(!files.length||!target)return;
  pending=null;
  const {r,clip:prior}=target,ticket=++request;
  const valid=()=>ticket===request&&r===sim&&r.action.clip===prior;
  if(!r?.action||r.statue||!valid()||(edit&&!prior?.layer))return;
  try{
   const one=ext=>{
    const list=Array.from(files).filter(f=>f.name.toLowerCase().endsWith(ext));
    if(list.length>1)throw Error('每次只能选择一份 '+ext+' 文件');
    return list[0]
   };
   const f=one('.vmd'),source=one('.pmx'),annotations=one('.json');
   if(!edit&&!f)throw Error('请选择 VMD 动作文件');
   if(edit&&!source&&!annotations)throw Error('请选择源 PMX 或标注 JSON');
   if(f?.size>100*1024*1024||annotations?.size>1024*1024)throw Error('动作限 100 MB，标注限 1 MB');
   const guide=edit?{...prior.guide}:{};
   if(annotations){
    guide.annotations=await annotations.arrayBuffer();
    guide.annotationsName=annotations.name
   }
   if(source){guide.source=await source.arrayBuffer();guide.sourceName=source.name}
   if(edit){
    if(valid())prior.layer.setGuide(guide);
    return
   }
   const bytes=await f.arrayBuffer();
   if(!valid())return;
   const clip=readVMDBones(bytes,true);
   window.castScene?.pool?.invalidate(r);
   window.motionCompatibility?.dispose(r);
   clip.name=f.name;clip.anchor=r.origin().slice();clip.guide=guide;
   clip.monitor=!!by('clipTransport');
   r.action.clip=clip;r.action.fade=0;r.drive.enabled=true;
   window.motionCompatibility?.attach(r,clip,bytes,true,!!window.worldKernel?.using(r));
   mode(true);driveUI();msg('动作已载入 · '+clip.channels+' 条骨骼轨道',2000)
  }catch(e){if(ticket===request&&sim===r)msg(e.message,3800)}
 }
 if(load)load.onclick=()=>pick(file);
 file.onchange=()=>accept(file.files,pending);
 if(addGuide&&guideFiles){
  addGuide.onclick=()=>pick(guideFiles);
  guideFiles.onchange=()=>accept(guideFiles.files,pending,true)
 }
 if(resetGuide)resetGuide.onclick=()=>{
  request++;pending=null;sim?.action?.clip?.layer?.setGuide(null)
 };
 if(play)play.onclick=()=>{
  const a=sim.action,c=a.clip;if(!c)return;
  if(c.time>=c.duration)c.time=0;
  c.playing=!c.playing;
  if(c.playing)sim.drive.enabled=true;
  dirty=true;driveUI()
 };
 if(clear)clear.onclick=()=>{
  request++;pending=null;window.motionCompatibility?.dispose(sim);
  sim.action.clip=null;sim.action.fade=0;dirty=true
 };
 function seek(t){
  const c=sim?.action?.clip;if(!c)return;
  c.time=Math.min(c.duration,Math.max(0,t));c.playing=false;
  if(c.layer)c.layer.waiting=false;
  dirty=true
 }
 const slider=by('vmdTime');
 slider.seek=seek;
 slider.oninput=e=>seek(Number(e.target.value));
 slider.onkeydown=e=>{
  const c=sim?.action?.clip;if(!c||!['ArrowLeft','ArrowRight'].includes(e.key))return;
  e.stopPropagation();e.preventDefault();
  const rate=e.shiftKey?120:30;
  seek((Math.round(c.time*rate)+(e.key==='ArrowLeft'?-1:1))/rate)
 };
 by('vmdWeight').oninput=e=>sim.action.clip.weight=+e.target.value/100;
 by('vmdLoop').onchange=e=>sim.action.clip.loop=e.target.checked;
 for(const key of ['gaze','response'])by(key).onchange=e=>{if(sim?.action)sim.action[key]=e.target.checked};
 const label=(el,v)=>{if(el&&el.textContent!==v)el.textContent=v};
 return ()=>{
  const a=sim?.action,c=a?.clip;
  if(load)load.disabled=!a||sim.statue;
  for(const key of ['gaze','response']){
   const el=by(key);el.disabled=!a;el.checked=!!a?.[key]
  }
  const options=by('vmdOptions');
  if(options.hidden===!!c)options.hidden=!c;
  const transport=by('clipTransport');
  transport?.refreshClip(c);
  if(!c)return;
  const layer=c.layer,p=layer?.path,status=by('vmdStatus');
  if(toggle){toggle.disabled=!layer;toggle.checked=!!layer?.enabled}
  const names=[c.guide?.sourceName,c.guide?.annotationsName].filter(Boolean);
  label(by('vmdGuideNames'),names.join(' · '));
  if(resetGuide)resetGuide.disabled=!names.length;
  if(addGuide)addGuide.disabled=!layer;
  if(status){
   const w=window.worldKernel,native=w?.using(sim);
   const fallback=native?'原动作':'实时避让';
   const text=layer?.error?(p?'沿用原轨迹':fallback)+' · '+layer.error:!layer?.enabled?fallback:
    layer.job||!p?(layer.waiting?'准备中':'实时适配')+' · '+layer.progress:
    (layer.cache?'缓存':'已适配')+' · '+p.corrected+' 个修正点';
   const engine=native?w.waitReason(sim)||(layer?.waiting?'准备动作':w.status(sim)?.motion?'主动驱动':'等待驱动'):
    sim.drive?.enabled?'兼容驱动':'被动';
   label(status,engine+' · '+text);
   const hint=p&&layer.enabled?'约 60 Hz 规划，实际姿态受碰撞与外力影响。':'';
   const detail=hint+(p?.events&&layer.enabled?' 动作意图 '+p.events+' 处。':'');
   if(status.title!==detail)status.title=detail
  }
  const time=by('vmdTime');time.max=c.duration;time.value=c.time;
  by('vmdLoop').checked=c.loop;by('vmdWeight').value=Math.round(c.weight*100);
  label(by('vmdTitle'),c.name);
  if(!transport)label(by('vmdClock'),c.time.toFixed(3)+' / '+c.duration.toFixed(3)+' s');
  label(by('vmdPercent'),Math.round(c.weight*100)+'%');
  if(!transport)label(play,layer?.waiting?(c.playing?'就绪后暂停':'就绪后播放'):c.playing?'暂停动作':'播放动作')
 }
}
