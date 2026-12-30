'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {glb,addFingers}=require('../fixtures/fixtures.cjs');
const {kernel,read}=require('../fixtures/kernel.cjs');
const {rig,readVMDBones}=new Function(kernel()+'\n'+read('engine/animation/motion/motion')+'\nreturn {rig,readVMDBones}')();
async function hands(named=false){
 const host={};
 new Function('window','self',read('runtime/loaders/loaders'))(host,global);
 const {model}=await host.readAsset(new File([glb(0,{jointName:key=>key})],'fingers.glb'));
 addFingers(model);
 for(const b of model.bones){
  if(b.label==='leftIndex2'||b.label==='leftindex2')b.label='terminal';
  if(b.label.startsWith('leftpinky'))b.label=b.label.replace('pinky','thumb');
  if(named)b.label=b.label.replace(/^left(index|middle|thumb)(\d)$/,(_,key,n)=>
   ({index:'左人指',middle:'左中指',thumb:'左親指'})[key]+String.fromCharCode(0xff10+Number(n)+(key==='thumb'?0:1)))
 }
 const r=rig(model);
 // Isolate local rotations from the independent fingertip floor response.
 if(named)r.reset(1);
 return r
}
function angle(a,b){
 let trace=0;
 for(let j=0;j<3;j++)for(let i=0;i<3;i++)trace+=a[j][i]*b[j][i];
 return Math.acos(Math.max(-1,Math.min(1,(trace-1)/2)))*180/Math.PI
}
function pose(r,digit,curl,spread=0){
 r.hands.reset();
 for(let i=0;i<100;i++)r.poseFingers(1/120,{digit,curl,spread});
 return digit.parts.map((p,j)=>angle(j?digit.parts[j-1].rot:digit.wrist.rotation,p.rot))
}
test('two and three weighted phalanges close with a separate extension arc and per-hand stops',async()=>{
 const r=await hands();
 const get=name=>r.hands.digits.find(f=>f.label===name);
 const index=get('左食指'),middle=get('左中指'),right=get('右食指');
 assert.equal(index.parts.length,2);
 assert.equal(middle.parts.length,3);
 const total=angles=>angles.reduce((x,y)=>x+y,0);
 const left=total(pose(r,index,1)),long=total(pose(r,middle,1));
 assert.ok(left>150&&left<=165.01,left);
 assert.ok(long>195&&long<=216.01,long);
 const [base,mid,tip]=pose(r,middle,-.2);
 assert.ok(base>20&&base<=25.01&&mid<=5.01&&tip<=6.01);
 const fan=pose(r,index,0,.22)[0],thumb=pose(r,get('左拇指'),0,.22)[0];
 assert.ok(fan>20&&fan<=22.01&&thumb>30&&thumb<=34.01);
 r.configureParts({左手指:{range:45,freeRange:70,compliance:30}});
 assert.ok(pose(r,index,0,.22)[0]<=22*.45+.01);
 assert.ok(total(pose(r,index,1))<=165*.45+.01);
 assert.ok(total(pose(r,right,1))>195);
 assert.ok(r.skin().every(Number.isFinite))
});
test('thumb zero fans independently of curl and equivalent quaternion signs agree',async()=>{
 const r=await hands(),digit=r.hands.digits.find(f=>f.thumb);
 const bytes=new Uint8Array(54+111),view=new DataView(bytes.buffer);
 bytes.set(Buffer.from('Vocaloid Motion Data 0002'));
 view.setUint32(50,1,true);
 bytes.set([141,182,144,101,142,119,130,79],54); // 左親指０
 const q=[...digit.palm.map(x=>x*Math.sin(.24)),Math.cos(.24)];
 q.forEach((x,j)=>view.setFloat32(54+31+j*4,j<2?-x:x,true));
 for(const pmx of [false,true]){
  const keys=readVMDBones(bytes.buffer,pmx).sample(0);
  const ref=r.hands.reference(digit,keys,1);
  assert.ok(ref.fan>.16&&Math.abs(ref.bend)<.0001);
  keys['左親指0'].q=keys['左親指0'].q.map(x=>-x);
  assert.deepEqual(r.hands.reference(digit,keys,1),ref);
  assert.equal(r.hands.reference(digit,keys,.5).fan,.5*ref.fan)
 }
});
function rotation(axis,degrees){
 const a=degrees*Math.PI/360;
 return {q:[...axis.map(x=>x*Math.sin(a)),Math.cos(a)]}
}
function track(r,f,keys,{n=60,drag=null,support=0,weight=.8,range=1,grasp=null}={}){
 const ref=r.hands.reference(f,keys,weight);
 f.bend=ref.bend;f.splay=ref.fan;f.track=ref.turns?ref:null;
 const state={stiffness:.32,friction:.32,range,support};
 for(let i=0;i<n;i++)r.hands.step(1/120,0,state,drag,true,grasp);
 return arcs(f)
}
function arcs(f){
 return f.parts.map((p,i)=>angle(i?f.parts[i-1].rot:f.wrist.rotation,p.rot))
}
test('VMD keys flex only their own weighted phalanx, including an explicit open hand',async()=>{
 const r=await hands(true),f=r.hands.digits.find(f=>f.label==='左中指');
 const x=f.parts[1].axis;
 assert.deepEqual(f.parts.map(p=>p.key),['左中指1','左中指2','左中指3']);
 const keys={'左中指1':rotation(x,0),'左中指2':rotation(x,73),'左中指3':rotation(x,0)};
 let a=track(r,f,keys);
 assert.ok(a[0]<2&&a[1]>68&&a[2]<2,a.join());
 const old=r.snapshot();
 a=track(r,f,{'左中指2':rotation(x,0)},{n:8});
 assert.ok(Math.max(...a)<3,a.join());
 r.restore(old);
 assert.ok(arcs(f)[1]>68);
 a=track(r,f,keys,{range:.35});
 assert.ok(a[1]<=87*.35+.01,a.join());
 const two=r.hands.digits.find(d=>d.label==='左食指');
 const bare={'左人指1':rotation(x,0),'左人指2':rotation(x,0)};
 const extra={...bare,'左人指3':rotation(x,55)};
 assert.deepEqual(r.hands.reference(two,bare,1),r.hands.reference(two,extra,1));
 assert.ok(Math.max(...track(r,two,extra))<2);
 r.hands.reset();
 assert.ok(!f.play&&!f.track&&Math.max(...arcs(f))<.01)
});
test('quick fist release, grip, support and palm pressure all override keyed poses',async()=>{
 const r=await hands(true),f=r.hands.digits.find(f=>f.label==='左食指');
 const x=f.parts[0].axis,keys={'左人指1':rotation(x,75),'左人指2':rotation(x,86)};
 const sum=a=>a[0]+a[1];
 assert.ok(sum(track(r,f,keys))>149);
 assert.ok(sum(track(r,f,{'左人指1':rotation(x,0)},{n:10}))<8);
 assert.ok(sum(track(r,f,keys,{n:12}))>144);
 assert.ok(sum(track(r,f,keys,{support:1,n:80}))<17);
 const drag={digit:f,curl:0,spread:0};
 assert.ok(sum(track(r,f,keys,{drag,n:60}))<3);
 assert.ok(sum(track(r,f,keys,{n:40}))>135);
 const open={'左人指1':rotation(x,0)};
 assert.ok(sum(track(r,f,open,{grasp:[{d:f.hand}],n:120}))>45);
 const palm={weights:new Map([[f,1]]),amount:.95};
 assert.ok(sum(track(r,f,open,{drag:{palm},n:80}))>140);
 assert.ok(sum(track(r,f,open,{n:35}))<5);
 track(r,f,keys);track(r,f,null,{n:90});
 assert.equal(f.play,null);
 assert.ok(r.skin().every(Number.isFinite))
});
test('thumb opposition retains simultaneous extension and lateral rotation',async()=>{
 const r=await hands(true),f=r.hands.digits.find(f=>f.thumb);
 const axis=f.parts[0].axis,side=f.parts[0].delta.map(x=>x/f.parts[0].size);
 const dir=axis.map((v,i)=>(-30*v+21*side[i])/Math.hypot(30,21));
 const keys={'左親指0':rotation(dir,Math.hypot(30,21))};
 const a=track(r,f,keys,{weight:1});
 assert.ok(a[0]>35&&a[0]<37&&a[1]<.1&&a[2]<.1,a.join());
 const q=keys['左親指0'].q;
 assert.deepEqual(r.hands.reference(f,keys,1),r.hands.reference(f,{'左親指0':{q:q.map(x=>-x)}},1));
 assert.ok(track(r,f,keys,{range:.4,weight:1})[0]<17)
});

test('scene files reopen both legacy finger rows and current joint playback',async()=>{
 const valid=new Function('window',read('src/scene/scene')+'\nreturn validSceneFingers')({});
 const r=await hands(true),digits=r.hands.digits;
 const angles=digits[0].parts.map((_,i)=>[.1,i*.05,0]);
 digits[0].play={weight:.75,angles};
 const state=JSON.parse(JSON.stringify(r.snapshot()));
 assert.ok(valid(state.fingers)&&valid(state.fingers,digits));
 r.hands.reset();r.restore(state);
 assert.deepEqual(digits[0].play,{weight:.75,angles});
 const legacy=state.fingers.map(f=>f.slice(0,5));
 assert.ok(valid(legacy,digits));
 r.restore({...state,fingers:legacy});
 assert.equal(digits[0].play,null);
 assert.ok(valid([],[]));
 const row=legacy[0];
 for(const play of [{weight:'1',angles},{weight:1,angles:[[0,0,NaN]]},{weight:1,angles:[]},{weight:1,angles:[[0,0]]},{}]){
  assert.equal(valid([[...row,play]]),false)
 }
 assert.equal(valid(state.fingers,digits.slice(1)),false);
 state.fingers[0][5].angles.pop();
 assert.equal(valid(state.fingers,digits),false)
});
