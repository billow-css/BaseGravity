// Standalone PMX fixtures. No packed model, borrowed bones or textures.
const fs=require('node:fs'),assert=require('node:assert/strict');
const source=require('../fixtures/kernel.cjs').read('engine/formats/pmx/pmx')+'\n'+require('../fixtures/kernel.cjs').kernel();
const {parsePMX,rig,hybridSurface}=new Function(source+';return {parsePMX,rig,hybridSurface}')();
const fixture=require('../fixtures/pmx-fixture.cjs');
let passed=0;
for(const style of [0,1,2,3,4])for(const enc of [0,1])for(const width of [1,2,4])for(const version of [2,2.1]){
 const m=parsePMX(fixture(enc,width,style,version),true);
 assert.equal(m.mats[0].english,'Goggles');assert.equal(m.presets.size,2);
 assert.ok(Math.abs(m.presets.get('OO 眼')[0][1]-.02)<1e-6);
 const r=rig(m),s=hybridSurface(m,r);
 assert.equal(r.hands.digits.length,0);assert.ok(s.setPreset('自定义微笑'));
 for(let j=0;j<20;j++){s.advance(1/120,true);r.step(1/120,9.8)}
 s.sync();s.display(true);
 assert.ok(s.out.every(Number.isFinite)&&s.base.every(Number.isFinite));
 assert.equal(r.limits.length,4);passed++
}
console.log(passed,'PMX fixture combinations OK')
