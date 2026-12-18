'use strict';
const http=require('node:http'),fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {randomBytes}=require('node:crypto');
const {execFileSync:exec}=require('node:child_process');
const {read}=require('../../tests/kernel.cjs');
const {asset,engine}=require('./sandbox-engine.cjs');
const token=()=>randomBytes(18).toString('hex');
const source=name=>fs.readFileSync(path.join(__dirname,name),'utf8');

async function start(files){
 if(!files.length)throw Error('npm run lab:sandbox -- "路径/角色.pmx" [其他角色…]');
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'bg-live-')),bin=path.join(tmp,'sandbox');
 const sessions=new Map(),models=[],prefix='/'+token()+'/';
 let origin,expiry;
 const server=http.createServer(async(req,res)=>{
  const send=(data,type='application/octet-stream',status=200)=>{
   res.writeHead(status,{'Content-Type':type,'Cache-Control':'no-store','Referrer-Policy':'no-referrer',
    'X-Frame-Options':'DENY','X-Content-Type-Options':'nosniff',
    'Content-Security-Policy':"default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'"});
   res.end(data);
  };
  const deny=()=>send('Unavailable','text/plain',403);
  if('http://'+req.headers.host!==origin||!req.url.startsWith(prefix)||
    (req.headers.origin&&req.headers.origin!==origin))return deny();
  const key=req.url.slice(prefix.length);
  try{
   if(req.method==='GET'){
    if(key==='')return send(source('sandbox.html'),'text/html; charset=utf-8');
    if(key==='view.js')return send(read('hybrid/render')+'\n;'+source('sandbox-view.js'),'text/javascript; charset=utf-8');
    if(key==='models')return send(JSON.stringify(models.map(m=>m.meta)),'application/json');
    if(/^mesh\/\d+$/.test(key)&&models[+key.slice(5)])return send(models[+key.slice(5)].geometry);
    return deny();
   }
   if(req.method!=='POST'||req.headers.origin!==origin||req.headers['content-type']!=='application/json'||
    !(Number(req.headers['content-length'])<=1024))return deny();
   let body='';
   for await(const chunk of req)body+=chunk;
   const data=JSON.parse(body),id=data.session;
   if(key==='start'){
    const model=models[data.index];
    if(!Number.isInteger(data.index)||!model||sessions.size>=8)return deny();
    const sid=token();
    sessions.set(sid,{...engine(bin,model),last:Date.now()});
    return send(sid,'text/plain');
   }
   const session=sessions.get(id);
   if(!session)return deny();
   session.last=Date.now();
   if(key==='close'){session.close();sessions.delete(id);return send('')}
   if(key==='ping')return send('');
   if(key==='step')return send(await session.advance(data));
   deny();
  }catch{send('Invalid frame','text/plain',400)}
 });
 function close(){
  clearInterval(expiry);
  for(const session of sessions.values())session.close();
  sessions.clear();server.close();server.closeAllConnections();
  fs.rmSync(tmp,{recursive:true,force:true});
 }
 try{
  exec(process.env.CXX||'clang++',['-std=c++17','-O3','-Wall','-Wextra','-Werror',path.join(__dirname,'sandbox.cpp'),'-o',bin]);
  for(const file of files)models.push(await asset(file));
  await new Promise((resolve,reject)=>{
   server.once('error',reject);server.listen(0,'127.0.0.1',resolve);
  });
  origin='http://127.0.0.1:'+server.address().port;
  expiry=setInterval(()=>{
   for(const [id,s] of sessions)if(Date.now()-s.last>180000){s.close();sessions.delete(id)}
  },30000);
  return {url:origin+prefix,close};
 }catch(e){close();throw e}
}
async function main(){
 const args=process.argv.slice(2),open=args[0]==='--open';
 const service=await start(open?args.slice(1):args);
 for(const signal of ['SIGINT','SIGTERM','SIGHUP'])process.once(signal,service.close);
 console.log('BaseGravity · K6.5.3 牵引与动态步态   '+service.url+'\nCtrl+C 结束本机沙盒');
 if(open)try{exec('open',[service.url])}catch{console.warn('请手动打开上方地址')}
}
module.exports={start};
if(require.main===module)main().catch(e=>{console.error(e.message);process.exitCode=1});
