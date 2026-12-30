const {readSource}=require('../source-files.cjs');
const read=f=>readSource(__dirname+'/../../../engine/physics/js/'+f+'.js');
const between=(s,a,b)=>s.slice(s.indexOf(a),b?s.indexOf(b):undefined);
const rig=read('rig'),surface=read('surface'),scene=read('scene'),player=read('player');
const code=[between(rig,'function swing','const jointPresets'),between(rig,'function articulateHands'),between(surface,'function hybridSurface','function meshPicker'),read('ball'),between(player,'function supportMesh','function carryBlend'),between(player,'function carryArc'),between(scene,'function collisionMesh','function makePlinth'),between(scene,'function contactPlanes','function makeScene')].join('\n');
const acorn={};
new Function('exports','module',process.binding('natives')['internal/deps/acorn/acorn/dist/acorn'])(acorn,{exports:acorn});
const parse=code=>acorn.parse(code,{ecmaVersion:'latest',allowReturnOutsideFunction:true});
module.exports={parse,code,read,between,rig,surface,scene,player};
if(require.main===module){
 const types={};
 function scan(n){
 if(!n||typeof n!=='object')return;
 if(n.type){
  let t=n.type+(n.operator||'');types[t]=(types[t]||0)+1;
  if(['AssignmentExpression','ChainExpression','ForOfStatement'].includes(n.type)&&(!n.left||n.left.type==='ArrayPattern'||n.left.type==='ObjectPattern'))console.log(code.slice(n.start,n.end).slice(0,107))
 }
 Object.values(n).forEach(scan)}
 scan(parse(code));console.log(types)
}
