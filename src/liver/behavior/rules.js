"use strict";
// Saved profiles contain data, never executable privileges. Imported sources
// must be tested and explicitly allowed in this window before use in Explore.
const liverRules=(()=>{
 const events={near:'靠近',linked:'牵手',reach:'伸手',wave:'挥手',nod:'点头',hug:'拥抱',release:'松手',leave:'离开'};
 const actions={reach:'伸手',wave:'挥手',nod:'点头',hug:'拥抱',script:'自定义脚本'};
 const lengths={script:2,reach:5.6,wave:2.45,nod:1.18,hug:3.4};
 const defaults=[
  ['靠近邀请','invite','near','reach',.85],['牵手回应','follow','linked','wave',1.25],
  ['挥手回应','wave','wave','wave'],['点头回应','nod','nod','nod'],
  ['伸手回应','reach','reach','reach'],['拥抱回应','hug','hug','hug']
 ].map(([name,file,event,action,delay=.22])=>({name,file:file+'.js',event,action,delay}));
 const grants=new Map(),libraries=new Map(),cache=new WeakMap();
 function permissions(id){return new Set(grants.get(id))}
 function resources(id){return libraries.get(id)||{mode:'live',assets:[]}}
 function commit(id,data,selected,library){
  if(!id)return;
  if(library)libraries.set(id,library);
  const approved=new Set([...data.rules.map(r=>r.source),...Object.values(data.shared||{})].filter(s=>s&&selected.has(s)));
  if(approved.size)grants.set(id,approved);else grants.delete(id)
 }
 function allowed(id,source){return !!source&&grants.get(id)?.has(source)}
 function normalize(data){
  const list=Array.isArray(data?.rules)?data.rules.slice(0,24).map(r=>
    r&&r.action==null&&typeof r.source==='string'?{...r,action:'script'}:r):defaults;
  const rules=list.filter(r=>r&&typeof r.event==='string'&&typeof r.action==='string'&&Object.hasOwn(events,r.event)&&Object.hasOwn(actions,r.action)).map((r,i)=>{
   const number=(v,min,max,fallback)=>Number.isFinite(v)?Math.max(min,Math.min(v,max)):fallback;
   const text=(s,n)=>typeof s==='string'?s.slice(0,n):'';
   return {name:text(r.name,36)||'行为 '+(i+1),file:text(r.file,64)||'rule-'+(i+1)+'.js',
    event:r.event,action:r.action,enabled:r.enabled!==false,
    range:number(r.range,.25,6,2.65),delay:number(r.delay,0,10,.22),
    facing:typeof r.facing==='boolean'?r.facing:r.event==='near',arm:['left','right'].includes(r.arm)?r.arm:'auto',
    duration:number(r.duration,.6,15,lengths[r.action]),busy:r.busy==='skip'?'skip':'replace',
    source:text(r.source,65536)}
  });
  const shared={},names={};
  for(const file of ['poses.js','events.js']){
   const name=data?.names?.[file];
   if(name===null){names[file]=null;continue}
   if(typeof name==='string'&&name&&name.length<=64)names[file]=name;
   const s=data?.shared?.[file];if(typeof s==='string'&&s)shared[file]=s.slice(0,65536)
  }
  return {enabled:data?.enabled!==false,rules,shared,names}
 }
 function read(data){
  if(!data||typeof data!=='object')return null;
  if(!cache.has(data))cache.set(data,normalize(data));
  return cache.get(data)
 }
 function match(config,event,distance,facing){
  if(!config?.enabled)return null;
  return config.rules.find(r=>r.enabled&&r.event===event&&(!r.facing||facing)&&
   (event==='leave'||event==='release'||distance<=r.range))||null
 }
 function template(r){
  return nervePrograms.template(r)
 }
 return {events,actions,lengths,normalize,read,match,template,permissions,commit,allowed,resources}
})();
