import {session} from './session.mjs';

// Each worker owns a program and its event port. Solvers, motion handles
// and generators share the same lifetime.
self.onmessage=async({data,ports})=>{
 self.onmessage=null;
 const pipe=ports[0],emit=pipe.postMessage.bind(pipe);
 const fail=e=>emit(['error',String(e?.message||e).slice(0,320)]);
 const modules=new Map(),entries=[],registered=new Set();
 let state=data.state||{},clock=state.time||0,last=clock,carry=0,previous=-Infinity;
 let runtime,entry,poses={},ready=false;
 async function load(source){
  const url=URL.createObjectURL(new Blob([source],{type:'text/javascript'}));
  try{return await import(url)}finally{URL.revokeObjectURL(url)}
 }
 function start(){
  if(!runtime){
   runtime=session(data,entry,emit);
   last=clock;carry=0;
   for(const key of registered)hook(key)
  }
  return runtime
 }
 function hook(key){
  for(const [i,{run,handlers}] of runtime.slots.entries()){
   if(handlers.has(key))continue;
   handlers.set(key,true);
   run.api.on(key,value=>{
    const rec=entries[i];
    rec?.root?.sync(key,value);rec?.active?.sync(key,value)
   })
  }
 }
 function register(key){
  if(['tick','input','message'].includes(key)||registered.has(key))return;
  registered.add(key);if(runtime)hook(key)
 }
 function local(op,...args){emit([op,args]);return true}
 function unmount(){
  if(!runtime)return;
  runtime.dispose();runtime=null;emit(['unmount'])
 }
 async function controller(index){
  const rec={active:null,root:null};entries.push(rec);
  const program=()=>start().slots[index].run;
  function invoke(key,...args){
   if(state.grip){
    if(['compose','layerWeight','removeLayer','face'].includes(key)){
     if(key==='compose'&&!args[1]?.tracks)return false;
     return local(key,...args)
    }
    if(!['stance','layers','faceChannels','sense','item','partner','obstacle'].includes(key))return false
   }
   const p=program();
   if((key==='compose'||key==='face')&&!p.control&&state.active&&p.mode==='waiting')p.api.balance();
   if(key==='off'&&!p.control)return local('drive',false);
   const value=p.api[key](...args);
   if(p.control)runtime.engage();
   return value
  }
  const controls={};
  // Descriptors are taken directly from Program, including optional providers.
  for(const key of __NERVE_METHODS__)controls[key]=(...args)=>invoke(key,...args);
  const current=()=>runtime?.slots[index].run;
  function createHandlers(file,rule){
   const listeners=new Map(),timers=[];
   function sync(key,value){
    for(const fn of listeners.get(key)||[]){
     const result=fn(value);
     if(result?.then)throw Error(key+' 物理回调须同步执行')
    }
   }
   async function fire(key,value){
    for(const fn of listeners.get(key)||[])await fn(value);
    if(key==='tick'){
     for(const t of timers.filter(t=>t.at<=clock)){
      const i=timers.indexOf(t);if(i<0)continue;
      timers.splice(i,1);await t.fn()
     }
    }
   }
   const actor=Object.freeze({...controls,
    rule,rules:data.rules||[],
    state:()=>({...state,time:clock,layers:current()?.api.layers()??state.layers??[]}),
    get hand(){return program().api.hand},
    get environment(){return program().api.environment},
    stance:()=>current()?.control?current().api.stance():state.phase,
    layers:()=>current()?.api.layers()??state.layers??[],
    faceChannels:()=>data.actors[index].channels?.slice()||data.channels?.slice()||[],
    physics:Object.freeze({
     enable(){if(state.grip)return false;const ok=program().api.physics.enable();if(ok)runtime.engage();return ok},
     release(){if(!current()?.control)return local('drive',false);return current().api.physics.release()}
    }),
    on(key,fn){
     if(typeof fn!=='function')throw Error('需要事件处理函数');
     if(!listeners.has(key))listeners.set(key,[]);
     listeners.get(key).push(fn);register(key)
    },
    after(seconds,fn){
     if(!Number.isFinite(seconds)||seconds<0||typeof fn!=='function'||timers.length>=128)throw Error('定时任务无效');
     timers.push({fn,at:clock+seconds})
    },
    cue(text){
     if(current())return current().api.cue(text);
     emit(['log',String(text).slice(0,240)])
    },
    gesture(kind){unmount();emit(['gesture',String(kind).slice(0,12)])},
    pose(name){unmount();return local('pose',name)},
    impulse(...args){
     if(args.length===1&&Array.isArray(args[0])){
      if(!runtime?.active)return local('impulse',args[0]);
      const v=args[0];
      if(v.length!==3||!v.every(Number.isFinite)||Math.hypot(...v)>3)throw Error('速度增量上限 3 m/s');
      if(clock-(rec.lastPush??-Infinity)<.15)return false;
      rec.lastPush=clock;program().body.push(v);return true
     }
     return invoke('impulse',...args)
    },
    interrupt(reason){
     timers.length=0;rec.active?.cancel();rec.active=null;
     const ok=current()?.api.interrupt(reason);
     emit(['interrupt']);return ok??true
    },
    play(id,...args){
     if(typeof id==='object')return invoke('play',id,...args);
     return dispatch(id,args[0])
    }
   });
   async function dispatch(id,event){
    const i=typeof id==='string'?data.rules?.findIndex(r=>r.file===id):id;
    const target=data.rules?.[i];
    if(rule||!Number.isInteger(i)||!target?.enabled||!data.sources?.[i])return false;
    const key=index+':'+i;
    if(!modules.has(key))modules.set(key,load(data.sources[i]).then(async mod=>{
     const next=createHandlers(mod,target);await next.setup();return next
    }));
    const next=await modules.get(key);
    if(rec.active!==next)rec.active?.cancel();
    rec.active=next;emit(['rule',i]);await next.fire('message',event??target.event);
    return true
   }
   return {sync,fire,cancel(){timers.length=0},setup(){
    if(typeof file.default!=='function')throw Error('缺少 export default function setup(actor)');
    return file.default(actor,poses)
   }}
  }
  rec.root=createHandlers(entry,data.rule);
  await rec.root.setup();
  if(!current()||current().mode==='waiting')rec.root.sync('waiting')
 }
 try{
  if(data.library)poses=await load(data.library);
  entry=await load(data.src);
  for(let i=0;i<data.actors.length;i++)await controller(i);
  runtime?.finish();ready=true;
  let chain=Promise.resolve();
  pipe.onmessage=({data:[key,value,reading,input]})=>{
   chain=chain.then(async()=>{
    if(!ready)return;
    if(reading){state=reading;clock=state.time}
    if(input){
     data.input=input;
     if(input.pose)Object.assign(data.actors[0],input.pose);
     runtime?.sync(input)
    }
    if(key==='tick'){
     const elapsed=Math.max(0,clock-last);
     carry+=elapsed*120;
     const count=Math.min(12,Math.floor(carry+1e-6));
     carry=Math.min(12,carry-count);last=clock;
     runtime?.step(count,reading);
     if(clock>=previous&&clock-previous<1/30-1e-8){emit(['done']);return}
     previous=clock
    }
    const active=runtime?.active;
    for(const r of entries){
     await r.root.fire(key,key==='tick'?state:value);
     if(r.active&&key!=='input')await r.active.fire(key,key==='tick'?state:value)
    }
    if(runtime?.active&&!active){runtime.finish();last=clock;carry=0}
    emit(['done'])
   }).catch(error=>{ready=false;fail(error)})
  };
  emit(['ready'])
 }catch(e){fail(e)}
}
