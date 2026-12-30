import {scalar,vec} from './host.mjs';
import {flag} from './control.mjs';

export const assistance={
 options:['walkAssist','transferAssist'],
 mount({world,options:{walkAssist=true,transferAssist=true},check}){
  function setAssist(walk,transfer){
   check();
   const next={assist:flag(walk,'walkAssist'),transfer:flag(transfer,'transferAssist')};
   Object.assign(world.config,next)
  }
  setAssist(walkAssist,transferAssist);
  return {setAssist}
 }
};
export const recovery={
 options:['autoRise'],
 mount({r,options:{autoRise=true},check}){
  function setRecovery(enabled){check();r.drive.autoRise=flag(enabled,'autoRise')}
  setRecovery(autoRise);return {setRecovery}
 }
};
export const posture={
 options:[],
 mount({a,world,live,poses}){
  return {request(pose){
   live();
   const id=poses.indexOf(pose);
   if(id<0)throw RangeError('Expected stand, sit or kneel');
   return world.request(a,id)
  }}
 }
};
export const traction={
 options:['gain'],
 mount({a,r,world,body,options:{gain=1},check,live}){
  function setGain(g){check();world.config.gain=scalar(g,'gain',.25,3)}
  setGain(gain);
  return {setGain,
   hold(part,target){
    live();
    const i=typeof part==='string'?r.body.findIndex(q=>q.label===part):part;
    if(a.drag&&a.drag!==a.grip)throw Error('External drag is already active');
    body.drag(i,target);a.grip=a.drag
   },
   release(){
    check();
    if(!a.grip||a.grip!==a.drag)return false;
    body.release();a.grip=null;return true
   }}
 }
};
export const attention={
 options:['gaze','response'],
 mount({r,options:{gaze=true,response=true},check,live}){
  const action=r.action;
  function setAttention(look,touch){
   check();
   Object.assign(action,{gaze:flag(look,'gaze'),response:flag(touch,'response')});
   if(!touch)action.attention=0
  }
  setAttention(gaze,response);
  return {setAttention,lookAt(point){live();action.viewer=point===null?null:vec(point)},
   touch(point){live();action.touch(vec(point))}}
 }
};
