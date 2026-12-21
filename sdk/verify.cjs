'use strict';
// Smoke-test an installed tarball from a clean consumer project, away from this monorepo.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {execFileSync}=require('node:child_process'),assert=require('node:assert/strict');
const meta=require('./package.json'),arg=process.argv[2];
const registry='https://npm.pkg.github.com';
const project=fs.mkdtempSync(path.join(os.tmpdir(),'basegravity-consumer-'));
const install=arg==='--registry'?meta.name+'@'+meta.version:path.resolve(arg);
const run=(cmd,args)=>execFileSync(cmd,args,{cwd:project,stdio:'inherit'});
try{
 fs.writeFileSync(path.join(project,'package.json'),'{"private":true,"type":"module"}');
 fs.writeFileSync(path.join(project,'.npmrc'),'@billow-css:registry='+registry+'\n');
 run('npm',['install','--ignore-scripts','--no-audit','--no-fund','--no-save','--prefer-online',install]);
 const dir=path.join(project,'node_modules',meta.name);
 const files=fs.readdirSync(dir,{recursive:true}).filter(f=>fs.statSync(path.join(dir,f)).isFile()).sort();
 assert.deepEqual(files,['README.md','dist/LICENSE','dist/index.d.ts','dist/index.js','dist/world-runtime.txt','examples/ball.mjs','package.json']);
 for(const file of files.filter(f=>f!=='package.json')){
  const a=fs.readFileSync(path.join(dir,file)),b=fs.readFileSync(path.join(__dirname,file));
  assert.ok(a.equals(b),'Unexpected package contents: '+file)
 }
 const pkg=JSON.parse(fs.readFileSync(path.join(dir,'package.json')));
 assert.equal(pkg.name,meta.name);assert.equal(pkg.version,meta.version);
 assert.equal(pkg.license,'SEE LICENSE IN dist/LICENSE');
 assert.deepEqual(fs.readFileSync(path.join(dir,'dist/LICENSE')),fs.readFileSync(path.join(__dirname,'..','LICENSE')));
 fs.copyFileSync(path.join(dir,'examples/ball.mjs'),path.join(project,'sample.mjs'));
 run(process.execPath,['sample.mjs']);
 const fixture=require('../tests/pmx-fixture.cjs');
 fs.writeFileSync(path.join(project,'synthetic.pmx'),new Uint8Array(fixture(1,1,0,2)));
 run(process.execPath,['--input-type=module','-e',`
  import { PhysicsWorld } from '@billow-css/basegravity';
  import { readFileSync } from 'node:fs';
  const world = new PhysicsWorld();
  const actor = world.addPMX(readFileSync('synthetic.pmx'), {active:true});
  world.step(12);
  if (actor.solver !== 'active' || !actor.writePositions().every(Number.isFinite)) throw Error('Active PMX failed');
  actor.setActive(false);
  world.step();
  if (actor.solver !== 'classic') throw Error('Passive PMX failed');
  world.dispose();
  console.log('Installed SDK passed active and passive character checks');
 `])
}finally{fs.rmSync(project,{recursive:true,force:true})}
