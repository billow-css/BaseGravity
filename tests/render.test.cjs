const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const source=fs.readFileSync(require.resolve('../hybrid/render.js'),'utf8');
const layerDepthBias=new Function(source+';return layerDepthBias')();

test('render bias is monotonic and bounded to registered garment layers',()=>{
 assert.equal(layerDepthBias(0),0);
 assert.equal(layerDepthBias(1),0);
 assert.equal(layerDepthBias(2),.002);
 assert.equal(layerDepthBias(3),.004);
 assert.equal(layerDepthBias(9),.004)
});
