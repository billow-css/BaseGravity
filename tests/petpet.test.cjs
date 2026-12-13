const {test}=require('node:test');
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const script=fs.readFileSync(__dirname+'/../desktop/petpet.js','utf8');

function fixture(){
 const played=[],nodes=[],files=[];
 const node=()=>({style:{},setAttribute(){},append(...items){nodes.push(...items)},classList:{add(){},remove(){}}});
 const surface={
  hook:null,start(hit){this.hook={hit}},slide(hit){this.hook.hit=hit},end(){this.hook=null}
 };
 const sim={surface},scene={trace:()=>({hit:{d:1},owner:{r:sim}}),activate(){}};
 const env={
  $:()=>({...node(),hidden:true}),stage:{...node(),clientWidth:800,clientHeight:600},
  performance:{now:()=>env.time},time:0,document:{createElement:node},
  window:{povMouse:{active:true},castScene:scene},
  Image:class{set src(url){files.push(url)}},
  Audio:class{constructor(url){this.url=url;files.push(url)}play(){played.push(this.url);return Promise.resolve()}},
  localStorage:{getItem:()=>null},camera:()=>({}),cam:{},ray:()=>[],sim,
  clamp:(v,a,b)=>Math.min(b,Math.max(a,v)),dirty:false,player:true,running:true,
  drag:null,pointer:null,jawDrag:null,fingerDrag:null,orbit:null,seeking:false,
  handAt:null,mouthHover:null,carry:null,settling:0
 };
 const hand=vm.runInNewContext(script+';makePetHand()',env);
 return {hand,env,surface,scene,played,nodes,files}
}
test('quick right click produces one soft contact, plays a sound and releases',()=>{
 const {hand,surface,played,files}=fixture();
 assert.equal(files.length,13);
 for(const f of files){
  const bytes=fs.readFileSync(__dirname+'/../'+f);
  assert.equal(bytes.subarray(0,4).toString(),f.endsWith('.ogg')?'OggS':'GIF8')
 }
 assert.ok(hand.start(40,50,true));hand.lift();hand.tick(50);hand.draw();
 assert.ok(surface.hook.pressureScale<1&&surface.hook.pet);
 assert.equal(played.length,1);
 hand.tick(125);assert.equal(surface.hook,null);
 hand.tick(235);assert.equal(hand.active,false)
});
test('stroking stays with the original actor, mutes on loss of contact and respects selection',()=>{
 const {env,scene,hand,surface,played,nodes}=fixture();
 env.pointer={a:env.sim};assert.equal(hand.start(20,40,true),false);
 env.pointer=null;env.carry={attached:true};
 assert.ok(hand.start(20,40,false));
 env.time=200;hand.move(90,40);hand.tick(200);
 assert.equal(played.length,2);assert.equal(env.drag,null);
 const trace=scene.trace;
 scene.trace=()=>({owner:{r:{}},hit:{d:2}});
 hand.move(160,40);hand.tick(410);
 assert.equal(surface.hook,null);assert.equal(played.length,2);
 nodes.find(n=>n.id==='petVolume').value=0;
 scene.trace=trace;hand.move(80,40);hand.tick(620);
 assert.ok(surface.hook.pet);assert.equal(played.length,2);
 env.carry=null;hand.tick(640);assert.equal(surface.hook,null);
 assert.equal(hand.active,false)
});
