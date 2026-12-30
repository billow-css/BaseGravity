const {test}=require('node:test');
const assert=require('node:assert/strict');
const {generateKeyPairSync,sign}=require('node:crypto');
const {find,fromFeed,verify,launch}=require('../../platforms/desktop/update.js');
const {privateKey,publicKey}=generateKeyPairSync('ec',{namedCurve:'prime256v1'});
const base={desktop:'0.1.0',build:45,platform:'macos',publicKey:publicKey.export({format:'jwk'})};
function packageFor(build,extra={}){
 const data=JSON.stringify({schema:1,kernel:'fixture',build,channel:'stable',minShell:'0.1.0',
  changes:'offline test',html:'<!doctype html><title>test</title>',...extra});
 const signature=sign('sha256',Buffer.from(data),{key:privateKey,dsaEncoding:'ieee-p1363'}).toString('base64');
 return JSON.stringify({data,signature})
}
function release(name,preview=false){
 return {name,tag_name:'workspace-b50',prerelease:preview,assets:[{name,id:1,state:'uploaded',size:3400}]}
}
test('desktop release checks ignore labs, kernel archives, drafts and mismatched platforms',()=>{
 const all=['pmx-studio-kernel-2612LTS.zip','BaseGravity-Sandbox-2612LTS.zip','BaseGravity-2612LTS.zip',
  'BaseGravity-Desktop-0.1.1-Windows-x64.zip','BaseGravity-Desktop-0.0.1-macOS-arm64.zip',
  'BaseGravity-Workspace-b45.bgupdate'].map(n=>release(n));
 all.push({...release('BaseGravity-Workspace-b90.bgupdate'),draft:true});
 assert.equal(find(all,base,'stable'),null);
 all.push(release('BaseGravity-Workspace-b50.bgupdate',true),release('BaseGravity-Workspace-b49.bgupdate'));
 assert.equal(find(all,base,'stable').build,49);
 assert.equal(find(all,base,'preview').build,50);
 assert.equal(find(all,{...base,platform:'windows'},'stable').desktop,'0.1.1');
 all.push(release('BaseGravity-Desktop-0.10.0-macOS-arm64.zip'),release('BaseGravity-Desktop-0.2.9-macOS-arm64.zip'));
 assert.equal(find(all,base,'stable').desktop,'0.10.0')
});
test('native updates select the DMG or Windows installer and skip checksum files',()=>{
 const assets=['macOS-arm64.dmg','Windows-x64-Setup.exe'].map(file=>release('BaseGravity-Desktop-0.1.1-'+file));
 const win={...base,platform:'windows'};
 assert.equal(find(assets,base,'stable').path.endsWith('.dmg'),true);
 assert.equal(find(assets,win,'stable').path.endsWith('-Setup.exe'),true);
 assert.equal(find([assets[0]],win,'stable'),null);
 assert.equal(find([assets[1]],base,'stable'),null);
 assert.equal(find([release('BaseGravity-Desktop-0.1.2-macOS-arm64.dmg.sha256')],base,'stable'),null);
 assert.equal(find(assets,{...base,desktop:'0.1.1'},'stable'),null)
});
test('Fedora selects only the x86_64 RPM, then accepts the shared workspace',()=>{
 const fedora={...base,platform:'fedora'};
 const rpm='BaseGravity-Desktop-1.0.0-Fedora-x86_64.rpm';
 const others=['Windows-x64-Setup.exe','macOS-arm64.dmg','Fedora-aarch64.rpm','Fedora-x86_64.rpm.sha256']
  .map(file=>release('BaseGravity-Desktop-2.0.0-'+file));
 const releases=[...others,{...release(rpm),tag_name:'desktop-v1.0.0'}];
 assert.equal(find(others,fedora,'stable'),null);
 assert.equal(find(releases,fedora,'stable').path,'desktop-v1.0.0/'+rpm);
 for(const platform of ['macos','windows','unknown',undefined]){
  assert.equal(find([release(rpm)],{...base,platform},'stable'),null)
 }
 assert.equal(find(releases,{...base,platform:'unknown'},'stable'),null);
 releases.push(release('BaseGravity-Workspace-b51.bgupdate'));
 assert.equal(find(releases,{...fedora,desktop:'1.0.0'},'stable').build,51)
});
test('Atom requires a complete installer filename and honors Fedora preview tags',()=>{
 const rpm='BaseGravity-Desktop-1.1.0-Fedora-x86_64.rpm';
 const entry={querySelector:name=>({
  link:{getAttribute:()=>'/releases/tag/desktop-v1.1.0-preview'},
  content:{textContent:'<code>'+rpm+'</code> BaseGravity-Desktop-1.1.0-Windows-x64-Setup.exe.sha256'}
 })[name]};
 const original=globalThis.DOMParser;
 try{
  globalThis.DOMParser=class{parseFromString(){return {documentElement:{localName:'feed'},querySelectorAll:()=>[entry]}}};
  const releases=fromFeed('<feed/>'),fedora={...base,platform:'fedora'};
  assert.equal(find(releases,fedora,'stable'),null);
  assert.equal(find(releases,fedora,'preview').path,'desktop-v1.1.0-preview/'+rpm);
  assert.equal(find(releases,{...base,platform:'windows'},'preview'),null)
 }finally{
  if(original)globalThis.DOMParser=original;else delete globalThis.DOMParser
 }
});
test('a modified workspace, wrong channel, version mismatch or newer shell requirement cannot be staged',async()=>{
 const raw=packageFor(46);
 assert.equal((await verify(raw,base,{channel:'stable',build:46})).build,46);
 await assert.rejects(verify(raw.replace('offline','online'),base),/签名/);
 await assert.rejects(verify(raw,base,{channel:'preview',build:46}),/版本/);
 await assert.rejects(verify(raw,base,{channel:'stable',build:47}),/版本/);
 await assert.rejects(verify(packageFor(44),base),/版本/);
 await assert.rejects(verify(packageFor(47,{minShell:'0.2.0'}),base),/升级/);
});
test('pending update is consumed before running, confirmation keeps one previous version',async()=>{
 let data={current:packageFor(46),pending:packageFor(48)};
 const save=async next=>structuredClone(next?(data=structuredClone(next)):data);
 const failed=await launch(base,save);
 assert.equal(failed.installed.build,48);
 assert.equal((await launch(base,save)).installed.build,46);
 data.pending=packageFor(48);
 const success=await launch(base,save);await success.confirm();
 assert.equal((await launch(base,save)).installed.build,48);
 data.pending=data.previous;
 const rollback=await launch(base,save);await rollback.confirm();
 assert.equal((await launch(base,save)).installed.build,46);
 data.pending=null;
 const embedded=await launch(base,save);await embedded.confirm();
 assert.equal((await launch(base,save)).installed.build,45);
});
test('corrupt caches revert to the embedded workspace',async()=>{
 const save=async state=>state||{current:'broken',pending:'invalid'};
 assert.equal((await launch(base,save)).installed.build,45)
});
