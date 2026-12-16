"use strict";
// VMD 0002 bone block. Convert MMD's left-handed frame to the model
// coordinates used by parsePMX. The clip contains no executable data.
function readVMDBones(buffer){
 const d=new DataView(buffer),decoder=new TextDecoder('shift_jis');
 const text=(i,n)=>decoder.decode(new Uint8Array(buffer,i,n)).split('\0')[0].normalize('NFKC').trim();
 if(d.byteLength<54||text(0,30)!=='Vocaloid Motion Data 0002')throw Error('需要 VMD 2 动作文件');
 const count=d.getUint32(50,true);
 if(count>800000||count*111+54>d.byteLength)throw Error('VMD 骨骼数据不完整或过大');
 const tracks=new Map(),names=new Set(['全ての親','センター','グルーブ','上半身','上半身2','下半身','首','頭']);
 for(const side of ['左','右'])for(const name of ['肩','腕','ひじ','手首','足','ひざ','足首','足IK'])names.add(side+name);
 for(const side of ['左','右']){
  for(const name of ['腕捩','手捩','肩P'])names.add(side+name);
  for(const name of ['親指','人指','中指','薬指','小指'])for(let j=1;j<=3;j++)names.add(side+name+j)
 }
 let end=0;
 for(let i=0,p=54;i<count;i++,p+=111){
  const name=text(p,15).replace('膝','ひざ').replace('肘','ひじ').replace(/ik$/i,'IK');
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
 function ease(c,i,r){
  const x1=c[i]/127,x2=c[i+4]/127,y1=c[i+8]/127,y2=c[i+12]/127;
  if(x1===y1&&x2===y2||r<=0||r>=1)return r;
  const cubic=(a,b,t)=>3*(1-t)*t*((1-t)*a+t*b)+t*t*t;
  let lo=0,hi=1;
  for(let k=0;k<12;k++){const t=(lo+hi)/2;if(cubic(x1,x2,t)<r)lo=t;else hi=t}
  return Math.max(0,Math.min(1,cubic(y1,y2,(lo+hi)/2)))
 }
 function sample(seconds){
  const frame=seconds*30,result={};
  for(const [key,keys] of tracks){
   let l=0,h=keys.length;
   while(l<h){const m=(l+h)>>1;if(keys[m].frame<=frame)l=m+1;else h=m}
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
 return {sample,duration:end/30,channels:tracks.size,time:0,playing:true,loop:true,weight:.8}
}
function mountMotionPanel(){
 const by=id=>document.getElementById(id);
 const file=by('vmdFile'),load=by('vmdLoad'),play=by('vmdPlay'),clear=by('vmdClear');
 if(!file)return ()=>{};
 let pending=null;
 if(load)load.onclick=()=>{pending=sim;file.value='';file.click()};
 file.onchange=async()=>{
  const f=file.files[0],r=pending;
  if(!f||!r?.action)return;
  try{
   if(f.size>100*1024*1024)throw Error('动作文件超过 100 MB');
   const clip=readVMDBones(await f.arrayBuffer());
   if(sim!==r)return;
   clip.name=f.name;clip.anchor=r.origin().slice();
   r.action.clip=clip;r.action.fade=0;r.drive.enabled=true;
   mode(true);driveUI();msg('动作已载入 · '+clip.channels+' 条骨骼轨道',2000)
  }catch(e){msg(e.message,3800)}
 };
 if(play)play.onclick=()=>{
  const a=sim.action,c=a.clip;if(!c)return;
  if(c.time>=c.duration)c.time=0;
  c.playing=!c.playing;
  if(c.playing){sim.drive.enabled=true;mode(true)}
 };
 if(clear)clear.onclick=()=>{sim.action.clip=null;sim.action.fade=0;dirty=true};
 by('vmdTime').oninput=e=>{const c=sim.action.clip;c.time=Number(e.target.value);c.playing=false;if(!running)mode(true)};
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
  by('vmdOptions').hidden=!c;
  if(!c)return;
  const time=by('vmdTime');time.max=c.duration;time.value=c.time;
  by('vmdLoop').checked=c.loop;by('vmdWeight').value=Math.round(c.weight*100);
  label(by('vmdTitle'),c.name);label(by('vmdClock'),c.time.toFixed(1)+' / '+c.duration.toFixed(1)+' s');
  label(by('vmdPercent'),Math.round(c.weight*100)+'%');
  label(play,c.playing?'暂停动作':'播放动作')
 }
}
