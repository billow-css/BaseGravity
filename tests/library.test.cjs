const {test}=require('node:test');
const assert=require('node:assert/strict'),fs=require('node:fs');
const source=fs.readFileSync(__dirname+'/../desktop/library.js','utf8');
const snapshot=new Function(source+';return librarySnapshot')();

test('library snapshots retain bytes, relative texture paths and file types',async()=>{
 const model=new File(['mesh'],'sample.pmx');
 const map=new File(['png'],'color.png',{type:'image/png'});
 Object.defineProperty(map,'webkitRelativePath',{value:'sample/tex/color.png'});
 const copy=await snapshot([model,map]);
 const parts=structuredClone(copy.parts);
 assert.equal(parts.length,2);
 assert.equal(parts[1].path,'sample/tex/color.png');
 assert.equal(parts[1].type,'image/png');
 assert.equal(new TextDecoder().decode(parts[0].bytes),'mesh');
 assert.equal(new TextDecoder().decode(parts[1].bytes),'png')
});
test('same content deduplicates, while different skins and mesh formats remain independent',async()=>{
 const id=async(name,color)=> (await snapshot([new File(['mesh'],name),new File([color],'map.png')])).id;
 const a=await id('model.pmx','red');
 assert.equal(a,await id('copy.PMX','red'));
 assert.notEqual(a,await id('model.pmx','blue'));
 assert.notEqual(a,await id('model.glb','red'))
});
