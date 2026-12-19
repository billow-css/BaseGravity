"use strict";
// A part is a selection of bone indices. Solver chains retain their own
// identity when the user reorganizes that selection.
// Legacy assets use one switch per material, even when labels match.
function accessoryList(mats,parts={},groups=[]){
 const result=[],used=new Set();
 const valid=id=>Number.isInteger(id)&&mats[id]?.size&&!mats[id].expressionLayer&&Object.hasOwn(parts,id)&&!used.has(id);
 function add(ids){
  const active=[...new Set(ids)].filter(valid);if(!active.length)return;
  active.forEach(id=>used.add(id));
  const first=active[0];result.push({ids:active,name:parts[first]||mats[first].label||'配件 '+(first+1)})
 }
 if(Array.isArray(groups))for(const ids of groups)if(Array.isArray(ids))add(ids);
 for(const id of Object.keys(parts))add([Number(id)]);
 return result
}
function accessoryProfile(items){
 const parts={},accessoryGroups=[];
 for(const {ids,name} of items){
  for(const id of ids)parts[id]=name;
  if(ids.length>1)accessoryGroups.push([...ids])
 }
 return {parts,accessoryGroups}
}
// Older profiles only have a list of hidden IDs. An empty list must
// never make a model's originally invisible meshes appear on upgrade.
function meshVisibility(mats){
 const hidden=[],revealed=[];
 mats.forEach((m,i)=>{
  if(m.defaultHidden){if(!m.hidden)revealed.push(i)}
  else if(m.hidden)hidden.push(i)
 });
 return {hidden,revealed}
}
function applyMeshVisibility(mats,profile){
 const hidden=new Set(Array.isArray(profile?.hidden)?profile.hidden:[]);
 const revealed=new Set(Array.isArray(profile?.revealed)?profile.revealed:[]);
 mats.forEach((m,i)=>m.hidden=hidden.has(i)||!!m.defaultHidden&&!revealed.has(i))
}
function accessoryPages(mats,items){
 const regular=[],alternate=[],used=new Set();
 for(const item of items){
  const allHidden=item.ids.every(id=>mats[id].defaultHidden);
  (allHidden?alternate:regular).push(item);
  for(const id of item.ids)used.add(id)
 }
 mats.forEach((m,id)=>{
  if(!m.size||!m.defaultHidden||m.expressionLayer||used.has(id))return;
  const name=m.label||m.english||'区域 '+(id+1);
  // Unregistered helper/effect layers remain inspectable in Liver.
  if(/(?:^|[ _.-])(?:emo(?:tion)?s?|effects?|fx|helper|dummy|shadow|collision|outline)(?:$|[ _.(+-])|表情|特效|阴影|影用|補助|辅助|碰撞|エフェクト|モーフ/i.test(name+' '+(m.english||'')))return;
  alternate.push({ids:[id],name})
 });
 return {regular,alternate}
}
function toggleAccessory(mats,ids){
 const hide=ids.every(id=>!mats[id].hidden);
 for(const id of ids)mats[id].hidden=hide;
 return !hide
}
function physicalGroups(model,r,overrides={}){
 const groups=new Map(),byBone=[],chainOf=new Map(),jointOf=[];
 const manual=new Map();
 for(const entry of model.manualParts||[])for(const id of entry.ids)manual.set(id,entry.kind);
 const fingerIds=new Map();
 for(const f of r.hands?.digits||[])for(const part of f.parts)fingerIds.set(part.id,f.label[0]+'手指');
 for(const c of r.chains)for(const id of c.ids)chainOf.set(id,c);
 const rules=[
  ['耳朵',/耳朵?|ears?(?:$|[._\d -]|left|right)/i],['尾巴',/尾巴|尻尾|tail/i],
  ['头发',/髪|头发|髮|hair|bangs/i],['翅膀',/翼|翅膀|wing/i],
  ['衣物',/スカート|裙|袖|衣|scarf|hood|dress|sleeve|skirt|coat|マフラー/i],
  ['手指',/指|finger|thumb|index|pinky|little|ring|middle/i],
  ['手掌',/手首|手腕|wrist|hand|掌/i],['上肢',/肩|腕|ひじ|肘|臂|shoulder|arm|elbow/i],
  ['下肢',/足|脚|膝|ひざ|腿|leg|knee|foot|toe|ankle/i],
  ['头颈',/頭|头|首|颈|脖|head|neck/i],['躯干',/上半身|下半身|腰|骨盤|胸|hips|spine|chest|pelvis|torso/i]
 ];
 const sideOf=b=>/左|left|(?:^|[._ -])l(?:$|[._ \d-])/i.test(b)?'左':/右|right|(?:^|[._ -])r(?:$|[._ \d-])/i.test(b)?'右':'';
 model.bones.forEach((b,i)=>{
  const chain=chainOf.get(i),root=chain?model.bones[chain.ids[0]]:b;
  const name=(root.label+' '+(root.english||'')).normalize('NFKC');
  const part=chain?.kind||rules.find(([,re])=>re.test(name))?.[0]||'未识别';
  const paired=['耳朵','翅膀','手指','手掌','上肢','下肢'].includes(part);
  const side=paired?(sideOf(name)||(root.pos[0]>.001?'左':root.pos[0]<-.001?'右':'')):'';
  const custom=overrides[i];
  const family=custom?'自定义':part;
  const title=custom||side+({耳朵:'耳',上肢:'臂',下肢:'腿'}[part]||part);
  const type=manual.get(i)||(chain?(part==='耳朵'?'软体':'链条'):['耳朵','尾巴','翅膀','头发','衣物'].includes(part)?'待绑定':part==='未识别'?'未识别':r.active[i]?'刚体关联':'跟随');
  if(!chain&&!manual.has(i)){
   const spec=r.active[i];
   const limb=r.limits.find(t=>spec&&(spec===t.upper||spec===t.parent||spec===t.tip));
   if(fingerIds.has(i))jointOf[i]=fingerIds.get(i);
   else if(limb&&['手掌','上肢','下肢','手指'].includes(part))jointOf[i]=spec===limb.tip?limb.endPart:limb.part;
   else if(part==='头颈'||part==='躯干')jointOf[i]=part;
   else if(part==='上肢')jointOf[i]=side+'臂';
   else if(part==='下肢')jointOf[i]=side+'腿';
   else if(part==='手掌')jointOf[i]=side+'手掌'
  }
  // Keep distinct solver chains independently selectable even with identical names.
  const key=JSON.stringify([family,title,type,custom?null:chain?.ids[0]]);
  if(!groups.has(key))groups.set(key,{key,title,family,type,ids:[],chains:new Set()});
  const group=groups.get(key);group.ids.push(i);if(chain)group.chains.add(chain);byBone[i]=group
 });
 const names=new Map();
 for(const g of groups.values())names.set(g.title,(names.get(g.title)||0)+1);
 for(const g of groups.values())if(g.chains.size===1&&names.get(g.title)>1&&g.family!=='自定义'){
  const root=[...g.chains][0].ids[0],b=model.bones[root];
  g.title+=' · '+(b.label||b.english||'链条')+' #'+root
 }
 return {groups:[...groups.values()].sort((a,b)=>Number(b.chains.size>0)-Number(a.chains.size>0)||Number(a.family==='未识别')-Number(b.family==='未识别')),byBone,jointOf}
}
function bindingProtection(model,selected,jointOf){
 const source=model.pmxPhysics;
 const bodies=new Set();
 source?.bodies.forEach((body,i)=>{if(selected.has(body.bone))bodies.add(i)});
 const joints=source?.joints.filter(j=>bodies.has(j.a)||bodies.has(j.b))||[];
 let reason='';
 if(source?.error)reason='PMX 物理区段未能完整读取，已暂停新增绑定。';
 else if(bodies.size)reason='选区已有 PMX 刚体，保留原绑定。';
 else if([...selected].some(id=>jointOf[id]))reason='选区包含身体关节，保留原绑定。';
 return {bodies,joints,reason}
}
function chainParameter(config,chain,key,defaults,familyOnly=false){
 const local=config['chain:'+chain.ids[0]]?.[key],family=config['family:'+chain.kind]?.[key];
 const clampValue=x=>key==='softness'?clamp(x,0,100):clamp(x,20,200);
 if(!familyOnly&&Number.isFinite(local))return {value:clampValue(local),source:'单链'};
 if(Number.isFinite(family))return {value:clampValue(family),source:'分组'};
 return {value:key==='softness'?defaults.softness:100,source:'默认'}
}
function applyChainSettings(r,config={}){
 r.configureParts(config.joints||{});
 for(const chain of r.chains){
  const family=config['family:'+chain.kind],local=config['chain:'+chain.ids[0]];
  const softness=local?.softness??family?.softness,damping=local?.damping??family?.damping;
  const floorContact=local?.floorContact??family?.floorContact;
  chain.softness=Number.isFinite(softness)?clamp(softness,0,100)/100:null;
  chain.damping=Number.isFinite(damping)?clamp(damping,20,200)/100:null;
  chain.floorContact=typeof floorContact==='boolean'?floorContact:null
 }
}

// Split a selection into contiguous runs. A fork starts a new run per branch.
function manualRuns(bones,selection,kind,anchor){
 const ids=new Set(selection),children=new Map(),seen=new Set(),runs=[];
 if(!ids.size)throw Error('请先选择骨骼');
 if(!['软体','链条','刚性跟随'].includes(kind)||!['自动','头部','胸部','骨盆'].includes(anchor))throw Error('物理类型或挂接位置无效');
 for(const i of ids){
  if(!Number.isInteger(i)||!bones[i])throw Error('骨骼编号无效');
  const parent=bones[i].parent;
  if(!children.has(parent))children.set(parent,[]);
  children.get(parent).push(i)
 }
 for(const i of ids){
  const parent=bones[i].parent;
  if(ids.has(parent)&&children.get(parent).length===1)continue;
  const run=[];let j=i;
  while(!seen.has(j)){
   run.push(j);seen.add(j);
   const next=children.get(j);
   if(next?.length!==1)break;
   j=next[0]
  }
  if(run.length>32&&kind!=='刚性跟随')throw Error('单条链最多 32 根骨骼，请分组创建');
  runs.push({ids:run,kind,anchor})
 }
 if(seen.size!==ids.size)throw Error('骨骼层级存在循环');
 return runs
}
function rebuildBinding(model,source,manualParts,images){
 const seen=new Set();
 if(!Array.isArray(manualParts))throw Error('物理组数据无效');
 for(const entry of manualParts){
  const runs=manualRuns(model.bones,entry.ids,entry.kind,entry.anchor);
  if(runs.length!==1||runs[0].ids.some((id,i)=>id!==entry.ids[i]||seen.has(id)))throw Error('骨骼链有重叠或顺序无效');
  entry.ids.forEach(i=>seen.add(i))
 }
 const next={...model,manualParts,bones:model.bones.map(b=>({...b})),data:model.data.slice(),mats:model.mats.map(m=>({...m,color:m.color.slice()}))};
 const r=rig(next,true);r.scale=source.scale;r.assetId=source.assetId;
 r.surface=hybridSurface(next,r,images);
 return {model:next,r}
}
