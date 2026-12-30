import {binary,scalar} from './host.mjs';
import {worldVMD,readVMDBones} from './vmd.mjs';
export const motion={
 options:[],
 mount({r,live,check}){
  r.extensions.vmd=worldVMD;
  return {
   playVMD(data,{loop=true,weight=.8}={}){
    live();
    const clip=readVMDBones(binary(data),true);
    clip.weight=scalar(weight,'weight',0,1);clip.loop=!!loop&&clip.duration>0;
    clip.anchor=r.origin().slice();r.action.clip=clip;
    return clip.duration
   },
   stopVMD(){check();r.action.clip=null},
   motionTime(){check();return r.action.clip?.time??null}
  }
 }
};
