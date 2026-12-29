"use strict";
// These sources run unchanged in the script worker. Only local defaults or
// explicitly allowed asset content can be included in an Explore program.
const nervePrograms=(()=>{
 function dispatch(actor,poses){
  let pending=null,offered=false,responding=false
  const match=(event,s)=>actor.rules.find(r=>
   r.enabled && r.event===event && (!r.facing || s.facing) &&
   (event==='release' || event==='leave' || s.distance<=r.range)
  )
  function schedule(event,s){
   const rule=match(event,s)
   if(!rule || (s.busy && rule.busy==='skip')) return
   if(s.busy) actor.interrupt()
   pending={rule,event,at:s.time+rule.delay}
  }
  actor.on('input', event=>{
   const s=actor.state()
   if(event==='near' && (s.busy||pending||offered)) return
   if(event==='linked'||event==='release'||event==='leave'){
    pending=null
    responding=false
   }
   if(event==='wave' && responding && s.busy){
    responding=false
    return
   }
   if(event==='leave') { offered=false; pending=null; actor.interrupt() }
   else if(event!=='near') offered=true
   if(event==='cancel'){
    pending=null
    actor.interrupt()
    return
   }
   schedule(event,s)
  })
  actor.on('tick', async s=>{
   const canInvite=!s.wheel && s.near && s.visible && !s.grip && !s.seeking && s.phase==='stand'
   if(!s.near) offered=false
   if(pending && (match(pending.event,s)!==pending.rule ||
      (pending.event==='near' && !canInvite))) pending=null
   if(!pending && !s.busy && canInvite && !offered) schedule('near',s)
   if(!pending || s.time<pending.at || s.wheel) return
   const {rule,event}=pending
   pending=null
   if(event==='near') offered=true
   responding=event==='linked' && rule.action==='wave'
   await actor.play(rule.index,event)
  })
 }
 const library=[
  '// 左右按角色自身区分。只控制空闲的手臂。',
  'export function freeArm(preferred, grip) {',
  "  if (grip === 'both') return null",
  "  if (preferred === 'auto') return grip === 'left' ? 'right' : 'left'",
  '  return preferred === grip ? null : preferred','}', '',
  '// 按行为时长缩放每条轨道，数值保持角度或弯曲比例。',
  'export function retime(tracks, scale) {',
  '  return Object.fromEntries(Object.entries(tracks).map(([name, keys]) =>',
  '    [name, keys.map(([t, x]) => [t * scale, x])]))','}'
 ].join('\n');
 const shared={'poses.js':library,'events.js':'export default '+dispatch.toString()};
 // Editable starting points, not identifiers in the motor interface.
 const tracks={
  wave:{
   Arm:[-10,38,40,-10],Spread:[24,62,60,24],Elbow:[18,99,105,18],
   Twist:[12,63,53,12],Wrist:[0,-18,21,-18,21,0],Curl:[.31,.04,.08,.32]
  },
  reach:{Arm:[-8,66,70,-8],Spread:[18,12,11,18],Elbow:[20,26,26,20],Wrist:[0,12,12,0],Curl:[.28,.08,.12,.28]},
  hug:{Arm:[-8,47,65,-8],Spread:[17,55,19,17],Elbow:[18,32,59,18],Twist:[2,24,49,2],Curl:[.3,.14,.3,.3]},
  nod:{nod:[0,28,4,0]}
 };
 function template(r){
  if(r.action==='script')return [
   'export default function setup(actor, poses) {',
   "  actor.on('message', event => {",
   "    actor.cue('收到 ' + event)",
   "    // 在这里添加动作，或监听 tick 持续判断状态",
   '  })','}'
  ].join('\n');
  const arm=r.action!=='nod'&&r.action!=='hug';
  const side=r.arm==='auto'&&r.action==='reach'?'right':r.arm;
  const lines=['export default function setup(actor, poses) {',"  actor.on('message', event => {",
   "    if (event !== '"+r.event+"') return"];
  if(arm)lines.push("    const side = poses.freeArm('"+side+"', actor.state().grip)",'    if (!side) return');
  else if(r.action==='hug')lines.push('    if (actor.state().grip) return');
  const name=JSON.stringify(r.name.trim()||'动作');
  lines.push('    const tracks = {');
  for(const prefix of r.action==='hug'?['left','right']:['']){
   for(const [key,values] of Object.entries(tracks[r.action])){
    const times=values.length===6?[0,.32,.45,.59,.73,1]:[0,.24,.76,1];
    const keys=values.map((v,i)=>[+(times[i]*r.duration).toFixed(3),v]);
    lines.push('      '+(arm?"[side + '"+key+"']":prefix+key)+': '+JSON.stringify(keys)+',')
   }
  }
  lines.push('    }','    actor.compose('+name+', { tracks, fade: 0.18 })');
  if(r.action==='wave')lines.push('    actor.face({ smile: 0.75 }, 0.3)');
  lines.push('  })');
  if(r.action==='wave')lines.push("  actor.on('layerEnd', id => {",'    if (id === '+name+') actor.face({}, 0.36)','  })');
  return [...lines,'}'].join('\n')
 }
 function program(config,allow,state,onRule,index=-1,file=''){
  const take=(s,key)=>s&&(allow(s)||key===file)?s:'';
  const rules=config.rules.map(({source,...r},index)=>({...r,index}));
  const library=take(config.shared?.['poses.js'],'poses.js')||shared['poses.js'];
  const sources=config.rules.map((r,i)=>{
   const src=take(r.source,'rule'+i);
   if(!src&&r.action==='script'&&r.source)rules[i].enabled=false;
   return src||template(r)
  });
  const controller=take(config.shared?.['events.js'],'events.js')||shared['events.js'];
  const single=index>=0;
  return {src:single?sources[index]:controller,options:{state,onRule,library,rules,
   sources:single?undefined:sources,rule:single?rules[index]:null}}
 }
 function work(){
  const lines=["// 用消息触发局部动作，也可直接编写 tick、定时器及物理控制。","export default function setup(actor) {",
   "  actor.cue('等待消息')",
   "  actor.on('message', msg => {",
   "    if (msg === 'stand') return actor.pose('stand')",
   "    if (['stop','wave','reach','nod','hug'].includes(msg)) actor.interrupt()",
   "  })", '  wave(actor)', '  nod(actor)', '  reach(actor)', '  hug(actor)', '}', ''];
  for(const action of Object.keys(tracks)){
   const src=template({action,event:action,arm:'auto',duration:liverRules.lengths[action],name:liverRules.actions[action]});
   lines.push(src.replace('export default function setup(actor, poses)','function '+action+'(actor)')
    .replace('poses.freeArm(','freeArm(actor.state().arm || '),'')
  }
  return lines.join('\n')+library.slice(0,library.indexOf('// 按行为')).replace('export function','function')
 }
 return {dispatch,shared,template,program,work}
})();
