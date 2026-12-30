'use strict';
async function hash(bytes){
 const digest=await crypto.subtle.digest('SHA-256',typeof bytes==='string'?new TextEncoder().encode(bytes):bytes);
 return Array.from(new Uint8Array(digest),x=>x.toString(16).padStart(2,'0')).join('')
}
// Keys contain no paths. The complete model includes the skeleton, rest
// geometry and weights. The worker build also covers the WASM and parser.
async function fingerprint({model,motion,source,annotations},version,extra=[]){
 const inputs=await Promise.all([model,motion,source,annotations,...extra].map(x=>x?hash(x):null));
 return hash(JSON.stringify([version,...inputs]))
}
async function checksum(key,track){
 const fields={};
 for(const [name,value] of Object.entries(track))
  fields[name]=ArrayBuffer.isView(value)?[value.constructor.name,await hash(value)]:value;
 return hash(JSON.stringify([key,fields]))
}
async function transact(mode,fn){
 const db=await new Promise((resolve,reject)=>{
  const req=indexedDB.open('BaseGravity-PoseLab',1);
  req.onupgradeneeded=()=>req.result.createObjectStore('tracks');
  req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error)
 });
 try{
  return await new Promise((resolve,reject)=>{
   const tx=db.transaction(['tracks'],mode);
   const request=fn(tx.objectStore('tracks'));
   tx.oncomplete=()=>resolve(request.result);tx.onabort=()=>reject(tx.error)
  })
 }finally{db.close()}
}
async function lookup(key){
 const entry=await transact('readonly',s=>s.get(key));
 if(!entry||entry.sum!==await checksum(key,entry.track))return null;
 return entry.track
}
async function store(key,track){
 const sum=await checksum(key,track);
 return transact('readwrite',s=>s.put({sum,track},key))
}
const clear=()=>transact('readwrite',s=>s.clear());
module.exports={fingerprint,checksum,lookup,store,clear};
