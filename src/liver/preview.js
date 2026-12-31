"use strict";
// Use the same camera for the visible preview and the clean MCP frame.
function liverCamera(view,w,h){
 const {az,el,d,target}=view;
 const forwardV=[-Math.sin(az)*Math.cos(el),-Math.sin(el),-Math.cos(az)*Math.cos(el)];
 const rightV=[Math.cos(az),0,-Math.sin(az)],upV=cross(rightV,forwardV),eye=sub(target,mul(forwardV,d));
 return {forwardV,rightV,upV,eye,scaleV:[2.5*h/w,2.5],project(p){
  const v=sub(p,eye),z=dot(v,forwardV),f=h*1.25/Math.max(.01,z);
  return [w/2+dot(v,rightV)*f,h/2-dot(v,upV)*f,z,f]
 }}
}

function liverFrame(points,w,h,height){
 const lo=[Infinity,Infinity,Infinity],hi=[-Infinity,-Infinity,-Infinity];
 for(const p of points)for(let i=0;i<3;i++){lo[i]=Math.min(lo[i],p[i]);hi[i]=Math.max(hi[i],p[i])}
 if(!lo.every(Number.isFinite)||!w||!h)return null;
 const target=lo.map((v,i)=>(v+hi[i])/2),radius=Math.hypot(...hi.map((v,i)=>v-target[i]));
 return {target,d:Math.max(.25,height*.15,radius*3.15*Math.max(1,h/w))}
}

function liverBonePoint(session,i){
 const [x,y,z]=session.model.bones[i].pos,m=session.r.surface.matrices,j=i*16;
 return [0,1,2].map(k=>m[j+k]*x+m[j+4+k]*y+m[j+8+k]*z+m[j+12+k])
}
function* liverFramePoints(session,selected,meshSelection,all){
 const {r,model}=session;
 if(all){for(const q of r.P)yield q.p;return}
 if(!meshSelection.size){for(const id of selected)yield liverBonePoint(session,id);return}
 const seen=new Uint8Array(model.nv);
 for(const id of meshSelection){
  const m=model.mats[id];
  for(let j=m.start;j<m.start+m.size;j++){
   const v=model.faces[j];if(seen[v])continue;seen[v]=1;yield r.surface.pt(v)
  }
 }
}

// Resolve the current session on each request. Only the preview owns its clock and rig.
function liverInspection({win,session,canvas,steps,playing,tab,label,busy,draw,previewExpression}){
 if(!session||!win.open||$('saveEdit').disabled)return null;
 const {model,r,expression,intensity}=session;
 const behavior=win.classList.contains('lvBehavior');
 return {
  actor:{model,r,title:$('assetTitle').value},time:steps/120,running:playing,
  canvas,draw,tab:behavior?'行为':label,
  expression:tab===4&&expression?.key?{id:expression.id,intensity:r.surface.presetName===expression.key?intensity:0}:null,
  setExpression(id,value){
   if(behavior||busy||win.querySelector(':active'))throw Error('请先结束行为调试、编辑或手动操作');
   return previewExpression(id,value)
  }
 }
}
