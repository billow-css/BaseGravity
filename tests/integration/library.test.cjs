const {test}=require('node:test');
const assert=require('node:assert/strict'),fs=require('node:fs');
const source=fs.readFileSync(__dirname+'/../../src/scene/library/library.js','utf8');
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
const palette=new Function(source+';return spritePalette')();
test('pixel avatar ignores background and separates crown, face and accent colours',()=>{
 const n=64,pixels=new Uint8Array(n*n*4);
 for(let y=0;y<n;y++)for(let x=0;x<n;x++){
  const bg=x<19||x>45||y<10||y>47;
  pixels.set(bg?[0,255,0,0]:y<27?[42,72,187,255]:x===29?[255,30,50,255]:[225,196,171,255],(n*y+x)*4)
 }
 const p=palette(pixels,n);
 assert.deepEqual(p.main,[42,72,187]);assert.deepEqual(p.face,[225,196,171]);
 assert.ok(p.eye[0]<p.face[0]);assert.ok(p.back[0]>p.main[0]);
 assert.deepEqual(palette(pixels,n),p)
});
test('both pixel presets use the same character palette and distinct silhouettes',()=>{
 const canvas={width:0,height:0};
 let rects=[];
 canvas.getContext=()=>({fillRect(...args){rects.push([this.fillStyle,...args])}});
 canvas.toDataURL=()=>{const r=rects;rects=[];return r};
 const {pixelHeads,spriteKind}=new Function('document',source+';return {pixelHeads,spriteKind}')({createElement:()=>canvas});
 const sample=new Uint8Array(64*64*4);
 for(let i=0;i<sample.length;i+=4)sample.set([48,149,203,255],i);
 const result=pixelHeads(sample,64);
 assert.deepEqual(Object.keys(result),['human','beast']);
 assert.notDeepEqual(result.human,result.beast);
 for(const art of Object.values(result))assert.ok(art.some(([color])=>color==='rgb(48,149,203)'));
 assert.equal(spriteKind({bones:[],mats:[{label:'Hair'}]}),'human');
 assert.equal(spriteKind({bones:[{label:'Tail_01'}],mats:[] }),'beast')
});
