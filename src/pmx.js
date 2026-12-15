"use strict";
function parsePMX(buffer,readJaw=false){
 const d=new DataView(buffer);let p=0;
 function next(n){let s=p;p+=n;if(n<0||p>d.byteLength)throw Error("PMX 数据不完整");return s}
 const u=()=>d.getUint8(next(1)),i=()=>d.getInt32(next(4),true),f=()=>d.getFloat32(next(4),true);
 function count(max){const n=i();if(n<0||n>max)throw Error('PMX 区段长度异常');return n}
 const magic=i(),version=f();
 if(magic!==0x20584d50||![2,Math.fround(2.1)].includes(version))throw Error("需要 PMX 2.0 或 2.1 文件");
 let h=Array.from({length:u()},u),[enc,uv,vi,tx,materialIndex,bi,morphIndex,bodyIndex]=h;
 if(h.length<8||enc>1||uv>4||h.slice(2,8).some(n=>![1,2,4].includes(n)))throw Error("不支持的 PMX 头部");
 const dec=new TextDecoder(enc?'utf-8':'utf-16le'),str=()=>{let n=count(16777216);return dec.decode(new Uint8Array(buffer,next(n),n))};
 const idx=n=>n===1?d.getInt8(next(1)):n===2?d.getInt16(next(2),true):i();
 const vec=()=>[f(),f(),-f()];
 let name=str(),en=str();str();str();
 const nv=count(2000000),data=new Float32Array(nv*16);
 for(let v=0;v<nv;v++){
  const k=v*16;
  data.set(vec(),k);data.set(vec(),k+3);data[k+6]=f();data[k+7]=f();next(16*uv);
  const kind=u();if(kind>4)throw Error("顶点权重格式错误");
  let n=[1,2,4,2,4][kind];for(let j=0;j<n;j++)data[k+8+j]=idx(bi);
  if(n===1)data[k+12]=1;
  else if(n===2){data[k+12]=f();data[k+13]=1-data[k+12];if(kind===3)next(36)}
  else for(let j=0;j<4;j++) data[k+12+j]=f();
  next(4);
 }
 const ni=count(12000000),faces=new Uint32Array(ni);
 for(let j=0;j<ni;j++){let t=vi===1?u():vi===2?d.getUint16(next(2),true):i();if(t<0||t>=nv)throw Error("三角形索引越界");faces[j]=t}
 const textures=Array.from({length:count(32768)},str),mats=[];let start=0;
 for(let m=count(32768);m--;){
  let label=str(),english=str();label=label||english;let color=[f(),f(),f(),f()];next(28);let flags=u();next(20);
  let tex=idx(tx);next(tx+1);next(u()?1:tx);str();
  let size=count(ni);if(size%3)throw Error("材质面数不是三角形");mats.push({label,english,color,flags,tex,start,size});start+=size;
 }
 if(start!==ni)throw Error("材质面数不匹配");
 let bones=[];
 for(let m=count(16384);m--;){
  const label=str(),english=str(),pos=vec(),parent=idx(bi);next(4);const flags=d.getUint16(next(2),true);
  next(flags&1?bi:12);
  let inherit=-1;if(flags&768){inherit=idx(bi);next(4)}
  if(flags&1024)next(12);if(flags&2048)next(24);if(flags&8192)next(4);
  if(flags&32){next(bi+8);for(let c=count(65536);c--;){next(bi);if(u())next(24)}}
  bones.push({label,english,pos,parent,inherit});
 }
 // Repair unset bone slots and non-unit weights before either CPU or GPU skinning.
 if(bones.length)for(let j=0;j<data.length;j+=16){
  let sum=0;
  for(let k=j+8;k<j+12;k++){
   if(data[k]<0||data[k]>=bones.length){data[k]=0;data[k+4]=0}
   if(!Number.isFinite(data[k+4])||data[k+4]<0)data[k+4]=0;
   sum+=data[k+4]
  }
  if(!sum)data[j+12]=1;
  else if(Math.abs(sum-1)>1e-6)for(let k=j+12;k<j+16;k++)data[k]/=sum
 }
 const result={version,name:name||en,nv,data,faces,textures,mats,bones};
 // Optional vertex morphs. Leave the original viewer and models without
 // supported facial shapes on the normal skeleton-only path.
 if(readJaw&&p<d.byteLength){
  // Group/flip entries reference morphs. Material entries reference
  // materials, whose index width can differ even within the same PMX.
  const widths=[morphIndex+4,vi+12,bi+28,vi+16,vi+16,vi+16,vi+16,vi+16,materialIndex+113,morphIndex+4,bodyIndex+25];
  const names=['jawopen','mouthopen','口開け','张嘴','あ','a1'];
  const aliases={leyeclose:'eyeblinkleft',reyeclose:'eyeblinkright','ウィンク':'eyeblinkleft','ウィンク右':'eyeblinkright'};
  // Preserve punctuation in symbol morphs, e.g. "- -" and "> <".
  const presets=new Map();
  for(const [title,keys] of [
   ['OO 眼',['00','oo','oo眼','はちゅ目']],['>< 眼',['><','><眼','はぅ']],
   ['一字眼',['--','ーー']],['星星眼',['eyesstar','星目','星星眼']],['爱心眼',['eyesheart','はぁと','ハート目','爱心眼']],
   ['眯眼笑',['eyessmile','笑い']],['闭眼',['eyesclose','eyesblink','まばたき','闭眼']],
   ['左眨眼',['ウィンク','winkleft']],['右眨眼',['ウィンク右','winkright']],
   ['缩瞳',['eyesshrank','瞳小']],['半睁眼',['じと目']],['哭泣',['cry','泣き']],
   ['脸红',['blush','照れ2','脸红']],['生气',['angry','怒り']],['鼓腮',['cheekpuff']],['吐舌',['tongueout','ぺろっ']]
  ])for(const key of keys)presets.set(key,title);
  const entries=[];
  let best=names.length;
  for(let n=count(100000);n>0;n--){
   const titles=[str().trim(),str().trim()];
   const raw=titles.map(s=>s.normalize('NFKC').toLowerCase().replace(/[ _.]/g,''));
   const labels=raw.map(s=>s.replace(/-/g,''));
   const preset=presets.get(raw[0])||presets.get(raw[1]);
   const panel=u(),type=u(),size=count(12000000),width=widths[type];
   if(!width)throw Error("不支持的 PMX 表情类型 "+type);
   const start=next(size*width);
   const rank=names.findIndex(s=>labels.includes(s));
   const corner=labels.find(s=>/^mouth(smile|frown|stretch)(left|right)$/.test(s));
   const face=labels.find(s=>/^(eye(blink|wide|squint)|brow(down|outerup))(left|right)$/.test(s)||s==='browinnerup');
   const alias=labels.map(s=>Object.hasOwn(aliases,s)?aliases[s]:null).find(Boolean);
   const upper=face||alias;
   const extra=!upper&&!corner&&rank<0&&panel>=1&&panel<=3&&!labels.some(s=>/^eyelook/.test(s));
   entries.push({start,size,width,type,rank,corner,face,upper,title:preset||(extra?(titles[0]||titles[1]):'')})
  }
  // Group references can point forward. Flatten only groups made entirely
  // of vertex morphs, with a recursion bound for malformed cyclic files.
  let budget=3000000;
  function resolve(entry,depth=0){
   if(!entry||depth>12)return null;
   if('rows' in entry)return entry.rows;
   const {start,size,width,type}=entry;
   entry.rows=null;
   if(!size||size>budget||!(type===0||type===1))return null;
   budget-=size;
   const rows=[];
   if(type===0){
    const combined=new Map();
    for(let k=start;k<start+size*width;k+=width){
     const ref=morphIndex===1?d.getInt8(k):morphIndex===2?d.getInt16(k,true):d.getInt32(k,true);
     const factor=d.getFloat32(k+morphIndex,true);
     if(!factor)continue;
     const child=resolve(entries[ref],depth+1);
     if(!child||!Number.isFinite(factor)||child.length>budget)return null;
     budget-=child.length;
     for(const [id,x,y,z] of child){
      const row=combined.get(id)||[id,0,0,0];
      row[1]+=x*factor;row[2]+=y*factor;row[3]+=z*factor;combined.set(id,row)
     }
    }
    for(const row of combined.values())rows.push(row)
   }else for(let k=start;k<start+size*width;k+=width){
    const id=vi===1?d.getUint8(k):vi===2?d.getUint16(k,true):d.getUint32(k,true);
    const x=d.getFloat32(k+vi,true),y=d.getFloat32(k+vi+4,true),z=-d.getFloat32(k+vi+8,true);
    if(id<nv&&Number.isFinite(x+y+z))rows.push([id,x,y,z])
   }
   return entry.rows=rows.length?rows:null
  }
  for(const entry of entries){
   const {title,rank,corner,face,upper}=entry;
   if(!title&&!upper&&!corner&&(rank<0||rank>=best))continue;
   const rows=resolve(entry);if(!rows)continue;
   if(title){
    const table=result.presets??=new Map();
    if(!table.has(title))table.set(title,rows)
   }
   if(upper){
    const controls=result.upper??={};
    if(face||!controls[upper])controls[upper]=rows
   }else if(corner)(result.corners??={})[corner]=rows;
   else if(rank>=0&&rank<best){result.jaw=rows;best=rank}
  }
  // The original solver uses its own rig. Keep source metadata in PMX units.
  if(p<d.byteLength){
   const bodies=[],joints=[];
   try{
    for(let n=count(65536);n--;){
     str();str();u();
     for(let k=count(1000000);k--;){
      const type=u();if(type>1)throw Error('显示框类型无效');next(type?morphIndex:bi)
     }
    }
    const triple=()=>[f(),f(),f()];
    for(let n=count(65536);n--;){
     const label=str()||'',english=str(),bone=idx(bi),group=u(),mask=d.getUint16(next(2),true),shape=u();
     const size=triple(),position=triple(),rotation=triple();
     const mass=f(),linearDamping=f(),angularDamping=f(),restitution=f(),friction=f(),mode=u();
     if(bone< -1||bone>=bones.length||shape>2||mode>2)throw Error('刚体数据无效');
     bodies.push({label:label||english,bone,group,mask,shape,size,position,rotation,mass,linearDamping,angularDamping,restitution,friction,mode})
    }
    for(let n=count(65536);n--;){
     const label=str(),english=str(),type=u(),a=idx(bodyIndex),b=idx(bodyIndex);
     if(a< -1||b< -1||a>=bodies.length||b>=bodies.length||type>5)throw Error('关节数据无效');
     joints.push({label:label||english,type,a,b,position:triple(),rotation:triple(),moveMin:triple(),moveMax:triple(),turnMin:triple(),turnMax:triple(),moveSpring:triple(),turnSpring:triple()})
    }
    result.pmxPhysics={bodies,joints}
   }catch(error){
    // Older imports accepted incomplete tails. Keep those models viewable.
    result.pmxPhysics={bodies,joints,error:error.message}
   }
  }
 }
 return result;
}
