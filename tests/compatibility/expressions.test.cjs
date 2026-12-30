const assert=require('node:assert/strict'),test=require('node:test');
const {read,kernel}=require('../fixtures/kernel.cjs'),fixture=require('../fixtures/pmx-fixture.cjs');
const api=new Function([kernel(),read('engine/formats/pmx/pmx'),read('engine/animation/expression/expressions'),
 'return {parsePMX,rig,hybridSurface,expressionSelection,expressionMenu,inspectExpression}'].join('\n'))();
function model(){
 return api.parsePMX(fixture(1,1,0,2,[
  ['あ',3,1,1,[0,-.01,0]],['ｉ',3,1,1,[.012,0,0]],
  ['Jaw_Open',3,1,1,[0,-.02,0]],['まばたき',2,1,2,[0,-.012,0]],
  ['MASK',4,1,1,[0,0,.08]],['mask 2 from Mask',4,1,1,[0,.08,0]],
  ['EyeLookDown_L',2,1,1,[0,-.01,0]],['CheekSquint.L',4,1,2,[0,.01,0]],
  ['mouthDimpleLeft',3,1,2,[.01,0,0]],['自定义微笑',3,1,1,[0,.012,0]],
  ['にやり',3,1,2,[0,.01,0]],['口角上げ',3,1,2,[0,.015,0]],
 ]),true)
}
function init(){
 const m=model(),r=api.rig(m),s=r.surface=api.hybridSurface(m,r,[]);
 r.reset(0);s.reset();return {m,r,s}
}
test('PMX baseline resolves normalized names, variants, group references and mask exclusivity',()=>{
 const m=model(),all=m.expressionCatalog;
 assert.equal(m.jaw,m.presets.get('Jaw_Open'));
 assert.equal(all.find(v=>v.name==='ｉ').slot,'voweli');
 assert.equal(all.filter(v=>v.slot==='mouthsmile'&&v.primary).length,1);
 assert.equal(all.filter(v=>v.name==='自定义微笑'&&v.key).length,2);
 assert.equal(all.find(v=>v.name==='cycle').key,undefined);
 const {common,special}=api.expressionMenu(m,['自定义微笑']);
 assert.ok(common.includes('闭眼')&&common.includes('自定义微笑'));
 assert.ok(!common.includes('EyeLookDown_L')&&!common.includes('mouthDimpleLeft'));
 assert.deepEqual(special,['OO 眼','MASK','mask 2 from Mask']);
 assert.deepEqual(api.expressionSelection(m,['あ','MASK','闭眼','ｉ','OO 眼','mask 2 from Mask']),['ｉ','OO 眼','mask 2 from Mask']);
 assert.deepEqual(api.expressionSelection({presets:new Map([['VRM',[]]])},['VRM']),['VRM'])
});
test('compiled facial field fits a diagonal pull, relaxes on release and ignores gaze and mask shapes',()=>{
 const {s}=init(),h=s.handles.find(h=>h.label==='左脸颊');
 assert.ok(h);
 h.fit(.7,.7,[1,0,0],[0,1,0]);
 const active=Object.values(h.shapes);
 assert.equal(active.length,2);
 assert.ok(active.every(m=>m.target>.1));
 assert.ok(active.reduce((n,m)=>n+m.target,0)<=1.00001);
 for(let i=0;i<20;i++)s.advance(1/120,true);
 h.set(0,0);
 assert.ok(active.every(m=>m.target===0&&m.x>0));
 for(let i=0;i<180;i++)s.advance(1/120,true);
 assert.ok(active.every(m=>m.x===0));
 s.configureFields(['MASK','EyeLookDown_L','自定义微笑','自定义微笑']);
 assert.deepEqual(s.fieldKeys,['自定义微笑']);
 const handle=s.handles[0];assert.ok(handle.custom);
 handle.fit(0,.5,[1,0,0],[0,1,0]);assert.ok(handle.shape.target>.4);
 handle.set(0,0);assert.equal(handle.shape.target,0);
 s.configureFields([]);assert.ok(!s.handles.includes(handle));
 assert.ok(s.out.every(Number.isFinite))
});
test('Liver preview changes intensity, records favorites and custom handles, then clears the preview',()=>{
 const {m,r,s}=init();
 const el=()=>({children:[],append(...items){this.children.push(...items)}});
 const settings=el(),session={model:m,r,intensity:75,expression:m.expressionCatalog[2],favorites:[],faceBindings:[]};
 let records=0,renders=0;
 const state={session,settings,button:(text,click)=>({text,click}),record(){records++},renderParts(){}};
 const previous=global.document;
 try{
  global.document={createElement:el};
  api.inspectExpression(state,()=>renders++);
  const slider=settings.children.find(c=>c.textContent==='预览强度').children[1];
  const peak=()=>s.out.reduce((p,x)=>Math.max(p,Math.abs(x)),0);
  const full=peak();assert.ok(full>0);
  slider.value=25;slider.oninput();assert.ok(Math.abs(peak()*3-full)<1e-5);
  const click=text=>settings.children.find(c=>c.text===text).click();
  click('收藏到右键菜单');click('添加自定义拖动区域');click('清除预览');
  assert.deepEqual(session.favorites,['自定义微笑']);assert.deepEqual(session.faceBindings,session.favorites);
  assert.equal(records,2);assert.equal(renders,2);assert.equal(s.presetName,'')
 }finally{global.document=previous}
});
