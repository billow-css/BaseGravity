const {test}=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const {read}=require('../fixtures/kernel.cjs');

function setup(){
 const stage=new EventTarget(),window=new EventTarget();
 const sim={origin:()=>[0,0,0],limits:[],height:1.68,top:{},extensions:{},drive:{enabled:true,phase:'stand'},
  trunk:{chest:{p:[0,1,0]},torso:()=>[[1,0,0],[0,1,0],[0,0,1]]}};
 const actor={r:sim,model:{name:'Fixture'}};
 const scene={actors:[actor],trace:()=>({owner:actor})};
 const messages=[],replies=[],panel={notes:[]};
 const state={
  window,stage,scene,sim,CustomEvent,document:{body:{classList:{contains:()=>false}}},
  player:true,loading:false,carry:null,drag:null,held:new Set(),turnCode:'KeyE',
  running:true,now:0,clock:0,performance:{now:()=>state.clock},
  pointer:null,fingerDrag:null,jawDrag:null,orbit:null,rightTouch:{},palmPins:new Map(),
  dirty:false,seeking:false,$:()=>({hidden:true,value:'9.81'}),
  cam:{eye:[0,1,1],forwardV:[0,0,-1]},canLead:()=>false,
  exploreCanAnswer:r=>r.drive.enabled,
  exploreGesture(r,kind,grip){
   replies.push(kind);
   return {sample(){},kind,age:0,duration:2,grip}
  },
  exploreHUD:()=>({note:s=>panel.notes.push(s),clear(){},wheel:m=>panel.wheel=m,
   update(linked,overPalm){Object.assign(panel,{linked,overPalm})}}),
  exploreHands:()=>({hide(){}})
 };
 window.povMouse={active:true};
 window.worldKernel={using:()=>true};
 window.addEventListener('basegravity:gesture',e=>messages.push(e.detail.gesture));
 const ui=vm.runInNewContext([read('engine/renderer/webgl/math'),read('engine/nerve/control/nerve-arms'),read('src/work/scripts/nerve-motion'),
  read('src/liver/behavior/programs'),read('src/liver/behavior/rules'),read('src/explore/explore'),
  // Exercise the shipping dispatcher with a synchronous clock. Record the
  // selected rule via the fixture gesture instead of spawning a browser worker.
  `function nerveScriptHost(log,command,changed){
   const handlers={};let state;
   return {
    run(src,_,options){
     state=options.state;
     if(src!==nervePrograms.shared['events.js'])throw Error('unexpected controller');
     nervePrograms.dispatch({
      rules:options.rules,state:()=>state,on:(key,fn)=>handlers[key]=fn,
      interrupt:()=>command('interrupt'),
      play(i){
       const rule=options.rules[i];
       if(options.sources[i]!==nervePrograms.template(rule))throw Error('unapproved rule');
       options.onRule(i);command('gesture',rule.action)
      }
     })
    },
    send(value,key,reading){state=reading;handlers[key]?.(value)},
    tick(t,read){state=read();handlers.tick(state)},stop(){changed(false)}
   }
  }`,
  'installExplore(scene,null,{})'].join('\n'),state);
 function key(type){
  const e=new Event(type,{cancelable:true});
  Object.defineProperties(e,{code:{value:'KeyE'},target:{value:stage}});
  window.dispatchEvent(e);
  return e.defaultPrevented
 }
 function tick(ms){state.clock+=ms;state.now+=ms/1000;ui.tick(state.clock)}
 tick(0);
 return {state,ui,tick,messages,replies,panel,down:()=>key('keydown'),up:()=>key('keyup')}
}

test('a tap sends one wave, a directional hold selects a gesture without camera motion',()=>{
 const {ui,tick,messages,replies,panel,down,up}=setup();
 assert.ok(down());tick(110);up();tick(250);
 assert.deepEqual(replies,['wave']);
 for(const [dx,dy,kind] of [[0,-40,'wave'],[40,0,'nod'],[0,40,'reach'],[-40,0,'hug']]){
  down();assert.ok(ui.move(dx,dy));
  assert.ok(!panel.wheel);tick(230);
  assert.ok(panel.wheel.open);up();tick(250);
  assert.equal(messages.at(-1),kind);assert.equal(replies.at(-1),kind)
 }
 assert.equal(messages.length,5);
 assert.deepEqual(panel.notes,[]);
 assert.equal(ui.move(1,1),false)
});

test('invitation, grip, wave response and release only change the reticle and motion',()=>{
 const {state,panel,tick,replies,down,up,messages}=setup();
 tick(910);
 state.canLead=()=>true;state.aimedHand=()=>({arm:{}});
 tick(80);
 assert.equal(panel.overPalm,true);
 state.drag={arms:[{}],sign:-1};
 tick(10);tick(1300);
 assert.equal(panel.linked,true);
 assert.equal(panel.overPalm,false);
 down();up();tick(100);
 state.drag=null;tick(20);tick(400);
 assert.equal(panel.linked,false);
 assert.deepEqual(messages,['wave']);
 assert.deepEqual(replies,['reach','wave']);
 assert.deepEqual(panel.notes,[])
});

test('idle invitation, scene veto, focus loss and manual grab share one owner',()=>{
 const {state,ui,tick,messages,replies,down,up}=setup();
 tick(910);
 assert.deepEqual(replies,['reach']);
 assert.ok(state.sim.extensions.exploreMotion);
 state.window.addEventListener('basegravity:gesture',e=>e.preventDefault(),{once:true});
 down();up();tick(950);
 assert.equal(state.sim.extensions.exploreMotion,undefined);
 assert.deepEqual(replies,['reach']);
 down();tick(260);ui.move(45,0);assert.ok(ui.cancel());up();
 down();tick(260);ui.move(45,0);state.stage.dispatchEvent(new Event('blur'));up();
 assert.deepEqual(messages,['wave']);
 state.pointer={};
 assert.equal(down(),false);
 state.pointer=null;down();up();tick(300);
 assert.ok(state.sim.extensions.exploreMotion);
 state.player=false;tick(30);
 assert.equal(state.sim.extensions.exploreMotion,undefined)
});

test('actor rules gate automatic and requested replies without disabling player inputs',()=>{
 const {state,down,up,tick,messages,replies}=setup();
 const a=state.scene.actors[0];
 const rule={event:'wave',action:'nod',delay:.5};
 a.profile={behavior:{enabled:false,rules:[rule]}};
 tick(1000);down();up();tick(600);
 assert.deepEqual(messages,['wave']);assert.deepEqual(replies,[]);
 a.profile.behavior={enabled:true,rules:[rule]};
 tick(20);down();up();tick(250);
 assert.deepEqual(replies,[]);
 tick(310);assert.deepEqual(replies,['nod']);
 state.player=false;tick(20);
 assert.equal(state.sim.extensions.exploreMotion,undefined)
});

test('Liver distance and dwell are continuous and an imported draft cannot execute itself',()=>{
 const {state,tick,replies}=setup();
 state.scene.actors[0].profile={behavior:{rules:[
  {event:'near',range:.8,delay:.4,action:'nod',source:'throw new Error()'}
 ]}};
 tick(1500);assert.deepEqual(replies,[]);
 state.cam.eye[2]=.7;tick(10);tick(300);
 state.cam.eye[2]=1;tick(30);
 state.cam.eye[2]=.7;tick(20);tick(300);
 assert.deepEqual(replies,[]);
 tick(120);assert.deepEqual(replies,['nod']);
 tick(700);assert.deepEqual(replies,['nod'])
});

test('behavior edits are detached, bounded, and preserve empty or disabled profiles',()=>{
 const rules=vm.runInNewContext(read('src/liver/behavior/rules')+'\nliverRules');
 const input={rules:[{event:'wave',action:'reach',arm:'left',range:-1,delay:30,duration:0},null,{event:'wave',action:'toString'}]};
 const copy=rules.normalize(input);
 assert.equal(copy.rules.length,1);
 assert.equal(copy.rules[0].delay,10);assert.equal(copy.rules[0].duration,.6);
 assert.equal(copy.rules[0].range,.25);assert.equal(input.rules[0].range,-1);
 assert.equal(rules.match(copy,'wave',.26,true),null);
 assert.equal(rules.match(copy,'wave',.25,true).arm,'left');
 assert.equal(rules.normalize({rules:[]}).rules.length,0);
 assert.equal(rules.match(rules.normalize({enabled:false}),'wave',0,true),null);
 assert.equal(rules.match(rules.normalize(),'near',1,false),null)
});

test('script consent stays in the window, applies to one asset and requires saving the exact source',()=>{
 const rules=vm.runInNewContext(read('src/liver/behavior/rules')+'\nliverRules');
 const data=rules.normalize({rules:[{event:'wave',action:'nod',source:'script'}]});
 const selection=rules.permissions('a');selection.add('script');
 assert.ok(!rules.allowed('a','script'));
 rules.commit('a',data,selection);
 assert.ok(rules.allowed('a','script'));
 assert.ok(!rules.allowed('b','script'));
 assert.ok(!rules.allowed('a','changed'));
 rules.permissions('a').clear();
 assert.ok(rules.allowed('a','script'));
 rules.commit('a',data,new Set());
 assert.ok(!rules.allowed('a','script'))
});

test('a gesture pressed before the next frame already uses the new actor profile',()=>{
 const {state,ui,tick,down,up,replies}=setup();
 ui.leave();
 state.scene.actors[0].profile={behavior:{rules:[{event:'wave',action:'nod',delay:.1}]}};
 down();up();tick(160);
 assert.deepEqual(replies,['nod'])
});
