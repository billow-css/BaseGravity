"use strict";
const jointCalibration={"hipSide":[-0.9250245035569946,0.9250245035569946],"hip":[-0.8203047484373349,2.705260340591211],"knee":[0,2.36],"ankle":[-0.7330382858376184,0.7330382858376184],"ankleSide":[-0.3839724354387525,0.3839724354387525],"shoulder":[-1.7453292519943295,3.106686068549907],"elbow":[0,2.48],"spine":[-0.5585053606381855,1.0821041362364843],"lean":[-0.5934119456780721,0.5934119456780721],"turn":[-0.8203047484373349,0.8203047484373349],"spread":[-1.0471975511965976,3.0892327760299634],"neck":[-0.6981317007977318,0.8377580409572781],"neckYaw":[-1.3089969389957472,1.3089969389957472],"collar":[-0.29670597283903605,0.6108652381980153],"protract":[-0.41887902047863906,0.6457718232379019],"upperRoll":[-2.3736477827122884,2.3736477827122884],"wrist":[-1.3264502315156903,1.3264502315156903],"wristSide":[-0.5934119456780721,0.5934119456780721],"hipYaw":[-0.8552113334772214,0.8552113334772214],"foreRoll":[-1.9722220547535922,1.9722220547535922],"plainRoll":[-1.361356816555577,1.361356816555577],"fingerBase":[-0.4363323129985824,1.361356816555577],"fingerMiddle":[-0.08726646259971647,1.5184364492350666],"fingerTip":[-0.10471975511965977,0.890117918517108],"thumbBase":[-0.5934119456780721,0.5759586531581288],"thumbMiddle":[-0.20943951023931953,0.8377580409572781],"thumbTip":[-0.10471975511965977,0.8552113334772214],"thumbFan":[-0.5934119456780721,0.5934119456780721],"indexFan":[-0.3839724354387525,0.3839724354387525],"middleFan":[-0.2617993877991494,0.2617993877991494],"ringFan":[-0.29670597283903605,0.29670597283903605],"littleFan":[-0.41887902047863906,0.41887902047863906],"deepKnee":[0,2.72],"deepAnkle":[-1.2,1.32],"neckSide":[-0.6283185307179586,0.6283185307179586]},neckLimits={"turn":75,"side":36,"forward":48,"back":40};
// Host bindings for the compiled solver. Objects stay in the same JS realm
// as the renderer and input handlers. Wasm holds references, not copies.
function instantiateSolver(solverBytes,native){
 const globals={add,sub,mul,dot,len,unit,cross,mix,mid,clamp,applyR,frame,axes,neckLimits,jointPresets,jointCalibration,
  Math,Number,Map,Set,Array,Object,Error,Boolean,Infinity,undefined,NaN,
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
