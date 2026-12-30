"use strict";
function viewportFPS(viewport){
 const label=document.createElement('div');label.className='viewportFPS';viewport.append(label);
 let start=null,frames=0;
 function reset(){start=null;frames=0;label.textContent='— FPS'}
 reset();document.addEventListener('visibilitychange',reset);
 function sample(drawn){
  if(document.hidden)return;
  if(start===null){if(drawn)start=performance.now();return}
  const now=performance.now(),elapsed=now-start;
  if(drawn)frames++;
  if(elapsed<500)return;
  if(!frames){reset();return}
  label.textContent=Math.round(frames*1000/elapsed)+' FPS';start=now;frames=0
 }
 return {sample,reset}
}
function renderer(canvas,{antialias=true}={}){
 const gl=canvas.getContext('webgl2',{antialias,alpha:false});
 if(!gl)throw Error("浏览器未开启 WebGL 2，请使用新版 Safari 或 Edge 并开启硬件加速");
 function program(v,f){
  let p=gl.createProgram();
  for(let [type,s] of [[gl.VERTEX_SHADER,v],[gl.FRAGMENT_SHADER,f]]){
   let shader=gl.createShader(type);gl.shaderSource(shader,'#version 300 es\nprecision highp float;\n'+s);gl.compileShader(shader);
   if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(shader));
   gl.attachShader(p,shader);gl.deleteShader(shader)
  }
  gl.linkProgram(p);if(!gl.getProgramParameter(p,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(p));return p
 }
 const uniforms=new Map(),contacts=new Float32Array(80);
 function loc(p,n){
  if(!uniforms.has(p))uniforms.set(p,new Map());
  const table=uniforms.get(p);
  if(!table.has(n))table.set(n,gl.getUniformLocation(p,n));
  return table.get(n)
 }
 const cam=`uniform vec3 eye, rightV, upV, forwardV;uniform vec2 scaleV;uniform bool ortho;`;
 const ground=program(`out vec2 nd;
 void main(){nd=vec2(gl_VertexID==1?3.:-1.,gl_VertexID==2?3.:-1.);gl_Position=vec4(nd,0.,1.);}`,
 cam+`in vec2 nd;out vec4 frag;
 uniform vec4 contacts[20];uniform int amount;uniform bool grid,darkWorld,lightStage;
 uniform vec3 ring;
 float lines(vec2 p){vec2 v=abs(fract(p-.5)-.5)/max(fwidth(p),vec2(.001));return 1.-min(min(v.x,v.y),1.);}
 void main(){
 vec3 offset=rightV*nd.x/scaleV.x+upV*nd.y/scaleV.y;
 vec3 origin=ortho?eye+offset:eye;
 vec3 ray=ortho?forwardV:forwardV+offset;
 vec3 bg=mix(vec3(.85,.888,.942),vec3(.973,.982,.998),clamp(nd.y*.55+.57,0.,1.));
 float t=-origin.y/min(ray.y,-.0001);vec2 p=origin.xz+t*ray.xz;
 float fade=1.-smoothstep(2.,9.,t);
 float g=lines(p*4.)*.095+lines(p)*.105;
 // A soft horizon anchored to the world stays level as the camera turns.
 if(darkWorld){
  float elevation=normalize(ray).y;
  vec3 horizon=vec3(.205,.225,.259);
  vec3 sky=mix(horizon,vec3(.081,.091,.115),smoothstep(0.,.85,elevation));
  vec3 floorTone=mix(horizon,vec3(.138,.152,.18),fade);
  bg=elevation>0.?sky:floorTone;
  vec2 uv=nd*vec2(.76,1.);
  bg*=1.-.13*smoothstep(.28,1.6,dot(uv,uv));
  if(grid)bg=mix(bg,vec3(.49,.55,.65),g*fade);
 }else if(lightStage){
  bg=mix(vec3(.949,.96,.978),vec3(.879,.912,.968),smoothstep(-.9,.35,nd.y));
  if(grid)bg=mix(bg,vec3(.48,.62,.82),g*fade*.76);
  if(ring.z>0.&&ray.y<0.){
   float d=distance(p,ring.xy)-ring.z;
   float w=clamp(fwidth(d),.0001,.025);
   bg=mix(bg,vec3(.31,.52,.99),.07*step(d,0.)+.54*(1.-smoothstep(.0,w,abs(d))));
  }
 }else if(grid)bg=mix(bg,vec3(.38,.48,.65),g*fade);
 float sh=0.;
 if(t<12.)for(int i=0;i<20;i++){
  if(i>=amount)break;
  vec4 a=contacts[i];float h=max(0.,a.y-a.w);
  vec2 d=p-a.xz-vec2(.14,-.22)*a.y;
  float w=a.w*1.26+.34*h;
  sh+=exp(-dot(d,d)/(w*w))*.36/(1.+h*6.);
 }
 bg*=1.-(darkWorld?vec3(.87,.85,.81):vec3(.43,.405,.35))*(1.-exp(-sh));
 frag=vec4(bg,1.);
 }`);
 const mesh=program(cam+`
 layout(location=0) in vec3 pos;layout(location=1) in vec3 nor;layout(location=2) in vec2 uv;
 layout(location=3) in vec4 joint;layout(location=4) in vec4 weight;
 layout(location=6) in vec4 bend;layout(location=5) in vec4 offsetV;out float pressure;
 uniform highp sampler2D bones;
 out vec3 norm;out vec2 coord;out vec3 world;
 mat4 bone(int i){
 return mat4(texelFetch(bones,ivec2(0,i),0),texelFetch(bones,ivec2(1,i),0),texelFetch(bones,ivec2(2,i),0),texelFetch(bones,ivec2(3,i),0));}
 void main(){
 mat4 m=bone(int(joint.x))*weight.x+bone(int(joint.y))*weight.y+bone(int(joint.z))*weight.z+bone(int(joint.w))*weight.w;
 world=(m*vec4(pos,1.)).xyz+offsetV.xyz;pressure=offsetV.w;
 norm=mat3(m)*nor;coord=uv;
 if(pressure>.00001){
  vec3 turn=cross(bend.xyz,norm);
  norm+=(turn+cross(bend.xyz,turn)/(1.+max(0.,bend.w)))*smoothstep(0.,.006,pressure)*smoothstep(-.3,.25,bend.w);
 }
 vec3 v=world-eye;float z=dot(v,forwardV);
 vec2 xy=vec2(dot(v,rightV),dot(v,upV))*scaleV;
 gl_Position=ortho?vec4(xy,z*.02-1.0001,1.):vec4(xy,z*1.001-.06,z);
 }`,`in vec2 coord;in vec3 norm,world;in float pressure;uniform bool heat;uniform bool isBall;uniform int shading;out vec4 frag;
 uniform vec4 tint;uniform sampler2D diffuse;uniform vec3 eye;uniform int regionMark;
 vec3 marked(vec3 c){
  if(regionMark==0)return c;
  return regionMark==2?mix(c,vec3(1.,.51,.13),.62):mix(c,vec3(.22,.81,1.),.42);
 }
 void main(){
 vec4 c=texture(diffuse,coord)*tint;
 if(c.a<.12)discard;
 vec3 n=normalize(norm);vec3 v=normalize(eye-world);
 if(shading==0){frag=vec4(marked(vec3(.19,.53,.72)),.86);return;}
 if(shading==1){float d=max(0.,dot(n,normalize(vec3(-.4,.8,.55))));
 frag=vec4(marked(vec3(.69,.74,.81)*(.48+.52*d)+.06*max(n.y,0.)),1.);return;}
 if(isBall){float y=abs(sin(coord.y*37.699));float x=abs(sin(coord.x*75.398));
 c.rgb=mix(c.rgb,vec3(.79,.94,1.),.55*(1.-smoothstep(.015,.085,min(x,y))));}
 float key=dot(n,normalize(vec3(-.55,.85,.58)));
 float rim=pow(1.-clamp(abs(dot(n,v)),0.,1.),3.);
 float light=.79+.21*smoothstep(-.23,.15,key)+.088*max(key,0.);
 vec3 color=c.rgb*light+vec3(.068,.09,.125)*rim+.027*max(n.y,0.);
 color*=.79+.21*smoothstep(-.03,.085,world.y);
 if(heat)color=mix(color,mix(vec3(.06,.94,.83),vec3(1.,.30,.12),smoothstep(.006,.045,pressure)),smoothstep(.0003,.007,pressure)*.84);
 frag=vec4(marked(color),c.a);
 }`);
 function camera(p,c){
  gl.useProgram(p);
  for(let key of ['eye','rightV','upV','forwardV'])gl.uniform3fv(loc(p,key),c[key]);
  gl.uniform1i(loc(p,'ortho'),c.ortho?1:0);
  gl.uniform2fv(loc(p,'scaleV'),c.scaleV)
 }
 function texture(img){
  const t=gl.createTexture();gl.bindTexture(gl.TEXTURE_2D,t);
  if(img)gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,img);
  else gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,1,1,0,gl.RGBA,gl.UNSIGNED_BYTE,new Uint8Array([255,255,255,255]));
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);return t
 }
 const white=texture(null),objects=new Map();
 function upload(m,r,images,append=false){
  if(m.bones.length>gl.getParameter(gl.MAX_TEXTURE_SIZE))throw Error("骨骼数量超出显卡上限");
  if(!append)for(const key of objects.keys())remove(key);
  const boneTex=gl.createTexture();
  const offsets=gl.createBuffer(),vao=gl.createVertexArray();
  const vb=gl.createBuffer(),ib=gl.createBuffer(),model=m,sim=r;
  let edges=null;
  let poseVersion=-1,outputVersion=-1;
  gl.activeTexture(gl.TEXTURE0);const tex=images.map(i=>i?texture(i):null);
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER,vb);gl.bufferData(gl.ARRAY_BUFFER,m.data,gl.STATIC_DRAW);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,ib);gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,m.faces,gl.STATIC_DRAW);
  [3,3,2,4,4].forEach((n,i)=>{gl.vertexAttribPointer(i,n,gl.FLOAT,false,64,[0,12,24,32,48][i]);gl.enableVertexAttribArray(i)});
  gl.bindBuffer(gl.ARRAY_BUFFER,offsets);
  gl.bufferData(gl.ARRAY_BUFFER,m.nv*16,gl.DYNAMIC_DRAW);
  gl.vertexAttribPointer(5,4,gl.FLOAT,false,16,0);gl.enableVertexAttribArray(5);
  const bends=r.surface.contactBends?new Int8Array(m.nv*4):null;
  const bendBuffer=bends&&gl.createBuffer();
  if(bends){
   gl.bindBuffer(gl.ARRAY_BUFFER,bendBuffer);gl.bufferData(gl.ARRAY_BUFFER,bends.byteLength,gl.DYNAMIC_DRAW);
   gl.vertexAttribPointer(6,4,gl.BYTE,true,4,0);gl.enableVertexAttribArray(6)
  }
  gl.activeTexture(gl.TEXTURE1);gl.bindTexture(gl.TEXTURE_2D,boneTex);
  gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA32F,4,m.bones.length,0,gl.RGBA,gl.FLOAT,null);
  for(let k of [gl.TEXTURE_MIN_FILTER,gl.TEXTURE_MAG_FILTER])gl.texParameteri(gl.TEXTURE_2D,k,gl.NEAREST);
  gl.activeTexture(gl.TEXTURE0)
  objects.set(r,{paint,model,dispose(){
   if(edges)gl.deleteBuffer(edges);
   gl.deleteVertexArray(vao);if(bendBuffer)gl.deleteBuffer(bendBuffer);
   for(const buffer of [vb,ib,offsets])gl.deleteBuffer(buffer);
   for(const image of [...tex,boneTex])if(image)gl.deleteTexture(image)
  }});
  function paint(c,clean){
   const surf=sim.surface;
   camera(mesh,c);gl.bindVertexArray(vao);gl.enable(gl.DEPTH_TEST);gl.enable(gl.BLEND);
   gl.blendFunc(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA);
   gl.activeTexture(gl.TEXTURE1);gl.bindTexture(gl.TEXTURE_2D,boneTex);
   if(poseVersion!==surf.poseVersion){
    gl.texSubImage2D(gl.TEXTURE_2D,0,0,0,4,model.bones.length,gl.RGBA,gl.FLOAT,surf.matrices);
    poseVersion=surf.poseVersion
   }
   gl.uniform1i(loc(mesh,'bones'),1);gl.activeTexture(gl.TEXTURE0);
   gl.uniform1i(loc(mesh,'diffuse'),0);
   if(outputVersion!==surf.outputVersion){
    gl.bindBuffer(gl.ARRAY_BUFFER,offsets);gl.bufferSubData(gl.ARRAY_BUFFER,0,surf.out);
    const range=bends&&surf.contactBends(bends);
    if(range){
     gl.bindBuffer(gl.ARRAY_BUFFER,bendBuffer);
     gl.bufferSubData(gl.ARRAY_BUFFER,range[0],bends,range[0],range[1])
    }
    outputVersion=surf.outputVersion
   }
   gl.uniform1i(loc(mesh,'heat'),!clean&&sim.surface.settings.heat?1:0);
   gl.uniform1i(loc(mesh,'isBall'),sim.ball?1:0);
   const shading=clean?2:canvas.liverMode??2;
   gl.uniform1i(loc(mesh,'shading'),shading);
   if(shading===0&&!edges){
    const faces=model.faces,lines=new Uint32Array(faces.length*2);
    for(let i=0,j=0;i<faces.length;i+=3){
     lines[j++]=faces[i];lines[j++]=faces[i+1];lines[j++]=faces[i+1];
     lines[j++]=faces[i+2];lines[j++]=faces[i+2];lines[j++]=faces[i]
    }
    edges=gl.createBuffer();gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,edges);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,lines,gl.STATIC_DRAW)
   }
   gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,shading===0?edges:ib);
   const highlight=!clean&&canvas.liverHighlight;
   const mark=loc(mesh,'regionMark');
   if(!highlight)gl.uniform1i(mark,0);
   for(let i=0;i<model.mats.length;i++){
    const m=model.mats[i];
    if(m.hidden||m.color[3]<.01)continue;
    if(highlight)gl.uniform1i(mark,highlight.selected.has(m)?2:highlight.hover===m?1:0);
    gl.bindTexture(gl.TEXTURE_2D,tex[m.tex]||white);gl.uniform4fv(loc(mesh,'tint'),m.color);
    if(shading===0)gl.drawElements(gl.LINES,m.size*2,gl.UNSIGNED_INT,m.start*8);
    else gl.drawElements(gl.TRIANGLES,m.size,gl.UNSIGNED_INT,m.start*4)
   }
  }
 }
 function remove(r){objects.get(r)?.dispose();objects.delete(r)}
 function draw(c,grid,clean=false,width=canvas.width,height=canvas.height,only=null){
  gl.viewport(0,0,width,height);gl.clear(gl.DEPTH_BUFFER_BIT);
  gl.disable(gl.DEPTH_TEST);gl.disable(gl.BLEND);gl.bindVertexArray(null);
  camera(ground,c);
  gl.uniform1i(loc(ground,'darkWorld'),!canvas.lightStage&&canvas.ownerDocument?.body?.dataset.theme==='dark');
  gl.uniform1i(loc(ground,'lightStage'),!!canvas.lightStage);
  const ring=canvas.ring,center=ring?.origin();
  gl.uniform3f(loc(ground,'ring'),center?.[0]||0,center?.[2]||0,ring?ring.height*.35:0);
  const actors=[...objects.keys()].filter(r=>r.P.length&&!r.extensions?.workHidden);
  const quota=Math.max(1,Math.floor(20/actors.length));
  let amount=0;
  for(const r of actors)for(let i=0;i<quota&&i<r.P.length&&amount<20;i++){
   const a=r.P[i];contacts.set(a.p,4*amount);contacts[4*amount+3]=a.radius;amount++
  }
  gl.uniform4fv(loc(ground,'contacts[0]'),contacts);
  gl.uniform1i(loc(ground,'amount'),amount);gl.uniform1i(loc(ground,'grid'),grid);
  gl.drawArrays(gl.TRIANGLES,0,3);
  if(only)objects.get(only)?.paint(c,clean);
  else for(const [r,obj] of objects)if(!r.extensions?.workHidden)obj.paint(c,clean)
 }
 // Draw just this object into a temporary target. Never capture the HUD,
 // other actors, or the player's current camera in a library thumbnail.
 function portrait(r){
  const obj=objects.get(r);if(!obj)return null;
  const actor=!!r.top;
  let center,span;
  if(actor){
   center=add(r.top.p,[0,-.04,.045]);span=clamp(r.top.radius*4.35,.57,.94)
  }else{
   const lo=[Infinity,Infinity,Infinity],hi=lo.map(x=>-x),xyz=r.surface.base;
   for(let i=0;i<xyz.length;i++){
    const k=i%3;lo[k]=Math.min(lo[k],xyz[i]);hi[k]=Math.max(hi[k],xyz[i])
   }
   center=mid(lo,hi);span=Math.max(.08,len(sub(hi,lo))*1.06)
  }
  const forwardV=unit(actor?[-.14,-.045,-1]:[-.65,-.58,-1]);
  const rightV=unit(cross(forwardV,axes[1])),upV=cross(rightV,forwardV);
  const eye=sub(center,mul(forwardV,span*2.6));
  const n=192,fb=gl.createFramebuffer(),color=gl.createRenderbuffer(),depth=gl.createRenderbuffer();
  const previous=gl.getParameter(gl.FRAMEBUFFER_BINDING),view=gl.getParameter(gl.VIEWPORT);
  const pixels=new Uint8Array(n*n*4);
  try{
   gl.bindFramebuffer(gl.FRAMEBUFFER,fb);
   for(const [rb,format,attachment] of [[color,gl.RGBA8,gl.COLOR_ATTACHMENT0],[depth,gl.DEPTH_COMPONENT16,gl.DEPTH_ATTACHMENT]]){
    gl.bindRenderbuffer(gl.RENDERBUFFER,rb);gl.renderbufferStorage(gl.RENDERBUFFER,format,n,n);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER,attachment,gl.RENDERBUFFER,rb)
   }
   if(gl.checkFramebufferStatus(gl.FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE)return null;
   gl.viewport(0,0,n,n);
   gl.clearBufferfv(gl.COLOR,0,actor?[.87,.90,.98,0]:[.84,.93,.93,1]);
   gl.clear(gl.DEPTH_BUFFER_BIT);
   obj.paint({rightV,upV,forwardV,eye,scaleV:[5.2,5.2]},true);
   gl.readPixels(0,0,n,n,gl.RGBA,gl.UNSIGNED_BYTE,pixels)
  }finally{
   gl.bindFramebuffer(gl.FRAMEBUFFER,previous);gl.viewport(...view);
   gl.deleteFramebuffer(fb);gl.deleteRenderbuffer(depth);gl.deleteRenderbuffer(color)
  }
  const c=document.createElement('canvas');c.width=c.height=n;
  const g=c.getContext('2d'),image=g.createImageData(n,n);
  for(let i=0;i<n;i++)image.data.set(pixels.subarray(i*n*4,(i+1)*n*4),(n-1-i)*n*4);
  let heads,kind;
  if(actor&&typeof pixelHeads==='function'){
   heads=pixelHeads(image.data,n);kind=spriteKind(obj.model);
   for(let i=3;i<image.data.length;i+=4)image.data[i]=255
  }
  g.putImageData(image,0,0);
  const photo=c.toDataURL('image/jpeg',.9);
  if(heads)return {photo,heads,kind,avatar:true,style:3};
  const small=document.createElement('canvas');small.width=small.height=28;
  small.getContext('2d').drawImage(c,0,0,28,28);
  return {photo,pixel:small.toDataURL(),avatar:actor,style:3}
 }
 return {upload,draw,remove,portrait}
}
