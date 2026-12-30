// Rebuild only solver artifacts. Desktop scene and UI files are maintained separately.
const fs=require('node:fs'),path=require('node:path'),{execFileSync}=require('node:child_process');
const root=path.resolve(__dirname,'../..'),runtime=path.join(root,'runtime/physics');
const dir=path.join(root,'dist/physics');
fs.mkdirSync(dir,{recursive:true});
fs.mkdirSync(runtime,{recursive:true});
fs.writeFileSync(path.join(root,'engine/physics/world/joint-calibration.h'),require('./joint-header.cjs').header());
for(const task of ['build-physics.cjs','compile.cjs'])execFileSync(process.execPath,[path.join(__dirname,'compiler',task)],{cwd:dir,stdio:'inherit'});
for(const name of ['physics.wasm','solver.wasm'])fs.copyFileSync(path.join(dir,name),path.join(runtime,name));
const {joints,neck}=require('../../engine/animation/motion/calibration.cjs');
const constants='const jointCalibration='+JSON.stringify(joints)+',neckLimits='+JSON.stringify(neck)+';\n';
const bridge=fs.readFileSync(path.join(__dirname,'compiler/bridge.js'),'utf8');
fs.writeFileSync(path.join(runtime,'solver.js'),'"use strict";\n'+constants+bridge+'\nconst {rig,makeBall,hybridSurface,makeCarry,collisionMesh,contactPlanes}=instantiateSolver(solverBytes,{createRigKernel,createSurfaceKernel,createBVHKernel});\n');
execFileSync(process.execPath,[path.join(__dirname,'pack-physics.cjs')],{cwd:root,stdio:'inherit'});
