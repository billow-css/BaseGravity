// Minimal geometry generated entirely in memory. No third-party models.
function glb(version,options={}){
 const nodes=[],accessors=[],bufferViews=[],chunks=[];
 let size=0;
 function attr(type,array,extra={}){
  const i=chunks.length;
  chunks.push(Buffer.from(array.buffer));
  bufferViews.push({buffer:0,byteOffset:size,byteLength:array.byteLength});size+=array.byteLength;
  accessors.push({bufferView:i,componentType:array instanceof Float32Array?5126:5121,count:array.length/(type==='MAT4'?16:Number(type.at(-1))),type,...extra});
  return i
 }
 const primitive={attributes:{}},scene={nodes:[]};
 const g={asset:{version:'2.0'},nodes,scene:0,scenes:[scene],accessors,bufferViews,meshes:[{primitives:[primitive]}]};
 const A=primitive.attributes;
 if(version==null){
  A.POSITION=attr('VEC3',new Float32Array([-1,.5,-1,-1,.5,1,1,.5,-1,1,.5,-1,-1,.5,1,1,.5,1]),{min:[-1,.5,-1],max:[1,.5,1]});
  scene.nodes.push(0);nodes.push({mesh:0,translation:[1,.5,0]})
 }else{
  const bones={hips:[0,.85,0],spine:[0,1,0],chest:[0,1.23,0],neck:[0,1.43,0],head:[0,1.5,0]};
  for(const [side,x] of [['left',1],['right',-1]])for(const [name,d,y] of [
   ['UpperArm',.22,1.33],['LowerArm',.49,1.33],['Hand',.72,1.33],['UpperLeg',.12,.85],['LowerLeg',.12,.48],['Foot',.12,.09]
  ])bones[side+name]=[d*x*(version?1:-1),y,0];
  const humanBones={},inv=[];
  for(const [bone,translation] of Object.entries(bones)){
   humanBones[bone]={node:nodes.length};scene.nodes.push(nodes.length);
   nodes.push({name:'joint'+nodes.length,translation});
   inv.push(1,0,0,0,0,1,0,0,0,0,1,0,...translation.map(x=>-x),1)
  }
  g.skins=[{joints:scene.nodes.slice(),inverseBindMatrices:attr('MAT4',new Float32Array(inv))}];
  const node=nodes.length;nodes.push({mesh:0,skin:0});scene.nodes.push(node);
  A.POSITION=attr('VEC3',new Float32Array([-.15,1.45,0,.15,1.45,0,0,1.78,0]),{min:[-.15,1.45,0],max:[.15,1.78,0]});
  A.WEIGHTS_0=attr('VEC4',new Float32Array([1,0,0,0,1,0,0,0,1,0,0,0]));
  A.JOINTS_0=attr('VEC4',new Uint8Array([4,0,0,0,4,0,0,0,4,0,0,0]));
  primitive.targets=[{POSITION:attr('VEC3',new Float32Array([0,-.018,0,0,-.018,0,0,0,0]),{min:[0,-.018,0],max:[0,0,0]})}];
  if(options.split){
   primitive.indices=attr('SCALAR',new Uint8Array([2,0,2,0]),{count:3});
   g.meshes[0].primitives.push({...primitive,indices:attr('SCALAR',new Uint8Array([1,2,1,0]),{count:3})})
  }
  g.extensions=version?{VRMC_vrm:{specVersion:'1.0',humanoid:{humanBones},expressions:{preset:{aa:{morphTargetBinds:[{node,index:0,weight:1}]}}}}}:
   {VRM:{humanoid:{humanBones:Object.entries(humanBones).map(([bone,b])=>({bone,...b}))},blendShapeMaster:{blendShapeGroups:[{presetName:'a',binds:[{mesh:0,index:0,weight:100}]}]}}};
  g.extensionsUsed=Object.keys(g.extensions);
  if(options.jointName){
   delete g.extensions;delete g.extensionsUsed;
   for(const [key,b] of Object.entries(humanBones))nodes[b.node].name=options.jointName(key);
   g.meshes[0].extras={targetNames:['jawOpen']}
  }
 }
 g.buffers=[{byteLength:size}];
 const json=Buffer.from(JSON.stringify(g));const pad=Buffer.alloc((4-json.length%4)%4,32);
 const n=json.length+pad.length;
 const uint=(...a)=>Buffer.from(new Uint32Array(a).buffer);
 return Buffer.concat([uint(0x46546c67,2,28+n+size,n,0x4e4f534a),json,pad,uint(size,0x004e4942),...chunks])
}
const fbx=`; FBX 7.4.0 project file
FBXHeaderExtension:  {
	FBXVersion: 7400
}
Objects:  {
	Geometry: 1, "Geometry::Panel", "Mesh" {
		Vertices: *9 {
			a: 0,0,0,100,0,0,0,100,0
		}
		PolygonVertexIndex: *3 {
			a: 0,1,-3
		}
	}
	Model: 2, "Model::Panel", "Mesh" {
		Version: 232
	}
}
Connections:  {
	C: "OO",1,2
	C: "OO",2,0
}
`;
function addFingers(model){
 const vertices=[];
 for(const [side,sign] of [['left',1],['right',-1]]){
  const wrist=model.bones.findIndex(b=>b.label===side+'Hand');
  const [x,y,z]=model.bones[wrist].pos;
  for(const [name,offset] of [['index',.024],['middle',0],['pinky',-.024]]){
   let parent=wrist;
   for(let i=0;i<3;i++){
    const pos=[x+sign*(.07+.024*i),y,z+offset];
    parent=model.bones.push({label:side+name+i,english:'',parent,pos})-1;
    vertices.push(...pos,0,1,0,0,0,parent,0,0,0,1,0,0,0)
   }
  }
 }
 model.data=new Float32Array([...model.data,...vertices]);
 model.nv+=vertices.length/16
}
module.exports={glb,fbx,addFingers};

// A binary FBX 7.4 mesh with compressed vertex and polygon buffers.
module.exports.binaryFBX=function(){
 const chunks=[];let offset=0;
 function put(buf){chunks.push(buf);offset+=buf.length}
 const ints=(...xs)=>Buffer.from(new Uint32Array(xs).buffer);
 function property(v){
  if(typeof v==='number')return Buffer.concat([Buffer.from('I'),ints(v)]);
  if(typeof v==='string')return Buffer.concat([Buffer.from('S'),ints(v.length),Buffer.from(v)]);
  const data=require('node:zlib').deflateSync(Buffer.from(v.buffer));
  return Buffer.concat([Buffer.from(v instanceof Int32Array?'i':'d'),ints(v.length,1,data.length),data])
 }
 function node(name,args,children){
  const props=Buffer.concat(args.map(property)),header=ints(0,args.length,props.length);
  put(header);put(Buffer.from([name.length]));put(Buffer.from(name));put(props);
  if(children){children();put(Buffer.alloc(13))}
  header.writeUInt32LE(offset)
 }
 put(Buffer.from('Kaydara FBX Binary  \0\x1a\0'));put(ints(7400));
 node('Objects',[],()=>{
  node('Geometry',[1,'Panel','Mesh'],()=>{
   node('Vertices',[new Float64Array([0,0,0,100,0,0,0,100,0])]);
   node('PolygonVertexIndex',[new Int32Array([0,1,-3])])
  });
  node('Model',[2,'Panel','Mesh'],()=>node('Version',[232]))
 });
 node('Connections',[],()=>{
  node('C',['OO',1,2]);node('C',['OO',2,0])
 });
 put(Buffer.alloc(173));
 return Buffer.concat(chunks)
};
