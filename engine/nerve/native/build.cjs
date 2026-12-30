'use strict';
const fs=require('node:fs'),path=require('node:path'),esbuild=require('esbuild');
const {host,engine,read,hash,version,motion}=require('./extract.cjs');
const {types}=require('./types.cjs');
const features={
 balance:'站立、平衡、受推迈步与跌倒保护',
 assistance:'步行辅助与换姿辅助开关',
 recovery:'自动起身开关',
 posture:'站立、坐下、跪姿请求',
 traction:'单点牵引、跟随与松手',
 attention:'头颈注视与触碰响应',
 motion:'VMD 骨骼驱动与停止'
};
const ids=Object.keys(features);
function requires(id){
 if(id==='balance')return [];
 return ['posture','recovery'].includes(id)?['balance','assistance']:['balance']
}
// Resolve the same graph for per-feature imports, CLI subsets and type declarations.
function resolve(request){
 const included=new Set(request);
 for(const id of included)for(const dep of requires(id))included.add(dep);
 return ids.filter(k=>included.has(k))
}
function build(selected){
 if(selected?.some(id=>!ids.includes(id)))throw Error('Expected a subset of '+ids.join(','));
 const requested=ids.filter(k=>!selected||k==='balance'||selected.includes(k));
 const names=resolve(requested);
 const out=path.resolve(__dirname,'../../../dist/nerve',selected?'subsets/'+requested.join('-'):'native');
 fs.mkdirSync(out,{recursive:true});
 const outputs={};
 function emit(file,code){
  fs.writeFileSync(path.join(out,file),code);
  outputs[file]={sha256:hash(code),bytes:Buffer.byteLength(code)}
 }
 const src=id=>fs.readFileSync(path.join(__dirname,id+'.js'),'utf8');
 function esm(file,s){
  const result=esbuild.transformSync(s,{format:'esm',target:'es2022',minify:true,legalComments:'inline',treeShaking:true});
  emit(file+'.mjs',result.code)
 }
 esm('host',host());esm('engine',engine());esm('control',src('control'));
 const shared=names.filter(k=>!['balance','motion'].includes(k));
 if(shared.length){
  const js=src('features').replaceAll('export const ','const ')+'\nexport {'+shared.join(',')+'};';
  esm('features',js)
 }
 if(names.includes('motion')){esm('vmd',motion());esm('clip',src('motion'))}
 emit('soma.mjs',"export {World,Body,PhysicsWorld,PhysicsBody,fixedDelta,versionInfo} from './host.mjs';\n");
 emit('soma.d.mts',read('engine/soma/src/soma.d.mts')
  .replace('addBall(options?:Spawn)', 'addBall(options?:Spawn & {radius?:number; mass?:number})')
  .replace("solver:'ball'|'classic'","solver:'ball'|'classic'|'active'"));
 function entry(key,names){
  emit(key+'.d.mts',types(names));
  const extra=names.filter(k=>k!=='balance'),base=extra.filter(k=>k!=='motion');
  emit(key+'.mjs',[
   "export * from './soma.mjs';",
   "import {controller} from './control.mjs';",
   base.length?"import {"+base.join(',')+"} from './features.mjs';":'',
   extra.includes('motion')?"import {motion} from './clip.mjs';":'',
   'export const features=Object.freeze('+JSON.stringify(names)+');',
   'export function attach(body,options={}){return controller(body,options,features,['+extra.join(',')+'])}'
  ].filter(Boolean).join('\n')+'\n')
 }
 entry('index',names);
 for(const key of names)entry(key,resolve([key]));
 for(const file of ['LICENSE','licenses/world-runtime.txt'])emit(path.basename(file),read(file));
 const entries=names.map(id=>({id,name:features[id],requires:requires(id),entry:id+'.mjs'}));
 const sources=['engine/physics/world/world-map.js','engine/physics/world/world.js','runtime/physics/world-data.js','engine/physics/world/world.cpp',
 'engine/physics/world/support-control.h','engine/physics/world/support-planner.h','engine/physics/world/fall-recovery.h','engine/physics/js/rig/attention.js'];
 if(names.includes('motion'))sources.push('runtime/animation/motion-data.js','engine/animation/motion/motion.js');
 const defaults={walkAssist:names.includes('assistance'),transferAssist:names.includes('assistance'),
  autoRise:names.includes('recovery'),gaze:names.includes('attention'),response:names.includes('attention')};
 const manifest={kernel:version.kernel,build:version.build,entry:'index.mjs',requested,defaults,entries,outputs,
  sources:Object.fromEntries(sources.map(f=>[f,hash(read(f))]))};
 emit('subsets.json',JSON.stringify(manifest,null,2)+'\n');
 console.log(path.relative(__dirname,out),names.join(', '));
 return out
}
if(require.main===module){
 if(process.argv[2]==='--all'){
  build();for(const id of ids)build([id]);
  build(['recovery','traction'])
 }else build(process.argv.length>2?process.argv.slice(2):null)
}
module.exports={build};
