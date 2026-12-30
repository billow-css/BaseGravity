// Package both release binaries for offline file:// and classic Workers.
const fs=require('node:fs'),path=require('node:path');
const dir=path.join(__dirname,'../../runtime/physics');
let script='// Generated from physics.wasm and solver.wasm by npm run pack:physics\n';
for(const [name,required] of [['physics',['skin','layers','project','refit','nearest','combine','fabric','garments','scatter','floorCover','compress','bends','paint','morph','tailContact','avoid','bindLayers']],['solver',['functions','values']]]){
 const bytes=fs.readFileSync(path.join(dir,name+'.wasm'));
 const mod=new WebAssembly.Module(bytes);
 const entries=new Set(WebAssembly.Module.exports(mod).map(x=>x.name));
 for(const key of required)if(!entries.has(key))throw Error('Missing WASM export '+key);
 // Binary data is chunked for storage, independently of source-code modules.
 const lines=bytes.toString('base64').match(/.{1,1024}/g).map(v=>JSON.stringify(v));
 script+='const '+name+'Bytes=\n'+lines.join('+\n')+';\n'
}
fs.writeFileSync(path.join(dir,'physics-data.js'),script);
