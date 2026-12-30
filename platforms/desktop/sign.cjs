// One key per distribution. Only its public part belongs in the source tree.
const {generateKeyPairSync,createPublicKey,sign}=require('node:crypto');
const fs=require('node:fs'),path=require('node:path');
const dir=path.resolve(__dirname,'../../local/desktop-signing');
const secret=process.env.BASEGRAVITY_SIGNING_KEY||path.join(dir,'update.pem');
const publicFile=path.join(__dirname,'public-key.json');
const [op,channel,notes]=process.argv.slice(2);
if(op==='init'){
 if(fs.existsSync(publicFile)||fs.existsSync(secret))throw Error('Signing key already initialized');
 const {privateKey,publicKey}=generateKeyPairSync('ec',{namedCurve:'prime256v1'});
 fs.mkdirSync(path.dirname(secret),{recursive:true,mode:0o700});
 fs.writeFileSync(secret,privateKey.export({format:'pem',type:'pkcs8'}),{mode:0o600,flag:'wx'});
 fs.writeFileSync(publicFile,JSON.stringify(publicKey.export({format:'jwk'}),null,2)+'\n',{flag:'wx'});
}else if(op==='sign'&&['stable','preview'].includes(channel)&&notes){
 const key=fs.readFileSync(secret);
 if(!require('node:util').isDeepStrictEqual(createPublicKey(key).export({format:'jwk'}),require(publicFile)))throw Error('Incorrect signing key');
 require('node:child_process').execFileSync(process.env.PYTHON|| (process.platform==='win32'?'python':'python3'),
  [path.join(__dirname,'build.py'),'workspace'],{stdio:'inherit'});
 const {build,kernel,desktop}=require('../../runtime/manifest.json');
 const html=fs.readFileSync(path.join(__dirname,'../../dist/workspace.html'),'utf8');
 const changes=fs.readFileSync(notes,'utf8').trim();
 if(!changes||changes.length>4000)throw Error('Expected a short changelog');
 const workspace=require('../../package.json').version;
 const data=JSON.stringify({schema:1,build,workspace,kernel,channel,minShell:desktop,changes,html});
 const signature=sign('sha256',Buffer.from(data),{key,dsaEncoding:'ieee-p1363'}).toString('base64');
 const pkg=JSON.stringify({data,signature});
 if(Buffer.byteLength(pkg)>8388608)throw Error('Workspace package exceeds size limit');
 const output=path.join(__dirname,'../../dist/BaseGravity-Workspace-b'+build+'.bgupdate');
 fs.writeFileSync(output,pkg);console.log(output)
}else throw Error('Usage: node sign.cjs init | sign stable|preview changes.txt');
