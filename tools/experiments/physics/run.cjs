const fs=require('node:fs');
const path=require('node:path');
const os=require('node:os');
const {execFileSync}=require('node:child_process');
const baseline=require('./baseline.cjs');

async function run(){
 const cxx=process.env.CXX||'clang++';
 const compiler=execFileSync(cxx,['--version'],{encoding:'utf8'}).split('\n')[0];
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'bg-kernel-'));
 const bin=path.join(tmp,'probe');
 try{
  execFileSync(cxx,['-std=c++17','-O2','-Wall','-Wextra','-Werror',
   path.join(__dirname,'probe.cpp'),'-o',bin],{stdio:'inherit'});
  const native=JSON.parse(execFileSync(bin,{encoding:'utf8'}));
  const report={node:process.version,arch:os.arch(),cpu:os.cpus()[0].model,compiler,
   baseline:await baseline(),native};
  const dir=require('./output.cjs')();
  fs.mkdirSync(dir,{recursive:true});
  const file=path.join(dir,'kernel-lab.json');
  fs.writeFileSync(file,JSON.stringify(report,null,2)+'\n');
  console.log(file);
  for(const key of ['desktop','quiet','e5'])console.log(key,report.baseline[key]);
  const split=native.map(row=>{
   const {Hz,support_N,critical_tan,patch_change_pct,yield_N,peak_W,power_cuts,recovered_rad,K4,K5,...balance}=row;
   return {joint:{Hz,support_N,critical_tan,patch_change_pct,yield_N,peak_W,power_cuts,recovered_rad},
    stance:{Hz,...balance},whole:{Hz,...K4},flex:{Hz,...K5}};
  });
  console.table(split.map(row=>row.joint));
  console.table(split.map(row=>row.stance));
  console.table(split.map(row=>row.whole));
  console.table(split.map(row=>row.flex));
 } finally {fs.rmSync(tmp,{recursive:true,force:true});}
}
run().catch(err=>{console.error(err);process.exitCode=1});
