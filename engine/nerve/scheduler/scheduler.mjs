import {fixedDelta} from '../../../dist/nerve/native/soma.mjs';
import {access} from '../../../dist/nerve/native/host.mjs';

// Generators run on the existing physics clock. A yielded request does not
// mutate the world until the owning task is selected, at most once per tick.
const request=Symbol('action');
const actions=Object.freeze(Object.fromEntries(
 ['walk','move','grasp','hug','reach','letGo','wait'].map(kind=>[kind,(...args)=>({[request]:kind,args})])
));
const expected={reach:'reached',grasp:'grasped',hug:'hugged',letGo:'released'};
const unstable=phase=>['brace','fallen','rising','recover'].includes(phase);
function ticks(seconds){
 if(!Number.isFinite(seconds)||seconds<0||seconds>3600)throw RangeError('时间须在 0 到 3600 秒之间');
 return Math.max(1,Math.ceil(seconds/fixedDelta))
}
function summary(j){return {id:j.id,name:j.name,priority:j.priority}}

export class Scheduler {
 constructor(program){
  this.p=program;this.actor=access(program.body);
  this.queue=[];this.serial=0;this.active=null
 }
 get busy(){return !!(this.active||this.queue.length)}
 get state(){
  const j=this.active;
  return {current:j?{...summary(j),action:j.exit?'settle':j.action,started:j.started}:null,
   queue:this.queue.map(summary)}
 }
 schedule(name,run,{priority=0,timeout=30}={}){
  const p=this.p;
  if(typeof name!=='string'||!name.trim()||typeof run!=='function')throw TypeError('需要行为名称和生成器函数');
  if(!Number.isSafeInteger(priority))throw RangeError('优先级须为整数');
  const limit=ticks(timeout);
  if(p.closed||p.physics.occupied||p.mode==='waking'||unstable(p.phase)||this.queue.length>=32||
   (!this.busy&&(p.gait||p.operation))||this.actor.drag||this.actor.r.pose.fixed.size)return false;
  const job={id:++this.serial,name,run,priority,limit};
  this.queue.push(job);
  this.queue.sort((a,b)=>b.priority-a.priority||a.id-b.id);
  p.emit('queued',name);
  return job.id
 }
 cancel(id){
  const j=this.active;
  if(j&&id===j.id&&!j.exit){j.exit='取消';return true}
  const i=this.queue.findIndex(x=>x.id===id);
  if(i<0)return false;
  const [old]=this.queue.splice(i,1);
  this.p.emit('cancelled',old.name+' · 取消');
  return true
 }
 reset(){this.active=null;this.queue.length=0}
 // A stop request drains the current stride before unloading the hands.
 // Safety interrupts instead clear all channels together in Program.
 settle(j){
  const p=this.p;
  if(p.gait){p.gait.stop();return}
  if(p.operation){p.operation.release();return}
  this.active=null;
  if(j.completed)p.emit('finished',j.name);
  else p.emit('cancelled',j.name+' · '+j.exit)
 }
 signal(event){
  const j=this.active;
  if(!j||j.exit)return;
  if(expected[j.action]===event||
   (['walk','move'].includes(j.action)&&['blocked','complete','stopped'].includes(event)))j.result=event
 }
 tick(){
  if(!this.busy)return;
  const p=this.p,a=this.actor;
  if(a.drag||a.r.pose.fixed.size||unstable(p.phase)||a.r.action.clip){
   p.interrupt('手动控制、失衡或其他驱动');return
  }
  let j=this.active;
  if(!j){
   this.active=j=this.queue.shift();
   j.started=p.clock;
   if(!p.control)p.start('balance');
   if(j!==this.active)return;
   p.emit('started',j.name);
   if(j!==this.active)return
  }
  if(!j.exit&&this.queue[0]?.priority>j.priority)j.exit='高优先级抢占';
  if(!j.exit&&p.clock-j.started>=j.limit)j.exit='超时';
  if(j.exit)return this.settle(j);
  if(j.action==='wait'&&p.clock>=j.until)j.result='waited';
  // Grasp confirmation is first contact. Wait until the ball actually
  // follows the lift before allowing the legs to start a loaded stride.
  if(j.result&&p.operation?.portable&&['grasp','hug'].includes(j.action)){
   if(!p.operation.readyToCarry)return
  }
  if(j.action&&!j.result)return;
  try{
   if(!j.iterator){
    const run=j.run;
    j.iterator=run(actions);
    if(!j.iterator?.next||j.iterator[Symbol.asyncIterator])throw TypeError('请使用同步 function*');
    if(j!==this.active)return
   }
   const next=j.iterator.next(j.result);
   if(j!==this.active||j.exit)return;
   if(next.done){j.completed=j.exit=true;return this.settle(j)}
   const kind=next.value?.[request];
   if(!kind)throw TypeError('须 yield 一个动作');
   j.action=kind;j.result=null;
   const [x,y]=next.value.args;
   if(kind==='wait'){j.until=p.clock+ticks(x);return}
   let ok;
   if(kind==='walk'||kind==='move'){
    if(kind==='walk'&&(!Number.isSafeInteger(x)||x<1))throw RangeError('步数须为正整数');
    ok=kind==='walk'?p.move(x,y,true):p.move(null,x,true)
   }else if(kind==='letGo')ok=p.operation?.release();
   else ok=kind==='hug'?p.manipulate(kind,'left',x):p.manipulate(kind,x,y);
   if(!ok&&this.active===j)j.exit='动作冲突'
  }catch(error){
   if(j===this.active){j.exit=error?.message||'行为异常';this.settle(j)}
  }
 }
}
