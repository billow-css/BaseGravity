'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {Worker,MessageChannel}=require('node:worker_threads');
const {read}=require('../fixtures/kernel.cjs');
const {actor,createWorldKernel,dt}=require('../fixtures/world-fixture.cjs');
const {methods,worker,bind,suggest,normalize,valid}=new Function([
 ...['runtime/nerve/nerve-data','src/work/scripts/nerve-motion','src/work/scripts/nerve-session',
    'src/editor/files/nerve-files','src/editor/completion/nerve-complete','src/liver/behavior/rules'].map(read),
 'return {methods:nerveMethods,worker:nerveRuntimeSource,bind:nerveBinding,suggest:nerveSuggestions,normalize:liverRules.normalize,valid:nerveName}'
].join('\n'))();

test('All lab entries are offered in Work, behavior files and the lab',()=>{
 const names=(prefix,context)=>suggest(prefix,context).items.map(e=>e.name);
 for(const context of [{},{lab:true},{liver:true,file:'events.js'},{liver:true}]){
  const options=names('actor.',context);
  for(const key of methods)assert(options.includes(key),key);
  if(context.lab)assert.deepEqual(options.sort(),[...methods].sort());
  assert.deepEqual(names('actor.hand.h',context),['hold']);
  assert.deepEqual(names('actor.environment.se',context),['setRise']);
  assert.deepEqual(names("actor.on('phy",context),['physics']);
  assert.deepEqual(names("actor.load('ru",{...context,motions:['run.fbx','jump.fbx']}),['run.fbx'])
 }
});

test('Script file metadata survives reload and removed shared overrides stay deleted',()=>{
 assert.equal(valid(' 走路 '),'走路.js');
 assert.equal(valid('x.mjs'),'x.mjs');
 for(const k of ['.js','..','a/b','a:b','', 'x'.repeat(62)])assert.equal(valid(k),'');
 const saved=normalize({rules:[],names:{'poses.js':'tools.js','events.js':null,extra:'ignored'},
  shared:{'events.js':'deleted','poses.js':'valid'}});
 assert.deepEqual(saved.rules,[]);
 assert.deepEqual(saved.names,{'poses.js':'tools.js','events.js':null});
 assert.deepEqual(saved.shared,{'poses.js':'valid'});
 assert.deepEqual(normalize(saved),saved)
});

// Node imports JS data URLs instead of browser blob URLs. Run the actual
// generated offline bundle with the same isolated message port and rig data.
async function launch(t,src){
 const a=await actor(0,false,true);
 const physics=createWorldKernel(true);
 physics.bind(a);a.r.drive.enabled=true;
 for(let i=0;i<240;i++)a.r.step(dt,9.81);
 const binding=bind({a},()=>{},()=>{});
 const w=new Worker(`
  const {parentPort}=require('node:worker_threads');
  global.self=global;
  global.Blob=class{constructor(parts){this.src=parts.join('')}};
  URL.createObjectURL=b=>'data:text/javascript;base64,'+Buffer.from(b.src).toString('base64');
  URL.revokeObjectURL=()=>{};
  parentPort.once('message',packet=>self.onmessage(packet));
  ${worker}`,{eval:true});
 const {port1,port2}=new MessageChannel();
 t.after(()=>{port1.close();binding.detach();return w.terminate()});
 const logs=[];
 function wait(until){
  return new Promise((resolve,reject)=>{
   const error=e=>{cleanup();reject(e)};
   function cleanup(){w.off('error',error);port1.off('message',receive)}
   function receive([key,value]){
    if(key==='error')return error(Error(value));
    if(key==='log')logs.push(value);
    if(key==='frame')binding.frame(value);
    if(key===until){cleanup();resolve()}
   }
   w.once('error',error);port1.on('message',receive)
  })
 }
 const ready=wait('ready');
 w.postMessage({data:{...binding.data,state:{time:0,active:true},src},ports:[port2]},[port2]);
 await ready;
 async function send(time,value){
  const done=wait('done');
  port1.postMessage([value?'message':'tick',value,{time,active:true},binding.input()]);
  return done
 }
 return {a,binding,logs,send}
}

test('The offline worker walks, blends a local track, reads the solver and returns ownership',{timeout:10000},async t=>{
 const {a,binding,logs,send}=await launch(t,`export default function setup(actor){
   actor.walk(2)
   actor.compose('lift',{tracks:{leftArm:[[0,0],[.2,44],[1,0]]}})
   let n=0
   actor.on('physics',()=>{
    if(++n===24&&actor.sense().position.length===3&&actor.dynamics().mass>0&&actor.joint('leftArm'))actor.cue('read')
   })
   actor.on('layerEnd',id=>actor.cue('end '+id))
   actor.on('message',()=>{
    actor.interrupt()
    const temp=actor.handoff('external')
    if(!actor.walk(1)&&temp.release())actor.cue('released')
   })
  }`);
 const {r}=a,initial=r.origin()[2];
 assert.equal(r.extensions.nerveState.mode,'walking');
 for(let i=1;i<=24;i++){
  await send(i/10);
  if(i===4)assert(r.extensions.nerveState.occupied.has(0))
 }
 assert(r.origin()[2]>initial+.1);
 await send(2.4,'transfer');
 assert.deepEqual(logs,['read','end lift','released']);
 binding.detach();
 assert(!r.extensions.nerveOwner&&!r.extensions.nerveState)
});
