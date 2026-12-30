// Recreate the retired experiment only in memory. Never write desktop artifacts.
const {kernel}=require('./kernel.cjs');
const {rig,read}=require('../../tools/build/compiler/source.cjs');
let source=rig;
function splice(anchor,replacement){
 const parts=source.split(anchor);
 if(parts.length!==2)throw Error('Check E5 fixture integration: '+anchor);
 source=parts.join(replacement);
}
const parts=['posture','seat','rise-route'].map(name=>read('rig/'+name)).join('\n');
splice(' function resetRecovery(){',parts+'\n function resetRecovery(){clearPosture();');
splice('restoreDrive(state.drive)','state.drive');
splice('recoveryInput(dt,drag,fingerDrag);','recoveryInput(dt,drag,fingerDrag);beginPosture(drag);');
splice('  if(rise<h*',`  if(drive.posture&&lowSupport(dt,g,drag,center,facing,supported))return;
  if(rise<h*`);
splice('  if(drive.legs&&(!drive.legTrial',`  if(tails.length&&drive.phase==='sit'&&drive.posture&&!drive.posture.reach)restArmDrag(dt,drag,fingerDrag,palms);
  if(drive.posture?.reach)settleHands(dt,g,drag,fingerDrag,palms);
  if(drive.legs&&(!drive.legTrial`);
splice('  function interact(j){',`  const descent=drive.phase==='settling'&&drive.posture?.descent;
  function interact(j){
   if(descent?.targets&&j<9)guideSeat(descent);`);
splice('drag||palms||carry?1:0','drag||palms||carry||descent?1:0');
splice('if(drive.footing)readFooting(dt);',`finishSeat(descent,dt,drag);
  if(drive.footing)readFooting(dt);
  if(drive.posture)readContacts(dt);`);
splice('if(plan.wait>1.35)',`if(ready&&plan.route)drive.rise.initial=body.map(q=>q.p.slice());
   if(plan.wait>1.35)`);
splice('  const t=drive.clock;',`  if(plan.route&&drive.posture&&!plan.transfer){riseWaypoint(plan,dt,g);return}
  const t=drive.clock;`);
splice('angle:yaw,floor:Math.max(L.f.radius,R.f.radius)};',`angle:yaw,floor:Math.max(L.f.radius,R.f.radius)};
  chooseRiseRoute(hips,center);`);
splice("!pose.fixed.size&&drive.phase==='stand';","!pose.fixed.size&&['stand','kneel','sit'].includes(drive.phase);");
splice("['stand','recover','step','follow'].includes(drive.phase);","['stand','kneel','sit','recover','step','follow'].includes(drive.phase);");
splice("['stand','seat','step','follow']","['stand','seat','step','follow','sit','kneel']");
module.exports=function postureKernel(portable=false){
 return new Function(kernel(portable)+'\nreturn {hybridSurface,rig:(()=>{'+source+'\nreturn rig})()}')();
};
