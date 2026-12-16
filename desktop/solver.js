"use strict";
// Host bindings for the compiled solver. Objects stay in the same JS realm
// as the renderer and input handlers. Wasm holds references, not copies.
function instantiateSolver(solverBytes,native){
 const globals={add,sub,mul,dot,len,unit,cross,mix,mid,clamp,applyR,frame,axes,neckLimits,jointPresets,
  Math,Number,Map,Set,Object,Array,Error,Boolean,Infinity,undefined,NaN,
  Float32Array,Int32Array,Float64Array,Uint8Array,Uint32Array,
  document:globalThis.document,meshPicker,carryBlend,...native};
 let values,functions;
 const h={
  getGlobal:k=>globals[k],constant:i=>values[i],missing:()=>undefined,
  bind:(i,env)=>{const fn=functions.get(i);return (...args)=>fn(env,args)},
  clone:a=>a.slice(),env:parent=>[parent],getSlot:(a,i)=>a[i],setSlot:(a,i,v)=>a[i]=v,
  flag:Boolean,truth:a=>+!!a,empty:a=>+(a==null),box:a=>a,number:Number,
  type:a=>typeof a,negate:a=>-a,fail:e=>{throw e},
  add:(a,b)=>a+b,pow:(a,b)=>a**b,mod:(a,b)=>a%b,
  eq:(a,b)=>a===b,ne:(a,b)=>a!==b,lt:(a,b)=>a<b,le:(a,b)=>a<=b,gt:(a,b)=>a>b,ge:(a,b)=>a>=b,
  and:(a,b)=>a&b,or:(a,b)=>a|b,shl:(a,b)=>a<<b,shr:(a,b)=>a>>b,
  get:(a,k)=>a[k],set:(a,k,v)=>a[k]=v,object:()=>({}),array:()=>[],
  regex:s=>{const {pattern,flags}=JSON.parse(s);return new RegExp(pattern,flags)},
  getter:(a,k,get)=>Object.defineProperty(a,k,{get,enumerable:true,configurable:true}),
  keys:Object.keys,iter:a=>a[Symbol.iterator](),next:i=>i.next(),
  append:(a,v)=>{a.push(v);return a},extend:(a,v)=>{a.push(...v);return a},
  copy:Object.assign,rest:(a,i)=>a.slice(i),construct:Reflect.construct,invoke:Reflect.apply,
  call0:(fn,t)=>fn.call(t),call1:(fn,t,a)=>fn.call(t,a),
  call2:(fn,t,a,b)=>fn.call(t,a,b),call3:(fn,t,a,b,c)=>fn.call(t,a,b,c),
  call4:(fn,t,a,b,c,d)=>fn.call(t,a,b,c,d)
 };
 for(let i=5;i<=15;i++)h['call'+i]=(fn,t,...args)=>Reflect.apply(fn,t,args);
 const module=new WebAssembly.Module(Uint8Array.from(atob(solverBytes),c=>c.charCodeAt(0)));
 const api=new WebAssembly.Instance(module,{h}).exports;
 functions=api.functions;
 const data=new Uint8Array(api.values.buffer);
 values=JSON.parse(new TextDecoder().decode(data.subarray(0,data[data.length-1]?data.length:data.indexOf(0))));
 return functions.get(0)(null,[])
}

const {rig,makeBall,hybridSurface,makeCarry,collisionMesh,contactPlanes}=instantiateSolver(solverBytes,{createRigKernel,createSurfaceKernel,createBVHKernel});
