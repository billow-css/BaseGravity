"use strict";
// Canonical channels are capabilities, never a requirement on an import.
// Keep PMX labels separate from display text and stable saved preset keys.
function pmxExpressionTable(){
 const table=new Map();
 function add(group,slot,label,names='',mode='preset',exclusive=''){
  for(const name of [slot,...names.split(' ')])if(name)
   table.set(name,{group,slot,label,mode,exclusive})
 }
 for(const [slot,label,names] of [
  ['blink','闭眼','まばたき 瞬き eyesclose eyesblink 闭眼'],
  ['smileeyes','眯眼笑','笑い eyessmile 笑眼'],['winkleft','左眨眼','ウィンク 左眨眼'],
  ['winkright','右眨眼','ウィンク右 右眨眼'],['wink2left','左眨眼 2','ウィンク2'],
  ['wink2right','右眨眼 2','ウィンク2右'],['half','半睁眼','じと目 半睁眼'],
  ['relaxedeyes','放松眼','なごみ'],['surprise','惊讶','びっくり 驚き 驚 shocked 惊讶'],['small','缩瞳','eyesshrank 瞳小 缩瞳']
 ])add('眼睛',slot,label,names,'quick','eyes');
 for(const [slot,label,names] of [
  ['serious','认真','真面目 まじめ 认真'],['worry','为难','困る 困り 困った 为难'],['angry','生气','怒り おこり 生气'],
  ['sad','悲伤','悲しい 悲しみ 悲伤'],['happy','开心','にこり 喜び 开心'],
  ['browup','抬眉','上 眉上 眉上げ 抬眉'],['browdown','压眉','下 眉下 眉下げ 压眉'],
  ['browinnerup','眉心上提','眉頭上']
 ])add('眉毛',slot,label,names,'quick','brows');
 for(const [v,name,sound] of [['a','あ','阿'],['i','い','一'],['u','う','呜'],['e','え','诶'],['o','お','哦']])
  add('口型','vowel'+v,'口型 '+v.toUpperCase(),name+' '+sound+' '+v+'1 '+v,'vowel','vowels');
 for(const [slot,label,names] of [
  ['jawopen','张嘴','mouthopen 口開け 张嘴 張嘴'],['jawforward','下颌前伸'],['jawleft','下颌左移'],['jawright','下颌右移'],
  ['mouthleft','嘴部左移'],['mouthright','嘴部右移'],['mouthpucker','噘嘴','口すぼめ'],['mouthfunnel','双唇收拢'],
  ['mouthrollupper','抿上唇'],['mouthrolllower','抿下唇'],['mouthshrugupper','抬上唇'],['mouthshruglower','抬下唇'],
  ['mouthclose','闭嘴','口閉じ 闭嘴'],['mouthsmile','微笑','口角上げ にやり にやり2 にっこり 微笑 smile'],
  ['mouthfrown','嘴角下压','口角下げ への字 mouthdepress'],['mouthstretch','嘴角外拉','口横広げ'],
  ['mouthnarrow','嘴角内收','口横狭め'],['cheekpuff','鼓腮','ぷくー ぷく 鼓腮']
 ])add(slot==='cheekpuff'?'脸颊':'嘴部',slot,label,names,
    ['mouthsmile','mouthfrown','cheekpuff'].includes(slot)?'quick':'drag');
 for(const [side,prefix,suffix] of [['left','左','l'],['right','右','r']]){
  for(const [stem,label] of Object.entries({eyeblink:'闭眼',eyewide:'睁大',eyesquint:'眯眼',browdown:'压眉',
   browouterup:'眉尾上提',cheeksquint:'提颊',nosesneer:'皱鼻',mouthsmile:'微笑',mouthfrown:'撇嘴',mouthstretch:'拉嘴角',
   mouthdimple:'酒窝',mouthupperup:'提上唇',mouthlowerdown:'降下唇',mouthpress:'压唇'})){
   const group=stem.startsWith('eye')?'眼睛':stem.startsWith('brow')?'眉毛':stem.startsWith('mouth')?'嘴部':'脸颊';
   add(group,stem+side,prefix+label,stem+suffix+' '+suffix+stem+(stem==='eyeblink'?' '+suffix+'eyeclose':''),'drag')
  }
 }
 for(const [slot,label,names] of [
  ['round','OO 眼','00 oo oo眼 はちゅ目'],['squeeze','>< 眼','>< ><眼 はぅ'],
  ['flat','一字眼','-- ーー'],['star','星星眼','eyesstar 星目 星星眼'],
  ['heart','爱心眼','eyesheart はぁと ハート目 爱心眼'],['eyesnone','隐藏眼睛','']
 ])add('特殊',slot,label,names,'special','eyes');
 add('特殊','blush','脸红','照れ 照れ2 脸红','quick','blush');
 add('特殊','cry','哭泣','泣き 淚 涙 哭泣','quick');
 add('嘴部','tongueout','吐舌','ぺろっ ぺろ てへぺろ 吐舌','quick');
 return table
}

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
  let size=count(ni);if(size%3)throw Error("材质面数不是三角形");
  const mat={label,english,color,flags,tex,start,size};
  // Below the fragment shader's cutoff no texel can be visible. Keep the
  // authored alpha, and use the existing visibility mask for the runtime.
  if(readJaw&&size&&color[3]>=0&&color[3]<.12){
   mat.sourceAlpha=color[3];mat.defaultHidden=true;mat.hidden=true;color[3]=1
  }
  mats.push(mat);start+=size;
 }
 if(start!==ni)throw Error("材质面数不匹配");
 let bones=[];
 for(let m=count(16384);m--;){
  const label=str(),english=str(),pos=vec(),parent=idx(bi);next(4);const flags=d.getUint16(next(2),true);
  next(flags&1?bi:12);
  const bone={label,english,pos,parent,inherit:-1,flags};
  if(flags&768){bone.inherit=idx(bi);bone.inheritWeight=f()}
  if(flags&1024)bone.fixedAxis=vec();
  if(flags&2048)next(24);if(flags&8192)next(4);
  if(flags&32){
   bone.ikTarget=idx(bi);next(8);
   for(let c=count(65536);c--;){
    const link=idx(bi);
    if(u()){
     const min=f();next(8);const max=f();next(8);
     if(!bone.kneeLimit)bone.kneeLimit={link,min,max}
    }
   }
  }
  bones.push(bone);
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
  const table=pmxExpressionTable(),entries=[],catalog=result.expressionCatalog=[];
  const legacy=new Set(['OO 眼','>< 眼','一字眼','星星眼','爱心眼','眯眼笑','闭眼','左眨眼','右眨眼','缩瞳','半睁眼','哭泣','脸红','生气','鼓腮','吐舌']);
  const norm=s=>s.normalize('NFKC').toLowerCase().replace(/[\s_.]/g,'');
  for(let n=count(100000);n>0;n--){
   const titles=[str().trim(),str().trim()],raw=titles.map(norm);
   const labels=raw.map(s=>s==='--'?s:s.replace(/-/g,''));
   const panel=u(),type=u(),size=count(12000000),width=widths[type];
   if(!width)throw Error("不支持的 PMX 表情类型 "+type);
   const start=next(size*width),id=entries.length;
   const name=titles[0]||titles[1]||'#'+id;
   const mask=labels.find(s=>/^(?:mask|面具|面罩|マスク)(?:[0-9]+(?:frommask)?|[ab])?$/.test(s));
   const gaze=labels.some(s=>/^(?:eyelook|look(?:up|down|left|right)$)/.test(s));
   const mapped=labels.map(s=>table.get(s)).find(Boolean);
   const info=mask?{slot:'mask',label:'面具 '+(mask.match(/[0-9]+|[ab]$/)?.[0]||'1'),mode:'special',exclusive:'mask',group:'特殊'}:
    gaze?{group:'视线',mode:'manual'}:mapped;
   const group=['内部','眉毛','眼睛','嘴部','自定义'][panel]||'自定义';
   const meta={id,name,english:titles[1],panel,type,size,group,label:name,mode:'manual',...info};
   catalog.push(meta);
   const rank=names.findIndex(s=>labels.includes(s));
   entries.push({start,size,width,type,rank,meta,labels})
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
  const selected=new Map(),keys=new Set();
  // Resolve known controls first so a huge custom section cannot starve them.
  for(const entry of [...entries].sort((a,b)=>Number(!!b.meta.slot)-Number(!!a.meta.slot))){
   const {meta,labels,rank}=entry;
   const {slot,label,panel,name,id}=meta;
   if(!slot&&panel===0)continue;
   const rows=resolve(entry);if(!rows)continue;
   let key=legacy.has(label)?label:name;
   if(keys.has(key)||key.startsWith('BG:'))key=name+' #'+id;
   while(keys.has(key)||key.startsWith('BG:'))key='#'+id+' '+key;
   keys.add(key);
   meta.key=key;
   (result.presets??=new Map()).set(key,rows);
   if(!slot)continue;
   const priority=labels.includes(slot)?0:rank>=0?rank+1:10;
   if(!selected.has(slot)||selected.get(slot).priority>priority)selected.set(slot,{meta,rows,priority});
  }
  for(const [slot,{meta,rows}] of selected){
   meta.primary=true;
   if(/^mouth(smile|frown|stretch)(left|right)$/.test(slot))(result.corners??={})[slot]=rows;
   if(/^(eye(blink|wide|squint)|brow(down|outerup))(left|right)$/.test(slot)||slot==='browinnerup')
    (result.upper??={})[slot]=rows
  }
  for(const side of ['left','right']){
   const wink=selected.get('wink'+side);
   if(wink)((result.upper??={})['eyeblink'+side]??=wink.rows)
  }
  const open=selected.get('jawopen')||selected.get('vowela');
  if(open)result.jaw=open.rows;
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
