// Rebuild only solver artifacts. Desktop scene and UI files are maintained separately.
const fs=require('node:fs'),path=require('node:path'),{execFileSync}=require('node:child_process');
const root=path.join(__dirname,'..'),dir=path.join(root,'kernel');
fs.writeFileSync(path.join(dir,'lab/joint-calibration.h'),require('./joint-header.cjs').header());
for(const task of ['build-physics.cjs','compile.cjs'])execFileSync(process.execPath,[path.join(dir,'tools',task)],{cwd:dir,stdio:'inherit'});
for(const name of ['physics.wasm','solver.wasm'])fs.copyFileSync(path.join(dir,name),path.join(root,'desktop',name));
const {joints,neck}=require('../kernel/pose/calibration.cjs');
const constants='const jointCalibration='+JSON.stringify(joints)+',neckLimits='+JSON.stringify(neck)+';\n';
const bridge=fs.readFileSync(path.join(dir,'tools/bridge.js'),'utf8');
fs.writeFileSync(path.join(root,'desktop/solver.js'),'"use strict";\n'+constants+bridge+'\nconst {rig,makeBall,hybridSurface,makeCarry,collisionMesh,contactPlanes}=instantiateSolver(solverBytes,{createRigKernel,createSurfaceKernel,createBVHKernel});\n');
execFileSync(process.execPath,[path.join(root,'tools/pack-physics.cjs')],{cwd:root,stdio:'inherit'});
