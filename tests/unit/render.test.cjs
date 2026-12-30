const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const source=fs.readFileSync(require.resolve('../../engine/renderer/webgl/render.js'),'utf8');
test('materials use geometric depth and retain transparent cutouts',()=>{
 assert.doesNotMatch(source,/layerBias|renderLayers|gl_FragDepth/);
 assert.ok(source.includes('z*1.001-.06,z)'));
 assert.ok(source.includes('gl.enable(gl.DEPTH_TEST)')&&source.includes('if(c.a<.12)discard'))
});
