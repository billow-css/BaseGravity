'use strict';
const {joints}=require('../../engine/animation/motion/calibration.cjs');
// Index order is the ABI of active::joint. Keep names explicit.
const types=['hipSide','hip','knee','ankle','ankleSide','shoulder','elbow','spine',
 'lean','turn','spread','neck','neckYaw','collar','protract','upperRoll','wrist','wristSide','hipYaw'];
function header(){
 const values=i=>types.map(k=>joints[k][i]).join(',');
 return [
  '// Generated from engine/animation/motion/calibration.cjs by npm run build:world.',
  '#pragma once',
  'constexpr double lo[]={'+values(0)+'};',
  'constexpr double hi[]={'+values(1)+'};',
  'constexpr double deepKnee='+joints.deepKnee[1]+',deepFlex='+joints.deepAnkle[1]+',deepExtend='+(-joints.deepAnkle[0])+';',
  'constexpr double foreRollLimit='+joints.foreRoll[1]+',plainRollLimit='+joints.plainRoll[1]+';',''
 ].join('\n')
}
module.exports={header};
