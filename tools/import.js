// Three.js is used for decoding only. No second renderer or scene loop.
import {LoadingManager,Matrix3,Matrix4,Vector2,Vector3,SRGBColorSpace} from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {FBXLoader} from 'three/addons/loaders/FBXLoader.js';

const path=s=>s.replaceAll('\\','/').normalize('NFC').toLowerCase();
async function readAsset(file, files=[file]){
 const fbx=/\.fbx$/i.test(file.name),avatar=/\.vrm$/i.test(file.name);
 const buf=await file.arrayBuffer(),manager=new LoadingManager(),urls=new Map();
 let missing=0,root,parser;
 // Restrict resource resolution to this selection, even for absolute URLs.
 manager.setURLModifier(url=>{
  if(/^(blob:|data:)/i.test(url))return url;
  try{url=decodeURIComponent(url)}catch{}
  const key=path(url).split('/').pop();
  const match=files.find(f=>path(f.name)===key);
  if(!match)throw Error('缺少本地资源 · '+key+'，请同时选择贴图或导入整个文件夹');
  if(!urls.has(match))urls.set(match,URL.createObjectURL(match));
  return urls.get(match)
 });
 manager.onError=()=>missing++;
 try{
  if(fbx){
   let done;
   const ready=new Promise(r=>done=r);
   manager.onLoad=done;manager.itemStart('scene');
   root=new FBXLoader(manager).parse(buf,'');
   manager.itemEnd('scene');await ready
  }else{
   const gltf=await new GLTFLoader(manager).parseAsync(buf,'');
   root=gltf.scene;parser=gltf.parser
  }
  const result=convert(root,parser,file.name,avatar,fbx);
  result.missing=missing;result.dependencies=[...urls.keys()];return result
 }finally{for(const url of urls.values())URL.revokeObjectURL(url)}
}
// Prefer explicit humanoid metadata. For ordinary GLBs only examine
// actual skin joints, never similarly named objects elsewhere in a scene.
function humanoidKey(name){
 const key=name.normalize('NFKC').toLowerCase().split(/[:|]/).pop()
  .replace(/[ ._\-]/g,'').replace(/^(mixamorig\d*|jbip|bip0*1|def|armature)/,'');
 if(/^(head|頭|头)$/.test(key))return 'head';
 if(/^(neck0*1?|首|脖子)$/.test(key))return 'neck';
 if(/^(hips|pelvis|腰|下半身)$/.test(key))return 'hips';
 const names=[
  ['UpperArm','upperarm|arm|上腕|腕|上臂'],['LowerArm','forearm|lowerarm|elbow|ひじ|肘|前臂|小臂'],
  ['Hand','hand|wrist|手首|手腕|手'],['UpperLeg','upleg|upperleg|thigh|足|大腿'],
  ['LowerLeg','leg|lowerleg|shin|calf|knee|ひざ|膝|小腿'],['Foot','foot|ankle|足首|脚踝|脚']
 ];
 for(const [part,aliases] of names){
  for(const [side,re] of [['left','left|l|左'],['right','right|r|右']]){
   if(new RegExp('^(?:(?:'+re+')(?:'+aliases+')|(?:'+aliases+')(?:'+re+'))$').test(key))return side+part
  }
 }
}
function glbSkeleton(root,parser){
 const joints=new Set(),byName=new Map(),map=new Map();
 root.traverseVisible(o=>{
  if(!o.isSkinnedMesh||!o.geometry.attributes.skinWeight||!o.geometry.attributes.skinIndex)return;
  for(const b of o.skeleton.bones)joints.add(b)
 });
 const ext=parser.json.extensions||{},tags=new Map();
 for(const [key,b] of Object.entries(ext.VRMC_vrm?.humanoid?.humanBones||{}))tags.set(b.node,key);
 for(const b of ext.VRM?.humanoid?.humanBones||[])tags.set(b.node,b.bone);
 for(const b of joints){
  const id=parser.associations.get(b)?.nodes;
  const key=tags.get(id)||humanoidKey(parser.json.nodes[id]?.name||b.name);
  if(!key||byName.has(key))continue;
  map.set(b,key);byName.set(key,b.getWorldPosition(new Vector3()))
 }
 const head=byName.get('head');
 if(!head)return null;
 for(const side of ['left','right']){
  for(const chain of [['UpperArm','LowerArm','Hand'],['UpperLeg','LowerLeg','Foot']]){
   const [a,b,c]=chain.map(key=>byName.get(side+key));
   if(!a||!b||!c||a.distanceTo(b)<1e-6||b.distanceTo(c)<1e-6)return null
  }
  if(head.y<=byName.get(side+'Foot').y+1e-6)return null
 }
 return map
}
function convert(root,parser,name,avatar,fbx){
 root.updateMatrixWorld(true);
 const ext=parser?.json.extensions||{},v1=ext.VRMC_vrm,v0=ext.VRM;
 const inferred=!avatar&&!fbx?glbSkeleton(root,parser):null;
 if(inferred)avatar=true;
 const human=new Map(),bones=[],ids=new Map(),parts=[],images=[],mats=[],presets=new Map();
 const assoc=o=>parser?.associations.get(o)||{};
 const orient=new Matrix4(),point=new Vector3(),uv=new Vector2();
 if(avatar){
  if(!inferred&&!v1&&!v0)throw Error('未找到 VRM 人形扩展');
  for(const [key,b] of Object.entries(v1?.humanoid?.humanBones||{}))human.set(b.node,key);
  for(const b of v0?.humanoid?.humanBones||[])human.set(b.node,b.bone);
  root.traverse(o=>{
   const tag=inferred?.get(o)||human.get(assoc(o).nodes);
   if(!o.isBone&&!tag)return;
   ids.set(o,bones.length);
   bones.push({label:tag||o.name||'joint',english:tag||'',pos:o.getWorldPosition(new Vector3()).toArray(),inherit:-1,parent:-1})
  });
  for(const [o,i] of ids){
   let p=o.parent;while(p&&!ids.has(p))p=p.parent;
   if(p)bones[i].parent=ids.get(p)
  }
  const bone=k=>bones.find(b=>b.english===k)?.pos;
  const l=bone('leftUpperArm'),r=bone('rightUpperArm');
  if(!l||!r||!bone('head')||(!inferred&&!bone('hips')))throw Error('VRM 缺少人形骨骼映射');
  // Orient anatomical left toward +X for both VRM coordinate conventions.
  orient.makeRotationY(Math.atan2(l[2]-r[2],l[0]-r[0]));
  for(const b of bones)b.pos=point.fromArray(b.pos).applyMatrix4(orient).toArray();
  name=v1?.meta?.name||v0?.meta?.title||name
 }else bones.push({label:'static'});
 let nv=0,ni=0;
 root.traverseVisible(o=>{
  if(!o.isMesh)return;
  const g=o.geometry;
  if(!g.attributes.position)return;
  const count=g.index?.count??g.attributes.position.count;
  if(!count||count%3)throw Error('需要三角网格');
  // VRM exporters often reuse one vertex buffer across all material primitives.
  // Keep source order for skinning and morphs, remap only the referenced vertices.
  let source=null,indices=null;
  if(avatar&&g.index){
   const n=g.attributes.position.count;
   if(n>2000000||ni+count>12000000)throw Error('网格过大，请先减面');
   const map=new Uint32Array(n);
   let used=0;
   for(let k=0;k<count;k++){
    const i=g.index.getX(k);
    if(!Number.isInteger(i)||i<0||i>=n)throw Error('网格索引错误');
    if(!map[i]){map[i]=1;used++}
   }
   if(used<n){
    source=new Uint32Array(used);indices=new Uint32Array(count);
    for(let i=0,j=0;i<n;i++)if(map[i]){source[j]=i;map[i]=j++}
    for(let k=0;k<count;k++)indices[k]=map[g.index.getX(k)]
   }
  }
  for(let instance=0;instance<(o.isInstancedMesh?o.count:1);instance++){
   const matrix=new Matrix4().multiplyMatrices(orient,o.matrixWorld);
   if(o.isInstancedMesh){const local=new Matrix4();o.getMatrixAt(instance,local);matrix.multiply(local)}
   parts.push({o,g,matrix,start:nv,count,source,indices});
   nv+=source?.length??g.attributes.position.count;ni+=count;
   if(nv>2000000||ni>12000000)throw Error('网格过大，请先减面')
  }
 });
 if(!nv)throw Error('没有可见三角网格');
 if(avatar&&!parts.some(p=>p.o.isSkinnedMesh))throw Error('VRM 没有绑定网格');
 const data=new Float32Array(nv*16),faces=new Uint32Array(ni);
 let offset=0;
 for(const part of parts){
  const {o,g,matrix,start,count,source,indices}=part;
  if(!g.attributes.normal)g.computeVertexNormals();
  const {position,normal,skinIndex,skinWeight}=g.attributes;
  const nmat=new Matrix3().getNormalMatrix(matrix),materials=Array.isArray(o.material)?o.material:[o.material];
  const groups=Array.isArray(o.material)&&g.groups.length?g.groups:[{start:0,count,materialIndex:0}];
  const idx=o.skeleton?.bones.map(b=>ids.get(b));
  let fallback=o;while(fallback&&!ids.has(fallback))fallback=fallback.parent;
  const fallbackId=ids.get(fallback)??0;
  for(let local=0;local<(source?.length??position.count);local++){
   const i=source?.[local]??local,j=(start+local)*16;
   point.fromBufferAttribute(position,i);
   if(o.isSkinnedMesh)o.applyBoneTransform(i,point);
   point.applyMatrix4(matrix).toArray(data,j);
   point.fromBufferAttribute(normal,i).applyNormalMatrix(nmat).toArray(data,j+3);
   let sum=0;
   if(avatar&&idx&&skinIndex&&skinWeight)for(let k=0;k<4;k++){
    const id=idx[skinIndex.getComponent(i,k)],w=skinWeight.getComponent(i,k);
    if(id===undefined||!(w>0))continue;
    data[j+8+k]=id;data[j+12+k]=w;sum+=w
   }
   if(!sum){data[j+8]=fallbackId;data[j+12]=1}
   else for(let k=0;k<4;k++)data[j+12+k]/=sum
  }
  for(const group of groups){
   const mat=materials[group.materialIndex]||materials[0],tex=mat?.map;
   if(!mat||!mat.visible)continue;
   const color=mat.color?.getRGB({},SRGBColorSpace)||{r:1,g:1,b:1};
   const image=tex?.image?.width?tex.image:null;
   if(image&&!images.includes(image))images.push(image);
   if(tex)tex.updateMatrix();
   const end=Math.min(count,group.start+group.count),first=offset;
   for(let k=group.start;k<end;k++){
    const i=g.index?g.index.getX(k):k;
    if(!(i>=0&&i<position.count)||offset>=ni)throw Error('网格索引错误');
    const id=(indices?.[k]??i)+start;
    faces[offset++]=id;
    const attr=g.attributes[tex?.channel?'uv'+tex.channel:'uv'];
    if(attr){
     uv.fromBufferAttribute(attr,i);
     if(tex)tex.transformUv(uv);
     uv.toArray(data,id*16+6)
    }
   }
   mats.push({label:mat.name||o.name||'mesh',english:'',tex:images.indexOf(image),start:first,size:offset-first,
    color:[color.r,color.g,color.b,mat.opacity??1]})
  }
 }
 if(!offset||!data.every(Number.isFinite))throw Error('模型顶点无效');
 const model={nv,faces:faces.subarray(0,offset),bones,mats,data,name,presets,textures:[]};
 if(avatar)expressions(model,parts,assoc,v0,v1);
 return {model,images,avatar,fbx}
}
function expressions(model,parts,assoc,v0,v1){
 const groups=[];
 if(!v0&&!v1){
  // Preserve named facial targets from standard glTF (including ARKit).
  const shapes=new Map();
  for(const {o} of parts)for(const [key,index] of Object.entries(o.morphTargetDictionary||{})){
   if(!key||/^\d+$/.test(key))continue;
   if(!shapes.has(key))shapes.set(key,[]);
   shapes.get(key).push({meshObject:o,index,weight:1})
  }
  for(const [key,binds] of shapes)groups.push([key,binds,false])
 }
 for(const g of v0?.blendShapeMaster?.blendShapeGroups||[]){
  groups.push([g.presetName&&g.presetName!=='unknown'?g.presetName:g.name,g.binds||[],true])
 }
 for(const src of [v1?.expressions?.preset,v1?.expressions?.custom])
  for(const [name,e] of Object.entries(src||{}))groups.push([name,e.morphTargetBinds||[],false]);
 const labels={happy:'微笑',joy:'微笑',angry:'生气',sad:'伤心',sorrow:'伤心',surprised:'惊讶',blink:'闭眼',blinkleft:'左眨眼',blinkright:'右眨眼',blinkl:'左眨眼',blinkr:'右眨眼',relaxed:'放松',fun:'开心'};
 const v=new Vector3();
 let budget=6000000,scan=120000000;
 for(const [name,binds,old] of groups){
  if(!name||!binds.length)continue;
  const key=name.toLowerCase().replace(/[ ._-]/g,''),combined=new Map();
  if(key==='neutral')continue;
  for(const b of binds)for(const {o,g,matrix,start,source} of parts){
   if(b.meshObject?o!==b.meshObject:old?assoc(o).meshes!==b.mesh:(assoc(o).nodes??assoc(o.parent).nodes)!==b.node)continue;
   const attr=g.morphAttributes.position?.[b.index];
   if(!attr)continue;
   const count=source?.length??attr.count;
   if((scan-=count)<0)return;
   const basis=new Matrix3().setFromMatrix4(matrix);
   for(let i=0;i<count;i++){
    v.fromBufferAttribute(attr,source?.[i]??i).applyMatrix3(basis).multiplyScalar(old?b.weight/100:b.weight);
    if(!(v.lengthSq()>1e-14))continue;
    // Limit stored deltas separately from scan work. Keep complete presets only.
    if(!combined.has(start+i)&&--budget<0)return;
    const id=start+i,row=combined.get(id)||[id,0,0,0];
    row[1]+=v.x;row[2]+=v.y;row[3]+=v.z;combined.set(id,row)
   }
  }
  if(!combined.size)continue;
  const rows=[...combined.values()];
  if(['a','aa','jawopen','jawdown'].includes(key))model.jaw=rows;
  if(/^mouth(smile|frown|stretch)(left|right)$/.test(key))(model.corners??={})[key]=rows;
  const lid=({blinkl:'eyeblinkleft',blinkleft:'eyeblinkleft',blinkr:'eyeblinkright',blinkright:'eyeblinkright'})[key];
  if(lid||/^(eye(blink|wide|squint)|brow(down|outerup))(left|right)$|^browinnerup$/.test(key))(model.upper??={})[lid||key]=rows;
  model.presets.set(Object.hasOwn(labels,key)?labels[key]:name,rows)
 }
}
window.readAsset=readAsset;
