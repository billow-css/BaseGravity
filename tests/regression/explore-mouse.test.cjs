const {test}=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const vm=require('node:vm');
const source=readFileSync(require.resolve('../../src/explore/player/pov.js'),'utf8');
const tick=()=>new Promise(resolve=>setImmediate(resolve));

function fixture(host='macos'){
 const window=new EventTarget(),document=new EventTarget();
 const reticle={style:{},append(){},hidden:true};
 const requests=[],releases=[];
 const stage={clientWidth:800,clientHeight:400,classList:{toggle(){},remove(){}},
  getBoundingClientRect:()=>({left:100,top:50,width:800,height:400}),
  focus(){state.focused=true},onpointerdown(){state.pointer={}},onpointermove(){},onpointerup(){state.pointer=null}};
 document.createElement=()=>({style:{}});
 document.exitPointerLock=()=>{document.pointerLockElement=null};
 if(host!=='web')window.BGBundle={platform:host};
 if(host==='macos'){
  window.BGDesktop={captureMouse(id,point){
   if(!point){releases.push(id);return Promise.resolve(true)}
   return new Promise((resolve,reject)=>requests.push({id,point,resolve,reject}))
  }};
 }
 const state={window,document,stage,reticle,requests,releases,player:true,carry:null,held:new Set(),
  innerWidth:1000,innerHeight:500,panel:false,$:()=>({hidden:true}),camera(){},dirty:false,
  pointer:null,fingerDrag:null,jawDrag:null,drag:null,orbit:null,cam:null,cursor:null,yaw:0,pitch:0,
  rightTouch:{stop(){}},release(){state.pointer=null},clamp:(x,lo,hi)=>Math.max(lo,Math.min(hi,x))};
 vm.runInNewContext(source,state);
 state.mouse=state.installPovMouse(reticle,()=>!state.panel,()=>state.mouse.sync());
 return state
}
function fire(target,type,data={}){
 target.dispatchEvent(Object.assign(new Event(type,{cancelable:true}),data))
}
async function capture(state){
 state.mouse.enter();
 const req=state.requests.at(-1);
 assert.equal(state.mouse.active,false);
 req.resolve(true);await tick();
 assert.ok(state.mouse.active);
 assert.equal(state.reticle.hidden,false);
 return req.id
}

test('Explore uses only native relative motion, including beyond viewport edges and during a grip',async()=>{
 const s=fixture(),id=await capture(s);
 assert.equal(s.requests[0].point.x,.5);
 assert.equal(s.requests[0].point.y,250/500);
 for(let i=0;i<30;i++)assert.equal(s.mouse.nativeMotion(id,80,0),true);
 assert.ok(Math.abs(s.yaw+6)<1e-9);
 fire(s.document,'mousemove',{movementX:500,movementY:500});
 assert.equal(s.pitch,0);
 fire(s.document,'mousedown',{button:0});
 assert.ok(s.pointer);
 s.mouse.nativeMotion(id,1200,0);
 assert.equal(s.reticle.style.left,'800px');
 fire(s.document,'mouseup',{button:0});
 assert.equal(s.pointer,null);
 s.mouse.nativeMotion(id,0,40);
 assert.equal(s.pitch,.1);
 s.mouse.nativeLost(id);
 assert.equal(s.mouse.active,false);
 assert.equal(s.mouse.nativeMotion(id,100,0),false);
 assert.equal(s.reticle.hidden,true);
 assert.deepEqual(s.releases,[])
});

test('Explore routes native motion to an open gesture wheel and cleans up on focus loss',async()=>{
 const s=fixture(),id=await capture(s);
 const motions=[];
 let open=true;
 s.window.explore={move(x,y){motions.push([x,y]);return open},leave(){open=false}};
 s.mouse.nativeMotion(id,-80,24);
 assert.deepEqual(motions,[[-80,24]]);
 assert.equal(s.yaw,0);
 assert.equal(s.pitch,0);
 fire(s.window,'blur');
 assert.equal(open,false);
 assert.equal(s.mouse.active,false)
});

test('Explore frees the Mac cursor on panels, Work, carry, focus loss and dismissal',async()=>{
 for(const action of [
  s=>{s.panel=true;s.mouse.sync()},s=>{s.player=false;s.mouse.sync()},
  s=>{s.carry={};s.mouse.sync()},s=>fire(s.window,'blur'),s=>fire(s.window,'pagehide'),
  s=>{s.document.hidden=true;fire(s.document,'visibilitychange')},
  s=>{fire(s.window,'keydown',{code:'AltLeft'});fire(s.window,'keyup',{code:'AltLeft'})}
 ]){
  const s=fixture(),id=await capture(s);
  s.held.add('KeyW');
  action(s);s.mouse.leave();
  assert.deepEqual(s.releases,[id]);
  assert.equal(s.mouse.active,false);
  assert.equal(s.held.size,0);
  assert.equal(s.reticle.hidden,true)
 }
});

test('late Mac responses and old input never capture a new session, Alt shortcuts keep it',async()=>{
 const s=fixture();
 s.mouse.enter();s.mouse.leave();
 const id=await capture(s);
 s.requests[0].resolve(true);await tick();
 s.mouse.nativeLost(s.requests[0].id);
 assert.equal(s.mouse.nativeMotion(s.requests[0].id,800,200),false);
 assert.equal(s.yaw,0);
 fire(s.window,'keydown',{code:'AltRight'});
 fire(s.window,'keydown',{code:'KeyR',altKey:true});
 fire(s.window,'keyup',{code:'AltRight'});
 assert.ok(s.mouse.active);
 s.mouse.leave();
 assert.deepEqual(s.releases,[s.requests[0].id,id])
});

test('Mac refusal leaves the cursor free and a second attempt can capture',async()=>{
 const s=fixture();
 s.mouse.enter();s.requests[0].resolve(false);await tick();
 assert.equal(s.mouse.active,false);
 assert.equal(s.reticle.hidden,true);
 s.mouse.enter();s.requests[1].reject(Error('inactive'));await tick();
 assert.equal(s.mouse.active,false);
 await capture(s)
});

for(const host of ['web','windows'])test(host+' consumes each locked delta once',()=>{
 const s=fixture(host);
 s.stage.requestPointerLock=()=>{s.document.pointerLockElement=s.stage};
 s.mouse.enter();fire(s.document,'pointerlockchange');
 assert.ok(s.mouse.active);
 fire(s.document,'mousemove',{movementX:100,movementY:40});
 assert.equal(s.yaw,-.25);assert.equal(s.pitch,.1);
 s.document.pointerLockElement=null;fire(s.document,'pointerlockchange');
 assert.equal(s.mouse.active,false);
 assert.equal(s.reticle.hidden,true)
});

test('Desktop never displays an unlocked reticle when pointer lock is missing or refused',async()=>{
 for(const host of ['macos','windows']){
  const s=fixture(host);
  delete s.window.BGDesktop;
  for(const request of [undefined,()=>{throw Error('denied')},()=>Promise.reject(Error('no gesture'))]){
   s.stage.requestPointerLock=request;
   s.mouse.enter();await tick();
   assert.equal(s.mouse.active,false);
   assert.equal(s.reticle.hidden,true);
   s.stage.onpointermove({movementX:80,movementY:0});
   assert.equal(s.yaw,0)
  }
  s.stage.requestPointerLock=()=>{};
  s.mouse.enter();fire(s.document,'pointerlockerror');
  assert.equal(s.mouse.active,false);
  s.stage.requestPointerLock=()=>{s.document.pointerLockElement=s.stage};
  s.stage.onpointerdown({button:0,target:{closest:()=>null}});
  assert.ok(s.focused);
  fire(s.document,'pointerlockchange');
  assert.ok(s.mouse.active);
  assert.equal(s.reticle.hidden,false);
  s.document.pointerLockElement=null;s.mouse.sync();
  assert.equal(s.mouse.active,false);
  assert.equal(s.reticle.hidden,true)
 }
});

test('a late refusal cannot cancel a subsequent WebView2 request',async()=>{
 const s=fixture('windows');
 let reject;
 s.stage.requestPointerLock=()=>new Promise((_,fail)=>{reject=fail});
 s.mouse.enter();s.mouse.leave();
 s.stage.requestPointerLock=()=>Promise.resolve();
 s.mouse.enter();reject(Error('old request'));
 fire(s.document,'pointerlockerror');await tick();
 s.document.pointerLockElement=s.stage;fire(s.document,'pointerlockchange');
 assert.ok(s.mouse.active);
 s.mouse.leave();
 assert.equal(s.document.pointerLockElement,null)
});

test('a normal browser without pointer lock retains the free pointer fallback',()=>{
 const s=fixture('web');
 s.mouse.enter();
 assert.ok(s.mouse.active);
 s.stage.onpointermove({movementX:40,movementY:0});
 assert.equal(s.yaw,-.1)
});
