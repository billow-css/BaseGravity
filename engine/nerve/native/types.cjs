'use strict';
const options={
 balance:'strength?:number; idle?:number;',
 assistance:'walkAssist?:boolean; transferAssist?:boolean;',
 recovery:'autoRise?:boolean;',
 traction:'gain?:number;',
 attention:'gaze?:boolean; response?:boolean;'
};
const methods={
 balance:`setStrength(value:number):void;
  setIdle(percent:number):void;
  pause():boolean;
  resume():boolean;
  detach():boolean;`,
 assistance:'setAssist(walk:boolean,transfer:boolean):void;',
 recovery:'setRecovery(enabled:boolean):void;',
 posture:"request(pose:'stand'|'sit'|'kneel'):boolean;",
 traction:`hold(part:string|number,target:XYZ):void;
  release():boolean;
  setGain(gain:number):void;`,
 attention:`lookAt(point:XYZ|null):void;
  touch(point:XYZ):void;
  setAttention(gaze:boolean,response:boolean):void;`,
 motion:`playVMD(data:ArrayBuffer|ArrayBufferView,options?:{loop?:boolean;weight?:number}):number;
  stopVMD():void;
  motionTime():number|null;`
};
function types(names){
 return `import type {PhysicsBody,XYZ} from './soma.mjs';
export * from './soma.mjs';
export const features:readonly ${JSON.stringify(names)};
export interface Options {
  ${names.map(k=>options[k]).filter(Boolean).join('\n  ')}
}
export interface Status {
  state:'active'|'paused'|'fallback'; reason:string|null; phase:string;
  action:string|null; stance:'stand'|'sit'|'kneel'|null;
  steps:number; gear:number; following:boolean; recovering:boolean; busy:boolean;
  /** BG assist weight. This value does not report Nm. */
  assist:number; palms:[number,number]; nativeTail:boolean;
  motion:number; settling:boolean; weights:number[]|null;
  strength:number; idle:number; walkAssist:boolean; transferAssist:boolean;
  autoRise:boolean; gain:number; gaze:boolean; response:boolean;
}
export interface Controller {
  readonly features:typeof features;
  readonly status:Status;
  ${names.map(k=>methods[k]).join('\n  ')}
}
export function attach(body:PhysicsBody,options?:Options):Controller;
`
}
module.exports={types};
