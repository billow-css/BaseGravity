import {access,scalar} from './host.mjs';
import {createWorldKernel} from './engine.mjs';

const actions=['hold','stepLeft','stepRight','turn','lower','seat','kneel','palmLeft','palmRight','guard','rise','rest','passive'];
const poses=['stand','sit','kneel'];
export function flag(v,key){
 if(typeof v!=='boolean')throw TypeError(key+' must be boolean');
 return v
}
export function controller(body,options,features,extensions){
 const a=access(body),r=a.r,d=r.drive;
 if(a.control)throw Error('A controller already owns this body');
 if(!options||typeof options!=='object'||Array.isArray(options))throw TypeError('Expected options');
 const allowed=new Set(['strength','idle',...extensions.flatMap(x=>x.options)]);
 for(const k of Object.keys(options))if(!allowed.has(k))throw Error('Unavailable option: '+k);
 const world=a.native??=createWorldKernel(true);
 if(!a.bound){world.bind(a);a.bound=true}
 const config=world.config;
 let detached=false;
 function check(){
  if(detached||a.control!==handle)throw Error('Controller detached')
 }
 function live(){
  check();
  if(!world.using(r))throw Error(world.reason(r)||'Controller paused')
 }
 function stop(){
  if(a.grip){if(a.drag===a.grip)body.release();a.grip=null}
  r.action.clip=null;r.action.viewer=null;r.action.attention=0;r.action.focus=null;
  d.enabled=false;world.ensure(a)
 }
 function start(){
  if(a.torques.length)throw Error('Finish or clear pending passive torques first');
  if(world.reason(r))stop();
  d.enabled=true;
  if(!world.ensure(a)){
   const reason=world.reason(r);stop();throw Error(reason||'Cannot activate this body')
  }
  for(const q of r.body)q.depthSum=0
 }
 const handle={
  features,
  get status(){
   check();
   const info=world.status(r);
   return {state:!d.enabled?'paused':world.reason(r)?'fallback':'active',
    reason:world.reason(r)||null,phase:world.using(r)?d.phase:'passive',
    action:actions[info?.action]??null,stance:poses[info?.stance]??null,
    steps:info?.steps??0,gear:info?.gear??0,following:!!info?.following,
    recovering:!!info?.recovering,busy:!!info?.busy,assist:info?.assist??0,
    palms:info?.palms.slice()??[0,0],nativeTail:world.nativeTail(r),
    motion:info?.motion??0,settling:!!info?.settling,weights:info?.weights?.slice()??null,
    strength:d.strength,idle:config.idle,walkAssist:config.assist,
    transferAssist:config.transfer,autoRise:d.autoRise,gain:config.gain,
    gaze:r.action.gaze,response:r.action.response}
  },
  setStrength(value){check();d.strength=scalar(value,'strength',0,1)},
  setIdle(percent){check();config.idle=scalar(percent,'idle',15,100)},
  pause(){check();if(!d.enabled)return false;stop();return true},
  resume(){check();if(world.using(r))return false;start();return true},
  detach(){
   if(detached)return false;
   stop();r.extensions.vmd=null;a.control=null;detached=true;
   return true
  }
 };
 if(a.torques.length)throw Error('Finish or clear pending passive torques first');
 Object.assign(config,{assist:false,transfer:false,gain:1});
 Object.assign(r.action,{gaze:false,response:false});
 d.autoRise=false;
 a.control=handle;
 try{
  handle.setStrength(options.strength===undefined?1:options.strength);
  handle.setIdle(options.idle===undefined?50:options.idle);
  for(const plugin of extensions)Object.assign(handle,plugin.mount({a,r,body,world,check,live,options,poses}));
  start();return Object.freeze(handle)
 }catch(error){handle.detach();throw error}
}
