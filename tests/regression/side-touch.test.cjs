'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const {read}=require('../fixtures/kernel.cjs');

// Use the real pointer, carry and release handlers with a fixed clock and
// selectable surface attachment. Positions are in the rolled camera frame.
function fixture(){
 const point=(x,y,z)=>({p:[x,y,z],radius:.055});
 const limb=(x,isLeg=false)=>({isLeg,a:point(x,0,-.52),b:point(x,0,-.59),
  c:point(x,0,-.8),d:point(x,0,-.7)});
 const left=limb(.2),right=limb(-.2),leg=limb(.6,true);
 const view={eye:[0,0,0],right:[0,1,0],up:[1,0,0],forward:[0,0,-1],turn:1.49,rollSpeed:0};
 const cam={eye:view.eye,rightV:view.right,upV:view.up,forwardV:view.forward,
  project:()=>[0,0,.7,100],move:(x,y)=>[x/100,y/100,0]};
 const carry={age:5,attached:true,lying:true,view,tilt:1,allowWrap:true,step(){},lower:0,eyeTarget:null};
 const surface={
  pick(){return this.hit},support(hit){return hit.s},
  start(hit){return this.hook={hit,s:hit.s,palm:hit.palm}},
  end(){this.hook=null},bindGrab(d,c){c.grip=d},nudge(){this.nudged=true;return true},
  stroke(){this.strokeCount++;return {stored:[0,0,0]}},strokeCount:0,slide(){}
 };
 const sim={surface,limits:[left,leg,right],top:point(0,0,-.35),drive:{enabled:true,strength:1},
  action:{response:true,touch(){}},pose:{fixed:new Map()},hands:{pick:hit=>hit.digit},
  outsideEye:(_,p)=>p,cameraRadius:.25,wake(){}};
 const window=new EventTarget();
 const stage={style:{},addEventListener(){},focus(){},clientWidth:640,clientHeight:480};
 const state={cam,carry,player:true,sim,stage,window,palmPins:new Map(),desktopMode:true,
  running:true,dirty:false,held:new Set(),turnCode:'KeyE',settling:0,handAt:null,seeking:false,
  yaw:0,pitch:0,flightEye:view.eye,pointer:null,drag:null,jawDrag:null,fingerDrag:null,
  mouthHover:null,orbit:null,cursor:null,debt:0,now:0,time:10000,
  $:id=>id==='rightPower'?null:{hidden:true,style:{}},camera:()=>cam,updateState(){},
  xy:e=>[e.x,e.y],ray:x=>[x/100,0,-1],pick:()=>null,mouthTarget:()=>null,
  setupParameters(){},bindAppButton(){},msg(){},ResizeObserver:class{observe(){}},Date:{now:()=>state.time}
 };
 vm.createContext(state);
 vm.runInContext([read('engine/renderer/webgl/math'),...[
  'src/explore/interaction/carry','src/app/events/touch','src/explore/interaction/release','src/explore/interaction/grab',
  'src/explore/interaction/hands','src/app/camera/navigation','src/app/events/input'
 ].map(read)].join('\n'),state);
 const event=button=>({button,x:0,y:0,target:{closest:()=>null},preventDefault(){}});
 function down(q,extras={},button=0){
  surface.hit={d:.7,p:q.p,s:{head:q===sim.top,weights:[[q,1]]},...extras};
  stage.onpointerdown(event(button))
 }
 function up(ms=75,button=0){
  state.time+=ms;
  if(button===2)window.dispatchEvent(Object.assign(new Event('pointerup'),{button}));
  stage.onpointerup(event(button));
  // Browsers subsequently notify the stage that pointer capture ended.
  stage.onlostpointercapture();
  const cue=carry.sideCue;
  carry.sideCue=null;
  return cue
 }
 return {state,down,up,left,right,leg,sim,carry,stage,surface,
  tickRight:()=>vm.runInContext('rightTouch.tick()',state)}
}

test('side taps use the original hand, finger and support, including unrigged palms',()=>{
 const {down,up,carry,left,right,leg,sim,state,surface}=fixture();
 for(const [q,extra,kind,arm] of [
  [left.d,{},'palm',0], [right.c,{p:[-.2,0,-.76]},'palm',1],
  [left.b,{palm:{weights:new Map([[{hand:right.d},.7]])}},'palm',1],
  [left.c,{digit:{hand:left.d}},'finger',0], [right.b,{},'arm',1],
  [left.c,{},'arm',0], [right.a,{},'shoulder',1], [sim.top,{},'head'], [leg.d,{},'leg']
 ]){
  state.time+=700;
  down(q,extra);
  assert.ok(state.pointer&&surface.hook);
  assert.ok(!carry.sideCue);
  const cue=up();
  assert.equal(cue.kind,kind);assert.equal(cue.arm,arm);
  assert.equal(cue.time,carry.age);assert.equal(cue.tilt,carry.tilt);
  assert.equal(cue.held,false);assert.equal(cue.repeat,false);
  assert.equal(surface.hook,null);assert.equal(state.pointer,null);
  assert.ok(!up(),'spurious second release should not enqueue another touch')
 }
});

test('short repeat is local to the side and region, a hold emits once upon release',()=>{
 const {down,up,left,right,state}=fixture();
 down(left.d);assert.equal(up().repeat,false);
 down(left.d);assert.equal(up().repeat,true);
 down(right.d);assert.equal(up().repeat,false);
 down(right.d);const hold=up(500);
 assert.equal(hold.held,true);assert.equal(hold.repeat,false);
 down(right.d);assert.equal(up().repeat,false);
 state.time+=600;
 down(right.d);assert.equal(up().repeat,false);
 down(right.b);assert.equal(up().repeat,false)
});

test('cancelled, interrupted, unstable or disabled touches cannot be replayed',()=>{
 const {down,up,carry,left,sim,state,stage}=fixture();
 down(left.d);stage.onpointercancel();assert.ok(!up());
 down(left.d);state.release();assert.ok(!up());
 down(left.d);carry.tilt=-1;carry.view.turn=-1.49;assert.ok(!up());
 down(left.d);carry.view.rollSpeed=1;state.stepCarry(1/120);carry.view.rollSpeed=0;
 assert.ok(!up());
 for(const [object,key,blocked] of [[sim.action,'response',false],[sim.drive,'enabled',false],[sim.drive,'strength',0],
  [carry,'allowWrap',false],[carry,'lowering',true],[carry,'tilt',0],[state,'running',false],
  [carry.view,'turn',-.74],[state,'player',false]]){
  const saved=object[key];object[key]=blocked;down(left.d);object[key]=saved;
  assert.ok(!up(),key)
 }
 down(left.d);assert.equal(up().kind,'palm')
});

test('dragging a finger or a facial control takes precedence over side responses',()=>{
 const {state,down,up,left,sim,stage}=fixture();
 const digit={hand:left.d,parts:[{p:left.d.p,q:[.2,0,-.65]}],palm:[1,0,0],length:.05,
  wrist:{rotation:[[1,0,0],[0,1,0],[0,0,1]]},curl:0,spread:0};
 down(left.d,{digit});stage.onpointermove({x:0,y:15});
 assert.ok(state.fingerDrag.curl>0);
 assert.ok(!up());
 const corner={set(v){this.value=v}};
 state.mouthTarget=()=>({corner});
 state.faceHandle=()=>({corner});state.moveFace=()=>corner.set(.5);
 down(sim.top);stage.onpointermove({x:6,y:0});
 assert.equal(corner.value,.5);
 assert.ok(!up());assert.equal(corner.value,0)
});

test('placing a hand near the player shoulder requires travel and preserves face pins',()=>{
 const {down,up,right,state,stage}=fixture();
 function move(destination){
  down(right.d);stage.onpointermove({x:24,y:0});
  assert.equal(state.drag.a,right.d);
  right.d.p=destination;
  return up(500)
 }
 const placed=move([-.29,.16,0]);
 assert.equal(placed.kind,'place');assert.equal(placed.arm,1);
 assert.ok(!move([-.29,.15,.005]));
 assert.ok(!move([.25,.18,-.50]));
 assert.ok(!move([0,0,-.305]));
 assert.ok(state.palmPins.has(right));
 assert.equal(state.drag,null)
});

test('right taps still push, sustained presses still indent, swipes do not become taps',()=>{
 const {down,up,left,sim,state,stage,surface,tickRight}=fixture();
 down(left.b,{},2);assert.equal(up(65,2).kind,'arm');assert.ok(surface.nudged);
 surface.nudged=false;
 down(sim.top,{},2);state.time+=450;tickRight();
 assert.ok(surface.hook.stroke);assert.ok(up(15,2).held);
 assert.ok(!surface.nudged&&!surface.hook);
 down(left.d,{},2);stage.onpointermove({x:25,y:0});tickRight();
 assert.ok(!up(55,2));assert.equal(surface.strokeCount,1);
 down(left.d,{},2);state.time+=250;
 for(let x=2;x<11;x+=2){stage.onpointermove({x,y:0});tickRight()}
 assert.ok(!up(70,2));assert.equal(surface.strokeCount,6);
 assert.ok(!surface.nudged&&!surface.hook)
});

test('G on a settled side answers a single hand through its target and yields to direct control',()=>{
 const {state,sim,carry,left,right}=fixture();
 state.cam.eye[1]=.32;
 state.cam.project=()=>[320,240,.7,100];
 sim.trunk={chest:{p:[0,.32,-.73]}};
 const eye=state.flightEye.slice(),hand=left.d.p.slice();
 state.leadHands();
 assert.ok(state.nearHands());
 const grip=state.drag;
 assert.equal(grip.a,left.d);assert.equal(grip.sideTilt,carry.tilt);
 const sample=t=>{state.now=t;state.updateGrip();return grip.target[2]};
 assert.equal(sample(.28),-.33);
 assert.ok(Math.abs(sample(1)+.43)<1e-9);
 assert.ok(Math.abs(sample(1)+.43)<1e-9,'no accumulation on additional calls');
 assert.equal(sample(2.15),-.33);
 assert.deepEqual(state.flightEye,eye);assert.deepEqual(left.d.p,hand);
 assert.equal(state.palmPins.size,0);
 state.release();state.leadHands();assert.ok(state.nearHands());
 const current=state.drag;
 state.now+=1;
 for(const [obj,key,value] of [[state,'pointer',{}],[state,'fingerDrag',{}],
  [current,'shift',[10,0]],[sim.action,'response',false],[carry,'tilt',0]]){
  const saved=obj[key];obj[key]=value;
  state.updateGrip();assert.equal(current.target[2],-.33,key);
  obj[key]=saved;
 }
 state.updateGrip();assert.ok(current.target[2]<-.4);
 assert.ok(state.nearHands());
 assert.equal(current.pair.a,right.d);
 assert.equal(current.target[2],-.33);assert.equal(current.pair.target[2],-.33);
 assert.deepEqual(state.flightEye,eye)
});
