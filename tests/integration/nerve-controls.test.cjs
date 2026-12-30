'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {read}=require('../fixtures/kernel.cjs');
const {actor,createWorldKernel,dt,modules}=require('../fixtures/world-fixture.cjs');
const {motion,programs,rules,suggest,control}=new Function('module',[
 modules,...['engine/nerve/control/nerve-arms','src/explore/interaction/gestures','src/work/scripts/nerve-motion',
  'src/liver/behavior/programs','src/liver/behavior/rules','src/editor/completion/nerve-complete'].map(s=>read(s)),
 'return {motion:nerveMotion,programs:nervePrograms,rules:liverRules,suggest:nerveSuggestions,control:nerveControl}'
].join('\n'))();

async function standing(){
 const a=await actor(0,false,true),{r}=a,w=createWorldKernel(true);
 w.bind(a);r.drive.enabled=true;
 for(let i=0;i<240;i++)r.step(dt,9.81);
 return {a,r,arms:r.limits.filter(l=>!l.isLeg),w}
}
const tracks={leftArm:[[0,0],[.4,80],[1.8,80]],leftIndex:[[0,0],[.25,.85]]};
test('A JS layer moves a free arm through the 2.0 solver, with independent fingers and timed release',async()=>{
 const {a,r,arms,w}=await standing(),events=[];
 const m=motion.create(a,null,(...args)=>events.push(args));
 m.command('compose',['lift',{tracks}]);
 r.extensions.workMotion=m.sample;
 const start=arms.map(l=>l.d.p.slice());
 for(let i=0;i<95;i++)r.step(dt,9.81);
 const frame=m.sample(dt);
 assert.equal(frame.packet.length,103);
 assert.ok(frame.packet.every(Number.isFinite));
 assert.ok(w.using(r));
 assert.ok(arms[0].d.p[2]>start[0][2]+.2,'left hand moved forward');
 assert.ok(Math.abs(arms[1].d.p[2]-start[1][2])<.1);
 assert.equal(r.pose.fixed.size,0);assert.equal(r.action.clip,null);
 const fingers=frame.digits.filter(Boolean);
 assert.equal(fingers.length,1);
 assert.equal(fingers[0].bend,.85);
 m.command('layerWeight',['lift',.5,.1]);
 for(let i=0;i<14;i++)r.step(dt,9.81);
 assert.equal(m.layers[0].weight,.5);
 m.command('removeLayer',['lift',.15]);
 for(let i=0;i<24;i++)r.step(dt,9.81);
 assert.deepEqual(events,[['layerStart','lift'],['layerEnd','lift']]);
 assert.equal(m.sample(dt),null)
});

test('Disjoint tracks can overlap; malformed and held tracks cannot take over',async()=>{
 const {a,arms}=await standing();
 const grip={arms:[arms[0]],other:arms[1]};
 const m=motion.create(a,grip,()=>{});
 assert.throws(()=>m.command('compose',['hold',{tracks}]),/牵引/);
 for(const k of [{x:[[0,0],[1,0]]},{leftArm:[[0,0],[1,NaN]]},{nod:[[1,0],[1,4]]},{leftCurl:[[0,0],[1,2]]}])
  assert.throws(()=>motion.makeLayer('bad',{tracks:k}));
 m.command('compose',['turn',{tracks:{turn:[[0,3],[1,30]]}}]);
 m.command('compose',['bend',{tracks:{rightKnee:[[0,0],[1,10]]}}]);
 assert.equal(m.sample(dt,null),null);
 assert.equal(m.sample(.3,grip).packet.filter((v,i)=>i>0&&i%3===0&&v>0).length,2);
 m.command('face',[{blink:.4},0]);m.sample(dt,grip);
 assert.equal(a.r.extensions.nerveFace.active,false,'unavailable shapes never hold a layer open');
 m.clear();assert.equal(a.r.extensions.nerveFace,undefined);assert.equal(m.layers.length,0)
});

test('Drive, pose and bounded impulse use the selected rig only',async()=>{
 const {a,r,w}=await standing();
 window.worldKernel=w;
 const p={a,reading:()=>({time:10}),interrupt(){}};
 control('drive',[false],p);assert.equal(r.drive.enabled,false);
 control('pose',['stand'],p);assert.equal(r.drive.enabled,true);
 assert.throws(()=>control('pose',['wrong'],p));
 assert.throws(()=>control('impulse',[[0,Infinity,0]],p));
 let n=0;r.push=()=>n++;
 control('impulse',[[0,0,.4]],p);control('impulse',[[0,0,.4]],p);
 assert.equal(n,1)
});

test('Asset dispatch, helper module and action are authorized independently; generated code is editable',async()=>{
 const cfg=rules.normalize({shared:{'events.js':'events','poses.js':'helpers'},rules:[{event:'wave',action:'nod',source:'rule'}]});
 const allow=s=>rules.allowed('asset',s);
 const build=()=>programs.program(cfg,allow);
 const base=build();
 assert.equal(base.src,programs.shared['events.js']);
 assert.equal(base.options.library,programs.shared['poses.js']);
 assert.match(base.options.sources[0],/actor\.compose/);
 assert.match(programs.work(),/actor\.compose/);
 rules.commit('asset',cfg,new Set(['events','rule']));
 const allowed=build();
 assert.equal(allowed.src,'events');assert.equal(allowed.options.sources[0],'rule');
 assert.equal(allowed.options.library,programs.shared['poses.js']);
 assert.equal(programs.program(cfg,allow,{},null,0,'poses.js').options.library,'helpers');
 assert.ok(!rules.allowed('another','rule'));
 assert.ok(!rules.allowed('asset','helpers'));
 assert.ok(!('source' in allowed.options.rules[0]));
 cfg.shared['events.js']+='x';assert.equal(build().src,base.src)
});

test('JS completion separates local tracks, state, event files and shared lab calls',()=>{
 const names=(s,c)=>suggest(s,c)?.items.map(x=>x.name)||[];
 assert.deepEqual(names('actor.com'),['compose']);
 assert.deepEqual(names("actor.on('la"),['layerStart','layerEnd','land']);
 assert.deepEqual(names('actor.state().di',{liver:true}),['distance']);
 assert.deepEqual(names('actor.physics.re'),['release']);
 assert.deepEqual(names('const tracks = { leftInd'),['leftIndex']);
 assert.deepEqual(names('actor.face({ sm'),['smile']);
 assert.deepEqual(names('actor.wa'),['wake','walk']);
 assert.deepEqual(names('actor.wa',{lab:true}),['wake','walk']);
 assert.deepEqual(names('poses.re',{liver:true,library:'export function remap(){}'}),['remap']);
 assert.deepEqual(names('// actor.'),[]);
 assert.deepEqual(names("actor.play('re",{liver:true,rules:[{file:'reach.js'}]}),['reach.js'])
})

test('A script-only behavior needs no gesture and cannot run before explicit approval',()=>{
 const profile=rules.normalize({rules:[{event:'wave',source:'custom'}]});
 const build=allow=>programs.program(profile,allow);
 assert.equal(profile.rules[0].action,'script');
 assert.equal(build(()=>false).options.rules[0].enabled,false);
 assert.equal(build(()=>true).options.sources[0],'custom');
 assert.equal(build(()=>true).options.rules[0].enabled,true);
 const options=suggest("if (event === 'li",{liver:true}).items;
 assert.deepEqual(options.map(i=>i.name),['linked'])
});

test('A supported expression blends and clears without taking any joint',async()=>{
 const {a,r}=await standing();
 const weights=[];
 a.model.presets=new Map([['微笑',[[0,0,.003,0]]],['eyeLookUp',[[1,0,.004,0]]]]);
 r.surface.nerveMorph=()=>({draw:x=>weights.push(x)});
 assert.deepEqual(motion.available(a),['smile']);
 const m=motion.create(a,null,()=>{});
 m.command('face',[{smile:.7},0]);
 assert.equal(m.sample(dt),null);
 r.extensions.nerveFace.draw();
 assert.deepEqual(weights,[.7]);assert.equal(m.occupied.size,0);
 m.command('face',[{},0]);m.sample(dt);
 assert.equal(m.age,m.duration);m.clear();
 assert.ok(!r.extensions.nerveFace)
});
