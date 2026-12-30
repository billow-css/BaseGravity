// This is an exclusive, per-program command handle, not a priority scheduler.
// A transfer revokes the old handle even when the new owner has the same name.
export function commands(program,owner){
 if(typeof owner!=='string'||!owner.trim())throw TypeError('需要控制者名称');
 const current=()=>!program.closed&&program.commands===handle;
 const call=fn=>(...args)=>current()&&fn(...args);
 const available=fn=>call((...args)=>!program.leaning&&!program.tasks.busy&&fn(...args));
 const direct=fn=>available((...args)=>!program.animation.active&&fn(...args));
 const solo=fn=>direct((...args)=>!program.composition.active&&fn(...args));
 const handle=Object.freeze({
  compose:available((id,options)=>program.composition.add(id,options)),
  layerWeight:call((id,w,seconds)=>program.composition.weight(id,w,seconds)),
  removeLayer:call((id,seconds)=>program.composition.weight(id,0,seconds,true)),
  impulse:call((hand,v)=>program.composition.impulse(hand,v)),
  enable:call(()=>!!program.control||program.start('balance')),
  play:available((clip,options)=>program.animation.play(clip,0,options)),
  blend:available((clip,seconds,options)=>program.animation.play(clip,seconds,options)),
  face:call((values,seconds)=>program.express(values,seconds)),
  keyframes:solo(options=>program.keyframes(options)),
  seated:direct((...args)=>program.seated(...args)),
  limits:call(options=>program.physics.limits(options)),
  gripBar:solo((...args)=>program.physics.hold(...args)),
  releaseBar:call(side=>program.physics.release(side)),
  schedule:call((...args)=>!program.animation.active&&!program.composition.active&&!program.leaning&&!program.clip&&!program.recital&&program.tasks.schedule(...args)),
  cancel:call(id=>program.tasks.cancel(id)),
  owner,current,
  catchForward:solo((steps=1)=>[1,2,'run'].includes(steps)&&program.fallForward(false,steps)),
  jumpForward:solo(()=>program.fallForward(true)),
  fallForward:solo(()=>program.fallForward()),
  balance:direct(()=>program.start('balance')),
  wake:direct(()=>program.start('waking')),
  walk:direct((steps,options)=>{
   if(!Number.isSafeInteger(steps)||steps<1)throw RangeError('步数须为正整数');
   return program.move(steps,options)
  }),
  reach:solo((side,point)=>program.manipulate('reach',side,point)),
  grasp:solo((side,target)=>program.manipulate('grasp',side,target)),
  hug:solo(target=>program.manipulate('hug','left',target)),
  letGo:direct(()=>program.operation?.release()??false),
  move:direct(options=>program.move(null,options)),
  setGait:direct(options=>program.composition.active&&options?.runPose?false:(program.gait?.setGait(options)??false)),
  turn:call(angle=>program.gait?.turn(angle)??false),
  stop:call(options=>program.animation.active?program.animation.stop(options):
   !options?.recoverImpact&&(program.gait?.stop()??false)),
  interrupt:call((reason='脚本中断')=>program.interrupt(reason)),
  off:call(()=>{program.off();return true}),
  handoff:call(name=>{
   if(name==='script')throw Error('请用 release() 归还控制权');
   return program.transfer(name)
  }),
  release:call(()=>{program.transfer('script');return true})
 });
 return handle
}
