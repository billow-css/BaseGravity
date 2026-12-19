'use strict';
// Structural stops in radians. Signed pairs are [minimum, maximum] in
// the native joint frame. Free travel and compliance belong to the actor.
const rad=x=>x*Math.PI/180;
const pair=(negative,positive=negative)=>[-rad(negative),rad(positive)];
const neck={turn:75,side:36,forward:48,back:40}; // legacy UI accepts degrees
const joints={
 hipSide:pair(53),hip:pair(47,155),knee:[0,2.36],ankle:pair(42),ankleSide:pair(22),
 shoulder:pair(100,178),elbow:[0,2.48],spine:pair(32,62),lean:pair(34),turn:pair(47),
 spread:pair(60,177),neck:pair(neck.back,neck.forward),neckYaw:pair(neck.turn),
 collar:pair(17,35),protract:pair(24,37),upperRoll:pair(136),wrist:pair(76),
 wristSide:pair(34),hipYaw:pair(49),foreRoll:pair(113),plainRoll:pair(78),
 fingerBase:pair(25,78),fingerMiddle:pair(5,87),fingerTip:pair(6,51),
 thumbBase:pair(34,33),thumbMiddle:pair(12,48),thumbTip:pair(6,49),
 thumbFan:pair(34),indexFan:pair(22),middleFan:pair(15),ringFan:pair(17),littleFan:pair(24),
 deepKnee:[0,2.72],deepAnkle:[-1.2,1.32],neckSide:pair(neck.side)
};
module.exports={joints,neck};
