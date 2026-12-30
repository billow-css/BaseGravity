const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {execFileSync}=require('node:child_process');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pmx-wasm-'));
try {
 const file=path.join(dir,'surface.o');
 execFileSync(process.env.CXX||'clang++',['--target=wasm32','-std=c++17','-O3','-ffp-contract=off',
  '-nostdlib','-c',path.resolve(__dirname,'../../../engine/physics/native/surface.cpp'),'-o',file],{stdio:'inherit'});
 // Single translation unit. Only direct calls to already indexed imports are allowed.
 const obj=fs.readFileSync(file),parts=[obj.subarray(0,8)];
 const mod=new WebAssembly.Module(obj);
 const env={phase(){},atan2:Math.atan2,hypot:Math.hypot,cos:Math.cos,sin:Math.sin};
 const imports=WebAssembly.Module.imports(mod);
 if(imports.some(i=>i.kind==='function'?!Object.hasOwn(env,i.name):!['memory','table'].includes(i.kind)))
  throw Error('Unexpected import in physics object');
 const functions=imports.filter(i=>i.kind==='function'),calls=[];
 for(const buffer of WebAssembly.Module.customSections(mod,'reloc.CODE')){
  const bytes=new Uint8Array(buffer);let index=0;
  function read(){
   let value=0,shift=0;
   for(;index<bytes.length&&shift<35;shift+=7){
    const b=bytes[index++];value|=(b&127)<<shift;if(!(b&128))return value
   }
   throw Error('Invalid relocation')
  }
  read();
  for(let n=read();n;n--){
   if(read()!==0)throw Error('Only function-index relocations are supported');
   const offset=read();read();
   calls.push(offset)
  }
 }

 for(let i=8;i<obj.length;){
  const start=i,type=obj[i++];let size=0,shift=0,b;
  do{b=obj[i++];size|=(b&127)<<shift;shift+=7}while(b&128);
  i+=size;
  if(type===10)for(const off of calls){
   const at=i-size+off;
   if(obj[at-1]!==0x10||(obj[at]&127)>=functions.length||obj.subarray(at+1,at+5).some(v=>v&127))
    throw Error('Unresolved call, link with wasm-ld')
  }
  if(type)parts.push(obj.subarray(start,i))
 }
 const bytes=Buffer.concat(parts);
 const instance=new WebAssembly.Instance(new WebAssembly.Module(bytes),{env:{...env,
  __linear_memory:new WebAssembly.Memory({initial:1}),
  __indirect_function_table:new WebAssembly.Table({element:'anyfunc',initial:1})}});
 if(['skin','layers','project','refit','nearest'].some(name=>!instance.exports[name]))throw Error('Missing physics exports');
 fs.writeFileSync('physics.wasm',bytes);
 console.log(bytes.length,'bytes')
}finally{fs.rmSync(dir,{recursive:true,force:true})}
